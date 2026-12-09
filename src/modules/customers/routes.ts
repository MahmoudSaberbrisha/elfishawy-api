import type { FastifyInstance } from "fastify";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import { Customer, Order } from "../../db/models";
import { CUSTOMER_TIERS } from "../../db/models/sales";
import { AppError } from "../../lib/errors";
import {
  findOrFail,
  groupLiteral,
  paginationMeta,
  paginationSchema,
  parseInput,
  sendCreated,
  sendOk,
} from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  tier: z.enum(["all", ...CUSTOMER_TIERS]).default("all"),
});

const writeSchema = z.object({
  name: z.string().trim().min(2, "اسم العميل مطلوب"),
  email: z.string().email("بريد إلكتروني غير صحيح"),
  phone: z.string().trim().min(6, "رقم الهاتف مطلوب"),
  city: z.string().trim().min(2, "المدينة مطلوبة"),
  address: z.string().trim().max(255).nullable().optional(),
  tier: z.enum(CUSTOMER_TIERS).default("regular"),
  notes: z.string().trim().nullable().optional(),
});

const updateSchema = writeSchema.partial();

export default async function customersRoutes(app: FastifyInstance) {
  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("customers:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.tier !== "all") where.tier = query.tier;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { name: { [Op.like]: term } },
            { email: { [Op.like]: term } },
            { phone: { [Op.like]: term } },
            { city: { [Op.like]: term } },
          ],
        });
      }

      const { rows, count } = await Customer.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      const ids = rows.map((customer) => customer.id);
      const stats = ids.length
        ? await Order.findAll({
            attributes: [
              "customerId",
              [fn("COUNT", col("id")), "ordersCount"],
              [fn("SUM", col("total")), "totalSpent"],
              [fn("MAX", col("placed_at")), "lastOrderAt"],
            ],
            where: { customerId: { [Op.in]: ids } },
            group: ["customerId"],
            raw: true,
          })
        : [];

      const statsById = new Map(
        stats.map((row) => {
          const record = row as unknown as {
            customerId: number;
            ordersCount: number;
            totalSpent: number;
            lastOrderAt: string | null;
          };
          return [Number(record.customerId), record];
        }),
      );

      const data = rows.map((customer) => {
        const stat = statsById.get(customer.id);
        return {
          ...customer.get({ plain: true }),
          ordersCount: Number(stat?.ordersCount ?? 0),
          totalSpent: Number(stat?.totalSpent ?? 0),
          lastOrderAt: stat?.lastOrderAt ?? null,
        };
      });

      return sendOk(reply, data, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("customers:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const customer = await findOrFail(Customer.findByPk(id), "العميل غير موجود");

      const [totals, recentOrders] = await Promise.all([
        Order.findOne({
          attributes: [
            [fn("COUNT", col("id")), "ordersCount"],
            [fn("SUM", col("total")), "totalSpent"],
            [fn("AVG", col("total")), "averageOrder"],
          ],
          where: { customerId: customer.id },
          raw: true,
        }) as unknown as Promise<{
          ordersCount: number;
          totalSpent: number | null;
          averageOrder: number | null;
        } | null>,
        Order.findAll({
          where: { customerId: customer.id },
          order: [["placedAt", "DESC"]],
          limit: 10,
        }),
      ]);

      return sendOk(reply, {
        ...customer.get({ plain: true }),
        ordersCount: Number(totals?.ordersCount ?? 0),
        totalSpent: Number(totals?.totalSpent ?? 0),
        averageOrder: Number(totals?.averageOrder ?? 0),
        recentOrders,
      });
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("customers:write")] },
    async (request, reply) => {
      const body = parseInput(writeSchema, request.body);
      const customer = await Customer.create({
        ...body,
        email: body.email.toLowerCase().trim(),
        address: body.address ?? null,
        notes: body.notes ?? null,
      });
      return sendCreated(reply, customer);
    },
  );

  app.patch(
    "/:id",
    { preHandler: [authenticate, requirePermission("customers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const customer = await findOrFail(Customer.findByPk(id), "العميل غير موجود");

      const patch: Record<string, unknown> = { ...body };
      if (body.email) patch.email = body.email.toLowerCase().trim();
      await customer.update(patch);
      return sendOk(reply, customer);
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("customers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const customer = await findOrFail(Customer.findByPk(id), "العميل غير موجود");

      const ordersCount = await Order.count({ where: { customerId: customer.id } });
      if (ordersCount > 0) {
        throw new AppError(409, "CUSTOMER_HAS_ORDERS", "لا يمكن حذف عميل لديه طلبات مسجلة");
      }

      await customer.destroy();
      return sendOk(reply, { id: customer.id, deleted: true });
    },
  );

  app.get(
    "/:id/lifetime-value",
    { preHandler: [authenticate, requirePermission("customers:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const rows = await Order.findAll({
        attributes: [
          [literal("DATE_FORMAT(placed_at, '%Y-%m')"), "month"],
          [fn("SUM", col("total")), "total"],
          [fn("COUNT", col("id")), "orders"],
        ],
        where: { customerId: Number(id) },
        group: [groupLiteral("DATE_FORMAT(placed_at, '%Y-%m')")],
        order: [[literal("month"), "ASC"]],
        raw: true,
      });
      return sendOk(reply, rows);
    },
  );
}

