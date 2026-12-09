import type { FastifyInstance } from "fastify";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import { sequelize } from "../../db/sequelize";
import { Customer, Invoice, Order, OrderItem, Product, StockMovement } from "../../db/models";
import { PAYMENT_METHODS } from "../../db/models/sales";
import { AppError } from "../../lib/errors";
import {
  findOrFail,
  money,
  paginationMeta,
  paginationSchema,
  parseInput,
  sendCreated,
  sendOk,
} from "../../lib/http";
import {
  ORDER_GROUPS,
  ORDER_STATUSES,
  ORDER_STATUS_META,
  isOrderStatus,
  orderStatusesForFilter,
  type OrderStatus,
} from "../../lib/order-status";
import { authenticate, requirePermission } from "../../plugins/auth";
import { notifyOrderStatus } from "../../lib/gmail";
import { logActivity } from "../../lib/activity";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  group: z.enum(ORDER_GROUPS).default("all"),
  status: z.string().optional(),
  paymentMethod: z.enum(["all", ...PAYMENT_METHODS]).default("all"),
  sort: z.enum(["recent", "total"]).default("recent"),
});

const itemSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل"),
  color: z.string().trim().max(60).nullable().optional(),
  size: z.string().trim().max(40).nullable().optional(),
});

const createSchema = z.object({
  customerId: z.coerce.number().int().positive("العميل مطلوب"),
  paymentMethod: z.enum(PAYMENT_METHODS).default("cod"),
  shipping: z.coerce.number().min(0).default(0),
  discount: z.coerce.number().min(0).default(0),
  note: z.string().trim().max(500).nullable().optional(),
  courier: z.string().trim().max(80).nullable().optional(),
  items: z.array(itemSchema).min(1, "أضف صنفاً واحداً على الأقل"),
});

const statusSchema = z.object({
  status: z.string().refine(isOrderStatus, "حالة طلب غير معروفة"),
  note: z.string().trim().max(255).optional(),
});

async function nextOrderReference(): Promise<string> {
  const last = await Order.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
  const nextNumber = 101000 + (last?.id ?? 0) + 1;
  return `LX-${nextNumber}`;
}

async function adjustStock(
  orderId: number,
  direction: "out" | "in",
  userId: number,
): Promise<void> {
  const items = await OrderItem.findAll({ where: { orderId } });
  for (const item of items) {
    if (!item.productId) continue;
    const product = await Product.findByPk(item.productId);
    if (!product) continue;
    const delta = direction === "out" ? -item.quantity : item.quantity;
    await product.update({ stock: Math.max(0, product.stock + delta) });
    await StockMovement.create({
      productId: product.id,
      delta,
      reason: direction === "out" ? "sale" : "return",
      note: `طلب ${orderId}`,
      userId,
    });
  }
}

