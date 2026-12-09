import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { HeroSlide } from "../../db/models";
import { AppError } from "../../lib/errors";
import { findOrFail, parseInput, sendCreated, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";
import { env } from "../../config/env";

const writeSchema = z.object({
  kicker: z.string().trim().max(80).default(""),
  title: z.string().trim().min(2, "عنوان الشريحة مطلوب").max(160),
  accent: z.string().trim().max(120).default(""),
  description: z.string().trim().max(300).default(""),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  ctaText: z.string().trim().max(60).default("تسوق الآن"),
  ctaLink: z.string().trim().max(200).default("/shop"),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

const updateSchema = writeSchema.partial();

export default async function slidesRoutes(app: FastifyInstance) {
  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("offers:view")] },
    async (_request, reply) => {
      const slides = await HeroSlide.findAll({ order: [["sortOrder", "ASC"], ["id", "ASC"]] });
      return sendOk(reply, slides);
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const body = parseInput(writeSchema, request.body);
      const slide = await HeroSlide.create(body);
      logActivity({
        request,
        action: "slide.create",
        entity: "slide",
        entityId: slide.id,
        summary: `إضافة شريحة رئيسية «${slide.title}»`,
      });
      return sendCreated(reply, slide);
    },
  );

  app.post(
    "/upload-image",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const data = await request.file();
      if (!data) throw AppError.badRequest("لم يتم اختيار صورة");

      const file = data.file;
      const ext = path.extname(data.filename).toLowerCase();
      const allowed = [".jpg", ".jpeg", ".png", ".webp"];
      if (!allowed.includes(ext)) {
        throw AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp)");
      }

      const uploadDir = path.join(env.uploadsDir, "slides");
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
      }

      const filename = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}${ext}`;
      const filePath = path.join(uploadDir, filename);

      const stream = fs.createWriteStream(filePath);
      file.pipe(stream);

      await new Promise((resolve, reject) => {
        stream.on("finish", () => resolve(undefined));
        stream.on("error", reject);
      });

      const configured = env.API_BASE_URL;
      const host = request.hostname;
      const isLocalConfigured = /localhost|127\.0\.0\.1/.test(configured);
      const isLocalHost = /localhost|127\.0\.0\.1/.test(host);
      const baseUrl = isLocalConfigured && host && !isLocalHost
        ? `${request.protocol}://${host}`
        : configured;
      const imageUrl = `${baseUrl}/uploads/slides/${filename}`;

      return reply.send({
        success: true,
        data: { imageUrl, filename },
      });
    },
  );

  app.patch(
    "/:id",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const slide = await findOrFail(HeroSlide.findByPk(id), "الشريحة غير موجودة");
      await slide.update(body);
      logActivity({
        request,
        action: "slide.update",
        entity: "slide",
        entityId: slide.id,
        summary: `تعديل شريحة «${slide.title}»`,
        details: { changed: Object.keys(body) },
      });
      return sendOk(reply, slide);
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("offers:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const slide = await findOrFail(HeroSlide.findByPk(id), "الشريحة غير موجودة");
      await slide.destroy();
      logActivity({
        request,
        action: "slide.delete",
        entity: "slide",
        entityId: slide.id,
        summary: `حذف شريحة «${slide.title}»`,
      });
      return sendOk(reply, { id: slide.id, deleted: true });
    },
  );
}
