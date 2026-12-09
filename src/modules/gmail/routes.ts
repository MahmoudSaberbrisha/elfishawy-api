import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { EmailMessage, GmailAccount } from "../../db/models";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import {
  buildAuthUrl,
  exchangeCode,
  gmailConfigured,
  gmailRedirectUri,
  sendEmail,
  syncInbox,
} from "../../lib/gmail";
import { parseInput, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const sendSchema = z.object({
  to: z.string().trim().email("بريد إلكتروني غير صحيح"),
  subject: z.string().trim().min(2, "الموضوع مطلوب").max(200),
  html: z.string().trim().min(2, "محتوى الإيميل مطلوب").max(50_000),
});

async function connectedAccount() {
  return GmailAccount.findOne({ order: [["id", "ASC"]] });
}

export default async function gmailRoutes(app: FastifyInstance) {
  // ---------- ربط حساب Gmail (OAuth) ----------

  app.get("/connect", { preHandler: [authenticate, requirePermission("customers:write")] }, async (request, reply) => {
    if (!gmailConfigured()) {
      throw AppError.badRequest("إعدادات Google OAuth غير موجودة — ضيف GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في .env");
    }
    const redirectUri = gmailRedirectUri({ protocol: request.protocol, host: request.host });
    return sendOk(reply, { authUrl: buildAuthUrl(redirectUri), redirectUri });
  });

  // Google بيحوّل هنا بعد موافقة المستخدم — مش محتاج auth لأن التوكن نفسه هو الحماية
  app.get("/callback", async (request, reply) => {
    const { code, error } = request.query as { code?: string; error?: string };
    if (error || !code) {
      return reply.redirect(`${frontendOrigin()}/admin/emails?gmail=error`);
    }
    const redirectUri = gmailRedirectUri({ protocol: request.protocol, host: request.host });
    try {
      const tokens = await exchangeCode(code, redirectUri);
      // نجيب إيميل الحساب من Gmail profile
      const meRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      const profile = (await meRes.json()) as { emailAddress?: string };
      const email = profile.emailAddress ?? "unknown@gmail.com";

      const existing = await GmailAccount.findOne({ where: { email } });
      if (existing) {
        await existing.update({
          refreshToken: tokens.refreshToken ?? existing.refreshToken,
          accessToken: tokens.accessToken,
          accessTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
        });
      } else {
        await GmailAccount.create({
          email,
          refreshToken: tokens.refreshToken ?? "",
          accessToken: tokens.accessToken,
          accessTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
        });
      }
      logActivity({
        request,
        action: "gmail.connect",
        entity: "gmail",
        summary: `ربط حساب Gmail ${email}`,
        details: { email },
      });
      return reply.redirect(`${frontendOrigin()}/admin/emails?gmail=connected`);
    } catch (err) {
      request.log.error(err, "gmail oauth callback failed");
      logActivity({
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

  app.get("/status", { preHandler: [authenticate, requirePermission("customers:view")] }, async (_request, reply) => {
    const account = await connectedAccount();
    return sendOk(reply, {
      configured: gmailConfigured(),
      connected: Boolean(account?.refreshToken),
      email: account?.email ?? null,
      connectedAt: account?.connectedAt ?? null,
    });
  });

  app.delete("/disconnect", { preHandler: [authenticate, requirePermission("customers:write")] }, async (request, reply) => {
    await GmailAccount.destroy({ where: {} });
    logActivity({ request, action: "gmail.disconnect", entity: "gmail", summary: "فصل حساب Gmail" });
    return sendOk(reply, { disconnected: true });
  });

  app.post("/send", { preHandler: [authenticate, requirePermission("customers:write")] }, async (request, reply) => {
    const body = parseInput(sendSchema, request.body);
    const result = await sendEmail(body);
    logActivity({
      request,
      action: "gmail.send",
      entity: "gmail",
      summary: `إرسال إيميل إلى ${body.to}: ${body.subject}`,
      details: { to: body.to, subject: body.subject },
    });
    return sendOk(reply, { sent: true, messageId: result.id });
  });

  // ---------- الإيميلات الواردة ----------

  app.post("/sync", { preHandler: [authenticate, requirePermission("customers:write")] }, async (request, reply) => {
    const imported = await syncInbox();
    logActivity({
      request,
      action: "gmail.sync",
      entity: "gmail",
      summary: `مزامنة بريد وارد/صادر — ${imported} إيميل جديد`,
      details: { imported },
    });
    return sendOk(reply, { imported });
  });

  app.get("/emails", { preHandler: [authenticate, requirePermission("customers:view")] }, async (request, reply) => {
    const { page = "1", pageSize = "50" } = request.query as { page?: string; pageSize?: string };
    const p = Math.max(1, Number(page) || 1);
    const size = Math.min(100, Math.max(1, Number(pageSize) || 50));
    const { rows, count } = await EmailMessage.findAndCountAll({
      order: [["receivedAt", "DESC"]],
      limit: size,
      offset: (p - 1) * size,
    });
    return sendOk(reply, rows, {
      page: p,
      pageSize: size,
      total: count,
      totalPages: Math.ceil(count / size),
    });
  });

  app.patch(
    "/emails/:id/read",
    { preHandler: [authenticate, requirePermission("customers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const message = await EmailMessage.findByPk(id);
      if (!message) throw AppError.notFound("الإيميل غير موجود");
      await message.update({ isRead: true });
      return sendOk(reply, message);
    },
  );
}

/** دومين الفرونت للرجوع بعد OAuth — أول origin من CORS_ORIGINS */
function frontendOrigin(): string {
  return env.corsOrigins[0] ?? "http://localhost:5173";
}
