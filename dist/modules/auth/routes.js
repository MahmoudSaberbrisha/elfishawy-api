"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = authRoutes;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const env_1 = require("../../config/env");
const errors_1 = require("../../lib/errors");
const activity_1 = require("../../lib/activity");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const loginSchema = zod_1.z.object({
    email: zod_1.z.string().email("بريد إلكتروني غير صحيح"),
    password: zod_1.z.string().min(1, "كلمة المرور مطلوبة"),
});
const refreshSchema = zod_1.z.object({
    refreshToken: zod_1.z.string().min(10, "رمز التحديث مطلوب"),
});
function publicUser(user) {
    const json = user.get({ plain: true });
    delete json.passwordHash;
    return json;
}
async function authRoutes(app) {
    app.post("/login", {
        config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    }, async (request, reply) => {
        const { email, password } = (0, http_1.parseInput)(loginSchema, request.body);
        const user = await models_1.User.scope("withSecret").findOne({
            where: { email: email.toLowerCase().trim() },
        });
        if (!user)
            throw errors_1.AppError.unauthorized("البريد الإلكتروني أو كلمة المرور غير صحيحة");
        if (user.status === "suspended") {
            throw errors_1.AppError.forbidden("هذا الحساب موقوف، تواصل مع مالك المتجر");
        }
        if (user.status === "invited") {
            throw errors_1.AppError.forbidden("الدعوة لم تُفعّل بعد، فعّل حسابك أولاً");
        }
        const matches = await bcryptjs_1.default.compare(password, user.passwordHash);
        if (!matches) {
            (0, activity_1.logActivity)({
                request,
                action: "auth.login_failed",
                entity: "user",
                entityId: user.id,
                summary: `محاولة دخول فاشلة للحساب ${user.email}`,
                level: "warning",
            });
            throw errors_1.AppError.unauthorized("البريد الإلكتروني أو كلمة المرور غير صحيحة");
        }
        await user.update({ lastActiveAt: new Date() });
        (0, activity_1.logActivity)({
            request,
            user: { id: user.id, name: user.name, email: user.email, roleKey: user.roleKey },
            action: "auth.login",
            entity: "user",
            entityId: user.id,
            summary: `تسجيل دخول ${user.name} (${user.email})`,
        });
        const permissions = await (0, auth_1.permissionsForRole)(user.roleKey);
        const accessPayload = {
            sub: user.id,
            email: user.email,
            roleKey: user.roleKey,
            name: user.name,
            type: "access",
        };
        const refreshPayload = { sub: user.id, type: "refresh" };
        const accessToken = app.jwt.sign(accessPayload, { expiresIn: env_1.env.JWT_EXPIRES_IN });
        const refreshToken = app.jwt.sign(refreshPayload, {
            key: env_1.env.REFRESH_TOKEN_SECRET,
            expiresIn: env_1.env.REFRESH_TOKEN_EXPIRES_IN,
        });
        return (0, http_1.sendOk)(reply, {
            user: publicUser(user),
            permissions,
            accessToken,
            refreshToken,
            tokenType: "Bearer",
            expiresIn: env_1.env.JWT_EXPIRES_IN,
        });
    });
    app.post("/refresh", async (request, reply) => {
        const { refreshToken } = (0, http_1.parseInput)(refreshSchema, request.body);
        let payload;
        try {
            payload = app.jwt.verify(refreshToken, {
                key: env_1.env.REFRESH_TOKEN_SECRET,
            });
        }
        catch {
            throw errors_1.AppError.unauthorized("رمز التحديث غير صالح أو منتهي");
        }
        if (payload.type !== "refresh")
            throw errors_1.AppError.unauthorized("رمز التحديث غير صالح");
        const user = await models_1.User.findByPk(payload.sub);
        if (!user)
            throw errors_1.AppError.unauthorized("الحساب لم يعد موجوداً");
        if (user.status !== "active")
            throw errors_1.AppError.forbidden("هذا الحساب غير مفعّل");
        const accessPayload = {
            sub: user.id,
            email: user.email,
            roleKey: user.roleKey,
            name: user.name,
            type: "access",
        };
        return (0, http_1.sendOk)(reply, {
            accessToken: app.jwt.sign(accessPayload, { expiresIn: env_1.env.JWT_EXPIRES_IN }),
            tokenType: "Bearer",
        });
    });
    app.get("/me", { preHandler: [auth_1.authenticate] }, async (request, reply) => {
        const user = await models_1.User.findByPk(request.authUser.id);
        if (!user)
            throw errors_1.AppError.unauthorized("الحساب لم يعد موجوداً");
        const permissions = await (0, auth_1.permissionsForRole)(user.roleKey);
        return (0, http_1.sendOk)(reply, { user: publicUser(user), permissions });
    });
    app.post("/logout", { preHandler: [auth_1.authenticate] }, async (_request, reply) => {
        // JWT stateless: العميل هو المسؤول عن حذف الرموز
        return (0, http_1.sendOk)(reply, { message: "تم تسجيل الخروج" });
    });
}
//# sourceMappingURL=routes.js.map