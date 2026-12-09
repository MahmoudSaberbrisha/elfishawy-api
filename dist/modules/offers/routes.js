"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = offersRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const marketing_1 = require("../../db/models/marketing");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(["all", ...marketing_1.OFFER_STATUSES]).default("all"),
});
const writeSchema = zod_1.z.object({
    title: zod_1.z.string().trim().min(2, "عنوان العرض مطلوب"),
    code: zod_1.z
        .string()
        .trim()
        .min(3, "كود الخصم مطلوب")
        .regex(/^[A-Za-z0-9_-]+$/, "الكود بحروف إنجليزية وأرقام فقط"),
    type: zod_1.z.enum(marketing_1.OFFER_TYPES).default("percentage"),
    value: zod_1.z.coerce.number().min(0).default(0),
    minOrder: zod_1.z.coerce.number().min(0).default(0),
    usageLimit: zod_1.z.coerce.number().int().min(0).default(0),
    status: zod_1.z.enum(marketing_1.OFFER_STATUSES).default("active"),
    startsAt: zod_1.z.string().datetime("تاريخ البداية غير صحيح"),
    endsAt: zod_1.z.string().datetime("تاريخ النهاية غير صحيح"),
    description: zod_1.z.string().trim().max(500).default(""),
});
const updateSchema = writeSchema.partial();
const toggleSchema = zod_1.z.object({ active: zod_1.z.boolean() });
async function offersRoutes(app) {
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:view")] }, async (_request, reply) => {
        const offers = await models_1.Offer.findAll({ attributes: ["status", "revenue", "usage"], raw: true });
        const byStatus = offers.reduce((acc, offer) => {
            acc[offer.status] = (acc[offer.status] ?? 0) + 1;
            return acc;
        }, {});
        return (0, http_1.sendOk)(reply, {
            total: offers.length,
            byStatus,
            redemptions: offers.reduce((sum, offer) => sum + Number(offer.usage), 0),
            revenue: offers.reduce((sum, offer) => sum + Number(offer.revenue), 0),
        });
    });
    app.get("/validate", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:view")] }, async (request, reply) => {
        const { code, subtotal } = (0, http_1.parseInput)(zod_1.z.object({
            code: zod_1.z.string().trim().min(2),
            subtotal: zod_1.z.coerce.number().min(0).default(0),
        }), request.query);
        const offer = await models_1.Offer.findOne({ where: { code: code.toUpperCase() } });
        if (!offer)
            throw errors_1.AppError.notFound("كود الخصم غير موجود");
        if (offer.status !== "active")
            throw errors_1.AppError.badRequest("هذا العرض غير نشط حالياً");
        const now = new Date();
        if (now < offer.startsAt || now > offer.endsAt) {
            throw errors_1.AppError.badRequest("هذا العرض خارج فترة الصلاحية");
        }
        if (offer.usageLimit > 0 && offer.usage >= offer.usageLimit) {
            throw errors_1.AppError.badRequest("تم استهلاك حد استخدام هذا العرض");
        }
        if (subtotal < offer.minOrder) {
            throw errors_1.AppError.badRequest(`الحد الأدنى للطلب ${offer.minOrder} ج.م.`);
        }
        const discount = offer.type === "percentage"
            ? Math.round((subtotal * offer.value) / 100 * 100) / 100
            : offer.type === "fixed"
                ? Math.min(offer.value, subtotal)
                : 0;
        return (0, http_1.sendOk)(reply, {
            offer: { id: offer.id, code: offer.code, type: offer.type, value: offer.value },
            discount,
            freeShipping: offer.type === "free_shipping",
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.status !== "all")
            where.status = query.status;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [{ title: { [sequelize_1.Op.like]: term } }, { code: { [sequelize_1.Op.like]: term } }],
            });
        }
        const { rows, count } = await models_1.Offer.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(writeSchema, request.body);
        const code = body.code.toUpperCase();
        const duplicate = await models_1.Offer.findOne({ where: { code } });
        if (duplicate)
            throw errors_1.AppError.conflict("كود الخصم مستخدم بالفعل");
        if (new Date(body.endsAt) <= new Date(body.startsAt)) {
            throw errors_1.AppError.badRequest("تاريخ النهاية يجب أن يكون بعد تاريخ البداية");
        }
        const offer = await models_1.Offer.create({
            ...body,
            code,
            startsAt: new Date(body.startsAt),
            endsAt: new Date(body.endsAt),
        });
        (0, activity_1.logActivity)({
            request,
            action: "offer.create",
            entity: "offer",
            entityId: offer.id,
            summary: `إنشاء عرض «${offer.title}» بكود ${offer.code}`,
            details: { code: offer.code, type: offer.type, value: Number(offer.value) },
        });
        return (0, http_1.sendCreated)(reply, offer);
    });
    app.patch("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const offer = await (0, http_1.findOrFail)(models_1.Offer.findByPk(id), "العرض غير موجود");
        const patch = { ...body };
        if (body.code)
            patch.code = body.code.toUpperCase();
        if (body.startsAt)
            patch.startsAt = new Date(body.startsAt);
        if (body.endsAt)
            patch.endsAt = new Date(body.endsAt);
        await offer.update(patch);
        (0, activity_1.logActivity)({
            request,
            action: "offer.update",
            entity: "offer",
            entityId: offer.id,
            summary: `تعديل عرض «${offer.title}» (${offer.code})`,
            details: { changed: Object.keys(patch) },
        });
        return (0, http_1.sendOk)(reply, offer);
    });
    app.patch("/:id/toggle", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const { active } = (0, http_1.parseInput)(toggleSchema, request.body);
        const offer = await (0, http_1.findOrFail)(models_1.Offer.findByPk(id), "العرض غير موجود");
        await offer.update({ status: active ? "active" : "paused" });
        (0, activity_1.logActivity)({
            request,
            action: active ? "offer.activate" : "offer.pause",
            entity: "offer",
            entityId: offer.id,
            summary: `${active ? "تفعيل" : "إيقاف"} عرض «${offer.title}» (${offer.code})`,
        });
        return (0, http_1.sendOk)(reply, {
            offer,
            message: active ? "تم تفعيل العرض" : "تم إيقاف العرض مؤقتاً",
        });
    });
    app.delete("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const offer = await (0, http_1.findOrFail)(models_1.Offer.findByPk(id), "العرض غير موجود");
        await offer.destroy();
        (0, activity_1.logActivity)({
            request,
            action: "offer.delete",
            entity: "offer",
            entityId: offer.id,
            summary: `حذف عرض «${offer.title}» (${offer.code})`,
        });
        return (0, http_1.sendOk)(reply, { id: offer.id, deleted: true });
    });
}
//# sourceMappingURL=routes.js.map