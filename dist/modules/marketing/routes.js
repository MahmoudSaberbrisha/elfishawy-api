"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = marketingRoutes;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../../db/sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const env_1 = require("../../config/env");
const errors_1 = require("../../lib/errors");
const facebook_1 = require("../../lib/facebook");
const whatsapp_1 = require("../../lib/whatsapp");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const VIEW = "offers:view";
const WRITE = "offers:write";
function handleFbError(reply, error) {
    if (error instanceof facebook_1.FacebookTokenExpiredError) {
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
async function serviceFor(request) {
    const user = request.authUser;
    if (!user)
        return facebook_1.FacebookService.fromEnv();
    return facebook_1.FacebookService.forUser(user.id);
}
/**
 * كاش مؤقت لردود Graph API — صفحة التسويق بتعمل ~٦ نداءات مع كل تحميل،
 * وده بياكل rate limit بتاع تطبيق ميتا (خصوصاً في Dev Mode).
 */
const fbGetCache = new Map();
const FB_CACHE_TTL = {
    pageInfo: 10 * 60 * 1000,
    insights: 10 * 60 * 1000,
    posts: 5 * 60 * 1000,
    campaigns: 5 * 60 * 1000,
    adAccount: 5 * 60 * 1000,
    leads: 5 * 60 * 1000,
};
function fbCacheKey(request, name, extra = "") {
    return `${request.authUser?.id ?? 0}:${name}:${extra}`;
}
async function cachedFbGet(request, name, ttlMs, extra, fn) {
    const key = fbCacheKey(request, name, extra);
    const hit = fbGetCache.get(key);
    if (hit && hit.expiresAt > Date.now())
        return hit.value;
    const value = await fn();
    fbGetCache.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
}
const connectSchema = zod_1.z.object({
    accessToken: zod_1.z.string().trim().min(20, "التوكن غير صالح"),
    facebookUserId: zod_1.z.string().trim().max(80).optional(),
    pageId: zod_1.z.string().trim().max(80).optional(),
    pageName: zod_1.z.string().trim().max(200).optional(),
    adAccountId: zod_1.z.string().trim().max(80).optional(),
    scopes: zod_1.z.array(zod_1.z.string()).optional(),
});
const postSchema = zod_1.z.object({
    message: zod_1.z.string().trim().min(1, "نص المنشور مطلوب").max(5000),
    imageUrl: zod_1.z.string().trim().url("رابط صورة غير صحيح").optional().nullable(),
});
const sendMessageSchema = zod_1.z.object({
    recipientId: zod_1.z.string().trim().min(1, "معرّف المستلم مطلوب"),
    text: zod_1.z.string().trim().min(1, "نص الرسالة مطلوب").max(2000),
});
const waSendSchema = zod_1.z.object({
    to: zod_1.z.string().trim().min(5, "رقم الهاتف مطلوب").max(30),
    message: zod_1.z.string().trim().min(1, "نص الرسالة مطلوب").max(4000),
    phoneNumberId: zod_1.z.string().trim().max(80).optional(),
});
const leadSchema = zod_1.z.object({
    fullName: zod_1.z.string().trim().min(2, "الاسم مطلوب").max(160),
    phone: zod_1.z.string().trim().max(50).optional().nullable(),
    email: zod_1.z.string().trim().email("بريد غير صحيح").optional().nullable().or(zod_1.z.literal("")),
    source: zod_1.z.string().trim().max(80).optional().nullable(),
    status: zod_1.z.enum(["new", "contacted", "qualified", "converted", "lost"]).optional(),
    interest: zod_1.z.string().trim().max(200).optional().nullable(),
    notes: zod_1.z.string().trim().max(5000).optional().nullable(),
    obtainedAt: zod_1.z.string().trim().max(20).optional().nullable(),
    nextFollowUpAt: zod_1.z.string().trim().max(20).optional().nullable(),
    city: zod_1.z.string().trim().max(80).optional().nullable(),
    campaign: zod_1.z.string().trim().max(200).optional().nullable(),
    communicationMethod: zod_1.z.string().trim().max(80).optional().nullable(),
    assignedTo: zod_1.z.number().int().positive().optional().nullable(),
});
const campaignSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "اسم الحملة مطلوب").max(160),
    channel: zod_1.z.enum(["facebook", "instagram", "whatsapp", "sms", "email", "google", "other"]).optional(),
    objective: zod_1.z.string().trim().max(300).optional().nullable(),
    budget: zod_1.z.number().min(0).optional(),
    status: zod_1.z.enum(["draft", "active", "paused", "completed"]).optional(),
    startsAt: zod_1.z.string().trim().max(20).optional().nullable(),
    endsAt: zod_1.z.string().trim().max(20).optional().nullable(),
    notes: zod_1.z.string().trim().max(5000).optional().nullable(),
});
const fbCampaignCreateSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2).max(200),
    objective: zod_1.z.string().trim().max(60).optional(),
    daily_budget: zod_1.z.number().positive(),
    link: zod_1.z.string().trim().url().optional().nullable(),
    message: zod_1.z.string().trim().max(2000).optional().nullable(),
    image_url: zod_1.z.string().trim().url().optional().nullable(),
    headline: zod_1.z.string().trim().max(200).optional().nullable(),
    description: zod_1.z.string().trim().max(500).optional().nullable(),
    countries: zod_1.z.array(zod_1.z.string().trim().length(2)).optional(),
    age_min: zod_1.z.number().int().min(13).max(65).optional(),
    age_max: zod_1.z.number().int().min(13).max(65).optional(),
    gender: zod_1.z.enum(["all", "male", "female"]).optional(),
    interest_ids: zod_1.z.array(zod_1.z.string().trim().min(1)).max(30).optional(),
    regions: zod_1.z
        .array(zod_1.z.object({
        name: zod_1.z.string().trim().max(120).optional(),
        latitude: zod_1.z.number().min(-90).max(90),
        longitude: zod_1.z.number().min(-180).max(180),
        radius_km: zod_1.z.number().positive().max(500).optional(),
    }))
        .max(30)
        .optional(),
    video_id: zod_1.z.string().trim().max(60).optional().nullable(),
    post_id: zod_1.z.string().trim().max(60).optional().nullable(),
    status: zod_1.z.enum(["ACTIVE", "PAUSED"]).optional(),
});
const fbCampaignUpdateSchema = zod_1.z.object({
    status: zod_1.z.enum(["ACTIVE", "PAUSED", "ARCHIVED", "DELETED"]).optional(),
    name: zod_1.z.string().trim().min(2).max(200).optional(),
    daily_budget: zod_1.z.number().positive().optional(),
});
async function marketingRoutes(app) {
    /* ==================== Facebook / Meta ==================== */
    app.get("/facebook/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const user = request.authUser;
        const integration = await facebook_1.FacebookService.findIntegration(user.id);
        const service = await serviceFor(request);
        return (0, http_1.sendOk)(reply, {
            configured: Boolean(env_1.env.FACEBOOK_APP_ID) || service.configured,
            connected: Boolean(integration) || service.configured,
            pageId: integration?.pageId ?? env_1.env.FACEBOOK_PAGE_ID ?? null,
            pageName: integration?.pageName ?? null,
            adAccountId: integration?.adAccountId ?? env_1.env.FACEBOOK_AD_ACCOUNT_ID ?? null,
            tokenExpiresAt: integration?.tokenExpiresAt ?? null,
            connectedAt: integration?.connectedAt ?? null,
            source: integration ? "user" : service.configured ? "env" : "none",
        });
    });
    app.post("/facebook/connect", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const user = request.authUser;
        const body = (0, http_1.parseInput)(connectSchema, request.body);
        const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // 60 يوم
        const accessToken = (await facebook_1.FacebookService.exchangeForLongLivedToken(body.accessToken)) ?? body.accessToken;
        const existing = await models_1.FacebookIntegration.findOne({ where: { userId: user.id } });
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
        }
        else {
            await models_1.FacebookIntegration.create({ userId: user.id, ...payload });
        }
        (0, activity_1.logActivity)({
            request,
            action: "marketing.facebook.connect",
            entity: "facebook",
            summary: `ربط حساب فيسبوك${body.pageName ? ` — ${body.pageName}` : ""}`,
            details: { pageId: body.pageId ?? null, adAccountId: body.adAccountId ?? null },
        });
        fbGetCache.clear();
        return (0, http_1.sendOk)(reply, { connected: true });
    });
    app.delete("/facebook/disconnect", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const user = request.authUser;
        const integration = await facebook_1.FacebookService.findIntegration(user.id);
        if (integration)
            await models_1.FacebookIntegration.destroy({ where: { id: integration.id } });
        fbGetCache.clear();
        (0, activity_1.logActivity)({ request, action: "marketing.facebook.disconnect", entity: "facebook", summary: "فصل حساب فيسبوك" });
        return (0, http_1.sendOk)(reply, { disconnected: true });
    });
    app.get("/facebook/test", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const service = await serviceFor(request);
        return (0, http_1.sendOk)(reply, await service.testConnection());
    });
    app.get("/facebook/page-info", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "page-info", FB_CACHE_TTL.pageInfo, "", () => service.getPageInfo());
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/insights", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { since, until } = request.query;
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "insights", FB_CACHE_TTL.insights, `${since}|${until}`, () => service.getPageInsights(since, until));
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/posts", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { limit } = request.query;
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "posts", FB_CACHE_TTL.posts, String(limit ?? ""), () => service.getPagePosts(Number(limit) || 10));
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.post("/facebook/post", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        try {
            const body = (0, http_1.parseInput)(postSchema, request.body);
            const service = await serviceFor(request);
            const post = await service.createPagePost(body.message, body.imageUrl);
            fbGetCache.clear();
            (0, activity_1.logActivity)({
                request,
                action: "marketing.facebook.post",
                entity: "facebook",
                summary: `نشر على صفحة فيسبوك: ${body.message.slice(0, 80)}`,
            });
            return (0, http_1.sendOk)(reply, post);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/posts/:postId/comments", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { postId } = request.params;
            const { limit } = request.query;
            const service = await serviceFor(request);
            return (0, http_1.sendOk)(reply, await service.getPostComments(postId, Number(limit) || 50));
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/campaigns", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { since, until } = request.query;
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "ad-campaigns", FB_CACHE_TTL.campaigns, `${since}|${until}`, () => service.getAdCampaigns(since, until));
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/ad-account", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "ad-account", FB_CACHE_TTL.adAccount, "", () => service.getAdAccountDetails());
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/interests", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { q, limit } = request.query;
            const service = await serviceFor(request);
            const data = await service.searchAdInterests(q ?? "", Number(limit) || 20);
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/media", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { limit } = request.query;
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "page-media", FB_CACHE_TTL.posts, String(limit ?? ""), () => service.getPageMedia(Number(limit) || 30));
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.post("/facebook/campaigns", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        try {
            const body = (0, http_1.parseInput)(fbCampaignCreateSchema, request.body);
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
            (0, activity_1.logActivity)({
                request,
                action: "marketing.facebook.campaign_create",
                entity: "facebook",
                summary: `إنشاء حملة إعلانية على فيسبوك: ${body.name}`,
                details: { campaignId: result.campaign_id ?? null },
            });
            fbGetCache.clear();
            return (0, http_1.sendOk)(reply, result);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.post("/facebook/campaigns/:campaignId/update", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        try {
            const { campaignId } = request.params;
            const body = (0, http_1.parseInput)(fbCampaignUpdateSchema, request.body);
            const service = await serviceFor(request);
            const result = await service.updateAdCampaign(campaignId, body);
            fbGetCache.clear();
            return (0, http_1.sendOk)(reply, result);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/leads", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { limit } = request.query;
            const service = await serviceFor(request);
            const data = await cachedFbGet(request, "leads", FB_CACHE_TTL.leads, String(limit ?? ""), () => service.getPageLeads(Number(limit) || 100));
            return (0, http_1.sendOk)(reply, data);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    /** استيراد عملاء محتملين من إعلانات فيسبوك (lead ads) + محادثات ماسنجر */
    app.post("/facebook/leads/import", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        try {
            const service = await serviceFor(request);
            const fbLeads = (await service.getPageLeads(500));
            const existing = await models_1.Lead.findAll({
                where: { notes: { [sequelize_1.Op.like]: "%fb:%" } },
                attributes: ["notes"],
            });
            const imported = new Set(existing
                .map((l) => (l.notes || "").match(/fb:([^\s|]+)/)?.[1])
                .filter((v) => Boolean(v)));
            const fieldValue = (lead, ...names) => {
                for (const name of names) {
                    const field = (lead.field_data ?? []).find((f) => (f.name || "").toLowerCase() === name.toLowerCase());
                    const value = field?.values?.[0];
                    if (value)
                        return String(value).trim();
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
                const fullName = fieldValue(fb, "full_name", "name") ||
                    [firstName, lastName].filter(Boolean).join(" ") ||
                    "Facebook Lead";
                await models_1.Lead.create({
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
                const existingMarkers = await models_1.Lead.findAll({ where: { notes: { [sequelize_1.Op.like]: "%fbm:%" } } });
                const seen = new Map();
                for (const l of existingMarkers) {
                    const m = (l.notes || "").match(/fbm:([^\s|]+)/);
                    if (m)
                        seen.set(m[1], l);
                }
                for (const conv of conversations) {
                    const others = (conv.participants ?? []).filter((p) => p.id && p.id !== service.pageId);
                    for (const participant of others) {
                        const existingLead = seen.get(participant.id);
                        if (existingLead) {
                            messengerSkipped++;
                            if (conv.id && !(existingLead.notes || "").includes(`conv:${conv.id}`)) {
                                const convMarker = `conv:${conv.id}`;
                                const notes = existingLead.notes || "";
                                await models_1.Lead.update({
                                    notes: notes.includes("conv:")
                                        ? notes.replace(/conv:[^\s|]*/, convMarker)
                                        : `${notes} ${convMarker}`,
                                }, { where: { notes: { [sequelize_1.Op.like]: `%fbm:${participant.id}%` } } });
                            }
                            continue;
                        }
                        seen.set(participant.id, { notes: "" });
                        await models_1.Lead.create({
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
            }
            catch (msgError) {
                request.log.warn({ err: msgError }, "Messenger lead import failed");
            }
            (0, activity_1.logActivity)({
                request,
                action: "marketing.facebook.leads_import",
                entity: "facebook",
                summary: `استيراد عملاء محتملين من فيسبوك: ${created + messengerCreated} جديد`,
                details: { fromForms: created, fromMessenger: messengerCreated, skipped: skipped + messengerSkipped },
            });
            return (0, http_1.sendOk)(reply, {
                imported: created + messengerCreated,
                skipped: skipped + messengerSkipped,
                fromForms: created,
                fromMessenger: messengerCreated,
                total: fbLeads.length,
            });
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/messages", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { limit } = request.query;
            const service = await serviceFor(request);
            return (0, http_1.sendOk)(reply, await service.getPageMessages(Number(limit) || 50));
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.get("/facebook/conversations/:conversationId/messages", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        try {
            const { conversationId } = request.params;
            const { limit } = request.query;
            const service = await serviceFor(request);
            return (0, http_1.sendOk)(reply, await service.getConversationMessages(conversationId, Number(limit) || 50));
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    app.post("/facebook/messages/send", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        try {
            const body = (0, http_1.parseInput)(sendMessageSchema, request.body);
            const service = await serviceFor(request);
            const result = await service.sendPageMessage(body.recipientId, body.text);
            return (0, http_1.sendOk)(reply, result);
        }
        catch (error) {
            return handleFbError(reply, error);
        }
    });
    /* ==================== WhatsApp Cloud API ==================== */
    // توثيق الـ webhook من Meta (GET) — عام بدون auth
    app.get("/whatsapp/webhook", async (request, reply) => {
        const query = request.query;
        if (query["hub.mode"] === "subscribe" && query["hub.verify_token"] === (0, whatsapp_1.whatsappVerifyToken)()) {
            return reply.status(200).send(query["hub.challenge"] ?? "");
        }
        return reply.status(403).send({ success: false, error: "Forbidden" });
    });
    // استقبال رسائل واتساب (POST) — عام بدون auth
    app.post("/whatsapp/webhook", async (request, reply) => {
        try {
            const body = request.body;
            if (body.object === "whatsapp_business_account" && Array.isArray(body.entry)) {
                for (const entry of body.entry) {
                    for (const change of entry.changes ?? []) {
                        const value = change.value ?? {};
                        const metadata = value.metadata ?? {};
                        if (change.field === "messages" || change.field === "message_status") {
                            for (const message of value.messages ?? []) {
                                await (0, whatsapp_1.saveInboundWhatsAppMessage)(message, metadata);
                            }
                            for (const status of value.statuses ?? []) {
                                await (0, whatsapp_1.updateWhatsAppStatus)(status);
                            }
                        }
                    }
                }
            }
            // دايماً 200 عشان Meta متعيدش المحاولة
            return reply.status(200).send({ success: true });
        }
        catch (error) {
            request.log.error({ err: error }, "WhatsApp webhook error");
            return reply.status(200).send({ success: true });
        }
    });
    app.get("/whatsapp/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (_request, reply) => {
        return (0, http_1.sendOk)(reply, {
            configured: (0, whatsapp_1.whatsappConfigured)(),
            phoneNumberId: env_1.env.WHATSAPP_PHONE_NUMBER_ID || null,
            verifyTokenSet: Boolean(env_1.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
        });
    });
    app.get("/whatsapp/numbers", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (_request, reply) => {
        const apiNumbers = await (0, whatsapp_1.listWhatsAppNumbers)();
        if (apiNumbers.length > 0)
            return (0, http_1.sendOk)(reply, apiNumbers);
        // fallback: الأرقام المعروفة من الرسائل المحفوظة
        const messages = await models_1.WhatsAppMessage.findAll({
            attributes: ["phoneNumberId", "to", "from", "direction"],
            raw: true,
        });
        const seen = new Set();
        const fallback = [];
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
        return (0, http_1.sendOk)(reply, fallback);
    });
    app.get("/whatsapp/messages", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(http_1.paginationSchema.extend({
            phoneNumberId: zod_1.z.string().trim().max(80).optional(),
            direction: zod_1.z.enum(["inbound", "outbound"]).optional(),
        }), request.query);
        const where = {};
        if (query.phoneNumberId)
            where.phoneNumberId = query.phoneNumberId;
        if (query.direction)
            where.direction = query.direction;
        const { rows, count } = await models_1.WhatsAppMessage.findAndCountAll({
            where,
            order: [["timestamp", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.post("/whatsapp/send", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(waSendSchema, request.body);
        try {
            const result = await (0, whatsapp_1.sendWhatsAppText)(body);
            (0, activity_1.logActivity)({
                request,
                action: "marketing.whatsapp.send",
                entity: "whatsapp",
                summary: `إرسال رسالة واتساب إلى ${body.to}`,
                details: { to: body.to, phoneNumberId: body.phoneNumberId ?? env_1.env.WHATSAPP_PHONE_NUMBER_ID ?? null },
            });
            return (0, http_1.sendOk)(reply, result);
        }
        catch (error) {
            throw errors_1.AppError.badRequest(error instanceof Error ? error.message : "فشل إرسال رسالة الواتساب");
        }
    });
    /* ==================== Leads ==================== */
    app.get("/leads", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(http_1.paginationSchema.extend({
            status: zod_1.z.enum(["new", "contacted", "qualified", "converted", "lost"]).optional(),
            source: zod_1.z.string().trim().max(80).optional(),
            q: zod_1.z.string().trim().max(120).optional(),
        }), request.query);
        const where = {};
        if (query.status)
            where.status = query.status;
        if (query.source)
            where.source = query.source;
        if (query.q) {
            where[sequelize_1.Op.or] = [
                { fullName: { [sequelize_1.Op.like]: `%${query.q}%` } },
                { phone: { [sequelize_1.Op.like]: `%${query.q}%` } },
                { email: { [sequelize_1.Op.like]: `%${query.q}%` } },
            ];
        }
        const { rows, count } = await models_1.Lead.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/leads/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (_request, reply) => {
        const countExpr = sequelize_2.sequelize.fn("COUNT", sequelize_2.sequelize.col("id"));
        const byStatus = (await models_1.Lead.findAll({
            attributes: ["status", [countExpr, "count"]],
            group: ["status"],
            raw: true,
        }));
        const bySource = (await models_1.Lead.findAll({
            attributes: ["source", [countExpr, "count"]],
            group: ["source"],
            raw: true,
        }));
        const total = await models_1.Lead.count();
        return (0, http_1.sendOk)(reply, { total, byStatus, bySource });
    });
    app.post("/leads", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(leadSchema, request.body);
        const lead = await models_1.Lead.create({
            ...body,
            email: body.email || null,
            obtainedAt: body.obtainedAt || new Date().toISOString().split("T")[0],
            createdBy: String(request.authUser?.id ?? ""),
        });
        (0, activity_1.logActivity)({ request, action: "marketing.lead.create", entity: "lead", summary: `إضافة عميل محتمل: ${body.fullName}` });
        return (0, http_1.sendOk)(reply, lead, undefined);
    });
    app.patch("/leads/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(leadSchema.partial(), request.body);
        const lead = await (0, http_1.findOrFail)(models_1.Lead.findByPk(id), "العميل المحتمل غير موجود");
        await lead.update(body);
        if (body.status) {
            await lead.update({ lastContactAt: new Date() });
        }
        return (0, http_1.sendOk)(reply, lead);
    });
    app.delete("/leads/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const { id } = request.params;
        const lead = await (0, http_1.findOrFail)(models_1.Lead.findByPk(id), "العميل المحتمل غير موجود");
        await lead.destroy();
        return (0, http_1.sendOk)(reply, { deleted: true });
    });
    /** تحويل عميل محتمل إلى عميل فعلي في المتجر */
    app.post("/leads/:id/convert", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const { id } = request.params;
        const lead = await (0, http_1.findOrFail)(models_1.Lead.findByPk(id), "العميل المحتمل غير موجود");
        if (lead.conversionStatus === "converted" && lead.customerId) {
            throw errors_1.AppError.conflict("تم تحويل هذا العميل المحتمل مسبقاً");
        }
        const email = lead.email || `${lead.phone || `lead-${lead.id}`}@lead.local`;
        const phone = lead.phone || "0000000000";
        let customer = await models_1.Customer.findOne({ where: { email } });
        if (!customer) {
            customer = await models_1.Customer.create({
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
        (0, activity_1.logActivity)({
            request,
            action: "marketing.lead.convert",
            entity: "lead",
            summary: `تحويل عميل محتمل إلى عميل: ${lead.fullName}`,
            details: { customerId: customer.id },
        });
        return (0, http_1.sendOk)(reply, { customer, lead });
    });
    /* ==================== الحملات التسويقية ==================== */
    app.get("/campaigns", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(http_1.paginationSchema.extend({
            status: zod_1.z.enum(["draft", "active", "paused", "completed"]).optional(),
            channel: zod_1.z.enum(["facebook", "instagram", "whatsapp", "sms", "email", "google", "other"]).optional(),
        }), request.query);
        const where = {};
        if (query.status)
            where.status = query.status;
        if (query.channel)
            where.channel = query.channel;
        const { rows, count } = await models_1.MarketingCampaign.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.post("/campaigns", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(campaignSchema, request.body);
        const campaign = await models_1.MarketingCampaign.create({
            ...body,
            createdBy: String(request.authUser?.id ?? ""),
        });
        (0, activity_1.logActivity)({ request, action: "marketing.campaign.create", entity: "campaign", summary: `إنشاء حملة: ${body.name}` });
        return (0, http_1.sendOk)(reply, campaign);
    });
    app.patch("/campaigns/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(campaignSchema.partial(), request.body);
        const campaign = await (0, http_1.findOrFail)(models_1.MarketingCampaign.findByPk(id), "الحملة غير موجودة");
        await campaign.update(body);
        return (0, http_1.sendOk)(reply, campaign);
    });
    app.delete("/campaigns/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(WRITE)] }, async (request, reply) => {
        const { id } = request.params;
        const campaign = await (0, http_1.findOrFail)(models_1.MarketingCampaign.findByPk(id), "الحملة غير موجودة");
        await campaign.destroy();
        return (0, http_1.sendOk)(reply, { deleted: true });
    });
    /* ==================== نظرة عامة ==================== */
    app.get("/overview", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)(VIEW)] }, async (request, reply) => {
        const [leadsTotal, leadsByStatus, campaignsTotal, activeCampaigns, waMessages, fbIntegration] = await Promise.all([
            models_1.Lead.count(),
            models_1.Lead.findAll({
                attributes: ["status", [sequelize_2.sequelize.fn("COUNT", sequelize_2.sequelize.col("id")), "count"]],
                group: ["status"],
                raw: true,
            }),
            models_1.MarketingCampaign.count(),
            models_1.MarketingCampaign.count({ where: { status: "active" } }),
            models_1.WhatsAppMessage.count(),
            facebook_1.FacebookService.findIntegration(request.authUser.id),
        ]);
        const statusCounts = {};
        for (const row of leadsByStatus) {
            statusCounts[row.status] = Number(row.count);
        }
        return (0, http_1.sendOk)(reply, {
            leads: { total: leadsTotal, byStatus: statusCounts },
            campaigns: { total: campaignsTotal, active: activeCampaigns },
            whatsappMessages: waMessages,
            facebook: {
                connected: Boolean(fbIntegration) || Boolean(env_1.env.FACEBOOK_ACCESS_TOKEN),
                pageName: fbIntegration?.pageName ?? null,
                adAccountId: fbIntegration?.adAccountId ?? env_1.env.FACEBOOK_AD_ACCOUNT_ID ?? null,
            },
        });
    });
}
//# sourceMappingURL=routes.js.map