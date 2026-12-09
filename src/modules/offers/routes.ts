import type { FastifyInstance } from "fastify";
import { Op } from "sequelize";
import { z } from "zod";
import { Offer } from "../../db/models";
import { OFFER_STATUSES, OFFER_TYPES } from "../../db/models/marketing";
import { AppError } from "../../lib/errors";
import { findOrFail, paginationMeta, paginationSchema, parseInput, sendCreated, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  status: z.enum(["all", ...OFFER_STATUSES]).default("all"),
});

const writeSchema = z.object({
  title: z.string().trim().min(2, "عنوان العرض مطلوب"),
  code: z
    .string()
    .trim()
    .min(3, "كود الخصم مطلوب")
    .regex(/^[A-Za-z0-9_-]+$/, "الكود بحروف إنجليزية وأرقام فقط"),
  type: z.enum(OFFER_TYPES).default("percentage"),
  value: z.coerce.number().min(0).default(0),
  minOrder: z.coerce.number().min(0).default(0),
  usageLimit: z.coerce.number().int().min(0).default(0),
  status: z.enum(OFFER_STATUSES).default("active"),
  startsAt: z.string().datetime("تاريخ البداية غير صحيح"),
  endsAt: z.string().datetime("تاريخ النهاية غير صحيح"),
  description: z.string().trim().max(500).default(""),
});

const updateSchema = writeSchema.partial();

const toggleSchema = z.object({ active: z.boolean() });

export default async function offersRoutes(app: FastifyInstance) {
  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("offers:view")] },
    async (_request, reply) => {
      const offers = await Offer.findAll({ attributes: ["status", "revenue", "usage"], raw: true });
      const byStatus = offers.reduce<Record<string, number>>((acc, offer) => {
        acc[offer.status] = (acc[offer.status] ?? 0) + 1;
        return acc;
      }, {});

      return sendOk(reply, {
        total: offers.length,
        byStatus,
        redemptions: offers.reduce((sum, offer) => sum + Number(offer.usage), 0),
        revenue: offers.reduce((sum, offer) => sum + Number(offer.revenue), 0),
      });
    },
  );

  app.get(
    "/validate",
    { preHandler: [authenticate, requirePermission("offers:view")] },
    async (request, reply) => {
      const { code, subtotal } = parseInput(
        z.object({
          code: z.string().trim().min(2),
          subtotal: z.coerce.number().min(0).default(0),
        }),
        request.query,
      );

      const offer = await Offer.findOne({ where: { code: code.toUpperCase() } });
      if (!offer) throw AppError.notFound("كود الخصم غير موجود");
      if (offer.status !== "active") throw AppError.badRequest("هذا العرض غير نشط حالياً");

      const now = new Date();
      if (now < offer.startsAt || now > offer.endsAt) {
        throw AppError.badRequest("هذا العرض خارج فترة الصلاحية");
      }
      if (offer.usageLimit > 0 && offer.usage >= offer.usageLimit) {
        throw AppError.badRequest("تم استهلاك حد استخدام هذا العرض");
      }
      if (subtotal < offer.minOrder) {
        throw AppError.badRequest(`الحد الأدنى للطلب ${offer.minOrder} ج.م.`);
      }

      const discount =
        offer.type === "percentage"
          ? Math.round((subtotal * offer.value) / 100 * 100) / 100
          : offer.type === "fixed"
            ? Math.min(offer.value, subtotal)
            : 0;

      return sendOk(reply, {
        offer: { id: offer.id, code: offer.code, type: offer.type, value: offer.value },
        discount,
        freeShipping: offer.type === "free_shipping",
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("offers:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.status !== "all") where.status = query.status;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [{ title: { [Op.like]: term } }, { code: { [Op.like]: term } }],
        });
      }

      const { rows, count } = await Offer.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const body = parseInput(writeSchema, request.body);
      const code = body.code.toUpperCase();

      const duplicate = await Offer.findOne({ where: { code } });
      if (duplicate) throw AppError.conflict("كود الخصم مستخدم بالفعل");

      if (new Date(body.endsAt) <= new Date(body.startsAt)) {
        throw AppError.badRequest("تاريخ النهاية يجب أن يكون بعد تاريخ البداية");
      }

      const offer = await Offer.create({
        ...body,
        code,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
      });
      logActivity({
        request,
        action: "offer.create",
        entity: "offer",
        entityId: offer.id,
        summary: `إنشاء عرض «${offer.title}» بكود ${offer.code}`,
        details: { code: offer.code, type: offer.type, value: Number(offer.value) },
      });
      return sendCreated(reply, offer);
    },
  );

  app.patch(
    "/:id",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const offer = await findOrFail(Offer.findByPk(id), "العرض غير موجود");

      const patch: Record<string, unknown> = { ...body };
      if (body.code) patch.code = body.code.toUpperCase();
      if (body.startsAt) patch.startsAt = new Date(body.startsAt);
      if (body.endsAt) patch.endsAt = new Date(body.endsAt);

      await offer.update(patch);
      logActivity({
        request,
        action: "offer.update",
        entity: "offer",
        entityId: offer.id,
        summary: `تعديل عرض «${offer.title}» (${offer.code})`,
        details: { changed: Object.keys(patch) },
      });
      return sendOk(reply, offer);
    },
  );

  app.patch(
    "/:id/toggle",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const { active } = parseInput(toggleSchema, request.body);
      const offer = await findOrFail(Offer.findByPk(id), "العرض غير موجود");

      await offer.update({ status: active ? "active" : "paused" });
      logActivity({
        request,
        action: active ? "offer.activate" : "offer.pause",
        entity: "offer",
        entityId: offer.id,
        summary: `${active ? "تفعيل" : "إيقاف"} عرض «${offer.title}» (${offer.code})`,
      });
      return sendOk(reply, {
        offer,
        message: active ? "تم تفعيل العرض" : "تم إيقاف العرض مؤقتاً",
      });
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const offer = await findOrFail(Offer.findByPk(id), "العرض غير موجود");
      await offer.destroy();
      logActivity({
        request,
        action: "offer.delete",
        entity: "offer",
        entityId: offer.id,
        summary: `حذف عرض «${offer.title}» (${offer.code})`,
      });
      return sendOk(reply, { id: offer.id, deleted: true });
    },
  );
}
