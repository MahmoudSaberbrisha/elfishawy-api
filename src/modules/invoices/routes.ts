import type { FastifyInstance } from "fastify";
import { Op } from "sequelize";
import { z } from "zod";
import { Customer, Invoice, Order, OrderItem } from "../../db/models";
import { INVOICE_STATUSES } from "../../db/models/sales";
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
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const TAX_RATE = 14;

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  status: z.enum(["all", ...INVOICE_STATUSES]).default("all"),
});

const createSchema = z.object({
  orderId: z.coerce.number().int().positive("الطلب مطلوب"),
  taxRate: z.coerce.number().min(0).max(100).default(TAX_RATE),
  dueInDays: z.coerce.number().int().min(1).max(120).default(7),
});

const updateSchema = z.object({
  status: z.enum(INVOICE_STATUSES),
});

async function nextInvoiceReference(): Promise<string> {
  const last = await Invoice.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
  const year = new Date().getFullYear();
  const sequence = 1000 + (last?.id ?? 0) + 1;
  return `INV-${year}-${sequence}`;
}

export default async function invoicesRoutes(app: FastifyInstance) {
  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("invoices:view")] },
    async (_request, reply) => {
      const rows = (await Invoice.findAll({
        attributes: ["status", "total"],
        raw: true,
      })) as unknown as Array<{ status: string; total: number }>;

      const totals = rows.reduce(
        (acc, row) => {
          acc.count += 1;
          acc.amount += Number(row.total);
          if (row.status === "paid") acc.paid += Number(row.total);
          if (row.status === "overdue") acc.overdue += Number(row.total);
          if (row.status === "pending") acc.pending += Number(row.total);
          return acc;
        },
        { count: 0, amount: 0, paid: 0, overdue: 0, pending: 0 },
      );

      return sendOk(reply, {
        count: totals.count,
        amount: money(totals.amount),
        collected: money(totals.paid),
        overdue: money(totals.overdue),
        pending: money(totals.pending),
        collectionRate: totals.amount > 0 ? money((totals.paid / totals.amount) * 100) : 0,
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("invoices:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.status !== "all") where.status = query.status;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { reference: { [Op.like]: term } },
            { "$customer.name$": { [Op.like]: term } },
            { "$order.reference$": { [Op.like]: term } },
          ],
        });
      }

      const { rows, count } = await Invoice.findAndCountAll({
        where,
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name", "email", "phone", "city"] },
          { model: Order, as: "order", attributes: ["id", "reference", "status"] },
        ],
        order: [["issuedAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
        distinct: true,
        subQuery: false,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("invoices:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const invoice = await findOrFail(
        Invoice.findByPk(id, {
          include: [
            { model: Customer, as: "customer" },
            {
              model: Order,
              as: "order",
              include: [{ model: OrderItem, as: "items" }],
            },
          ],
        }),
        "الفاتورة غير موجودة",
      );

      const plain = invoice.get({ plain: true }) as Record<string, unknown> & {
        order?: { items?: unknown[] } & Record<string, unknown>;
        customer?: Record<string, unknown>;
      };

      return sendOk(reply, {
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
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("invoices:write")] },
    async (request, reply) => {
      const body = parseInput(createSchema, request.body);
      const order = await findOrFail(Order.findByPk(body.orderId), "الطلب غير موجود");

      const existing = await Invoice.findOne({ where: { orderId: order.id } });
      if (existing) throw AppError.conflict("توجد فاتورة صادرة لهذا الطلب بالفعل", {
        invoiceId: existing.id,
        reference: existing.reference,
      });

      const base = money(order.subtotal - order.discount);
      const tax = money((base * body.taxRate) / 100);
      const total = money(base + tax + order.shipping);
      const dueAt = new Date(order.placedAt.getTime() + body.dueInDays * 24 * 60 * 60 * 1000);

      const invoice = await Invoice.create({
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

      return sendCreated(reply, invoice);
    },
  );

  app.patch(
    "/:id/status",
    { preHandler: [authenticate, requirePermission("invoices:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const invoice = await findOrFail(Invoice.findByPk(id), "الفاتورة غير موجودة");

      await invoice.update({ status: body.status });
      if (body.status === "paid") {
        await Order.update({ paymentStatus: "paid" }, { where: { id: invoice.orderId } });
      }
      logActivity({
        request,
        action: "invoice.status",
        entity: "invoice",
        entityId: invoice.id,
        summary: `فاتورة ${invoice.reference}: الحالة → ${body.status}`,
        details: { reference: invoice.reference, status: body.status, total: Number(invoice.total) },
      });

      return sendOk(reply, invoice);
    },
  );
}
