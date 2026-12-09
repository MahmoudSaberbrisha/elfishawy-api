import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../../db/models";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { logActivity } from "../../lib/activity";
import { parseInput, sendOk } from "../../lib/http";
import {
  authenticate,
  permissionsForRole,
  type AccessTokenPayload,
  type RefreshTokenPayload,
} from "../../plugins/auth";

const loginSchema = z.object({
  email: z.string().email("بريد إلكتروني غير صحيح"),
  password: z.string().min(1, "كلمة المرور مطلوبة"),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10, "رمز التحديث مطلوب"),
});

function publicUser(user: User) {
  const json = user.get({ plain: true }) as Record<string, unknown>;
  delete json.passwordHash;
  return json;
}

export default async function authRoutes(app: FastifyInstance) {
  app.post(
    "/login",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const { email, password } = parseInput(loginSchema, request.body);

      const user = await User.scope("withSecret").findOne({
        where: { email: email.toLowerCase().trim() },
      });

      if (!user) throw AppError.unauthorized("البريد الإلكتروني أو كلمة المرور غير صحيحة");
      if (user.status === "suspended") {
        throw AppError.forbidden("هذا الحساب موقوف، تواصل مع مالك المتجر");
      }
      if (user.status === "invited") {
        throw AppError.forbidden("الدعوة لم تُفعّل بعد، فعّل حسابك أولاً");
      }

      const matches = await bcrypt.compare(password, user.passwordHash);
      if (!matches) {
        logActivity({
          request,
          action: "auth.login_failed",
          entity: "user",
          entityId: user.id,
          summary: `محاولة دخول فاشلة للحساب ${user.email}`,
          level: "warning",
        });
        throw AppError.unauthorized("البريد الإلكتروني أو كلمة المرور غير صحيحة");
      }

      await user.update({ lastActiveAt: new Date() });
      logActivity({
        request,
        user: { id: user.id, name: user.name, email: user.email, roleKey: user.roleKey },
        action: "auth.login",
        entity: "user",
        entityId: user.id,
        summary: `تسجيل دخول ${user.name} (${user.email})`,
      });
      const permissions = await permissionsForRole(user.roleKey);

      const accessPayload: AccessTokenPayload = {
        sub: user.id,
        email: user.email,
        roleKey: user.roleKey,
        name: user.name,
        type: "access",
      };
      const refreshPayload: RefreshTokenPayload = { sub: user.id, type: "refresh" };

      const accessToken = app.jwt.sign(accessPayload, { expiresIn: env.JWT_EXPIRES_IN });
      const refreshToken = app.jwt.sign(refreshPayload, {
        key: env.REFRESH_TOKEN_SECRET,
        expiresIn: env.REFRESH_TOKEN_EXPIRES_IN,
      });

      return sendOk(reply, {
        user: publicUser(user),
        permissions,
        accessToken,
        refreshToken,
        tokenType: "Bearer",
        expiresIn: env.JWT_EXPIRES_IN,
      });
    },
  );

  app.post("/refresh", async (request, reply) => {
    const { refreshToken } = parseInput(refreshSchema, request.body);

    let payload: RefreshTokenPayload;
    try {
      payload = app.jwt.verify<RefreshTokenPayload>(refreshToken, {
        key: env.REFRESH_TOKEN_SECRET,
      });
    } catch {
      throw AppError.unauthorized("رمز التحديث غير صالح أو منتهي");
    }
    if (payload.type !== "refresh") throw AppError.unauthorized("رمز التحديث غير صالح");

    const user = await User.findByPk(payload.sub);
    if (!user) throw AppError.unauthorized("الحساب لم يعد موجوداً");
    if (user.status !== "active") throw AppError.forbidden("هذا الحساب غير مفعّل");

    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      roleKey: user.roleKey,
      name: user.name,
      type: "access",
    };

    return sendOk(reply, {
      accessToken: app.jwt.sign(accessPayload, { expiresIn: env.JWT_EXPIRES_IN }),
      tokenType: "Bearer",
    });
  });

  app.get("/me", { preHandler: [authenticate] }, async (request, reply) => {
    const user = await User.findByPk(request.authUser!.id);
    if (!user) throw AppError.unauthorized("الحساب لم يعد موجوداً");
    const permissions = await permissionsForRole(user.roleKey);
    return sendOk(reply, { user: publicUser(user), permissions });
  });

  app.post("/logout", { preHandler: [authenticate] }, async (_request, reply) => {
    // JWT stateless: العميل هو المسؤول عن حذف الرموز
    return sendOk(reply, { message: "تم تسجيل الخروج" });
  });
}
