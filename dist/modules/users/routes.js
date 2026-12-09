"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = usersRoutes;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const user_1 = require("../../db/models/user");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const auth_2 = require("../../plugins/auth");
const permissions_1 = require("../../lib/permissions");
const activity_1 = require("../../lib/activity");
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(["all", ...user_1.USER_STATUSES]).default("all"),
});
const createSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "الاسم مطلوب"),
    email: zod_1.z.string().email("بريد إلكتروني غير صحيح"),
    roleKey: zod_1.z.enum(permissions_1.ROLE_KEYS),
    password: zod_1.z.string().min(8, "كلمة المرور 8 أحرف على الأقل").optional(),
    phone: zod_1.z.string().trim().max(30).optional(),
    status: zod_1.z.enum(user_1.USER_STATUSES).default("active"),
});
const updateSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2).optional(),
    roleKey: zod_1.z.enum(permissions_1.ROLE_KEYS).optional(),
    status: zod_1.z.enum(user_1.USER_STATUSES).optional(),
    phone: zod_1.z.string().trim().max(30).nullable().optional(),
    password: zod_1.z.string().min(8, "كلمة المرور 8 أحرف على الأقل").optional(),
});
const permissionUpdateSchema = zod_1.z.object({
    permissions: zod_1.z.array(zod_1.z.string()).refine((values) => values.every(permissions_1.isValidPermission), "قائمة الصلاحيات تحتوي على قيمة غير معروفة"),
});
async function usersRoutes(app) {
    app.get("/", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.status !== "all")
            where.status = query.status;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [{ name: { [sequelize_1.Op.like]: term } }, { email: { [sequelize_1.Op.like]: term } }],
            });
        }
        const { rows, count } = await user_1.User.findAndCountAll({
            where,
            order: [["createdAt", "DESC"]],
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/roles", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:view")] }, async (_request, reply) => {
        const roles = await user_1.Role.findAll({ order: [["id", "ASC"]] });
        const counts = await user_1.User.findAll({ attributes: ["roleKey"] });
        const membersByRole = counts.reduce((acc, user) => {
            acc[user.roleKey] = (acc[user.roleKey] ?? 0) + 1;
            return acc;
        }, {});
        return (0, http_1.sendOk)(reply, {
            catalog: permissions_1.PERMISSIONS,
            roles: roles.map((role) => ({
                key: role.key,
                name: role.name,
                description: role.description,
                permissions: role.permissions,
                membersCount: membersByRole[role.key] ?? 0,
            })),
        });
    });
    app.put("/roles/:key/permissions", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:write")] }, async (request, reply) => {
        const { key } = request.params;
        const { permissions } = (0, http_1.parseInput)(permissionUpdateSchema, request.body);
        if (key === "owner") {
            throw errors_1.AppError.badRequest("دور المالك يملك كل الصلاحيات دائماً ولا يمكن تعديله");
        }
        const role = await (0, http_1.findOrFail)(user_1.Role.findOne({ where: { key } }), "الدور غير موجود");
        await role.update({ permissions });
        (0, auth_1.invalidatePermissionCache)(role.key);
        (0, activity_1.logActivity)({
            request,
            action: "user.role_permissions",
            entity: "role",
            entityId: role.key,
            summary: `تعديل صلاحيات دور «${role.name}» (${permissions.length} صلاحية)`,
        });
        return (0, http_1.sendOk)(reply, {
            key: role.key,
            name: role.name,
            permissions: role.permissions,
        });
    });
    app.get("/:id", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:view")] }, async (request, reply) => {
        const { id } = request.params;
        const user = await (0, http_1.findOrFail)(user_1.User.findByPk(id), "العضو غير موجود");
        return (0, http_1.sendOk)(reply, user);
    });
    app.post("/", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(createSchema, request.body);
        const email = body.email.toLowerCase().trim();
        const existing = await user_1.User.findOne({ where: { email } });
        if (existing)
            throw errors_1.AppError.conflict("هذا البريد الإلكتروني مستخدم بالفعل");
        const plainPassword = body.password ?? `Galary@${Math.random().toString(36).slice(2, 8)}`;
        const user = await user_1.User.create({
            name: body.name,
            email,
            roleKey: body.roleKey,
            status: body.status,
            phone: body.phone ?? null,
            passwordHash: await bcryptjs_1.default.hash(plainPassword, 10),
            lastActiveAt: null,
        });
        (0, activity_1.logActivity)({
            request,
            action: "user.create",
            entity: "user",
            entityId: user.id,
            summary: `إضافة عضو جديد «${user.name}» (${user.email}) بدور ${user.roleKey}`,
        });
        return (0, http_1.sendCreated)(reply, {
            user,
            temporaryPassword: body.password ? null : plainPassword,
        });
    });
    app.patch("/:id", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const user = await (0, http_1.findOrFail)(user_1.User.scope("withSecret").findByPk(id), "العضو غير موجود");
        if (user.roleKey === "owner" && body.roleKey && body.roleKey !== "owner") {
            throw errors_1.AppError.badRequest("لا يمكن تغيير دور مالك المتجر");
        }
        const patch = {};
        if (body.name !== undefined)
            patch.name = body.name;
        if (body.roleKey !== undefined)
            patch.roleKey = body.roleKey;
        if (body.status !== undefined)
            patch.status = body.status;
        if (body.phone !== undefined)
            patch.phone = body.phone;
        if (body.password)
            patch.passwordHash = await bcryptjs_1.default.hash(body.password, 10);
        await user.update(patch);
        (0, auth_1.invalidatePermissionCache)(body.roleKey);
        (0, activity_1.logActivity)({
            request,
            action: "user.update",
            entity: "user",
            entityId: user.id,
            summary: `تعديل عضو «${user.name}» (${user.email})`,
            details: { changed: Object.keys(patch) },
        });
        const json = user.get({ plain: true });
        delete json.passwordHash;
        return (0, http_1.sendOk)(reply, json);
    });
    app.delete("/:id", { preHandler: [auth_2.authenticate, (0, auth_2.requirePermission)("users:write")] }, async (request, reply) => {
        const { id } = request.params;
        const user = await (0, http_1.findOrFail)(user_1.User.findByPk(id), "العضو غير موجود");
        if (user.roleKey === "owner")
            throw errors_1.AppError.badRequest("لا يمكن حذف مالك المتجر");
        if (user.id === request.authUser.id)
            throw errors_1.AppError.badRequest("لا يمكنك حذف حسابك الحالي");
        await user.destroy();
        (0, activity_1.logActivity)({
            request,
            action: "user.delete",
            entity: "user",
            entityId: user.id,
            summary: `حذف عضو «${user.name}» (${user.email})`,
        });
        return (0, http_1.sendOk)(reply, { id: Number(id), deleted: true });
    });
}
//# sourceMappingURL=routes.js.map