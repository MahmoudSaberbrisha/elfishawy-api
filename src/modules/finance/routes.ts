import type { FastifyInstance } from "fastify";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import { Transaction } from "../../db/models";
import { TRANSACTION_TYPES } from "../../db/models/ops";
import { findOrFail, groupLiteral, money, paginationMeta, paginationSchema, parseInput, sendCreated, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";

const listSchema = paginationSchema.extend({
  type: z.enum(["all", ...TRANSACTION_TYPES]).default("all"),
  q: z.string().trim().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

const createSchema = z.object({
  type: z.enum(TRANSACTION_TYPES),
  title: z.string().trim().min(2, "وصف الحركة مطلوب"),
  category: z.string().trim().min(2, "التصنيف مطلوب"),
  amount: z.coerce.number().min(0.01, "المبلغ يجب أن يكون أكبر من صفر"),
  reference: z.string().trim().max(60).optional(),
  method: z.string().trim().max(60).default("cod"),
  occurredAt: z.string().datetime().optional(),
});

export default async function financeRoutes(app: FastifyInstance) {
  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("finance:view")] },
    async (request, reply) => {
      const { days } = parseInput(z.object({ days: z.coerce.number().int().min(7).max(180).default(30) }), request.query);

      const [totals, monthly, breakdown, daily] = await Promise.all([
        Transaction.findOne({
          attributes: [
            [fn("SUM", literal("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
            [fn("SUM", literal("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
            [fn("COUNT", col("id")), "count"],
          ],
          raw: true,
        }) as unknown as Promise<{ income: number | null; expense: number | null; count: number } | null>,
        Transaction.findAll({
          attributes: [
            [literal("DATE_FORMAT(occurred_at, '%Y-%m')"), "month"],
            [fn("SUM", literal("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
            [fn("SUM", literal("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
          ],
          group: [groupLiteral("DATE_FORMAT(occurred_at, '%Y-%m')")],
          order: [[literal("month"), "ASC"]],
          limit: 12,
          raw: true,
        }),
        Transaction.findAll({
          attributes: [
            "category",
            [fn("SUM", col("amount")), "amount"],
            [fn("COUNT", col("id")), "count"],
          ],
          where: { type: "expense" },
          group: ["category"],
          order: [[literal("amount"), "DESC"]],
          raw: true,
        }),
        Transaction.findAll({
          attributes: [
            [literal("DATE(occurred_at)"), "day"],
            [fn("SUM", literal("CASE WHEN type = 'income' THEN amount ELSE 0 END")), "income"],
            [fn("SUM", literal("CASE WHEN type = 'expense' THEN amount ELSE 0 END")), "expense"],
          ],
          where: {
            occurredAt: { [Op.gte]: new Date(Date.now() - days * 24 * 60 * 60 * 1000) },
          },
          group: [groupLiteral("DATE(occurred_at)")],
          order: [[literal("day"), "ASC"]],
          raw: true,
        }),
      ]);

      const income = Number(totals?.income ?? 0);
      const expense = Number(totals?.expense ?? 0);

      return sendOk(reply, {
        income: money(income),
        expense: money(expense),
        net: money(income - expense),
        margin: income > 0 ? money(((income - expense) / income) * 100) : 0,
        transactions: Number(totals?.count ?? 0),
        monthly: (monthly as unknown as Array<{ month: string; income: number; expense: number }>).map(
          (row) => ({
            month: row.month,
            income: money(Number(row.income)),
            expense: money(Number(row.expense)),
            net: money(Number(row.income) - Number(row.expense)),
          }),
        ),
        expenseBreakdown: (
          breakdown as unknown as Array<{ category: string; amount: number; count: number }>
        ).map((row) => ({
          category: row.category,
          amount: money(Number(row.amount)),
          count: Number(row.count),
        })),
        cashflow: (daily as unknown as Array<{ day: string; income: number; expense: number }>).map(
          (row) => ({
            day: row.day,
            income: money(Number(row.income)),
            expense: money(Number(row.expense)),
          }),
        ),
      });
    },
  );

  app.get(
    "/transactions",
    { preHandler: [authenticate, requirePermission("finance:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.type !== "all") where.type = query.type;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { title: { [Op.like]: term } },
            { category: { [Op.like]: term } },
            { reference: { [Op.like]: term } },
          ],
        });
      }
      if (query.from || query.to) {
        where.occurredAt = {
          ...(query.from ? { [Op.gte]: new Date(query.from) } : {}),
          ...(query.to ? { [Op.lte]: new Date(query.to) } : {}),
        };
      }

      const { rows, count } = await Transaction.findAndCountAll({
        where,
        order: [["occurredAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.post(
    "/transactions",
    { preHandler: [authenticate, requirePermission("finance:write")] },
    async (request, reply) => {
      const body = parseInput(createSchema, request.body);
      const transaction = await Transaction.create({
        type: body.type,
        title: body.title,
        category: body.category,
        amount: body.amount,
        reference: body.reference ?? `TRX-${Date.now().toString().slice(-8)}`,
        method: body.method,
        occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
      });

      return sendCreated(reply, transaction);
    },
  );

  app.delete(
    "/transactions/:id",
    { preHandler: [authenticate, requirePermission("finance:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const transaction = await findOrFail(Transaction.findByPk(id), "الحركة غير موجودة");
      await transaction.destroy();
      return sendOk(reply, { id: transaction.id, deleted: true });
    },
  );
}

