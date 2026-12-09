import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Op, type WhereOptions } from "sequelize";
import { sequelize } from "../../db/sequelize";
import { z } from "zod";
import {
  Customer,
  FacebookIntegration,
  Lead,
  MarketingCampaign,
  WhatsAppMessage,
} from "../../db/models";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { FacebookService, FacebookTokenExpiredError } from "../../lib/facebook";
import {
  listWhatsAppNumbers,
  saveInboundWhatsAppMessage,
  sendWhatsAppText,
  updateWhatsAppStatus,
  whatsappConfigured,
  whatsappVerifyToken,
} from "../../lib/whatsapp";
import { findOrFail, paginationMeta, paginationSchema, parseInput, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const VIEW = "offers:view" as const;
const WRITE = "offers:write" as const;

function handleFbError(reply: FastifyReply, error: unknown) {
  if (error instanceof FacebookTokenExpiredError) {
    // 403 مش 401 — مشكلة توكن فيسبوك متسجّلش خروج الأدمن
    return reply.status(403).send({
      success: false,
      token_expired: true,
      error: { code: "TOKEN_EXPIRED", message: error.message },
    });
  }
  const message = error instanceof Error ? error.message : "Facebook API error";
  return reply.status(502).send({
    success: false,
    error: { code: "FACEBOOK_API", message },
  });
}

async function serviceFor(request: FastifyRequest): Promise<FacebookService> {
  const user = request.authUser;
  if (!user) return FacebookService.fromEnv();
  return FacebookService.forUser(user.id);
}

/**
 * كاش مؤقت لردود Graph API — صفحة التسويق بتعمل ~٦ نداءات مع كل تحميل،
 * وده بياكل rate limit بتاع تطبيق ميتا (خصوصاً في Dev Mode).
 */
const fbGetCache = new Map<string, { value: unknown; expiresAt: number }>();
const FB_CACHE_TTL = {
  pageInfo: 10 * 60 * 1000,
  insights: 10 * 60 * 1000,
  posts: 5 * 60 * 1000,
  campaigns: 5 * 60 * 1000,
  adAccount: 5 * 60 * 1000,
  leads: 5 * 60 * 1000,
};

function fbCacheKey(request: FastifyRequest, name: string, extra = ""): string {
  return `${request.authUser?.id ?? 0}:${name}:${extra}`;
}

async function cachedFbGet<T>(
  request: FastifyRequest,
  name: string,
  ttlMs: number,
  extra: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = fbCacheKey(request, name, extra);
  const hit = fbGetCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;
  const value = await fn();
  fbGetCache.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

const connectSchema = z.object({
  accessToken: z.string().trim().min(20, "التوكن غير صالح"),
  facebookUserId: z.string().trim().max(80).optional(),
  pageId: z.string().trim().max(80).optional(),
  pageName: z.string().trim().max(200).optional(),
  adAccountId: z.string().trim().max(80).optional(),
  scopes: z.array(z.string()).optional(),
});

const postSchema = z.object({
  message: z.string().trim().min(1, "نص المنشور مطلوب").max(5000),
  imageUrl: z.string().trim().url("رابط صورة غير صحيح").optional().nullable(),
});

const sendMessageSchema = z.object({
  recipientId: z.string().trim().min(1, "معرّف المستلم مطلوب"),
  text: z.string().trim().min(1, "نص الرسالة مطلوب").max(2000),
});

const waSendSchema = z.object({
  to: z.string().trim().min(5, "رقم الهاتف مطلوب").max(30),
  message: z.string().trim().min(1, "نص الرسالة مطلوب").max(4000),
  phoneNumberId: z.string().trim().max(80).optional(),
});

const leadSchema = z.object({
  fullName: z.string().trim().min(2, "الاسم مطلوب").max(160),
  phone: z.string().trim().max(50).optional().nullable(),
  email: z.string().trim().email("بريد غير صحيح").optional().nullable().or(z.literal("")),
  source: z.string().trim().max(80).optional().nullable(),
  status: z.enum(["new", "contacted", "qualified", "converted", "lost"]).optional(),
  interest: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(5000).optional().nullable(),
  obtainedAt: z.string().trim().max(20).optional().nullable(),
  nextFollowUpAt: z.string().trim().max(20).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  campaign: z.string().trim().max(200).optional().nullable(),
  communicationMethod: z.string().trim().max(80).optional().nullable(),
  assignedTo: z.number().int().positive().optional().nullable(),
});

const campaignSchema = z.object({
  name: z.string().trim().min(2, "اسم الحملة مطلوب").max(160),
  channel: z.enum(["facebook", "instagram", "whatsapp", "sms", "email", "google", "other"]).optional(),
  objective: z.string().trim().max(300).optional().nullable(),
  budget: z.number().min(0).optional(),
  status: z.enum(["draft", "active", "paused", "completed"]).optional(),
  startsAt: z.string().trim().max(20).optional().nullable(),
  endsAt: z.string().trim().max(20).optional().nullable(),
  notes: z.string().trim().max(5000).optional().nullable(),
});

const fbCampaignCreateSchema = z.object({
  name: z.string().trim().min(2).max(200),
  objective: z.string().trim().max(60).optional(),
  daily_budget: z.number().positive(),
  link: z.string().trim().url().optional().nullable(),
  message: z.string().trim().max(2000).optional().nullable(),
  image_url: z.string().trim().url().optional().nullable(),
  headline: z.string().trim().max(200).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  countries: z.array(z.string().trim().length(2)).optional(),
  age_min: z.number().int().min(13).max(65).optional(),
  age_max: z.number().int().min(13).max(65).optional(),
  gender: z.enum(["all", "male", "female"]).optional(),
  interest_ids: z.array(z.string().trim().min(1)).max(30).optional(),
  regions: z
    .array(
      z.object({
        name: z.string().trim().max(120).optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        radius_km: z.number().positive().max(500).optional(),
      }),
    )
    .max(30)
    .optional(),
  video_id: z.string().trim().max(60).optional().nullable(),
  post_id: z.string().trim().max(60).optional().nullable(),
  status: z.enum(["ACTIVE", "PAUSED"]).optional(),
});

const fbCampaignUpdateSchema = z.object({
  status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"]).optional(),
  name: z.string().trim().min(2).max(200).optional(),
  daily_budget: z.number().positive().optional(),
});

export default async function marketingRoutes(app: FastifyInstance) {
  /* ==================== Facebook / Meta ==================== */

  app.get("/facebook/status", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const user = request.authUser!;
    const integration = await FacebookService.findIntegration(user.id);
    const service = await serviceFor(request);
    return sendOk(reply, {
      configured: Boolean(env.FACEBOOK_APP_ID) || service.configured,
      connected: Boolean(integration) || service.configured,
      pageId: integration?.pageId ?? env.FACEBOOK_PAGE_ID ?? null,
      pageName: integration?.pageName ?? null,
      adAccountId: integration?.adAccountId ?? env.FACEBOOK_AD_ACCOUNT_ID ?? null,
      tokenExpiresAt: integration?.tokenExpiresAt ?? null,
      connectedAt: integration?.connectedAt ?? null,
      source: integration ? "user" : service.configured ? "env" : "none",
    });
  });

  app.post("/facebook/connect", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const user = request.authUser!;
    const body = parseInput(connectSchema, request.body);
    const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // 60 يوم
    const accessToken =
      (await FacebookService.exchangeForLongLivedToken(body.accessToken)) ?? body.accessToken;

    const existing = await FacebookIntegration.findOne({ where: { userId: user.id } });
    const payload = {
      facebookUserId: body.facebookUserId ?? null,
      accessToken,
      pageId: body.pageId ?? null,
      pageName: body.pageName ?? null,
      adAccountId: body.adAccountId ?? null,
      scopes: body.scopes ?? null,
      tokenExpiresAt: expiresAt,
      isActive: true,
      connectedAt: new Date(),
      lastSyncedAt: new Date(),
    };
    if (existing) {
      await existing.update(payload);
    } else {
      await FacebookIntegration.create({ userId: user.id, ...payload });
    }

    logActivity({
      request,
      action: "marketing.facebook.connect",
      entity: "facebook",
      summary: `ربط حساب فيسبوك${body.pageName ? ` — ${body.pageName}` : ""}`,
      details: { pageId: body.pageId ?? null, adAccountId: body.adAccountId ?? null },
    });
    fbGetCache.clear();
    return sendOk(reply, { connected: true });
  });

  app.delete("/facebook/disconnect", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const user = request.authUser!;
    const integration = await FacebookService.findIntegration(user.id);
    if (integration) await FacebookIntegration.destroy({ where: { id: integration.id } });
    fbGetCache.clear();
    logActivity({ request, action: "marketing.facebook.disconnect", entity: "facebook", summary: "فصل حساب فيسبوك" });
    return sendOk(reply, { disconnected: true });
  });

  app.get("/facebook/test", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const service = await serviceFor(request);
    return sendOk(reply, await service.testConnection());
  });

  app.get("/facebook/page-info", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "page-info", FB_CACHE_TTL.pageInfo, "", () =>
        service.getPageInfo(),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/insights", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { since, until } = request.query as { since?: string; until?: string };
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "insights", FB_CACHE_TTL.insights, `${since}|${until}`, () =>
        service.getPageInsights(since, until),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/posts", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "posts", FB_CACHE_TTL.posts, String(limit ?? ""), () =>
        service.getPagePosts(Number(limit) || 10),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.post("/facebook/post", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    try {
      const body = parseInput(postSchema, request.body);
      const service = await serviceFor(request);
      const post = await service.createPagePost(body.message, body.imageUrl);
      fbGetCache.clear();
      logActivity({
        request,
        action: "marketing.facebook.post",
        entity: "facebook",
        summary: `نشر على صفحة فيسبوك: ${body.message.slice(0, 80)}`,
      });
      return sendOk(reply, post);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/posts/:postId/comments", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { postId } = request.params as { postId: string };
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      return sendOk(reply, await service.getPostComments(postId, Number(limit) || 50));
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/campaigns", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { since, until } = request.query as { since?: string; until?: string };
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "ad-campaigns", FB_CACHE_TTL.campaigns, `${since}|${until}`, () =>
        service.getAdCampaigns(since, until),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/ad-account", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "ad-account", FB_CACHE_TTL.adAccount, "", () =>
        service.getAdAccountDetails(),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/interests", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { q, limit } = request.query as { q?: string; limit?: string };
      const service = await serviceFor(request);
      const data = await service.searchAdInterests(q ?? "", Number(limit) || 20);
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/media", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "page-media", FB_CACHE_TTL.posts, String(limit ?? ""), () =>
        service.getPageMedia(Number(limit) || 30),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.post("/facebook/campaigns", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    try {
      const body = parseInput(fbCampaignCreateSchema, request.body);
      const service = await serviceFor(request);
      const result = await service.createAdCampaign({
        ...body,
        link: body.link ?? undefined,
        message: body.message ?? undefined,
        image_url: body.image_url ?? undefined,
        headline: body.headline ?? undefined,
        description: body.description ?? undefined,
        video_id: body.video_id ?? undefined,
        post_id: body.post_id ?? undefined,
        regions: body.regions ?? undefined,
        interest_ids: body.interest_ids ?? undefined,
        gender: body.gender ?? undefined,
      });
      logActivity({
        request,
        action: "marketing.facebook.campaign_create",
        entity: "facebook",
        summary: `إنشاء حملة إعلانية على فيسبوك: ${body.name}`,
        details: { campaignId: (result as { campaign_id?: string }).campaign_id ?? null },
      });
      fbGetCache.clear();
      return sendOk(reply, result);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.post("/facebook/campaigns/:campaignId/update", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    try {
      const { campaignId } = request.params as { campaignId: string };
      const body = parseInput(fbCampaignUpdateSchema, request.body);
      const service = await serviceFor(request);
      const result = await service.updateAdCampaign(campaignId, body);
      fbGetCache.clear();
      return sendOk(reply, result);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/leads", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      const data = await cachedFbGet(request, "leads", FB_CACHE_TTL.leads, String(limit ?? ""), () =>
        service.getPageLeads(Number(limit) || 100),
      );
      return sendOk(reply, data);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  /** استيراد عملاء محتملين من إعلانات فيسبوك (lead ads) + محادثات ماسنجر */
  app.post("/facebook/leads/import", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    try {
      const service = await serviceFor(request);
      const fbLeads = (await service.getPageLeads(500)) as Array<{
        id: string;
        form_name?: string;
        created_time?: string;
        field_data?: Array<{ name?: string; values?: string[] }>;
        campaign_id?: string;
        ad_id?: string;
      }>;

      const existing = await Lead.findAll({
        where: { notes: { [Op.like]: "%fb:%" } },
        attributes: ["notes"],
      });
      const imported = new Set(
        existing
          .map((l) => (l.notes || "").match(/fb:([^\s|]+)/)?.[1])
          .filter((v): v is string => Boolean(v)),
      );

      const fieldValue = (lead: (typeof fbLeads)[number], ...names: string[]) => {
        for (const name of names) {
          const field = (lead.field_data ?? []).find(
            (f) => (f.name || "").toLowerCase() === name.toLowerCase(),
          );
          const value = field?.values?.[0];
          if (value) return String(value).trim();
        }
        return "";
      };

      let created = 0;
      let skipped = 0;
      for (const fb of fbLeads) {
        if (imported.has(fb.id)) {
          skipped++;
          continue;
        }
        const firstName = fieldValue(fb, "first_name");
        const lastName = fieldValue(fb, "last_name");
        const fullName =
          fieldValue(fb, "full_name", "name") ||
          [firstName, lastName].filter(Boolean).join(" ") ||
          "Facebook Lead";
        await Lead.create({
          fullName,
          phone: fieldValue(fb, "phone_number", "phone") || null,
          email: fieldValue(fb, "email") || null,
          city: fieldValue(fb, "city") || null,
          source: "Facebook",
          status: "new",
          interest: fb.form_name || null,
          campaign: fb.form_name || null,
          campaignName: fb.form_name || null,
          campaignId: fb.campaign_id || null,
          communicationMethod: "Facebook",
          obtainedAt: fb.created_time ? fb.created_time.split("T")[0] : new Date().toISOString().split("T")[0],
          notes: `Imported from Facebook lead ad — form: ${fb.form_name || "-"}, ad: ${fb.ad_id || "-"} [fb:${fb.id}]`,
          createdBy: String(request.authUser?.id ?? "facebook-import"),
        });
        created++;
      }

      // محادثات ماسنجر → عملاء محتملين
      let messengerCreated = 0;
      let messengerSkipped = 0;
      try {
        const conversations = await service.getPageMessages(100);
        const existingMarkers = await Lead.findAll({ where: { notes: { [Op.like]: "%fbm:%" } } });
        const seen = new Map<string, { notes: string | null }>();
        for (const l of existingMarkers) {
          const m = (l.notes || "").match(/fbm:([^\s|]+)/);
          if (m) seen.set(m[1], l);
        }
        for (const conv of conversations as Array<{
          id: string;
          updated_time?: string;
          participants?: Array<{ id: string; name?: string }>;
        }>) {
          const others = (conv.participants ?? []).filter((p) => p.id && p.id !== service.pageId);
          for (const participant of others) {
            const existingLead = seen.get(participant.id);
            if (existingLead) {
              messengerSkipped++;
              if (conv.id && !(existingLead.notes || "").includes(`conv:${conv.id}`)) {
                const convMarker = `conv:${conv.id}`;
                const notes = existingLead.notes || "";
                await Lead.update(
                  {
                    notes: notes.includes("conv:")
                      ? notes.replace(/conv:[^\s|]*/, convMarker)
                      : `${notes} ${convMarker}`,
                  },
                  { where: { notes: { [Op.like]: `%fbm:${participant.id}%` } } },
                );
              }
              continue;
            }
            seen.set(participant.id, { notes: "" });
            await Lead.create({
              fullName: participant.name || "Messenger Lead",
              source: "Facebook Messenger",
              status: "new",
              interest: "Messenger conversation",
              communicationMethod: "Messenger",
              obtainedAt: conv.updated_time ? conv.updated_time.split("T")[0] : new Date().toISOString().split("T")[0],
              notes: `Imported from Facebook Messenger conversation [fbm:${participant.id}|conv:${conv.id || ""}]`,
              createdBy: String(request.authUser?.id ?? "facebook-import"),
            });
            messengerCreated++;
          }
        }
      } catch (msgError) {
        request.log.warn({ err: msgError }, "Messenger lead import failed");
      }

      logActivity({
        request,
        action: "marketing.facebook.leads_import",
        entity: "facebook",
        summary: `استيراد عملاء محتملين من فيسبوك: ${created + messengerCreated} جديد`,
        details: { fromForms: created, fromMessenger: messengerCreated, skipped: skipped + messengerSkipped },
      });

      return sendOk(reply, {
        imported: created + messengerCreated,
        skipped: skipped + messengerSkipped,
        fromForms: created,
        fromMessenger: messengerCreated,
        total: fbLeads.length,
      });
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/messages", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      return sendOk(reply, await service.getPageMessages(Number(limit) || 50));
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.get("/facebook/conversations/:conversationId/messages", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    try {
      const { conversationId } = request.params as { conversationId: string };
      const { limit } = request.query as { limit?: string };
      const service = await serviceFor(request);
      return sendOk(reply, await service.getConversationMessages(conversationId, Number(limit) || 50));
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  app.post("/facebook/messages/send", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    try {
      const body = parseInput(sendMessageSchema, request.body);
      const service = await serviceFor(request);
      const result = await service.sendPageMessage(body.recipientId, body.text);
      return sendOk(reply, result);
    } catch (error) {
      return handleFbError(reply, error);
    }
  });

  /* ==================== WhatsApp Cloud API ==================== */

  // توثيق الـ webhook من Meta (GET) — عام بدون auth
  app.get("/whatsapp/webhook", async (request, reply) => {
    const query = request.query as { "hub.mode"?: string; "hub.verify_token"?: string; "hub.challenge"?: string };
    if (query["hub.mode"] === "subscribe" && query["hub.verify_token"] === whatsappVerifyToken()) {
      return reply.status(200).send(query["hub.challenge"] ?? "");
    }
    return reply.status(403).send({ success: false, error: "Forbidden" });
  });

  // استقبال رسائل واتساب (POST) — عام بدون auth
  app.post("/whatsapp/webhook", async (request, reply) => {
    try {
      const body = request.body as {
        object?: string;
        entry?: Array<{
          changes?: Array<{
            field?: string;
            value?: {
              metadata?: { phone_number_id?: string };
              messages?: Array<Record<string, unknown>>;
              statuses?: Array<Record<string, unknown>>;
            };
          }>;
        }>;
      };

      if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
        for (const entry of body.entry) {
          for (const change of entry.changes ?? []) {
            const value = change.value ?? {};
            const metadata = value.metadata ?? {};
            if (change.field === "messages" || change.field === "message_status") {
              for (const message of value.messages ?? []) {
                await saveInboundWhatsAppMessage(message, metadata);
              }
              for (const status of value.statuses ?? []) {
                await updateWhatsAppStatus(status);
              }
            }
          }
        }
      }
      // دايماً 200 عشان Meta متعيدش المحاولة
      return reply.status(200).send({ success: true });
    } catch (error) {
      request.log.error({ err: error }, "WhatsApp webhook error");
      return reply.status(200).send({ success: true });
    }
  });

  app.get("/whatsapp/status", { preHandler: [authenticate, requirePermission(VIEW)] }, async (_request, reply) => {
    return sendOk(reply, {
      configured: whatsappConfigured(),
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || null,
      verifyTokenSet: Boolean(env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
    });
  });

  app.get("/whatsapp/numbers", { preHandler: [authenticate, requirePermission(VIEW)] }, async (_request, reply) => {
    const apiNumbers = await listWhatsAppNumbers();
    if (apiNumbers.length > 0) return sendOk(reply, apiNumbers);

    // fallback: الأرقام المعروفة من الرسائل المحفوظة
    const messages = await WhatsAppMessage.findAll({
      attributes: ["phoneNumberId", "to", "from", "direction"],
      raw: true,
    });
    const seen = new Set<string>();
    const fallback: Array<Record<string, string>> = [];
    for (const m of messages) {
      const bizId = m.phoneNumberId || (m.direction === "inbound" ? m.to : m.from) || m.to || m.from;
      if (bizId && !seen.has(bizId)) {
        seen.add(bizId);
        fallback.push({
          id: bizId,
          display_phone_number: bizId,
          verified_name: bizId,
          quality_rating: "UNKNOWN",
          business_account_id: "",
          business_name: "",
        });
      }
    }
    return sendOk(reply, fallback);
  });

  app.get("/whatsapp/messages", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const query = parseInput(
      paginationSchema.extend({
        phoneNumberId: z.string().trim().max(80).optional(),
        direction: z.enum(["inbound", "outbound"]).optional(),
      }),
      request.query,
    );
    const where: Record<string, unknown> = {};
    if (query.phoneNumberId) where.phoneNumberId = query.phoneNumberId;
    if (query.direction) where.direction = query.direction;
    const { rows, count } = await WhatsAppMessage.findAndCountAll({
      where,
      order: [["timestamp", "DESC"]],
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
  });

  app.post("/whatsapp/send", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const body = parseInput(waSendSchema, request.body);
    try {
      const result = await sendWhatsAppText(body);
      logActivity({
        request,
        action: "marketing.whatsapp.send",
        entity: "whatsapp",
        summary: `إرسال رسالة واتساب إلى ${body.to}`,
        details: { to: body.to, phoneNumberId: body.phoneNumberId ?? env.WHATSAPP_PHONE_NUMBER_ID ?? null },
      });
      return sendOk(reply, result);
    } catch (error) {
      throw AppError.badRequest(error instanceof Error ? error.message : "فشل إرسال رسالة الواتساب");
    }
  });

  /* ==================== Leads ==================== */

  app.get("/leads", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const query = parseInput(
      paginationSchema.extend({
        status: z.enum(["new", "contacted", "qualified", "converted", "lost"]).optional(),
        source: z.string().trim().max(80).optional(),
        q: z.string().trim().max(120).optional(),
      }),
      request.query,
    );
    const where: WhereOptions<Lead> = {};
    if (query.status) where.status = query.status;
    if (query.source) where.source = query.source;
    if (query.q) {
      (where as Record<symbol, unknown>)[Op.or] = [
        { fullName: { [Op.like]: `%${query.q}%` } },
        { phone: { [Op.like]: `%${query.q}%` } },
        { email: { [Op.like]: `%${query.q}%` } },
      ];
    }
    const { rows, count } = await Lead.findAndCountAll({
      where,
      order: [["createdAt", "DESC"]],
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
  });

  app.get("/leads/summary", { preHandler: [authenticate, requirePermission(VIEW)] }, async (_request, reply) => {
    const countExpr = sequelize.fn("COUNT", sequelize.col("id"));
    const byStatus = (await Lead.findAll({
      attributes: ["status", [countExpr, "count"]],
      group: ["status"],
      raw: true,
    })) as unknown as Array<{ status: string; count: string | number }>;
    const bySource = (await Lead.findAll({
      attributes: ["source", [countExpr, "count"]],
      group: ["source"],
      raw: true,
    })) as unknown as Array<{ source: string | null; count: string | number }>;
    const total = await Lead.count();
    return sendOk(reply, { total, byStatus, bySource });
  });

  app.post("/leads", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const body = parseInput(leadSchema, request.body);
    const lead = await Lead.create({
      ...body,
      email: body.email || null,
      obtainedAt: body.obtainedAt || new Date().toISOString().split("T")[0],
      createdBy: String(request.authUser?.id ?? ""),
    });
    logActivity({ request, action: "marketing.lead.create", entity: "lead", summary: `إضافة عميل محتمل: ${body.fullName}` });
    return sendOk(reply, lead, undefined);
  });

  app.patch("/leads/:id", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = parseInput(leadSchema.partial(), request.body);
    const lead = await findOrFail(Lead.findByPk(id), "العميل المحتمل غير موجود");
    await lead.update(body);
    if (body.status) {
      await lead.update({ lastContactAt: new Date() });
    }
    return sendOk(reply, lead);
  });

  app.delete("/leads/:id", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const lead = await findOrFail(Lead.findByPk(id), "العميل المحتمل غير موجود");
    await lead.destroy();
    return sendOk(reply, { deleted: true });
  });

  /** تحويل عميل محتمل إلى عميل فعلي في المتجر */
  app.post("/leads/:id/convert", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const lead = await findOrFail(Lead.findByPk(id), "العميل المحتمل غير موجود");
    if (lead.conversionStatus === "converted" && lead.customerId) {
      throw AppError.conflict("تم تحويل هذا العميل المحتمل مسبقاً");
    }

    const email = lead.email || `${lead.phone || `lead-${lead.id}`}@lead.local`;
    const phone = lead.phone || "0000000000";
    let customer = await Customer.findOne({ where: { email } });
    if (!customer) {
      customer = await Customer.create({
        name: lead.fullName,
        email,
        phone,
        city: lead.city || "القاهرة",
        notes: lead.notes ?? null,
      });
    }

    await lead.update({
      customerId: customer.id,
      status: "converted",
      conversionStatus: "converted",
    });
    logActivity({
      request,
      action: "marketing.lead.convert",
      entity: "lead",
      summary: `تحويل عميل محتمل إلى عميل: ${lead.fullName}`,
      details: { customerId: customer.id },
    });
    return sendOk(reply, { customer, lead });
  });

  /* ==================== الحملات التسويقية ==================== */

  app.get("/campaigns", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const query = parseInput(
      paginationSchema.extend({
        status: z.enum(["draft", "active", "paused", "completed"]).optional(),
        channel: z.enum(["facebook", "instagram", "whatsapp", "sms", "email", "google", "other"]).optional(),
      }),
      request.query,
    );
    const where: Record<string, unknown> = {};
    if (query.status) where.status = query.status;
    if (query.channel) where.channel = query.channel;
    const { rows, count } = await MarketingCampaign.findAndCountAll({
      where,
      order: [["createdAt", "DESC"]],
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
  });

  app.post("/campaigns", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const body = parseInput(campaignSchema, request.body);
    const campaign = await MarketingCampaign.create({
      ...body,
      createdBy: String(request.authUser?.id ?? ""),
    });
    logActivity({ request, action: "marketing.campaign.create", entity: "campaign", summary: `إنشاء حملة: ${body.name}` });
    return sendOk(reply, campaign);
  });

  app.patch("/campaigns/:id", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = parseInput(campaignSchema.partial(), request.body);
    const campaign = await findOrFail(MarketingCampaign.findByPk(id), "الحملة غير موجودة");
    await campaign.update(body);
    return sendOk(reply, campaign);
  });

  app.delete("/campaigns/:id", { preHandler: [authenticate, requirePermission(WRITE)] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const campaign = await findOrFail(MarketingCampaign.findByPk(id), "الحملة غير موجودة");
    await campaign.destroy();
    return sendOk(reply, { deleted: true });
  });

  /* ==================== نظرة عامة ==================== */

  app.get("/overview", { preHandler: [authenticate, requirePermission(VIEW)] }, async (request, reply) => {
    const [leadsTotal, leadsByStatus, campaignsTotal, activeCampaigns, waMessages, fbIntegration] =
      await Promise.all([
        Lead.count(),
        Lead.findAll({
          attributes: ["status", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
          group: ["status"],
          raw: true,
        }) as unknown as Promise<Array<{ status: string; count: string | number }>>,
        MarketingCampaign.count(),
        MarketingCampaign.count({ where: { status: "active" } }),
        WhatsAppMessage.count(),
        FacebookService.findIntegration(request.authUser!.id),
      ]);

    const statusCounts: Record<string, number> = {};
    for (const row of leadsByStatus) {
      statusCounts[row.status] = Number(row.count);
    }

    return sendOk(reply, {
      leads: { total: leadsTotal, byStatus: statusCounts },
      campaigns: { total: campaignsTotal, active: activeCampaigns },
      whatsappMessages: waMessages,
      facebook: {
        connected: Boolean(fbIntegration) || Boolean(env.FACEBOOK_ACCESS_TOKEN),
        pageName: fbIntegration?.pageName ?? null,
        adAccountId: fbIntegration?.adAccountId ?? env.FACEBOOK_AD_ACCOUNT_ID ?? null,
      },
    });
  });
}
