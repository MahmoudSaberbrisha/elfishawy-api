"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = stocktakeRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const sequelize_2 = require("../../db/sequelize");
const models_1 = require("../../db/models");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const listSchema = http_1.paginationSchema.extend({
    status: zod_1.z.enum(["all", "open", "completed"]).default("all"),
});
const createSchema = zod_1.z.object({
    note: zod_1.z.string().trim().max(500).nullable().optional(),
    categoryId: zod_1.z.coerce.number().int().positive().optional(),
});
const countSchema = zod_1.z.object({
    countedQty: zod_1.z.coerce.number().int().min(0, "الكمية لا يمكن أن تكون سالبة").nullable(),
});
const completeSchema = zod_1.z.object({
    note: zod_1.z.string().trim().max(500).optional(),
});
async function nextReference() {
    const last = await models_1.Stocktake.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
    const now = new Date();
    const sequence = String((last?.id ?? 0) + 1).padStart(2, "0");
    return `STK-${now.getFullYear()}-${sequence}`;
}
async function stocktakeRoutes(app) {
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:view")] }, async (_request, reply) => {
        const open = await models_1.Stocktake.findOne({ where: { status: "open" }, order: [["id", "DESC"]] });
        if (!open) {
            return (0, http_1.sendOk)(reply, { session: null, totals: { items: 0, counted: 0, varianceUnits: 0, varianceValue: 0 } });
        }
        const items = await models_1.StocktakeItem.findAll({
            where: { stocktakeId: open.id },
            include: [{ model: models_1.Product, as: "product", attributes: ["id", "name", "sku", "stock", "cost"] }],
        });
        const counted = items.filter((item) => item.countedQty !== null);
        const varianceUnits = counted.reduce((sum, item) => sum + item.variance, 0);
        const varianceValue = counted.reduce((sum, item) => sum + item.variance * Number(item.product?.cost ?? 0), 0);
        return (0, http_1.sendOk)(reply, {
            session: open,
            totals: {
                items: items.length,
                counted: counted.length,
                pending: items.length - counted.length,
                varianceUnits,
                varianceValue: Math.round(varianceValue * 100) / 100,
                withVariance: counted.filter((item) => item.variance !== 0).length,
            },
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = query.status === "all" ? {} : { status: query.status };
        const { rows, count } = await models_1.Stocktake.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        const stats = rows.length
            ? await models_1.StocktakeItem.findAll({
                attributes: [
                    "stocktakeId",
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "items"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.fn)("ABS", (0, sequelize_1.col)("variance"))), "variance"],
                ],
                where: { stocktakeId: { [sequelize_1.Op.in]: rows.map((row) => row.id) } },
                group: ["stocktakeId"],
                raw: true,
            })
            : [];
        const statsById = new Map(stats.map((row) => [
            Number(row.stocktakeId),
            row,
        ]));
        return (0, http_1.sendOk)(reply, rows.map((row) => ({
            ...row.get({ plain: true }),
            itemsCount: Number(statsById.get(row.id)?.items ?? 0),
            varianceUnits: Number(statsById.get(row.id)?.variance ?? 0),
        })), (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:view")] }, async (request, reply) => {
        const { id } = request.params;
        const stocktake = await (0, http_1.findOrFail)(models_1.Stocktake.findByPk(id), "جلسة الجرد غير موجودة");
        const items = await models_1.StocktakeItem.findAll({
            where: { stocktakeId: stocktake.id },
            include: [
                {
                    model: models_1.Product,
                    as: "product",
                    attributes: ["id", "name", "sku", "stock", "cost", "price", "reorderPoint"],
                },
            ],
            order: [["id", "ASC"]],
        });
        const counted = items.filter((item) => item.countedQty !== null);
        return (0, http_1.sendOk)(reply, {
            ...stocktake.get({ plain: true }),
            items,
            totals: {
                items: items.length,
                counted: counted.length,
                varianceUnits: counted.reduce((sum, item) => sum + item.variance, 0),
                varianceValue: Math.round(counted.reduce((sum, item) => sum + item.variance * Number(item.product?.cost ?? 0), 0) * 100) / 100,
            },
        });
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(createSchema, request.body);
        const existingOpen = await models_1.Stocktake.findOne({ where: { status: "open" } });
        if (existingOpen) {
            throw errors_1.AppError.conflict("توجد جلسة جرد مفتوحة بالفعل، أكملها أولاً", {
                stocktakeId: existingOpen.id,
                reference: existingOpen.reference,
            });
        }
        const products = await models_1.Product.findAll({
            where: { isActive: true, ...(body.categoryId ? { categoryId: body.categoryId } : {}) },
            order: [["name", "ASC"]],
        });
        if (products.length === 0)
            throw errors_1.AppError.badRequest("لا توجد أصناف لبدء الجرد");
        const stocktake = await sequelize_2.sequelize.transaction(async (transaction) => {
            const created = await models_1.Stocktake.create({
                reference: await nextReference(),
                status: "open",
                note: body.note ?? null,
                completedAt: null,
                createdBy: request.authUser.id,
            }, { transaction });
            await models_1.StocktakeItem.bulkCreate(products.map((product) => ({
                stocktakeId: created.id,
                productId: product.id,
                expectedQty: product.stock,
                countedQty: null,
                variance: 0,
            })), { transaction });
            return created;
        });
        (0, activity_1.logActivity)({
            request,
            action: "stocktake.create",
            entity: "stocktake",
            entityId: stocktake.id,
            summary: `بدء جلسة جرد ${stocktake.reference} (${products.length} صنف)`,
        });
        return (0, http_1.sendCreated)(reply, stocktake);
    });
    app.patch("/:id/items/:itemId", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:write")] }, async (request, reply) => {
        const { id, itemId } = request.params;
        const body = (0, http_1.parseInput)(countSchema, request.body);
        const stocktake = await (0, http_1.findOrFail)(models_1.Stocktake.findByPk(id), "جلسة الجرد غير موجودة");
        if (stocktake.status !== "open")
            throw errors_1.AppError.badRequest("لا يمكن تعديل جلسة جرد مغلقة");
        const item = await (0, http_1.findOrFail)(models_1.StocktakeItem.findOne({ where: { id: itemId, stocktakeId: stocktake.id } }), "بند الجرد غير موجود");
        const variance = body.countedQty === null ? 0 : body.countedQty - item.expectedQty;
        await item.update({ countedQty: body.countedQty, variance });
        return (0, http_1.sendOk)(reply, item);
    });
    app.post("/:id/complete", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("stocktake:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(completeSchema, request.body);
        const stocktake = await (0, http_1.findOrFail)(models_1.Stocktake.findByPk(id), "جلسة الجرد غير موجودة");
        if (stocktake.status !== "open")
            throw errors_1.AppError.badRequest("جلسة الجرد مغلقة بالفعل");
        const items = await models_1.StocktakeItem.findAll({ where: { stocktakeId: stocktake.id } });
        const counted = items.filter((item) => item.countedQty !== null);
        if (counted.length === 0)
            throw errors_1.AppError.badRequest("لم يتم عد أي صنف بعد");
        let varianceUnits = 0;
        await sequelize_2.sequelize.transaction(async (transaction) => {
            for (const item of counted) {
                const product = await models_1.Product.findByPk(item.productId, { transaction });
                if (!product)
                    continue;
                const countedQty = item.countedQty ?? 0;
                const delta = countedQty - product.stock;
                if (delta !== 0) {
                    await product.update({ stock: countedQty }, { transaction });
                    await models_1.StockMovement.create({
                        productId: product.id,
                        delta,
                        reason: "stocktake",
                        note: `جرد ${stocktake.reference}`,
                        userId: request.authUser.id,
                    }, { transaction });
                }
                varianceUnits += delta;
            }
            await stocktake.update({
                status: "completed",
                completedAt: new Date(),
                note: body.note ?? stocktake.note,
            }, { transaction });
        });
        (0, activity_1.logActivity)({
            request,
            action: "stocktake.complete",
            entity: "stocktake",
            entityId: stocktake.id,
            summary: `اعتماد جرد ${stocktake.reference} — ${counted.length} صنف، فرق ${varianceUnits} وحدة`,
            details: { reference: stocktake.reference, counted: counted.length, varianceUnits },
        });
        return (0, http_1.sendOk)(reply, {
            stocktake,
            settled: counted.length,
            varianceUnits,
            message: "تم اعتماد الجرد وتحديث المخزون",
        });
    });
}
//# sourceMappingURL=routes.js.map