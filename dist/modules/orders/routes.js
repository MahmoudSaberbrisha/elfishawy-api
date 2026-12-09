"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = ordersRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const sequelize_2 = require("../../db/sequelize");
const models_1 = require("../../db/models");
const sales_1 = require("../../db/models/sales");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const order_status_1 = require("../../lib/order-status");
const auth_1 = require("../../plugins/auth");
const gmail_1 = require("../../lib/gmail");
const activity_1 = require("../../lib/activity");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    group: zod_1.z.enum(order_status_1.ORDER_GROUPS).default("all"),
    status: zod_1.z.string().optional(),
    paymentMethod: zod_1.z.enum(["all", ...sales_1.PAYMENT_METHODS]).default("all"),
    sort: zod_1.z.enum(["recent", "total"]).default("recent"),
});
const itemSchema = zod_1.z.object({
    productId: zod_1.z.coerce.number().int().positive(),
    quantity: zod_1.z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل"),
    color: zod_1.z.string().trim().max(60).nullable().optional(),
    size: zod_1.z.string().trim().max(40).nullable().optional(),
});
const createSchema = zod_1.z.object({
    customerId: zod_1.z.coerce.number().int().positive("العميل مطلوب"),
    paymentMethod: zod_1.z.enum(sales_1.PAYMENT_METHODS).default("cod"),
    shipping: zod_1.z.coerce.number().min(0).default(0),
    discount: zod_1.z.coerce.number().min(0).default(0),
    note: zod_1.z.string().trim().max(500).nullable().optional(),
    courier: zod_1.z.string().trim().max(80).nullable().optional(),
    items: zod_1.z.array(itemSchema).min(1, "أضف صنفاً واحداً على الأقل"),
});
const statusSchema = zod_1.z.object({
    status: zod_1.z.string().refine(order_status_1.isOrderStatus, "حالة طلب غير معروفة"),
    note: zod_1.z.string().trim().max(255).optional(),
});
async function nextOrderReference() {
    const last = await models_1.Order.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
    const nextNumber = 101000 + (last?.id ?? 0) + 1;
    return `LX-${nextNumber}`;
}
async function adjustStock(orderId, direction, userId) {
    const items = await models_1.OrderItem.findAll({ where: { orderId } });
    for (const item of items) {
        if (!item.productId)
            continue;
        const product = await models_1.Product.findByPk(item.productId);
        if (!product)
            continue;
        const delta = direction === "out" ? -item.quantity : item.quantity;
        await product.update({ stock: Math.max(0, product.stock + delta) });
        await models_1.StockMovement.create({
            productId: product.id,
            delta,
            reason: direction === "out" ? "sale" : "return",
            note: `طلب ${orderId}`,
            userId,
        });
    }
}
async function ordersRoutes(app) {
    app.get("/stats", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:view")] }, async (_request, reply) => {
        const grouped = (await models_1.Order.findAll({
            attributes: ["status", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"]],
            group: ["status"],
            raw: true,
        }));
        const byStatus = new Map(grouped.map((row) => [row.status, Number(row.count)]));
        const total = grouped.reduce((sum, row) => sum + Number(row.count), 0);
        const groups = Object.fromEntries(order_status_1.ORDER_GROUPS.map((group) => [
            group,
            (0, order_status_1.orderStatusesForFilter)(group).reduce((sum, status) => sum + (byStatus.get(status) ?? 0), 0),
        ]));
        groups.all = total;
        const revenue = (await models_1.Order.findOne({
            attributes: [
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "total"],
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN status = 'delivered' THEN total ELSE 0 END")), "delivered"],
            ],
            raw: true,
        }));
        return (0, http_1.sendOk)(reply, {
            total,
            groups,
            byStatus,
            statuses: order_status_1.ORDER_STATUSES.map((status) => ({
                key: status,
                ...order_status_1.ORDER_STATUS_META[status],
            })),
            revenue: {
                gross: (0, http_1.money)(Number(revenue?.total ?? 0)),
                delivered: (0, http_1.money)(Number(revenue?.delivered ?? 0)),
            },
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.status && (0, order_status_1.isOrderStatus)(query.status)) {
            where.status = query.status;
        }
        else {
            where.status = { [sequelize_1.Op.in]: (0, order_status_1.orderStatusesForFilter)(query.group) };
        }
        if (query.paymentMethod !== "all")
            where.paymentMethod = query.paymentMethod;
        if (query.q) {
            const term = `%${query.q}%`;
            // البحث بالعميل يتم على مرحلة منفصلة حتى لا نضطر لتعطيل subQuery
            // (تعطيلها كان يقصّ نتائج الصفحات عند وجود أصناف متعددة في الطلب).
            const matchedCustomers = await models_1.Customer.findAll({
                attributes: ["id"],
                where: { [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: term } }, { phone: { [sequelize_1.Op.like]: term } }] },
                limit: 500,
                raw: true,
            });
            const customerIds = matchedCustomers.map((row) => Number(row.id));
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { reference: { [sequelize_1.Op.like]: term } },
                    { tracking: { [sequelize_1.Op.like]: term } },
                    ...(customerIds.length > 0 ? [{ customerId: { [sequelize_1.Op.in]: customerIds } }] : []),
                ],
            });
        }
        const { rows, count } = await models_1.Order.findAndCountAll({
            where,
            include: [
                { model: models_1.Customer, as: "customer", attributes: ["id", "name", "phone", "city", "tier"] },
                {
                    model: models_1.OrderItem,
                    as: "items",
                    attributes: ["id", "name", "quantity", "lineTotal"],
                    include: [{ model: models_1.Product, as: "product", attributes: ["id", "imageUrl"] }],
                },
            ],
            order: query.sort === "total" ? [["total", "DESC"]] : [["placedAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
            distinct: true,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:view")] }, async (request, reply) => {
        const { id } = request.params;
        const order = await (0, http_1.findOrFail)(models_1.Order.findByPk(id, {
            include: [
                { model: models_1.Customer, as: "customer" },
                {
                    model: models_1.OrderItem,
                    as: "items",
                    include: [{ model: models_1.Product, as: "product", attributes: ["id", "imageUrl"] }],
                },
                { model: models_1.Invoice, as: "invoice" },
            ],
        }), "الطلب غير موجود");
        return (0, http_1.sendOk)(reply, {
            ...order.get({ plain: true }),
            statusMeta: order_status_1.ORDER_STATUS_META[order.status],
        });
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(createSchema, request.body);
        const customer = await (0, http_1.findOrFail)(models_1.Customer.findByPk(body.customerId), "العميل غير موجود");
        const products = await models_1.Product.findAll({
            where: { id: { [sequelize_1.Op.in]: body.items.map((item) => item.productId) }, isActive: true },
        });
        const productMap = new Map(products.map((product) => [product.id, product]));
        const lines = body.items.map((item) => {
            const product = productMap.get(item.productId);
            if (!product)
                throw errors_1.AppError.badRequest(`الصنف ${item.productId} غير متاح`);
            return {
                product,
                quantity: item.quantity,
                color: item.color ?? null,
                size: item.size ?? null,
            };
        });
        const subtotal = (0, http_1.money)(lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0));
        const discount = (0, http_1.money)(Math.min(body.discount, subtotal));
        const total = (0, http_1.money)(subtotal - discount + body.shipping);
        const order = await sequelize_2.sequelize.transaction(async (transaction) => {
            const created = await models_1.Order.create({
                reference: await nextOrderReference(),
                customerId: customer.id,
                status: "pending",
                paymentMethod: body.paymentMethod,
                paymentStatus: "pending",
                subtotal,
                discount,
                shipping: (0, http_1.money)(body.shipping),
                total,
                courier: body.courier ?? "جاليري ELFISHAWY إكسبرس",
                tracking: `EG${Date.now().toString().slice(-8)}`,
                note: body.note ?? null,
            }, { transaction });
            await models_1.OrderItem.bulkCreate(lines.map((line) => ({
                orderId: created.id,
                productId: line.product.id,
                name: line.product.name,
                color: line.color,
                size: line.size,
                quantity: line.quantity,
                unitPrice: line.product.price,
                lineTotal: (0, http_1.money)(line.product.price * line.quantity),
            })), { transaction });
            // خصم الكميات من المخزون فور تسجيل الطلب مع تسجيل حركة لكل صنف
            for (const line of lines) {
                const newStock = Math.max(0, line.product.stock - line.quantity);
                await line.product.update({ stock: newStock }, { transaction });
                await models_1.StockMovement.create({
                    productId: line.product.id,
                    delta: -line.quantity,
                    reason: "sale",
                    note: created.reference,
                    userId: request.authUser.id,
                }, { transaction });
            }
            return created;
        });
        return (0, http_1.sendCreated)(reply, {
            order,
            message: "تم إنشاء الطلب بنجاح",
        });
    });
    app.patch("/:id/status", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(statusSchema, request.body);
        const order = await (0, http_1.findOrFail)(models_1.Order.findByPk(id), "الطلب غير موجود");
        const previous = order.status;
        const next = body.status;
        if (previous === next) {
            return (0, http_1.sendOk)(reply, { order, changed: false, message: "الحالة محدثة بالفعل" });
        }
        const cancelling = (next === "cancelled" || next === "refunded") &&
            previous !== "cancelled" &&
            previous !== "refunded";
        const paymentStatus = next === "delivered"
            ? "paid"
            : next === "refunded"
                ? "refunded"
                : next === "processing" || next === "packed" || next === "shipped" || next === "out_for_delivery"
                    ? "paid"
                    : order.paymentStatus;
        await sequelize_2.sequelize.transaction(async (transaction) => {
            await order.update({ status: next, paymentStatus }, { transaction });
            const invoiceStatus = next === "delivered" ? "paid" : next === "refunded" ? "refunded" : null;
            if (invoiceStatus) {
                await models_1.Invoice.update({ status: invoiceStatus }, {
                    where: { orderId: order.id, status: { [sequelize_1.Op.ne]: invoiceStatus } },
                    transaction,
                });
            }
            if (cancelling) {
                await adjustStock(order.id, "in", request.authUser.id);
            }
        });
        // إشعار العميل على إيميله بحالة الطلب الجديدة (لو Gmail مربوط)
        void models_1.Customer.findByPk(order.customerId)
            .then((customer) => (0, gmail_1.notifyOrderStatus)(order, customer, order_status_1.ORDER_STATUS_META[next].label))
            .catch(() => undefined);
        (0, activity_1.logActivity)({
            request,
            action: "order.status",
            entity: "order",
            entityId: order.id,
            summary: `طلب ${order.reference}: ${order_status_1.ORDER_STATUS_META[previous]?.label ?? previous} → ${order_status_1.ORDER_STATUS_META[next].label}`,
            details: { reference: order.reference, from: previous, to: next, paymentStatus },
        });
        return (0, http_1.sendOk)(reply, {
            order,
            changed: true,
            previousStatus: previous,
            statusMeta: order_status_1.ORDER_STATUS_META[next],
            message: `تم تحديث حالة الطلب إلى ${order_status_1.ORDER_STATUS_META[next].label}`,
        });
    });
    app.get("/export/csv", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("orders:view")] }, async (request, reply) => {
        const { group } = (0, http_1.parseInput)(zod_1.z.object({ group: zod_1.z.enum(order_status_1.ORDER_GROUPS).default("all") }), request.query);
        const orders = await models_1.Order.findAll({
            where: { status: { [sequelize_1.Op.in]: (0, order_status_1.orderStatusesForFilter)(group) } },
            include: [{ model: models_1.Customer, as: "customer", attributes: ["name", "phone", "city"] }],
            order: [["placedAt", "DESC"]],
            limit: 5000,
        });
        const header = "reference,customer,phone,city,status,total,payment,placedAt";
        const lines = orders.map((order) => {
            const customer = order.customer;
            return [
                order.reference,
                customer?.name ?? "",
                customer?.phone ?? "",
                customer?.city ?? "",
                order_status_1.ORDER_STATUS_META[order.status].label,
                order.total,
                order.paymentMethod,
                order.placedAt.toISOString(),
            ]
                .map((value) => `"${String(value).replace(/"/g, '""')}"`)
                .join(",");
        });
        return reply
            .header("Content-Type", "text/csv; charset=utf-8")
            .header("Content-Disposition", 'attachment; filename="orders.csv"')
            .send(`\uFEFF${header}\n${lines.join("\n")}`);
    });
}
//# sourceMappingURL=routes.js.map