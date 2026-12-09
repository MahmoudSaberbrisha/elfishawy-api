import type { FastifyInstance } from "fastify";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import { Customer, Product, Review } from "../../db/models";
import { REVIEW_STATUSES } from "../../db/models/marketing";
import { findOrFail, money, paginationMeta, paginationSchema, parseInput, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  status: z.enum(["all", ...REVIEW_STATUSES]).default("all"),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

const statusSchema = z.object({ status: z.enum(REVIEW_STATUSES) });
const replySchema = z.object({ reply: z.string().trim().min(2, "نص الرد مطلوب").max(1000) });

export default async function reviewsRoutes(app: FastifyInstance) {
  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("reviews:view")] },
    async (_request, reply) => {
      const grouped = (await Review.findAll({
        attributes: ["status", [fn("COUNT", col("id")), "count"]],
        group: ["status"],
        raw: true,
      })) as unknown as Array<{ status: string; count: number }>;

      const average = (await Review.findOne({
        attributes: [[fn("AVG", col("rating")), "avg"]],
        where: { status: "published" },
        raw: true,
      })) as unknown as { avg: number | null } | null;

      const byStatus = Object.fromEntries(grouped.map((row) => [row.status, Number(row.count)]));

      return sendOk(reply, {
        total: grouped.reduce((sum, row) => sum + Number(row.count), 0),
        pending: byStatus.pending ?? 0,
        published: byStatus.published ?? 0,
        rejected: byStatus.rejected ?? 0,
        averageRating: money(Number(average?.avg ?? 0)),
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("reviews:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.status !== "all") where.status = query.status;
      if (query.rating) where.rating = query.rating;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { title: { [Op.like]: term } },
            { body: { [Op.like]: term } },
            { "$customer.name$": { [Op.like]: term } },
            { "$product.name$": { [Op.like]: term } },
          ],
        });
      }

      const { rows, count } = await Review.findAndCountAll({
        where,
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name", "tier"] },
          { model: Product, as: "product", attributes: ["id", "name", "sku", "imageUrl"] },
        ],
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
        distinct: true,
        subQuery: false,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.patch(
    "/:id/status",
    { preHandler: [authenticate, requirePermission("reviews:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(statusSchema, request.body);
      const review = await findOrFail(Review.findByPk(id), "المراجعة غير موجودة");
      await review.update({ status: body.status });
      logActivity({
        request,
        action: "review.moderate",
        entity: "review",
        entityId: review.id,
        summary: `تقييم ${body.status === "published" ? "نُشر" : body.status === "rejected" ? "رُفض" : "أُرجع"} — ${review.rating}★ «${review.title}»`,
        details: { status: body.status, rating: review.rating },
      });

      const messages: Record<string, string> = {
        published: "تم نشر المراجعة",
        rejected: "تم رفض المراجعة",
        pending: "تم إرجاع المراجعة للمراجعة",
      };
      return sendOk(reply, { review, message: messages[body.status] });
    },
  );

  app.patch(
    "/:id/reply",
    { preHandler: [authenticate, requirePermission("reviews:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(replySchema, request.body);
      const review = await findOrFail(Review.findByPk(id), "المراجعة غير موجودة");
      await review.update({ reply: body.reply, repliedAt: new Date() });
      logActivity({
        request,
        action: "review.reply",
        entity: "review",
        entityId: review.id,
        summary: `رد على تقييم «${review.title}»`,
      });
      return sendOk(reply, { review, message: "تم إرسال الرد" });
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("reviews:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const review = await findOrFail(Review.findByPk(id), "المراجعة غير موجودة");
      await review.destroy();
      return sendOk(reply, { id: review.id, deleted: true });
    },
  );

  app.get(
    "/products/:productId/rating",
    { preHandler: [authenticate, requirePermission("reviews:view")] },
    async (request, reply) => {
      const { productId } = request.params as { productId: string };
      const rows = await Review.findAll({
        attributes: ["rating", [fn("COUNT", col("id")), "count"]],
        where: { productId: Number(productId), status: "published" },
        group: ["rating"],
        order: [[literal("rating"), "DESC"]],
        raw: true,
      });
      return sendOk(reply, rows);
    },
  );
}
