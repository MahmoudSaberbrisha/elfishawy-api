"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = invoicesRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const sales_1 = require("../../db/models/sales");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const TAX_RATE = 14;
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(["all", ...sales_1.INVOICE_STATUSES]).default("all"),
});
const createSchema = zod_1.z.object({
    orderId: zod_1.z.coerce.number().int().positive("الطلب مطلوب"),
    taxRate: zod_1.z.coerce.number().min(0).max(100).default(TAX_RATE),
    dueInDays: zod_1.z.coerce.number().int().min(1).max(120).default(7),
});
const updateSchema = zod_1.z.object({
    status: zod_1.z.enum(sales_1.INVOICE_STATUSES),
});
async function nextInvoiceReference() {
    const last = await models_1.Invoice.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
    const year = new Date().getFullYear();
    const sequence = 1000 + (last?.id ?? 0) + 1;
    return `INV-${year}-${sequence}`;
}
async function invoicesRoutes(app) {
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("invoices:view")] }, async (_request, reply) => {
        const rows = (await models_1.Invoice.findAll({
            attributes: ["status", "total"],
            raw: true,
        }));
        const totals = rows.reduce((acc, row) => {
            acc.count += 1;
            acc.amount += Number(row.total);
            if (row.status === "paid")
                acc.paid += Number(row.total);
            if (row.status === "overdue")
                acc.overdue += Number(row.total);
            if (row.status === "pending")
                acc.pending += Number(row.total);
            return acc;
        }, { count: 0, amount: 0, paid: 0, overdue: 0, pending: 0 });
        return (0, http_1.sendOk)(reply, {
            count: totals.count,
            amount: (0, http_1.money)(totals.amount),
            collected: (0, http_1.money)(totals.paid),
            overdue: (0, http_1.money)(totals.overdue),
            pending: (0, http_1.money)(totals.pending),
            collectionRate: totals.amount > 0 ? (0, http_1.money)((totals.paid / totals.amount) * 100) : 0,
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("invoices:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.status !== "all")
            where.status = query.status;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { reference: { [sequelize_1.Op.like]: term } },
                    { "$customer.name$": { [sequelize_1.Op.like]: term } },
                    { "$order.reference$": { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        const { rows, count } = await models_1.Invoice.findAndCountAll({
            where,
            include: [
                { model: models_1.Customer, as: "customer", attributes: ["id", "name", "email", "phone", "city"] },
                { model: models_1.Order, as: "order", attributes: ["id", "reference", "status"] },
            ],
            order: [["issuedAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
            distinct: true,
            subQuery: false,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("invoices:view")] }, async (request, reply) => {
        const { id } = request.params;
        const invoice = await (0, http_1.findOrFail)(models_1.Invoice.findByPk(id, {
            include: [
                { model: models_1.Customer, as: "customer" },
                {
                    model: models_1.Order,
                    as: "order",
                    include: [{ model: models_1.OrderItem, as: "items" }],
                },
            ],
        }), "الفاتورة غير موجودة");
        const plain = invoice.get({ plain: true });
        return (0, http_1.sendOk)(reply, {
            ...plain,
            seller: {
                name: "جاليري ELFISHAWY",
                tagline: "متجر إلكتروني فاخر · القاهرة، مصر",
                email: "support@galaryabo3weasha.store",
                phone: "+20 100 000 0000",
                taxId: "512-345-678",
            },
            totals: {
                subtotal: invoice.subtotal,
                taxRate: invoice.taxRate,
                tax: invoice.tax,
                total: invoice.total,
            },
        });
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("invoices:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(createSchema, request.body);
        const order = await (0, http_1.findOrFail)(models_1.Order.findByPk(body.orderId), "الطلب غير موجود");
        const existing = await models_1.Invoice.findOne({ where: { orderId: order.id } });
        if (existing)
            throw errors_1.AppError.conflict("توجد فاتورة صادرة لهذا الطلب بالفعل", {
                invoiceId: existing.id,
                reference: existing.reference,
            });
        const base = (0, http_1.money)(order.subtotal - order.discount);
        const tax = (0, http_1.money)((base * body.taxRate) / 100);
        const total = (0, http_1.money)(base + tax + order.shipping);
        const dueAt = new Date(order.placedAt.getTime() + body.dueInDays * 24 * 60 * 60 * 1000);
        const invoice = await models_1.Invoice.create({
            reference: await nextInvoiceReference(),
            orderId: order.id,
            customerId: order.customerId,
            status: order.paymentStatus === "paid" ? "paid" : "pending",
            paymentMethod: order.paymentMethod,
            subtotal: base,
            taxRate: body.taxRate,
            tax,
            total,
            issuedAt: new Date(),
            dueAt,
        });
        return (0, http_1.sendCreated)(reply, invoice);
    });
    app.patch("/:id/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("invoices:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const invoice = await (0, http_1.findOrFail)(models_1.Invoice.findByPk(id), "الفاتورة غير موجودة");
        await invoice.update({ status: body.status });
        if (body.status === "paid") {
            await models_1.Order.update({ paymentStatus: "paid" }, { where: { id: invoice.orderId } });
        }
        (0, activity_1.logActivity)({
            request,
            action: "invoice.status",
            entity: "invoice",
            entityId: invoice.id,
            summary: `فاتورة ${invoice.reference}: الحالة → ${body.status}`,
            details: { reference: invoice.reference, status: body.status, total: Number(invoice.total) },
        });
        return (0, http_1.sendOk)(reply, invoice);
    });
}
//# sourceMappingURL=routes.js.map