"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = gmailRoutes;
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const env_1 = require("../../config/env");
const errors_1 = require("../../lib/errors");
const gmail_1 = require("../../lib/gmail");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const sendSchema = zod_1.z.object({
    to: zod_1.z.string().trim().email("بريد إلكتروني غير صحيح"),
    subject: zod_1.z.string().trim().min(2, "الموضوع مطلوب").max(200),
    html: zod_1.z.string().trim().min(2, "محتوى الإيميل مطلوب").max(50_000),
});
async function connectedAccount() {
    return models_1.GmailAccount.findOne({ order: [["id", "ASC"]] });
}
async function gmailRoutes(app) {
    // ---------- ربط حساب Gmail (OAuth) ----------
    app.get("/connect", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        if (!(0, gmail_1.gmailConfigured)()) {
            throw errors_1.AppError.badRequest("إعدادات Google OAuth غير موجودة — ضيف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في .env");
        }
        const redirectUri = (0, gmail_1.gmailRedirectUri)({ protocol: request.protocol, host: request.host });
        return (0, http_1.sendOk)(reply, { authUrl: (0, gmail_1.buildAuthUrl)(redirectUri), redirectUri });
    });
    // Google بيحوّل هنا بعد موافقة المستخدم — مش محتاج auth لأن التوكن نفسه هو الحماية
    app.get("/callback", async (request, reply) => {
        const { code, error } = request.query;
        if (error || !code) {
            return reply.redirect(`${frontendOrigin()}/admin/emails?gmail=error`);
        }
        const redirectUri = (0, gmail_1.gmailRedirectUri)({ protocol: request.protocol, host: request.host });
        try {
            const tokens = await (0, gmail_1.exchangeCode)(code, redirectUri);
            // نجيب إيميل الحساب من Gmail profile
            const meRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
                headers: { Authorization: `Bearer ${tokens.accessToken}` },
            });
            const profile = (await meRes.json());
            const email = profile.emailAddress ?? "unknown@gmail.com";
            const existing = await models_1.GmailAccount.findOne({ where: { email } });
            if (existing) {
                await existing.update({
                    refreshToken: tokens.refreshToken ?? existing.refreshToken,
                    accessToken: tokens.accessToken,
                    accessTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
                });
            }
            else {
                await models_1.GmailAccount.create({
                    email,
                    refreshToken: tokens.refreshToken ?? "",
                    accessToken: tokens.accessToken,
                    accessTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
                });
            }
            (0, activity_1.logActivity)({
                request,
                action: "gmail.connect",
                entity: "gmail",
                summary: `ربط حساب Gmail ${email}`,
                details: { email },
            });
            return reply.redirect(`${frontendOrigin()}/admin/emails?gmail=connected`);
        }
        catch (err) {
            request.log.error(err, "gmail oauth callback failed");
            (0, activity_1.logActivity)({
                request,
                action: "gmail.connect_failed",
                entity: "gmail",
                summary: "فشل ربط حساب Gmail",
                details: { error: err instanceof Error ? err.message : String(err) },
                level: "error",
            });
            return reply.redirect(`${frontendOrigin()}/admin/emails?gmail=error`);
        }
    });
    app.get("/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:view")] }, async (_request, reply) => {
        const account = await connectedAccount();
        return (0, http_1.sendOk)(reply, {
            configured: (0, gmail_1.gmailConfigured)(),
            connected: Boolean(account?.refreshToken),
            email: account?.email ?? null,
            connectedAt: account?.connectedAt ?? null,
        });
    });
    app.delete("/disconnect", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        await models_1.GmailAccount.destroy({ where: {} });
        (0, activity_1.logActivity)({ request, action: "gmail.disconnect", entity: "gmail", summary: "فصل حساب Gmail" });
        return (0, http_1.sendOk)(reply, { disconnected: true });
    });
    app.post("/send", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(sendSchema, request.body);
        const result = await (0, gmail_1.sendEmail)(body);
        (0, activity_1.logActivity)({
            request,
            action: "gmail.send",
            entity: "gmail",
            summary: `إرسال إيميل إلى ${body.to}: ${body.subject}`,
            details: { to: body.to, subject: body.subject },
        });
        return (0, http_1.sendOk)(reply, { sent: true, messageId: result.id });
    });
    // ---------- الإيميلات الواردة ----------
    app.post("/sync", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const imported = await (0, gmail_1.syncInbox)();
        (0, activity_1.logActivity)({
            request,
            action: "gmail.sync",
            entity: "gmail",
            summary: `مزامنة بريد وارد/صادر — ${imported} إيميل جديد`,
            details: { imported },
        });
        return (0, http_1.sendOk)(reply, { imported });
    });
    app.get("/emails", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:view")] }, async (request, reply) => {
        const { page = "1", pageSize = "50" } = request.query;
        const p = Math.max(1, Number(page) || 1);
        const size = Math.min(100, Math.max(1, Number(pageSize) || 50));
        const { rows, count } = await models_1.EmailMessage.findAndCountAll({
            order: [["receivedAt", "DESC"]],
            limit: size,
            offset: (p - 1) * size,
        });
        return (0, http_1.sendOk)(reply, rows, {
            page: p,
            pageSize: size,
            total: count,
            totalPages: Math.ceil(count / size),
        });
    });
    app.patch("/emails/:id/read", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const message = await models_1.EmailMessage.findByPk(id);
        if (!message)
            throw errors_1.AppError.notFound("الإيميل غير موجود");
        await message.update({ isRead: true });
        return (0, http_1.sendOk)(reply, message);
    });
}
/** دومين الفرونت للرجوع بعد OAuth — أول origin من CORS_ORIGINS */
function frontendOrigin() {
    return env_1.env.corsOrigins[0] ?? "http://localhost:5173";
}
//# sourceMappingURL=routes.js.map