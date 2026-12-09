"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = activityRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    level: zod_1.z.enum(["all", "info", "warning", "error"]).default("all"),
    entity: zod_1.z.string().trim().max(60).optional(),
});
async function activityRoutes(app) {
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("users:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.level !== "all")
            where.level = query.level;
        if (query.entity)
            where.entity = query.entity;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { summary: { [sequelize_1.Op.like]: term } },
                    { actorName: { [sequelize_1.Op.like]: term } },
                    { actorEmail: { [sequelize_1.Op.like]: term } },
                    { action: { [sequelize_1.Op.like]: term } },
                    { entityId: { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        const { rows, count } = await models_1.ActivityLog.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
}
//# sourceMappingURL=routes.js.map