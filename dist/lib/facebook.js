"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FacebookService = exports.FacebookTokenExpiredError = void 0;
const env_1 = require("../config/env");
const models_1 = require("../db/models");
const GRAPH_API = "https://graph.facebook.com/v19.0";
/** كاش للـ page access tokens — كل request كان بيعمل /me/accounts من جديد */
const pageTokenCache = new Map();
const PAGE_TOKEN_TTL_MS = 60 * 60 * 1000;
class FacebookTokenExpiredError extends Error {
    code = "TOKEN_EXPIRED";
    constructor(message = "انتهت صلاحية توكن فيسبوك — أعد ربط الحساب من إعدادات التسويق") {
        super(message);
        this.name = "FacebookTokenExpiredError";
    }
}
exports.FacebookTokenExpiredError = FacebookTokenExpiredError;
function isTokenError(payload) {
    const code = payload?.error?.code;
    const subcode = payload?.error?.error_subcode;
    return code === 190 || code === 102 || subcode === 463 || subcode === 460;
}
function fbErrorMessage(payload, fallback) {
    const err = payload?.error;
    if (!err)
        return fallback;
    const parts = [err.error_user_msg || err.message || fallback];
    if (err.message && err.error_user_msg && err.message !== err.error_user_msg)
        parts.push(err.message);
    if (err.error_subcode)
        parts.push(`subcode:${err.error_subcode}`);
    if (err.fbtrace_id)
        parts.push(`trace:${err.fbtrace_id}`);
    return parts.join(" | ");
}
/**
 * خدمة فيسبوك ماركتينج — Pages + Ads + Messenger.
 * بتستخدم توكن المستخدم لو مربوط حساب، وإلا التوكن العام من .env.
 */
