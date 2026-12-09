import { env } from "../config/env";
import { FacebookIntegration } from "../db/models";

const GRAPH_API = "https://graph.facebook.com/v19.0";

/** كاش للـ page access tokens — كل request كان بيعمل /me/accounts من جديد */
const pageTokenCache = new Map<string, { token: string; expiresAt: number }>();
const PAGE_TOKEN_TTL_MS = 60 * 60 * 1000;

export class FacebookTokenExpiredError extends Error {
  readonly code = "TOKEN_EXPIRED";
  constructor(message = "انتهت صلاحية توكن فيسبوك — أعد ربط الحساب من إعدادات التسويق") {
    super(message);
    this.name = "FacebookTokenExpiredError";
  }
}


interface FbErrorPayload {
  error?: {
    code?: number;
    error_subcode?: number;
    message?: string;
    error_user_msg?: string;
    error_user_title?: string;
    fbtrace_id?: string;
  };
}

function isTokenError(payload: FbErrorPayload | null | undefined): boolean {
  const code = payload?.error?.code;
  const subcode = payload?.error?.error_subcode;
  return code === 190 || code === 102 || subcode === 463 || subcode === 460;
}

function fbErrorMessage(payload: FbErrorPayload | null | undefined, fallback: string): string {
  const err = payload?.error;
  if (!err) return fallback;
  const parts = [err.error_user_msg || err.message || fallback];
  if (err.message && err.error_user_msg && err.message !== err.error_user_msg) parts.push(err.message);
  if (err.error_subcode) parts.push(`subcode:${err.error_subcode}`);
  if (err.fbtrace_id) parts.push(`trace:${err.fbtrace_id}`);
  return parts.join(" | ");
}

/**
 * خدمة فيسبوك ماركتينج — Pages + Ads + Messenger.
 * بتستخدم توكن المستخدم لو مربوط حساب، وإلا التوكن العام من .env.
 */
export class FacebookService {
  private pageToken: string | null = null;

