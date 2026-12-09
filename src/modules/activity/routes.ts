import type { FastifyInstance } from "fastify";
import { Op } from "sequelize";
import { z } from "zod";
import { ActivityLog } from "../../db/models";
import { paginationMeta, paginationSchema, parseInput, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  level: z.enum(["all", "info", "warning", "error"]).default("all"),
  entity: z.string().trim().max(60).optional(),
});

export default async function activityRoutes(app: FastifyInstance) {
  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("users:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};

      if (query.level !== "all") where.level = query.level;
      if (query.entity) where.entity = query.entity;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { summary: { [Op.like]: term } },
            { actorName: { [Op.like]: term } },
            { actorEmail: { [Op.like]: term } },
            { action: { [Op.like]: term } },
            { entityId: { [Op.like]: term } },
          ],
        });
      }

      const { rows, count } = await ActivityLog.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );
}