export default async function ordersRoutes(app: FastifyInstance) {
  app.get(
    "/stats",
    { preHandler: [authenticate, requirePermission("orders:view")] },
    async (_request, reply) => {
      const grouped = (await Order.findAll({
        attributes: ["status", [fn("COUNT", col("id")), "count"]],
        group: ["status"],
        raw: true,
      })) as unknown as Array<{ status: OrderStatus; count: number }>;

      const byStatus = new Map(grouped.map((row) => [row.status, Number(row.count)]));
      const total = grouped.reduce((sum, row) => sum + Number(row.count), 0);

      const groups = Object.fromEntries(
        ORDER_GROUPS.map((group) => [
          group,
          orderStatusesForFilter(group).reduce(
            (sum, status) => sum + (byStatus.get(status) ?? 0),
            0,
          ),
        ]),
      ) as Record<(typeof ORDER_GROUPS)[number], number>;
      groups.all = total;

      const revenue = (await Order.findOne({
        attributes: [
          [fn("SUM", col("total")), "total"],
          [fn("SUM", literal("CASE WHEN status = 'delivered' THEN total ELSE 0 END")), "delivered"],
        ],
        raw: true,
      })) as unknown as { total: number | null; delivered: number | null };

      return sendOk(reply, {
        total,
        groups,
        byStatus,
        statuses: ORDER_STATUSES.map((status) => ({
          key: status,
          ...ORDER_STATUS_META[status],
        })),
        revenue: {
          gross: money(Number(revenue?.total ?? 0)),
          delivered: money(Number(revenue?.delivered ?? 0)),
        },
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("orders:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};

      if (query.status && isOrderStatus(query.status)) {
        where.status = query.status;
      } else {
        where.status = { [Op.in]: orderStatusesForFilter(query.group) };
      }
      if (query.paymentMethod !== "all") where.paymentMethod = query.paymentMethod;
      if (query.q) {
        const term = `%${query.q}%`;
        // البحث بالعميل يتم على مرحلة منفصلة حتى لا نضطر لتعطيل subQuery
        // (تعطيلها كان يقصّ نتائج الصفحات عند وجود أصناف متعددة في الطلب).
        const matchedCustomers = await Customer.findAll({
          attributes: ["id"],
          where: { [Op.or]: [{ name: { [Op.like]: term } }, { phone: { [Op.like]: term } }] },
          limit: 500,
          raw: true,
        });
        const customerIds = matchedCustomers.map((row) => Number(row.id));
        Object.assign(where, {
          [Op.or]: [
            { reference: { [Op.like]: term } },
            { tracking: { [Op.like]: term } },
            ...(customerIds.length > 0 ? [{ customerId: { [Op.in]: customerIds } }] : []),
          ],
        });
      }

      const { rows, count } = await Order.findAndCountAll({
        where,
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name", "phone", "city", "tier"] },
          {
            model: OrderItem,
            as: "items",
            attributes: ["id", "name", "quantity", "lineTotal"],
            include: [{ model: Product, as: "product", attributes: ["id", "imageUrl"] }],
          },
        ],
        order: query.sort === "total" ? [["total", "DESC"]] : [["placedAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
        distinct: true,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("orders:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const order = await findOrFail(
        Order.findByPk(id, {
          include: [
            { model: Customer, as: "customer" },
            {
              model: OrderItem,
              as: "items",
              include: [{ model: Product, as: "product", attributes: ["id", "imageUrl"] }],
            },
            { model: Invoice, as: "invoice" },
          ],
        }),
        "الطلب غير موجود",
      );

      return sendOk(reply, {
        ...order.get({ plain: true }),
        statusMeta: ORDER_STATUS_META[order.status as OrderStatus],
      });
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("orders:write")] },
    async (request, reply) => {
      const body = parseInput(createSchema, request.body);
      const customer = await findOrFail(Customer.findByPk(body.customerId), "العميل غير موجود");

      const products = await Product.findAll({
        where: { id: { [Op.in]: body.items.map((item) => item.productId) }, isActive: true },
      });
      const productMap = new Map(products.map((product) => [product.id, product]));

      const lines = body.items.map((item) => {
        const product = productMap.get(item.productId);
        if (!product) throw AppError.badRequest(`الصنف ${item.productId} غير متاح`);
        return {
          product,
          quantity: item.quantity,
          color: item.color ?? null,
          size: item.size ?? null,
        };
      });

      const subtotal = money(lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0));
      const discount = money(Math.min(body.discount, subtotal));
      const total = money(subtotal - discount + body.shipping);

      const order = await sequelize.transaction(async (transaction) => {
        const created = await Order.create(
          {
            reference: await nextOrderReference(),
            customerId: customer.id,
            status: "pending",
            paymentMethod: body.paymentMethod,
            paymentStatus: "pending",
            subtotal,
            discount,
            shipping: money(body.shipping),
            total,
            courier: body.courier ?? "جاليري ELFISHAWY إكسبرس",
            tracking: `EG${Date.now().toString().slice(-8)}`,
            note: body.note ?? null,
          },
          { transaction },
        );

        await OrderItem.bulkCreate(
          lines.map((line) => ({
            orderId: created.id,
            productId: line.product.id,
            name: line.product.name,
            color: line.color,
            size: line.size,
            quantity: line.quantity,
            unitPrice: line.product.price,
            lineTotal: money(line.product.price * line.quantity),
          })),
          { transaction },
        );

        // خصم الكميات من المخزون فور تسجيل الطلب مع تسجيل حركة لكل صنف
        for (const line of lines) {
          const newStock = Math.max(0, line.product.stock - line.quantity);
          await line.product.update({ stock: newStock }, { transaction });
          await StockMovement.create(
            {
              productId: line.product.id,
              delta: -line.quantity,
              reason: "sale",
              note: created.reference,
              userId: request.authUser!.id,
            },
            { transaction },
          );
        }

        return created;
      });

      return sendCreated(reply, {
        order,
        message: "تم إنشاء الطلب بنجاح",
      });
    },
  );

  app.patch(
    "/:id/status",
    { preHandler: [authenticate, requirePermission("orders:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(statusSchema, request.body);
      const order = await findOrFail(Order.findByPk(id), "الطلب غير موجود");

      const previous = order.status;
      const next = body.status as OrderStatus;
      if (previous === next) {
        return sendOk(reply, { order, changed: false, message: "الحالة محدثة بالفعل" });
      }

      const cancelling =
        (next === "cancelled" || next === "refunded") &&
        previous !== "cancelled" &&
        previous !== "refunded";

      const paymentStatus =
        next === "delivered"
          ? "paid"
          : next === "refunded"
            ? "refunded"
            : next === "processing" || next === "packed" || next === "shipped" || next === "out_for_delivery"
              ? "paid"
              : order.paymentStatus;

      await sequelize.transaction(async (transaction) => {
        await order.update({ status: next, paymentStatus }, { transaction });

        const invoiceStatus =
          next === "delivered" ? ("paid" as const) : next === "refunded" ? ("refunded" as const) : null;
        if (invoiceStatus) {
          await Invoice.update(
            { status: invoiceStatus },
            {
              where: { orderId: order.id, status: { [Op.ne]: invoiceStatus } },
              transaction,
            },
          );
        }

        if (cancelling) {
          await adjustStock(order.id, "in", request.authUser!.id);
        }
      });

      // إشعار العميل على إيميله بحالة الطلب الجديدة (لو Gmail مربوط)
      void Customer.findByPk(order.customerId)
        .then((customer) => notifyOrderStatus(order, customer, ORDER_STATUS_META[next].label))
        .catch(() => undefined);

      logActivity({
        request,
        action: "order.status",
        entity: "order",
        entityId: order.id,
        summary: `طلب ${order.reference}: ${ORDER_STATUS_META[previous as OrderStatus]?.label ?? previous} → ${ORDER_STATUS_META[next].label}`,
        details: { reference: order.reference, from: previous, to: next, paymentStatus },
      });

      return sendOk(reply, {
        order,
        changed: true,
        previousStatus: previous,
        statusMeta: ORDER_STATUS_META[next],
        message: `تم تحديث حالة الطلب إلى ${ORDER_STATUS_META[next].label}`,
      });
    },
  );

  app.get(
    "/export/csv",
    { preHandler: [authenticate, requirePermission("orders:view")] },
    async (request, reply) => {
      const { group } = parseInput(
        z.object({ group: z.enum(ORDER_GROUPS).default("all") }),
        request.query,
      );

      const orders = await Order.findAll({
        where: { status: { [Op.in]: orderStatusesForFilter(group) } },
        include: [{ model: Customer, as: "customer", attributes: ["name", "phone", "city"] }],
        order: [["placedAt", "DESC"]],
        limit: 5000,
      });

      const header = "reference,customer,phone,city,status,total,payment,placedAt";
      const lines = orders.map((order) => {
        const customer = order.customer as Customer | undefined;
        return [
          order.reference,
          customer?.name ?? "",
          customer?.phone ?? "",
          customer?.city ?? "",
          ORDER_STATUS_META[order.status as OrderStatus].label,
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
    },
  );
}