class FacebookService {
    accessToken;
    pageId;
    adAccountId;
    pageToken = null;
    /**
     * يبدّل التوكن القصير (من implicit flow — عمره ~ساعتين) بـ long-lived token
     * عمره 60 يوم. بيرجع null لو التبديل فشل — ساعتها نستخدم الأصلي.
     */
    static async exchangeForLongLivedToken(shortLivedToken) {
        if (!env_1.env.FACEBOOK_APP_ID || !env_1.env.FACEBOOK_APP_SECRET || !shortLivedToken)
            return null;
        try {
            const url = new URL(`${GRAPH_API}/oauth/access_token`);
            url.searchParams.set("grant_type", "fb_exchange_token");
            url.searchParams.set("client_id", env_1.env.FACEBOOK_APP_ID);
            url.searchParams.set("client_secret", env_1.env.FACEBOOK_APP_SECRET);
            url.searchParams.set("fb_exchange_token", shortLivedToken);
            const res = await fetch(url.toString());
            const data = (await res.json().catch(() => ({})));
            return res.ok && data.access_token ? data.access_token : null;
        }
        catch {
            return null;
        }
    }
    constructor(accessToken, pageId, adAccountId) {
        this.accessToken = accessToken;
        this.pageId = pageId;
        this.adAccountId = adAccountId;
    }
    /**
     * بيلاقي تكامل فيسبوك: بتاع المستخدم الأول، ولو مفيش أي تكامل نشط في النظام
     * (يعني الربط مشترك على مستوى المتجر — يشتغل من أي جهاز/يوزر بعد أول ربط).
     */
    static async findIntegration(userId) {
        return ((await models_1.FacebookIntegration.findOne({ where: { userId, isActive: true } })) ??
            (await models_1.FacebookIntegration.findOne({
                where: { isActive: true },
                order: [["connectedAt", "ASC"]],
            })));
    }
    /** خدمة لمستخدم معيّن — بتقرأ الربط المحفوظ في قاعدة البيانات */
    static async forUser(userId) {
        const integration = await FacebookService.findIntegration(userId);
        if (integration) {
            return new FacebookService(integration.accessToken, integration.pageId ?? env_1.env.FACEBOOK_PAGE_ID ?? null, integration.adAccountId ?? env_1.env.FACEBOOK_AD_ACCOUNT_ID ?? null);
        }
        return FacebookService.fromEnv();
    }
    /** الخدمة العامة من متغيرات البيئة */
    static fromEnv() {
        return new FacebookService(env_1.env.FACEBOOK_ACCESS_TOKEN, env_1.env.FACEBOOK_PAGE_ID || null, env_1.env.FACEBOOK_AD_ACCOUNT_ID || null);
    }
    /** هل فيه تكوين كافي للتعامل مع API */
    get configured() {
        return Boolean(this.accessToken);
    }
    get hasPage() {
        return Boolean(this.pageId);
    }
    ensureToken() {
        if (!this.accessToken) {
            throw new Error("FACEBOOK_ACCESS_TOKEN غير مضبوط — اربط حساب فيسبوك من لوحة التسويق أو ضيف التوكن في .env");
        }
    }
    async graphGet(path, params = {}, token) {
        this.ensureToken();
        const url = new URL(`${GRAPH_API}/${path}`);
        for (const [key, value] of Object.entries(params)) {
            url.searchParams.set(key, value);
        }
        url.searchParams.set("access_token", token ?? this.accessToken);
        const response = await fetch(url.toString());
        const data = (await response.json().catch(() => ({})));
        if (!response.ok || data?.error) {
            if (isTokenError(data))
                throw new FacebookTokenExpiredError();
            throw new Error(fbErrorMessage(data, `Facebook API error (${response.status})`));
        }
        return data;
    }
    async graphPost(path, body, token) {
        this.ensureToken();
        const form = new URLSearchParams();
        for (const [key, value] of Object.entries(body)) {
            if (value === undefined || value === null)
                continue;
            form.set(key, typeof value === "string" ? value : JSON.stringify(value));
        }
        form.set("access_token", token ?? this.accessToken);
        const response = await fetch(`${GRAPH_API}/${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
        });
        const data = (await response.json().catch(() => ({})));
        if (!response.ok || data?.error) {
            if (isTokenError(data))
                throw new FacebookTokenExpiredError();
            throw new Error(fbErrorMessage(data, `Facebook API error (${response.status})`));
        }
        return data;
    }
    /**
     * Page access token من /me/accounts — إندبوينتس الصفحة محتاجة page token
     * مش user token. متخزن على مستوى الـ instance.
     */
    async getPageAccessToken() {
        if (this.pageToken)
            return this.pageToken;
        const cached = pageTokenCache.get(this.accessToken);
        if (cached && cached.expiresAt > Date.now()) {
            this.pageToken = cached.token;
            return this.pageToken;
        }
        try {
            const data = await this.graphGet("me/accounts", { fields: "id,access_token" });
            const page = (data.data ?? []).find((p) => p.id === this.pageId);
            this.pageToken = page?.access_token ?? this.accessToken;
            pageTokenCache.set(this.accessToken, {
                token: this.pageToken,
                expiresAt: Date.now() + PAGE_TOKEN_TTL_MS,
            });
        }
        catch {
            this.pageToken = this.accessToken;
        }
        return this.pageToken;
    }
    requirePageId() {
        if (!this.pageId)
            throw new Error("معرّف الصفحة (page_id) غير مضبوط");
        return this.pageId;
    }
    normalizeAdAccount() {
        if (!this.adAccountId)
            return null;
        return this.adAccountId.startsWith("act_") ? this.adAccountId : `act_${this.adAccountId}`;
    }
    async getPageInfo() {
        const pageId = this.requirePageId();
        const token = await this.getPageAccessToken();
        const data = await this.graphGet(pageId, { fields: "id,name,category,fan_count,picture" }, token);
        return {
            id: data.id,
            name: data.name ?? "",
            category: data.category ?? "",
            fan_count: data.fan_count ?? 0,
            picture: data.picture?.data?.url ?? null,
        };
    }
    async getPageInsights(since, until) {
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
        const toUnix = (d) => (d ? Math.floor(new Date(d).getTime() / 1000) : undefined);
        const fallbackUntil = new Date();
        const fallbackSince = new Date(fallbackUntil);
        fallbackSince.setDate(fallbackSince.getDate() - 30);
        const data = await this.graphGet(`${pageId}/insights`, {
            metric: metrics,
            period: "day",
            since: String(toUnix(since) ?? Math.floor(fallbackSince.getTime() / 1000)),
            until: String(toUnix(until) ?? Math.floor(fallbackUntil.getTime() / 1000)),
        }, token);
        const formatted = {};
        for (const metric of data.data ?? []) {
            formatted[metric.name] = { values: metric.values ?? [], title: metric.title };
        }
        return formatted;
    }
    async getPagePosts(limit = 10) {
        const pageId = this.requirePageId();
        const token = await this.getPageAccessToken();
        const data = await this.graphGet(`${pageId}/posts`, {
            fields: "id,message,created_time,permalink_url,likes.summary(true),comments.summary(true),shares",
            limit: String(limit),
        }, token);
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
    async createPagePost(message, imageUrl) {
        const pageId = this.requirePageId();
        const token = await this.getPageAccessToken();
        const body = { message };
        if (imageUrl)
            body.url = imageUrl;
        const data = await this.graphPost(`${pageId}/feed`, body, token);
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
    async getPostComments(postId, limit = 50) {
        const token = await this.getPageAccessToken();
        const data = await this.graphGet(`${postId}/comments`, { fields: "id,from,message,created_time,like_count", limit: String(limit), order: "reverse_chronological" }, token);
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
        const forms = await this.graphGet(`${pageId}/leadgen_forms`, { fields: "id,name,created_time", limit: String(limit) }, token);
        const allLeads = [];
        for (const form of forms.data ?? []) {
            try {
                const leads = await this.graphGet(`${form.id}/leads`, { fields: "created_time,field_data,campaign_id,ad_id", limit: "200" }, token);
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
            }
            catch (error) {
                console.error(`Failed to fetch leads for form ${form.id}:`, error);
            }
        }
        return allLeads;
    }
    async getPageMessages(limit = 50) {
        const pageId = this.requirePageId();
        const token = await this.getPageAccessToken();
        const result = await this.graphGet(`${pageId}/conversations`, { fields: "id,participants,last_message,unread_count,updated_time", limit: String(limit) }, token);
        const conversations = result.data ?? [];
        // إثراء أسماء المشاركين — Graph بيرجع ID بس في الغالب
        return Promise.all(conversations.map(async (conversation) => {
            const participants = await Promise.all((conversation.participants?.data ?? []).map(async (participant) => {
                try {
                    const userInfo = await this.graphGet(participant.id, {
                        fields: "name",
                    });
                    return { id: participant.id, name: userInfo.name ?? participant.name ?? participant.id };
                }
                catch {
                    return { id: participant.id, name: participant.name ?? participant.id };
                }
            }));
            return { ...conversation, participants };
        }));
    }
    async getConversationMessages(conversationId, limit = 50) {
        const token = await this.getPageAccessToken();
        const data = await this.graphGet(`${conversationId}/messages`, { fields: "id,message,from,created_time", limit: String(limit) }, token);
        return data.data ?? [];
    }
    async sendPageMessage(recipientId, text) {
        const pageId = this.requirePageId();
        const token = await this.getPageAccessToken();
        return this.graphPost(`${pageId}/messages`, {
            recipient: JSON.stringify({ id: recipientId }),
            message: JSON.stringify({ text }),
            messaging_type: "RESPONSE",
        }, token);
    }
    async getAdCampaigns(since, until) {
        const accountId = this.normalizeAdAccount();
        if (!accountId)
            return [];
        const params = {
            fields: "id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time," +
                "insights{impressions,reach,clicks,spend,conversions,cost_per_conversion,cost_per_action_type}",
            limit: "100",
        };
        const toPreset = (value) => {
            if (!value)
                return null;
            if (/^\d+d$/.test(value))
                return `last_${value}`;
            return value;
        };
        params.date_preset = toPreset(since) ?? toPreset(until) ?? "last_30d";
        try {
            const data = await this.graphGet(`${accountId}/campaigns`, params);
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
        }
        catch (error) {
            console.error("Failed to fetch ad campaigns:", error);
            return [];
        }
    }
    async getAdAccountDetails() {
        const accountId = this.normalizeAdAccount();
        if (!accountId)
            return null;
        const statusMap = {
            1: "ACTIVE",
            2: "DISABLED",
            3: "UNSETTLED",
            7: "PENDING_RISK_REVIEW",
            9: "IN_GRACE_PERIOD",
            100: "PENDING_CLOSURE",
            101: "CLOSED",
        };
        const data = await this.graphGet(accountId, {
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
    async searchAdInterests(query, limit = 20) {
        this.ensureToken();
        const q = query.trim();
        if (q.length < 2)
            return { data: [] };
        const data = await this.graphGet("search", { type: "adinterest", q, limit: String(Math.min(50, Math.max(1, limit))) });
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
            this.graphGet(`${this.pageId}/photos`, { fields: "id,name,created_time,images", limit: lim }, pageToken),
            this.graphGet(`${this.pageId}/videos`, { fields: "id,title,created_time,picture,thumbnails", limit: lim }, pageToken),
            this.graphGet(`${this.pageId}/posts`, { fields: "id,message,created_time,permalink_url,full_picture", limit: lim }, pageToken),
        ]);
        const media = [];
        if (photos.status === "fulfilled") {
            for (const p of photos.value.data ?? []) {
                const images = p.images;
                const best = images?.data?.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
                media.push({
                    id: String(p.id),
                    kind: "photo",
                    message: p.name ?? null,
                    created_time: p.created_time ?? null,
                    image_url: best?.source ?? null,
                    post_id: null,
                });
            }
        }
        if (videos.status === "fulfilled") {
            for (const v of videos.value.data ?? []) {
                const thumbs = v.thumbnails;
                media.push({
                    id: String(v.id),
                    kind: "video",
                    message: v.title ?? null,
                    created_time: v.created_time ?? null,
                    image_url: thumbs?.data?.[0]?.uri ?? v.picture ?? null,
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
                    message: p.message?.slice(0, 300) ?? null,
                    created_time: p.created_time ?? null,
                    image_url: p.full_picture ?? null,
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
    async createAdCampaign(opts) {
        this.ensureToken();
        const { name, objective = "OUTCOME_TRAFFIC", daily_budget, link, message, image_url, headline, description, countries = ["EG"], age_min = 18, age_max = 65, gender = "all", interest_ids = [], regions = [], video_id, post_id, status = "PAUSED", } = opts ?? {};
        if (!name?.trim())
            throw new Error("اسم الحملة مطلوب");
        const accountId = this.normalizeAdAccount();
        if (!accountId)
            throw new Error("حساب الإعلانات (ad account) غير مضبوط");
        const pageId = this.requirePageId();
        const budget = Number(daily_budget);
        if (!budget || budget <= 0)
            throw new Error("الميزانية اليومية يجب أن تكون رقماً موجباً");
        const campaign = await this.graphPost(`${accountId}/campaigns`, {
            name: name.trim(),
            objective,
            status,
            special_ad_categories: [],
            is_adset_budget_sharing_enabled: false,
        });
        let step = "ad set";
        try {
            const adset = await this.graphPost(`${accountId}/adsets`, {
                name: `${name.trim()} — Ad Set`,
                campaign_id: campaign.id,
                daily_budget: Math.round(budget * 100),
                billing_event: "IMPRESSIONS",
                bid_strategy: "LOWEST_COST_WITHOUT_CAP",
                optimization_goal: objective === "OUTCOME_ENGAGEMENT"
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
            let creative;
            if (post_id) {
                // تعزيز بوست موجود على الصفحة — بيستخدم محتوى البوست نفسه
                step = "creative (boost post)";
                creative = await this.graphPost(`${accountId}/adcreatives`, {
                    name: `${name.trim()} — Creative`,
                    object_story_id: `${pageId}_${post_id}`,
                });
            }
            else if (video_id) {
                step = "creative (video)";
                const videoData = { video_id };
                if (image_url)
                    videoData.image_url = image_url;
                if (message)
                    videoData.message = message;
                if (headline)
                    videoData.title = headline;
                if (link)
                    videoData.link = link;
                if (description)
                    videoData.link_description = description;
                creative = await this.graphPost(`${accountId}/adcreatives`, {
                    name: `${name.trim()} — Creative`,
                    object_story_spec: { page_id: pageId, video_data: videoData },
                });
            }
            else {
                step = "ad image upload";
                let imageHash = null;
                if (image_url) {
                    const img = await this.graphPost(`${accountId}/adimages`, { url: image_url });
                    imageHash = Object.values(img.images ?? {})[0]?.hash ?? null;
                }
                const linkData = {};
                if (link)
                    linkData.link = link;
                if (message)
                    linkData.message = message;
                if (headline)
                    linkData.name = headline;
                if (description)
                    linkData.description = description;
                if (imageHash)
                    linkData.image_hash = imageHash;
                step = "creative (link)";
                creative = await this.graphPost(`${accountId}/adcreatives`, {
                    name: `${name.trim()} — Creative`,
                    object_story_spec: { page_id: pageId, link_data: linkData },
                });
            }
            step = "ad";
            const ad = await this.graphPost(`${accountId}/ads`, {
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
        }
        catch (error) {
            // نحافظ على الحملة متوقفة لو أي خطوة فشلت — متصرفش ميزانية ناقصة
            try {
                await this.graphPost(`${campaign.id}`, { status: "PAUSED" });
            }
            catch {
                /* ignore */
            }
            const msg = error instanceof Error ? error.message : String(error);
            throw new Error(`[${step}] ${msg}`);
        }
    }
    /** تحديث حملة إعلانية: status / name / daily_budget (بيتطبق على كل ad sets) */
    async updateAdCampaign(campaignId, opts) {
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
                if (!budget || budget <= 0)
                    throw new Error("daily_budget must be a positive number");
                const cents = Math.round(budget * 100);
                const adsets = await this.graphGet(`${campaignId}/adsets`, {
                    fields: "id",
                    limit: "100",
                });
                for (const adset of adsets.data ?? []) {
                    await this.graphPost(adset.id, { daily_budget: cents });
                }
            }
            return { success: true };
        }
        catch (error) {
            if (error instanceof FacebookTokenExpiredError)
                throw error;
            const message = error instanceof Error ? error.message : "Failed to update ad campaign";
            throw new Error(message);
        }
    }
    /** اختبار الاتصال — بيرجع معلومات الصفحة */
    async testConnection() {
        try {
            const page = await this.getPageInfo();
            return { success: true, page };
        }
        catch (error) {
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
exports.FacebookService = FacebookService;
//# sourceMappingURL=facebook.js.map