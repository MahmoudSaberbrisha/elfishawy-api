"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = reviewsRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const marketing_1 = require("../../db/models/marketing");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(["all", ...marketing_1.REVIEW_STATUSES]).default("all"),
    rating: zod_1.z.coerce.number().int().min(1).max(5).optional(),
});
const statusSchema = zod_1.z.object({ status: zod_1.z.enum(marketing_1.REVIEW_STATUSES) });
const replySchema = zod_1.z.object({ reply: zod_1.z.string().trim().min(2, "نص الرد مطلوب").max(1000) });
async function reviewsRoutes(app) {
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:view")] }, async (_request, reply) => {
        const grouped = (await models_1.Review.findAll({
            attributes: ["status", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"]],
            group: ["status"],
            raw: true,
        }));
        const average = (await models_1.Review.findOne({
            attributes: [[(0, sequelize_1.fn)("AVG", (0, sequelize_1.col)("rating")), "avg"]],
            where: { status: "published" },
            raw: true,
        }));
        const byStatus = Object.fromEntries(grouped.map((row) => [row.status, Number(row.count)]));
        return (0, http_1.sendOk)(reply, {
            total: grouped.reduce((sum, row) => sum + Number(row.count), 0),
            pending: byStatus.pending ?? 0,
            published: byStatus.published ?? 0,
            rejected: byStatus.rejected ?? 0,
            averageRating: (0, http_1.money)(Number(average?.avg ?? 0)),
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.status !== "all")
            where.status = query.status;
        if (query.rating)
            where.rating = query.rating;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { title: { [sequelize_1.Op.like]: term } },
                    { body: { [sequelize_1.Op.like]: term } },
                    { "$customer.name$": { [sequelize_1.Op.like]: term } },
                    { "$product.name$": { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        const { rows, count } = await models_1.Review.findAndCountAll({
            where,
            include: [
                { model: models_1.Customer, as: "customer", attributes: ["id", "name", "tier"] },
                { model: models_1.Product, as: "product", attributes: ["id", "name", "sku", "imageUrl"] },
            ],
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
            distinct: true,
            subQuery: false,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.patch("/:id/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(statusSchema, request.body);
        const review = await (0, http_1.findOrFail)(models_1.Review.findByPk(id), "المراجعة غير موجودة");
        await review.update({ status: body.status });
        (0, activity_1.logActivity)({
            request,
            action: "review.moderate",
            entity: "review",
            entityId: review.id,
            summary: `تقييم ${body.status === "published" ? "نُشر" : body.status === "rejected" ? "رُفض" : "أُرجع"} — ${review.rating}★ «${review.title}»`,
            details: { status: body.status, rating: review.rating },
        });
        const messages = {
            published: "تم نشر المراجعة",
            rejected: "تم رفض المراجعة",
            pending: "تم إرجاع المراجعة للمراجعة",
        };
        return (0, http_1.sendOk)(reply, { review, message: messages[body.status] });
    });
    app.patch("/:id/reply", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(replySchema, request.body);
        const review = await (0, http_1.findOrFail)(models_1.Review.findByPk(id), "المراجعة غير موجودة");
        await review.update({ reply: body.reply, repliedAt: new Date() });
        (0, activity_1.logActivity)({
            request,
            action: "review.reply",
            entity: "review",
            entityId: review.id,
            summary: `رد على تقييم «${review.title}»`,
        });
        return (0, http_1.sendOk)(reply, { review, message: "تم إرسال الرد" });
    });
    app.delete("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:write")] }, async (request, reply) => {
        const { id } = request.params;
        const review = await (0, http_1.findOrFail)(models_1.Review.findByPk(id), "المراجعة غير موجودة");
        await review.destroy();
        return (0, http_1.sendOk)(reply, { id: review.id, deleted: true });
    });
    app.get("/products/:productId/rating", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("reviews:view")] }, async (request, reply) => {
        const { productId } = request.params;
        const rows = await models_1.Review.findAll({
            attributes: ["rating", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"]],
            where: { productId: Number(productId), status: "published" },
            group: ["rating"],
            order: [[(0, sequelize_1.literal)("rating"), "DESC"]],
            raw: true,
        });
        return (0, http_1.sendOk)(reply, rows);
    });
}
//# sourceMappingURL=routes.js.map