  /**
   * يبدّل التوكن القصير (من implicit flow — عمره ~ساعتين) بـ long-lived token
   * عمره 60 يوم. بيرجع null لو التبديل فشل — ساعتها نستخدم الأصلي.
   */
  static async exchangeForLongLivedToken(shortLivedToken: string): Promise<string | null> {
    if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET || !shortLivedToken) return null;
    try {
      const url = new URL(`${GRAPH_API}/oauth/access_token`);
      url.searchParams.set("grant_type", "fb_exchange_token");
      url.searchParams.set("client_id", env.FACEBOOK_APP_ID);
      url.searchParams.set("client_secret", env.FACEBOOK_APP_SECRET);
      url.searchParams.set("fb_exchange_token", shortLivedToken);
      const res = await fetch(url.toString());
      const data = (await res.json().catch(() => ({}))) as { access_token?: string; error?: unknown };
      return res.ok && data.access_token ? data.access_token : null;
    } catch {
      return null;
    }
  }

  constructor(
    private readonly accessToken: string,
    readonly pageId: string | null,
    private readonly adAccountId: string | null,
  ) {}

  /**
   * بيلاقي تكامل فيسبوك: بتاع المستخدم الأول، ولو مفيش أي تكامل نشط في النظام
   * (يعني الربط مشترك على مستوى المتجر — يشتغل من أي جهاز/يوزر بعد أول ربط).
   */
  static async findIntegration(userId: number) {
    return (
      (await FacebookIntegration.findOne({ where: { userId, isActive: true } })) ??
      (await FacebookIntegration.findOne({
        where: { isActive: true },
        order: [["connectedAt", "ASC"]],
      }))
    );
  }

  /** خدمة لمستخدم معيّن — بتقرأ الربط المحفوظ في قاعدة البيانات */
  static async forUser(userId: number): Promise<FacebookService> {
    const integration = await FacebookService.findIntegration(userId);
    if (integration) {
      return new FacebookService(
        integration.accessToken,
        integration.pageId ?? env.FACEBOOK_PAGE_ID ?? null,
        integration.adAccountId ?? env.FACEBOOK_AD_ACCOUNT_ID ?? null,
      );
    }
    return FacebookService.fromEnv();
  }

  /** الخدمة العامة من متغيرات البيئة */
  static fromEnv(): FacebookService {
    return new FacebookService(
      env.FACEBOOK_ACCESS_TOKEN,
      env.FACEBOOK_PAGE_ID || null,
      env.FACEBOOK_AD_ACCOUNT_ID || null,
    );
  }

  /** هل فيه تكوين كافي للتعامل مع API */
  get configured(): boolean {
    return Boolean(this.accessToken);
  }

  get hasPage(): boolean {
    return Boolean(this.pageId);
  }

  private ensureToken(): void {
    if (!this.accessToken) {
      throw new Error("FACEBOOK_ACCESS_TOKEN غير مضبوط — اربط حساب فيسبوك من لوحة التسويق أو ضيف التوكن في .env");
    }
  }
  

  private async graphGet<T>(path: string, params: Record<string, string> = {}, token?: string): Promise<T> {
    this.ensureToken();
    const url = new URL(`${GRAPH_API}/${path}`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    url.searchParams.set("access_token", token ?? this.accessToken);
    const response = await fetch(url.toString());
    const data = (await response.json().catch(() => ({}))) as T & FbErrorPayload;
    if (!response.ok || data?.error) {
      if (isTokenError(data)) throw new FacebookTokenExpiredError();
      throw new Error(fbErrorMessage(data, `Facebook API error (${response.status})`));
    }
    return data;
  }

  private async graphPost<T>(path: string, body: Record<string, unknown>, token?: string): Promise<T> {
    this.ensureToken();
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) {
      if (value === undefined || value === null) continue;
      form.set(key, typeof value === "string" ? value : JSON.stringify(value));
    }
    form.set("access_token", token ?? this.accessToken);
    const response = await fetch(`${GRAPH_API}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    const data = (await response.json().catch(() => ({}))) as T & FbErrorPayload;
    if (!response.ok || data?.error) {
      if (isTokenError(data)) throw new FacebookTokenExpiredError();
      throw new Error(fbErrorMessage(data, `Facebook API error (${response.status})`));
    }
    return data;
  }

  /**
   * Page access token من /me/accounts — إندبوينتس الصفحة محتاجة page token
   * مش user token. متخزن على مستوى الـ instance.
   */
  async getPageAccessToken(): Promise<string> {
    if (this.pageToken) return this.pageToken;
    const cached = pageTokenCache.get(this.accessToken);
    if (cached && cached.expiresAt > Date.now()) {
      this.pageToken = cached.token;
      return this.pageToken;
    }
    try {
      const data = await this.graphGet<{ data?: Array<{ id: string; access_token: string }> }>(
        "me/accounts",
        { fields: "id,access_token" },
      );
      const page = (data.data ?? []).find((p) => p.id === this.pageId);
      this.pageToken = page?.access_token ?? this.accessToken;
      pageTokenCache.set(this.accessToken, {
        token: this.pageToken,
        expiresAt: Date.now() + PAGE_TOKEN_TTL_MS,
      });
    } catch {
      this.pageToken = this.accessToken;
    }
    return this.pageToken;
  }

  private requirePageId(): string {
    if (!this.pageId) throw new Error("معرّف الصفحة (page_id) غير مضبوط");
    return this.pageId;
  }

  private normalizeAdAccount(): string | null {
    if (!this.adAccountId) return null;
    return this.adAccountId.startsWith("act_") ? this.adAccountId : `act_${this.adAccountId}`;
  }

  async getPageInfo() {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    const data = await this.graphGet<{
      id: string;
      name?: string;
      category?: string;
      fan_count?: number;
      picture?: { data?: { url?: string } };
    }>(pageId, { fields: "id,name,category,fan_count,picture" }, token);
    return {
      id: data.id,
      name: data.name ?? "",
      category: data.category ?? "",
      fan_count: data.fan_count ?? 0,
      picture: data.picture?.data?.url ?? null,
    };
  }

  async getPageInsights(since?: string, until?: string) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    // Meta ألغت page_impressions/page_reach/... — دي المقاييس الحالية الصالحة
    const metrics = [
      "page_media_view",
      "page_total_media_view_unique",
      "page_post_engagements",
      "page_views_total",
      "page_follows",
    ].join(",");
    const toUnix = (d?: string) => (d ? Math.floor(new Date(d).getTime() / 1000) : undefined);
    const fallbackUntil = new Date();
    const fallbackSince = new Date(fallbackUntil);
    fallbackSince.setDate(fallbackSince.getDate() - 30);
    const data = await this.graphGet<{ data?: Array<{ name: string; values?: Array<{ value: number; end_time: string }>; title?: string }> }>(
      `${pageId}/insights`,
      {
        metric: metrics,
        period: "day",
        since: String(toUnix(since) ?? Math.floor(fallbackSince.getTime() / 1000)),
        until: String(toUnix(until) ?? Math.floor(fallbackUntil.getTime() / 1000)),
      },
      token,
    );
    const formatted: Record<string, { values: Array<{ value: number; end_time: string }>; title?: string }> = {};
    for (const metric of data.data ?? []) {
      formatted[metric.name] = { values: metric.values ?? [], title: metric.title };
    }
    return formatted;
  }

  async getPagePosts(limit = 10) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    const data = await this.graphGet<{
      data?: Array<{
        id: string;
        message?: string;
        created_time?: string;
        permalink_url?: string;
        likes?: { summary?: { total_count?: number } };
        comments?: { summary?: { total_count?: number } };
        shares?: { count?: number };
      }>;
    }>(
      `${pageId}/posts`,
      {
        fields: "id,message,created_time,permalink_url,likes.summary(true),comments.summary(true),shares",
        limit: String(limit),
      },
      token,
    );
    return (data.data ?? []).map((post) => ({
      id: post.id,
      message: post.message ?? "",
      created_time: post.created_time ?? "",
      permalink_url: post.permalink_url ?? "",
      likes: post.likes?.summary?.total_count ?? 0,
      comments: post.comments?.summary?.total_count ?? 0,
      shares: post.shares?.count ?? 0,
    }));
  }

  async createPagePost(message: string, imageUrl?: string | null) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    const body: Record<string, unknown> = { message };
    if (imageUrl) body.url = imageUrl;
    const data = await this.graphPost<{ id: string }>(`${pageId}/feed`, body, token);
    return {
      id: data.id,
      message,
      created_time: new Date().toISOString(),
      permalink_url: `https://facebook.com/${data.id}`,
      likes: 0,
      comments: 0,
      shares: 0,
    };
  }

  async getPostComments(postId: string, limit = 50) {
    const token = await this.getPageAccessToken();
    const data = await this.graphGet<{
      data?: Array<{
        id: string;
        from?: { name?: string };
        message?: string;
        created_time?: string;
        like_count?: number;
      }>;
    }>(
      `${postId}/comments`,
      { fields: "id,from,message,created_time,like_count", limit: String(limit), order: "reverse_chronological" },
      token,
    );
    return (data.data ?? []).map((comment) => ({
      id: comment.id,
      from: comment.from ?? {},
      message: comment.message ?? "",
      created_time: comment.created_time ?? "",
      like_count: comment.like_count ?? 0,
    }));
  }

  async getPageLeads(limit = 100) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    const forms = await this.graphGet<{ data?: Array<{ id: string; name?: string; created_time?: string }> }>(
      `${pageId}/leadgen_forms`,
      { fields: "id,name,created_time", limit: String(limit) },
      token,
    );
    const allLeads: Array<Record<string, unknown>> = [];
    for (const form of forms.data ?? []) {
      try {
        const leads = await this.graphGet<{
          data?: Array<{ id: string; created_time?: string; field_data?: Array<{ name?: string; values?: string[] }>; campaign_id?: string; ad_id?: string }>;
        }>(
          `${form.id}/leads`,
          { fields: "created_time,field_data,campaign_id,ad_id", limit: "200" },
          token,
        );
        for (const lead of leads.data ?? []) {
          allLeads.push({
            id: lead.id,
            form_id: form.id,
            form_name: form.name ?? "",
            created_time: lead.created_time ?? "",
            field_data: lead.field_data ?? [],
            campaign_id: lead.campaign_id ?? "",
            ad_id: lead.ad_id ?? "",
          });
        }
      } catch (error) {
        console.error(`Failed to fetch leads for form ${form.id}:`, error);
      }
    }
    return allLeads;
  }

  async getPageMessages(limit = 50) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    const result = await this.graphGet<{
      data?: Array<{
        id: string;
        participants?: { data?: Array<{ id: string; name?: string }> };
        last_message?: unknown;
        unread_count?: number;
        updated_time?: string;
      }>;
    }>(
      `${pageId}/conversations`,
      { fields: "id,participants,last_message,unread_count,updated_time", limit: String(limit) },
      token,
    );
    const conversations = result.data ?? [];

    // إثراء أسماء المشاركين — Graph بيرجع ID بس في الغالب
    return Promise.all(
      conversations.map(async (conversation) => {
        const participants = await Promise.all(
          (conversation.participants?.data ?? []).map(async (participant) => {
            try {
              const userInfo = await this.graphGet<{ name?: string }>(participant.id, {
                fields: "name",
              });
              return { id: participant.id, name: userInfo.name ?? participant.name ?? participant.id };
            } catch {
              return { id: participant.id, name: participant.name ?? participant.id };
            }
          }),
        );
        return { ...conversation, participants };
      }),
    );
  }

  async getConversationMessages(conversationId: string, limit = 50) {
    const token = await this.getPageAccessToken();
    const data = await this.graphGet<{ data?: unknown[] }>(
      `${conversationId}/messages`,
      { fields: "id,message,from,created_time", limit: String(limit) },
      token,
    );
    return data.data ?? [];
  }

  async sendPageMessage(recipientId: string, text: string) {
    const pageId = this.requirePageId();
    const token = await this.getPageAccessToken();
    return this.graphPost<{ recipient_id: string; message_id: string }>(
      `${pageId}/messages`,
      {
        recipient: JSON.stringify({ id: recipientId }),
        message: JSON.stringify({ text }),
        messaging_type: "RESPONSE",
      },
      token,
    );
  }

  async getAdCampaigns(since?: string, until?: string) {
    const accountId = this.normalizeAdAccount();
    if (!accountId) return [];
    const params: Record<string, string> = {
      fields:
        "id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time," +
        "insights{impressions,reach,clicks,spend,conversions,cost_per_conversion,cost_per_action_type}",
      limit: "100",
    };
    const toPreset = (value?: string) => {
      if (!value) return null;
      if (/^\d+d$/.test(value)) return `last_${value}`;
      return value;
    };
    params.date_preset = toPreset(since) ?? toPreset(until) ?? "last_30d";
    try {
      const data = await this.graphGet<{
        data?: Array<{
          id: string;
          name?: string;
          status?: string;
          objective?: string;
          daily_budget?: string;
          lifetime_budget?: string;
          start_time?: string;
          stop_time?: string;
          insights?: { data?: Array<Record<string, unknown>> };
        }>;
      }>(`${accountId}/campaigns`, params);
      return (data.data ?? []).map((campaign) => ({
        id: campaign.id,
        name: campaign.name ?? "",
        status: campaign.status ?? "",
        objective: campaign.objective ?? "",
        start_time: campaign.start_time ?? "",
        stop_time: campaign.stop_time ?? "",
        daily_budget: campaign.daily_budget ?? "0",
        lifetime_budget: campaign.lifetime_budget ?? "0",
        insights: campaign.insights?.data?.[0] ?? {},
      }));
    } catch (error) {
      console.error("Failed to fetch ad campaigns:", error);
      return [];
    }
  }

  async getAdAccountDetails() {
    const accountId = this.normalizeAdAccount();
    if (!accountId) return null;
    const statusMap: Record<number, string> = {
      1: "ACTIVE",
      2: "DISABLED",
      3: "UNSETTLED",
      7: "PENDING_RISK_REVIEW",
      9: "IN_GRACE_PERIOD",
      100: "PENDING_CLOSURE",
      101: "CLOSED",
    };
    const data = await this.graphGet<{
      id: string;
      name?: string;
      account_status?: number;
      balance?: string;
      currency?: string;
      spend_cap?: string;
      amount_spent?: string;
    }>(accountId, {
      fields: "name,account_status,balance,currency,spend_cap,amount_spent",
    });
    return {
      id: data.id,
      name: data.name ?? "",
      account_status: statusMap[data.account_status ?? 0] ?? String(data.account_status ?? ""),
      balance: data.balance ?? "0",
      currency: data.currency ?? "",
      spend_cap: data.spend_cap ?? "0",
      amount_spent: data.amount_spent ?? "0",
      daily_spend_limit: data.spend_cap ?? "0",
    };
  }

  /** بحث في اهتمامات فيسبوك الإعلانية — type=adinterest */
  async searchAdInterests(query: string, limit = 20) {
    this.ensureToken();
    const q = query.trim();
    if (q.length < 2) return { data: [] as Array<{ id: string; name: string; audience_size?: number }> };
    const data = await this.graphGet<{
      data?: Array<{ id: string; name: string; audience_size?: number; path?: string }>;
    }>("search", { type: "adinterest", q, limit: String(Math.min(50, Math.max(1, limit))) });
    return {
      data: (data.data ?? []).map((item) => ({
        id: String(item.id),
        name: item.name,
        audience_size: item.audience_size ?? null,
      })),
    };
  }

  /** وسائط الصفحة: صور + فيديوهات + منشورات — لاختيارها كخامة إعلانية */
  async getPageMedia(limit = 30) {
    const pageToken = await this.getPageAccessToken();
    const lim = String(Math.min(50, Math.max(1, limit)));
    const [photos, videos, posts] = await Promise.allSettled([
      this.graphGet<{ data?: Array<Record<string, unknown>> }>(
        `${this.pageId}/photos`,
        { fields: "id,name,created_time,images", limit: lim },
        pageToken,
      ),
      this.graphGet<{ data?: Array<Record<string, unknown>> }>(
        `${this.pageId}/videos`,
        { fields: "id,title,created_time,picture,thumbnails", limit: lim },
        pageToken,
      ),
      this.graphGet<{ data?: Array<Record<string, unknown>> }>(
        `${this.pageId}/posts`,
        { fields: "id,message,created_time,permalink_url,full_picture", limit: lim },
        pageToken,
      ),
    ]);

    const media: Array<Record<string, unknown>> = [];
    if (photos.status === "fulfilled") {
      for (const p of photos.value.data ?? []) {
        const images = p.images as { data?: Array<{ source?: string; width?: number; height?: number }> } | undefined;
        const best = images?.data?.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
        media.push({
          id: String(p.id),
          kind: "photo",
          message: (p.name as string) ?? null,
          created_time: p.created_time ?? null,
          image_url: best?.source ?? null,
          post_id: null,
        });
      }
    }
    if (videos.status === "fulfilled") {
      for (const v of videos.value.data ?? []) {
        const thumbs = v.thumbnails as { data?: Array<{ uri?: string; width?: number }> } | undefined;
        media.push({
          id: String(v.id),
          kind: "video",
          message: (v.title as string) ?? null,
          created_time: v.created_time ?? null,
          image_url: thumbs?.data?.[0]?.uri ?? (v.picture as string) ?? null,
          video_id: String(v.id),
          post_id: null,
        });
      }
    }
    if (posts.status === "fulfilled") {
      for (const p of posts.value.data ?? []) {
        const postId = String(p.id).split("_").pop();
        media.push({
          id: String(p.id),
          kind: "post",
          message: (p.message as string)?.slice(0, 300) ?? null,
          created_time: p.created_time ?? null,
          image_url: (p.full_picture as string) ?? null,
          post_id: postId,
          permalink_url: p.permalink_url ?? null,
        });
      }
    }
    media.sort((a, b) => String(b.created_time ?? "").localeCompare(String(a.created_time ?? "")));
    return { data: media.slice(0, limit) };
  }

  /**
   * إنشاء حملة إعلانية كاملة: campaign → ad set → creative → ad.
   * بتتعمل PAUSED افتراضياً عشان الفريق يراجعها في Ads Manager قبل الصرف.
   */
  async createAdCampaign(opts: {
    name?: string;
    objective?: string;
    daily_budget?: number | string;
    link?: string;
    message?: string;
    image_url?: string;
    headline?: string;
    description?: string;
    countries?: string[] | string;
    age_min?: number;
    age_max?: number;
    gender?: "all" | "male" | "female";
    interest_ids?: string[];
    regions?: Array<{ name?: string; latitude: number; longitude: number; radius_km?: number }>;
    video_id?: string;
    post_id?: string;
    status?: string;
  }) {
    this.ensureToken();
    const {
      name,
      objective = "OUTCOME_TRAFFIC",
      daily_budget,
      link,
      message,
      image_url,
      headline,
      description,
      countries = ["EG"],
      age_min = 18,
      age_max = 65,
      gender = "all",
      interest_ids = [],
      regions = [],
      video_id,
      post_id,
      status = "PAUSED",
    } = opts ?? {};

    if (!name?.trim()) throw new Error("اسم الحملة مطلوب");
    const accountId = this.normalizeAdAccount();
    if (!accountId) throw new Error("حساب الإعلانات (ad account) غير مضبوط");
    const pageId = this.requirePageId();
    const budget = Number(daily_budget);
    if (!budget || budget <= 0) throw new Error("الميزانية اليومية يجب أن تكون رقماً موجباً");

    const campaign = await this.graphPost<{ id: string }>(`${accountId}/campaigns`, {
      name: name.trim(),
      objective,
      status,
      special_ad_categories: [],
      is_adset_budget_sharing_enabled: false,
    });

    let step = "ad set";
    try {
      const adset = await this.graphPost<{ id: string }>(`${accountId}/adsets`, {
        name: `${name.trim()} — Ad Set`,
        campaign_id: campaign.id,
        daily_budget: Math.round(budget * 100),
        billing_event: "IMPRESSIONS",
        bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        optimization_goal:
          objective === "OUTCOME_ENGAGEMENT"
            ? "POST_ENGAGEMENT"
            : objective === "OUTCOME_LEADS"
              ? "LEAD_GENERATION"
              : objective === "OUTCOME_SALES"
                ? "OFFSITE_CONVERSIONS"
                : "LINK_CLICKS",
        targeting: {
          geo_locations: regions.length
            ? {
                custom_locations: regions.map((r) => ({
                  latitude: Number(r.latitude),
                  longitude: Number(r.longitude),
                  radius: Math.min(500, Math.max(1, Number(r.radius_km) || 50)),
                  distance_unit: "kilometer",
                })),
              }
            : { countries: Array.isArray(countries) ? countries : [countries] },
          age_min: Math.max(13, Number(age_min) || 18),
          age_max: Math.min(65, Number(age_max) || 65),
          ...(gender === "male" ? { genders: [1] } : gender === "female" ? { genders: [2] } : {}),
          ...(interest_ids.length ? { interests: interest_ids.map((id) => ({ id: String(id) })) } : {}),
          publisher_platforms: ["facebook", "instagram"],
        },
        status,
      });

      let creative: { id: string };
      if (post_id) {
        // تعزيز بوست موجود على الصفحة — بيستخدم محتوى البوست نفسه
        step = "creative (boost post)";
        creative = await this.graphPost<{ id: string }>(`${accountId}/adcreatives`, {
          name: `${name.trim()} — Creative`,
          object_story_id: `${pageId}_${post_id}`,
        });
      } else if (video_id) {
        step = "creative (video)";
        const videoData: Record<string, unknown> = { video_id };
        if (image_url) videoData.image_url = image_url;
        if (message) videoData.message = message;
        if (headline) videoData.title = headline;
        if (link) videoData.link = link;
        if (description) videoData.link_description = description;
        creative = await this.graphPost<{ id: string }>(`${accountId}/adcreatives`, {
          name: `${name.trim()} — Creative`,
          object_story_spec: { page_id: pageId, video_data: videoData },
        });
      } else {
        step = "ad image upload";
        let imageHash: string | null = null;
        if (image_url) {
          const img = await this.graphPost<{ images?: Record<string, { hash?: string }> }>(
            `${accountId}/adimages`,
            { url: image_url },
          );
          imageHash = Object.values(img.images ?? {})[0]?.hash ?? null;
        }

        const linkData: Record<string, unknown> = {};
        if (link) linkData.link = link;
        if (message) linkData.message = message;
        if (headline) linkData.name = headline;
        if (description) linkData.description = description;
        if (imageHash) linkData.image_hash = imageHash;
        step = "creative (link)";
        creative = await this.graphPost<{ id: string }>(`${accountId}/adcreatives`, {
          name: `${name.trim()} — Creative`,
          object_story_spec: { page_id: pageId, link_data: linkData },
        });
      }

      step = "ad";
      const ad = await this.graphPost<{ id: string }>(`${accountId}/ads`, {
        name: `${name.trim()} — Ad`,
        adset_id: adset.id,
        creative: { creative_id: creative.id },
        status,
      });

      return {
        campaign_id: campaign.id,
        adset_id: adset.id,
        creative_id: creative.id,
        ad_id: ad.id,
        status,
      };
    } catch (error) {
      // نحافظ على الحملة متوقفة لو أي خطوة فشلت — متصرفش ميزانية ناقصة
      try {
        await this.graphPost(`${campaign.id}`, { status: "PAUSED" });
      } catch {
        /* ignore */
      }
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`[${step}] ${msg}`);
    }
  }

  /** تحديث حملة إعلانية: status / name / daily_budget (بيتطبق على كل ad sets) */
  async updateAdCampaign(campaignId: string, opts: { status?: string; name?: string; daily_budget?: number | string }) {
    this.ensureToken();
    const { status, name, daily_budget } = opts ?? {};
    try {
      if (status) {
        const next = status.toUpperCase();
        if (!["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"].includes(next)) {
          throw new Error("status must be one of ACTIVE, PAUSED, ARCHIVED, DELETED");
        }
        await this.graphPost(campaignId, { status: next });
      }
      if (name?.trim()) {
        await this.graphPost(campaignId, { name: name.trim() });
      }
      if (daily_budget !== undefined && daily_budget !== null) {
        const budget = Number(daily_budget);
        if (!budget || budget <= 0) throw new Error("daily_budget must be a positive number");
        const cents = Math.round(budget * 100);
        const adsets = await this.graphGet<{ data?: Array<{ id: string }> }>(`${campaignId}/adsets`, {
          fields: "id",
          limit: "100",
        });
        for (const adset of adsets.data ?? []) {
          await this.graphPost(adset.id, { daily_budget: cents });
        }
      }
      return { success: true };
    } catch (error) {
      if (error instanceof FacebookTokenExpiredError) throw error;
      const message = error instanceof Error ? error.message : "Failed to update ad campaign";
      throw new Error(message);
    }
  }

  /** اختبار الاتصال — بيرجع معلومات الصفحة */
  async testConnection() {
    try {
      const page = await this.getPageInfo();
      return { success: true, page };
    } catch (error) {
      if (error instanceof FacebookTokenExpiredError) {
        return { success: false, token_expired: true, error: error.message };
      }
      return {
        success: false,
        token_expired: false,
        error: error instanceof Error ? error.message : "فشل الاتصال بفيسبوك",
      };
    }
  }
}
