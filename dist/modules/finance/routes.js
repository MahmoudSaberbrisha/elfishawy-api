"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = financeRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const ops_1 = require("../../db/models/ops");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const listSchema = http_1.paginationSchema.extend({
    type: zod_1.z.enum(["all", ...ops_1.TRANSACTION_TYPES]).default("all"),
    q: zod_1.z.string().trim().optional(),
    from: zod_1.z.string().datetime().optional(),
    to: zod_1.z.string().datetime().optional(),
});
const createSchema = zod_1.z.object({
    type: zod_1.z.enum(ops_1.TRANSACTION_TYPES),
    title: zod_1.z.string().trim().min(2, "وصف الحركة مطلوب"),
    category: zod_1.z.string().trim().min(2, "التصنيف مطلوب"),
    amount: zod_1.z.coerce.number().min(0.01, "المبلغ يجب أن يكون أكبر من صفر"),
    reference: zod_1.z.string().trim().max(60).optional(),
    method: zod_1.z.string().trim().max(60).default("cod"),
    occurredAt: zod_1.z.string().datetime().optional(),
});
async function financeRoutes(app) {
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("finance:view")] }, async (request, reply) => {
        const { days } = (0, http_1.parseInput)(zod_1.z.object({ days: zod_1.z.coerce.number().int().min(7).max(180).default(30) }), request.query);
        const [totals, monthly, breakdown, daily] = await Promise.all([
            models_1.Transaction.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"],
                ],
                raw: true,
            }),
            models_1.Transaction.findAll({
                attributes: [
                    [(0, sequelize_1.literal)("DATE_FORMAT(occurred_at, '%Y-%m')"), "month"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
                ],
                group: [(0, http_1.groupLiteral)("DATE_FORMAT(occurred_at, '%Y-%m')")],
                order: [[(0, sequelize_1.literal)("month"), "ASC"]],
                limit: 12,
                raw: true,
            }),
            models_1.Transaction.findAll({
                attributes: [
                    "category",
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("amount")), "amount"],
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"],
                ],
                where: { type: "expense" },
                group: ["category"],
                order: [[(0, sequelize_1.literal)("amount"), "DESC"]],
                raw: true,
            }),
            models_1.Transaction.findAll({
                attributes: [
                    [(0, sequelize_1.literal)("DATE(occurred_at)"), "day"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
                ],
                where: {
                    occurredAt: { [sequelize_1.Op.gte]: new Date(Date.now() - days * 24 * 60 * 60 * 1000) },
                },
                group: [(0, http_1.groupLiteral)("DATE(occurred_at)")],
                order: [[(0, sequelize_1.literal)("day"), "ASC"]],
                raw: true,
            }),
        ]);
        const income = Number(totals?.income ?? 0);
        const expense = Number(totals?.expense ?? 0);
        return (0, http_1.sendOk)(reply, {
            income: (0, http_1.money)(income),
            expense: (0, http_1.money)(expense),
            net: (0, http_1.money)(income - expense),
            margin: income > 0 ? (0, http_1.money)(((income - expense) / income) * 100) : 0,
            transactions: Number(totals?.count ?? 0),
            monthly: monthly.map((row) => ({
                month: row.month,
                income: (0, http_1.money)(Number(row.income)),
                expense: (0, http_1.money)(Number(row.expense)),
                net: (0, http_1.money)(Number(row.income) - Number(row.expense)),
            })),
            expenseBreakdown: breakdown.map((row) => ({
                category: row.category,
                amount: (0, http_1.money)(Number(row.amount)),
                count: Number(row.count),
            })),
            cashflow: daily.map((row) => ({
                day: row.day,
                income: (0, http_1.money)(Number(row.income)),
                expense: (0, http_1.money)(Number(row.expense)),
            })),
        });
    });
    app.get("/transactions", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("finance:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.type !== "all")
            where.type = query.type;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { title: { [sequelize_1.Op.like]: term } },
                    { category: { [sequelize_1.Op.like]: term } },
                    { reference: { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        if (query.from || query.to) {
            where.occurredAt = {
                ...(query.from ? { [sequelize_1.Op.gte]: new Date(query.from) } : {}),
                ...(query.to ? { [sequelize_1.Op.lte]: new Date(query.to) } : {}),
            };
        }
        const { rows, count } = await models_1.Transaction.findAndCountAll({
            where,
            order: [["occurredAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.post("/transactions", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("finance:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(createSchema, request.body);
        const transaction = await models_1.Transaction.create({
            type: body.type,
            title: body.title,
            category: body.category,
            amount: body.amount,
            reference: body.reference ?? `TRX-${Date.now().toString().slice(-8)}`,
            method: body.method,
            occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
        });
        return (0, http_1.sendCreated)(reply, transaction);
    });
    app.delete("/transactions/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("finance:write")] }, async (request, reply) => {
        const { id } = request.params;
        const transaction = await (0, http_1.findOrFail)(models_1.Transaction.findByPk(id), "الحركة غير موجودة");
        await transaction.destroy();
        return (0, http_1.sendOk)(reply, { id: transaction.id, deleted: true });
    });
}
//# sourceMappingURL=routes.js.map