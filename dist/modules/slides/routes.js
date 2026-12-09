"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = slidesRoutes;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const zod_1 = require("zod");
const models_1 = require("../../db/models");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const env_1 = require("../../config/env");
const writeSchema = zod_1.z.object({
    kicker: zod_1.z.string().trim().max(80).default(""),
    title: zod_1.z.string().trim().min(2, "عنوان الشريحة مطلوب").max(160),
    accent: zod_1.z.string().trim().max(120).default(""),
    description: zod_1.z.string().trim().max(300).default(""),
    imageUrl: zod_1.z.string().trim().max(500).nullable().optional(),
    ctaText: zod_1.z.string().trim().max(60).default("تسوق الآن"),
    ctaLink: zod_1.z.string().trim().max(200).default("/shop"),
    sortOrder: zod_1.z.coerce.number().int().default(0),
    isActive: zod_1.z.boolean().default(true),
});
const updateSchema = writeSchema.partial();
async function slidesRoutes(app) {
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:view")] }, async (_request, reply) => {
        const slides = await models_1.HeroSlide.findAll({ order: [["sortOrder", "ASC"], ["id", "ASC"]] });
        return (0, http_1.sendOk)(reply, slides);
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(writeSchema, request.body);
        const slide = await models_1.HeroSlide.create(body);
        (0, activity_1.logActivity)({
            request,
            action: "slide.create",
            entity: "slide",
            entityId: slide.id,
            summary: `إضافة شريحة رئيسية «${slide.title}»`,
        });
        return (0, http_1.sendCreated)(reply, slide);
    });
    app.post("/upload-image", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const data = await request.file();
        if (!data)
            throw errors_1.AppError.badRequest("لم يتم اختيار صورة");
        const file = data.file;
        const ext = node_path_1.default.extname(data.filename).toLowerCase();
        const allowed = [".jpg", ".jpeg", ".png", ".webp"];
        if (!allowed.includes(ext)) {
            throw errors_1.AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp)");
        }
        const uploadDir = node_path_1.default.join(env_1.env.uploadsDir, "slides");
        if (!node_fs_1.default.existsSync(uploadDir)) {
            node_fs_1.default.mkdirSync(uploadDir, { recursive: true });
        }
        const filename = `${Date.now()}-${Math.round(Math.random() * 1_000_000)}${ext}`;
        const filePath = node_path_1.default.join(uploadDir, filename);
        const stream = node_fs_1.default.createWriteStream(filePath);
        file.pipe(stream);
        await new Promise((resolve, reject) => {
            stream.on("finish", () => resolve(undefined));
            stream.on("error", reject);
        });
        const configured = env_1.env.API_BASE_URL;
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
    });
    app.patch("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const slide = await (0, http_1.findOrFail)(models_1.HeroSlide.findByPk(id), "الشريحة غير موجودة");
        await slide.update(body);
        (0, activity_1.logActivity)({
            request,
            action: "slide.update",
            entity: "slide",
            entityId: slide.id,
            summary: `تعديل شريحة «${slide.title}»`,
            details: { changed: Object.keys(body) },
        });
        return (0, http_1.sendOk)(reply, slide);
    });
    app.delete("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("offers:write")] }, async (request, reply) => {
        const { id } = request.params;
        const slide = await (0, http_1.findOrFail)(models_1.HeroSlide.findByPk(id), "الشريحة غير موجودة");
        await slide.destroy();
        (0, activity_1.logActivity)({
            request,
            action: "slide.delete",
            entity: "slide",
            entityId: slide.id,
            summary: `حذف شريحة «${slide.title}»`,
        });
        return (0, http_1.sendOk)(reply, { id: slide.id, deleted: true });
    });
}
//# sourceMappingURL=routes.js.map