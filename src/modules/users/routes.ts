import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { Op } from "sequelize";
import { z } from "zod";
import { Role, User, USER_STATUSES } from "../../db/models/user";
import { AppError } from "../../lib/errors";
import {
  findOrFail,
  paginationMeta,
  paginationSchema,
  parseInput,
  sendCreated,
  sendOk,
} from "../../lib/http";
import { invalidatePermissionCache } from "../../plugins/auth";
import { authenticate, requirePermission } from "../../plugins/auth";
import { PERMISSIONS, ROLE_KEYS, isValidPermission } from "../../lib/permissions";
import { logActivity } from "../../lib/activity";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  status: z.enum(["all", ...USER_STATUSES]).default("all"),
});

const createSchema = z.object({
  name: z.string().trim().min(2, "الاسم مطلوب"),
  email: z.string().email("بريد إلكتروني غير صحيح"),
  roleKey: z.enum(ROLE_KEYS),
  password: z.string().min(8, "كلمة المرور 8 أحرف على الأقل").optional(),
  phone: z.string().trim().max(30).optional(),
  status: z.enum(USER_STATUSES).default("active"),
});

const updateSchema = z.object({
  name: z.string().trim().min(2).optional(),
  roleKey: z.enum(ROLE_KEYS).optional(),
  status: z.enum(USER_STATUSES).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  password: z.string().min(8, "كلمة المرور 8 أحرف على الأقل").optional(),
});

const permissionUpdateSchema = z.object({
  permissions: z.array(z.string()).refine(
    (values) => values.every(isValidPermission),
    "قائمة الصلاحيات تحتوي على قيمة غير معروفة",
  ),
});

export default async function usersRoutes(app: FastifyInstance) {
  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("users:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.status !== "all") where.status = query.status;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [{ name: { [Op.like]: term } }, { email: { [Op.like]: term } }],
        });
      }

      const { rows, count } = await User.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.get(
    "/roles",
    { preHandler: [authenticate, requirePermission("users:view")] },
    async (_request, reply) => {
      const roles = await Role.findAll({ order: [["id", "ASC"]] });
      const counts = await User.findAll({ attributes: ["roleKey"] });
      const membersByRole = counts.reduce<Record<string, number>>((acc, user) => {
        acc[user.roleKey] = (acc[user.roleKey] ?? 0) + 1;
        return acc;
      }, {});

      return sendOk(reply, {
        catalog: PERMISSIONS,
        roles: roles.map((role) => ({
          key: role.key,
          name: role.name,
          description: role.description,
          permissions: role.permissions,
          membersCount: membersByRole[role.key] ?? 0,
        })),
      });
    },
  );

  app.put(
    "/roles/:key/permissions",
    { preHandler: [authenticate, requirePermission("users:write")] },
    async (request, reply) => {
      const { key } = request.params as { key: string };
      const { permissions } = parseInput(permissionUpdateSchema, request.body);

      if (key === "owner") {
        throw AppError.badRequest("دور المالك يملك كل الصلاحيات دائماً ولا يمكن تعديله");
      }

      const role = await findOrFail(Role.findOne({ where: { key } }), "الدور غير موجود");
      await role.update({ permissions });
      invalidatePermissionCache(role.key);
      logActivity({
        request,
        action: "user.role_permissions",
        entity: "role",
        entityId: role.key,
        summary: `تعديل صلاحيات دور «${role.name}» (${permissions.length} صلاحية)`,
      });

      return sendOk(reply, {
        key: role.key,
        name: role.name,
        permissions: role.permissions,
      });
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("users:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = await findOrFail(User.findByPk(id), "العضو غير موجود");
      return sendOk(reply, user);
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("users:write")] },
    async (request, reply) => {
      const body = parseInput(createSchema, request.body);
      const email = body.email.toLowerCase().trim();

      const existing = await User.findOne({ where: { email } });
      if (existing) throw AppError.conflict("هذا البريد الإلكتروني مستخدم بالفعل");

      const plainPassword = body.password ?? `Galary@${Math.random().toString(36).slice(2, 8)}`;
      const user = await User.create({
        name: body.name,
        email,
        roleKey: body.roleKey,
        status: body.status,
        phone: body.phone ?? null,
        passwordHash: await bcrypt.hash(plainPassword, 10),
        lastActiveAt: null,
      });

      logActivity({
        request,
        action: "user.create",
        entity: "user",
        entityId: user.id,
        summary: `إضافة عضو جديد «${user.name}» (${user.email}) بدور ${user.roleKey}`,
      });
      return sendCreated(reply, {
        user,
        temporaryPassword: body.password ? null : plainPassword,
      });
    },
  );

  app.patch(
    "/:id",
    { preHandler: [authenticate, requirePermission("users:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const user = await findOrFail(User.scope("withSecret").findByPk(id), "العضو غير موجود");

      if (user.roleKey === "owner" && body.roleKey && body.roleKey !== "owner") {
        throw AppError.badRequest("لا يمكن تغيير دور مالك المتجر");
      }

      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.roleKey !== undefined) patch.roleKey = body.roleKey;
      if (body.status !== undefined) patch.status = body.status;
      if (body.phone !== undefined) patch.phone = body.phone;
      if (body.password) patch.passwordHash = await bcrypt.hash(body.password, 10);

      await user.update(patch);
      invalidatePermissionCache(body.roleKey);
      logActivity({
        request,
        action: "user.update",
        entity: "user",
        entityId: user.id,
        summary: `تعديل عضو «${user.name}» (${user.email})`,
        details: { changed: Object.keys(patch) },
      });

      const json = user.get({ plain: true }) as Record<string, unknown>;
      delete json.passwordHash;
      return sendOk(reply, json);
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("users:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = await findOrFail(User.findByPk(id), "العضو غير موجود");

      if (user.roleKey === "owner") throw AppError.badRequest("لا يمكن حذف مالك المتجر");
      if (user.id === request.authUser!.id) throw AppError.badRequest("لا يمكنك حذف حسابك الحالي");

      await user.destroy();
      logActivity({
        request,
        action: "user.delete",
        entity: "user",
        entityId: user.id,
        summary: `حذف عضو «${user.name}» (${user.email})`,
      });
      return sendOk(reply, { id: Number(id), deleted: true });
    },
  );
}
