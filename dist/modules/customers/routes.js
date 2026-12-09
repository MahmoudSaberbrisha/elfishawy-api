"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = customersRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const sales_1 = require("../../db/models/sales");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    tier: zod_1.z.enum(["all", ...sales_1.CUSTOMER_TIERS]).default("all"),
});
const writeSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "اسم العميل مطلوب"),
    email: zod_1.z.string().email("بريد إلكتروني غير صحيح"),
    phone: zod_1.z.string().trim().min(6, "رقم الهاتف مطلوب"),
    city: zod_1.z.string().trim().min(2, "المدينة مطلوبة"),
    address: zod_1.z.string().trim().max(255).nullable().optional(),
    tier: zod_1.z.enum(sales_1.CUSTOMER_TIERS).default("regular"),
    notes: zod_1.z.string().trim().nullable().optional(),
});
const updateSchema = writeSchema.partial();
async function customersRoutes(app) {
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.tier !== "all")
            where.tier = query.tier;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { name: { [sequelize_1.Op.like]: term } },
                    { email: { [sequelize_1.Op.like]: term } },
                    { phone: { [sequelize_1.Op.like]: term } },
                    { city: { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        const { rows, count } = await models_1.Customer.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        const ids = rows.map((customer) => customer.id);
        const stats = ids.length
            ? await models_1.Order.findAll({
                attributes: [
                    "customerId",
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "ordersCount"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "totalSpent"],
                    [(0, sequelize_1.fn)("MAX", (0, sequelize_1.col)("placed_at")), "lastOrderAt"],
                ],
                where: { customerId: { [sequelize_1.Op.in]: ids } },
                group: ["customerId"],
                raw: true,
            })
            : [];
        const statsById = new Map(stats.map((row) => {
            const record = row;
            return [Number(record.customerId), record];
        }));
        const data = rows.map((customer) => {
            const stat = statsById.get(customer.id);
            return {
                ...customer.get({ plain: true }),
                ordersCount: Number(stat?.ordersCount ?? 0),
                totalSpent: Number(stat?.totalSpent ?? 0),
                lastOrderAt: stat?.lastOrderAt ?? null,
            };
        });
        return (0, http_1.sendOk)(reply, data, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:view")] }, async (request, reply) => {
        const { id } = request.params;
        const customer = await (0, http_1.findOrFail)(models_1.Customer.findByPk(id), "العميل غير موجود");
        const [totals, recentOrders] = await Promise.all([
            models_1.Order.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "ordersCount"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "totalSpent"],
                    [(0, sequelize_1.fn)("AVG", (0, sequelize_1.col)("total")), "averageOrder"],
                ],
                where: { customerId: customer.id },
                raw: true,
            }),
            models_1.Order.findAll({
                where: { customerId: customer.id },
                order: [["placedAt", "DESC"]],
                limit: 10,
            }),
        ]);
        return (0, http_1.sendOk)(reply, {
            ...customer.get({ plain: true }),
            ordersCount: Number(totals?.ordersCount ?? 0),
            totalSpent: Number(totals?.totalSpent ?? 0),
            averageOrder: Number(totals?.averageOrder ?? 0),
            recentOrders,
        });
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(writeSchema, request.body);
        const customer = await models_1.Customer.create({
            ...body,
            email: body.email.toLowerCase().trim(),
            address: body.address ?? null,
            notes: body.notes ?? null,
        });
        return (0, http_1.sendCreated)(reply, customer);
    });
    app.patch("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const customer = await (0, http_1.findOrFail)(models_1.Customer.findByPk(id), "العميل غير موجود");
        const patch = { ...body };
        if (body.email)
            patch.email = body.email.toLowerCase().trim();
        await customer.update(patch);
        return (0, http_1.sendOk)(reply, customer);
    });
    app.delete("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const customer = await (0, http_1.findOrFail)(models_1.Customer.findByPk(id), "العميل غير موجود");
        const ordersCount = await models_1.Order.count({ where: { customerId: customer.id } });
        if (ordersCount > 0) {
            throw new errors_1.AppError(409, "CUSTOMER_HAS_ORDERS", "لا يمكن حذف عميل لديه طلبات مسجلة");
        }
        await customer.destroy();
        return (0, http_1.sendOk)(reply, { id: customer.id, deleted: true });
    });
    app.get("/:id/lifetime-value", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("customers:view")] }, async (request, reply) => {
        const { id } = request.params;
        const rows = await models_1.Order.findAll({
            attributes: [
                [(0, sequelize_1.literal)("DATE_FORMAT(placed_at, '%Y-%m')"), "month"],
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "total"],
                [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "orders"],
            ],
            where: { customerId: Number(id) },
            group: [(0, http_1.groupLiteral)("DATE_FORMAT(placed_at, '%Y-%m')")],
            order: [[(0, sequelize_1.literal)("month"), "ASC"]],
            raw: true,
        });
        return (0, http_1.sendOk)(reply, rows);
    });
}
//# sourceMappingURL=routes.js.map