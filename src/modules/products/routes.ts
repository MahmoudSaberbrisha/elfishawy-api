import type { FastifyInstance } from "fastify";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { Category, Product, StockMovement, Supplier } from "../../db/models";
import { STOCK_MOVEMENT_REASONS } from "../../db/models/ops";
import { AppError } from "../../lib/errors";
import {
  findOrFail,
  money,
  paginationMeta,
  paginationSchema,
  parseInput,
  sendCreated,
  sendOk,
} from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";
import { env } from "../../config/env";

const STOCK_FILTERS = ["all", "in_stock", "low", "out"] as const;

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  stock: z.enum(STOCK_FILTERS).default("all"),
  sort: z.enum(["recent", "name", "stock", "price"]).default("recent"),
});

const writeSchema = z.object({
  sku: z.string().trim().min(3, "رمز الصنف مطلوب"),
  name: z.string().trim().min(2, "اسم الصنف مطلوب"),
  slug: z
    .string()
    .trim()
    .max(160)
    .regex(/^[a-z0-9-]*$/, "الرابط المختصر بحروف إنجليزية صغيرة وأرقام وشرطات فقط")
    .optional(),
  brand: z.string().trim().max(80).default("جاليري ELFISHAWY"),
  subcategory: z.string().trim().max(80).default(""),
  description: z.string().trim().default(""),
  categoryId: z.coerce.number().int().positive("التصنيف مطلوب"),
  supplierId: z.coerce.number().int().positive().nullable().optional(),
  price: z.coerce.number().min(0, "سعر البيع لا يمكن أن يكون سالباً"),
  cost: z.coerce.number().min(0, "سعر التكلفة لا يمكن أن يكون سالباً"),
  stock: z.coerce.number().int().min(0).default(0),
  reserved: z.coerce.number().int().min(0).default(0),
  reorderPoint: z.coerce.number().int().min(0).default(5),
  compareAtPrice: z.coerce.number().min(0).nullable().optional(),
  warehouse: z.string().trim().max(80).default("مخزن القاهرة الرئيسي"),
  features: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  specs: z.record(z.string().trim().max(60), z.string().trim().max(200)).default({}),
  badge: z.string().trim().max(40).nullable().optional(),
  colors: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  sizes: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  fastDelivery: z.boolean().default(true),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  images: z.array(z.string().trim().max(500)).max(30).default([]),
  colorImages: z.record(z.string().trim().max(40), z.string().trim().max(500)).default({}),
  isActive: z.boolean().default(true),
});

const updateSchema = writeSchema.partial();

const stockSchema = z.object({
  quantity: z.coerce.number().int().min(0, "الكمية لا يمكن أن تكون سالبة"),
  reason: z.enum(STOCK_MOVEMENT_REASONS).default("manual"),
  note: z.string().trim().max(255).nullable().optional(),
});

const categorySchema = z.object({
  name: z.string().trim().min(2, "اسم التصنيف مطلوب"),
  slug: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z0-9-]+$/, "الرابط المختصر بحروف إنجليزية صغيرة وأرقام وشرطات فقط"),
  tagline: z.string().trim().max(180).default(""),
  icon: z.string().trim().max(16).default("✦"),
  imageKey: z.string().trim().max(40).default("tech"),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

const categoryUpdateSchema = categorySchema.partial();

const supplierSchema = z.object({
  name: z.string().trim().min(2, "اسم المورد مطلوب"),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().email().nullable().optional(),
});

/** يولّد رابطاً مختصراً آمناً للصنف من الاسم أو رمز الصنف. */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function uniqueProductSlug(base: string): Promise<string> {
  const seed = base || `product-${Date.now().toString(36)}`;
  let candidate = seed;
  let counter = 1;
  while (await Product.findOne({ where: { slug: candidate } })) {
    counter += 1;
    candidate = `${seed}-${counter}`;
  }
  return candidate;
}

function stockFilterCondition(filter: (typeof STOCK_FILTERS)[number]) {  switch (filter) {
    case "in_stock":
      return literal("stock > reorder_point");
    case "low":
      return literal("stock > 0 AND stock <= reorder_point");
    case "out":
      return literal("stock = 0");
    default:
      return undefined;
  }
}

export default async function productsRoutes(app: FastifyInstance) {
  app.get(
    "/categories",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (_request, reply) => {
      const categories = await Category.findAll({ order: [["name", "ASC"]] });
      return sendOk(reply, categories);
    },
  );

  app.post(
    "/categories",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const body = parseInput(categorySchema, request.body);
      const duplicate = await Category.findOne({
        where: { [Op.or]: [{ name: body.name }, { slug: body.slug }] },
      });
      if (duplicate) throw AppError.conflict("يوجد تصنيف بنفس الاسم أو الرابط المختصر");
      const category = await Category.create(body);
      logActivity({
        request,
        action: "category.create",
        entity: "category",
        entityId: category.id,
        summary: `إضافة تصنيف «${category.name}»`,
        details: { name: category.name, slug: category.slug },
      });
      return sendCreated(reply, category);
    },
  );

  app.post(
    "/categories/upload-image",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const data = await request.file();
      if (!data) throw AppError.badRequest("لم يتم اختيار صورة");

      const file = data.file;
      const ext = path.extname(data.filename).toLowerCase();
      const allowed = [".jpg", ".jpeg", ".png", ".webp"];
      if (!allowed.includes(ext)) {
        throw AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp)");
      }

      const uploadDir = path.join(env.uploadsDir, "categories");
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
      const imageUrl = `${baseUrl}/uploads/categories/${filename}`;

      return reply.send({
        success: true,
        data: { imageUrl, filename },
      });
    },
  );

  app.patch(
    "/categories/:id",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(categoryUpdateSchema, request.body);
      const category = await findOrFail(Category.findByPk(id), "التصنيف غير موجود");

      if (body.slug && body.slug !== category.slug) {
        const duplicate = await Category.findOne({ where: { slug: body.slug } });
        if (duplicate) throw AppError.conflict("الرابط المختصر مستخدم بالفعل");
      }
      if (body.name && body.name !== category.name) {
        const duplicate = await Category.findOne({ where: { name: body.name } });
        if (duplicate) throw AppError.conflict("اسم التصنيف مستخدم بالفعل");
      }

      await category.update(body);
      logActivity({
        request,
        action: "category.update",
        entity: "category",
        entityId: category.id,
        summary: `تعديل تصنيف «${category.name}»`,
        details: body as Record<string, unknown>,
      });
      return sendOk(reply, category);
    },
  );

  app.delete(
    "/categories/:id",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const category = await findOrFail(Category.findByPk(id), "التصنيف غير موجود");
      const productCount = await Product.count({ where: { categoryId: category.id } });
      if (productCount > 0) {
        // إخفاء بدل الحذف — المنتجات القديمة تفضل مرتبطة بالتصنيف
        await category.update({ isActive: false });
        logActivity({
          request,
          action: "category.archive",
          entity: "category",
          entityId: category.id,
          summary: `إخفاء تصنيف «${category.name}» (مرتبط بـ ${productCount} منتج)`,
        });
        return sendOk(reply, { id: category.id, archived: true, productCount });
      }
      await category.destroy();
      logActivity({
        request,
        action: "category.delete",
        entity: "category",
        entityId: category.id,
        summary: `حذف تصنيف «${category.name}»`,
      });
      return sendOk(reply, { id: category.id, deleted: true });
    },
  );

  app.get(
    "/suppliers",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (_request, reply) => {
      const suppliers = await Supplier.findAll({ order: [["name", "ASC"]] });
      return sendOk(reply, suppliers);
    },
  );

  app.post(
    "/suppliers",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const body = parseInput(supplierSchema, request.body);
      const supplier = await Supplier.create({
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
      });
      return sendCreated(reply, supplier);
    },
  );

  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (_request, reply) => {
      const [totals, byCategory, lowStock] = await Promise.all([
        Product.findOne({
          attributes: [
            [fn("COUNT", col("id")), "products"],
            [fn("SUM", col("stock")), "units"],
            [fn("SUM", literal("stock * cost")), "stockValue"],
            [fn("SUM", literal("stock * price")), "retailValue"],
          ],
          where: { isActive: true },
          raw: true,
        }) as unknown as Promise<{
          products: number;
          units: number | null;
          stockValue: number | null;
          retailValue: number | null;
        } | null>,
        Product.findAll({
          attributes: [
            "categoryId",
            [fn("COUNT", col("Product.id")), "products"],
            [fn("SUM", literal("Product.stock * Product.cost")), "value"],
          ],
          include: [{ model: Category, as: "category", attributes: [] }],
          group: ["Product.category_id"],
          raw: true,
        }) as unknown as Promise<Array<{ categoryId: number; products: number; value: number }>>,
        Product.count({ where: { isActive: true, stock: { [Op.lte]: literal("reorder_point") } } }),
      ]);

      const categories = await Category.findAll({ order: [["name", "ASC"]] });
      const categoryMap = new Map(categories.map((category) => [category.id, category.name]));

      return sendOk(reply, {
        products: Number(totals?.products ?? 0),
        units: Number(totals?.units ?? 0),
        stockValue: money(Number(totals?.stockValue ?? 0)),
        retailValue: money(Number(totals?.retailValue ?? 0)),
        lowStock,
        byCategory: byCategory.map((row) => ({
          categoryId: row.categoryId,
          category: categoryMap.get(row.categoryId) ?? "غير مصنف",
          products: Number(row.products),
          value: money(Number(row.value)),
        })),
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where: Record<string, unknown> = {};
      if (query.categoryId) where.categoryId = query.categoryId;
      if (query.supplierId) where.supplierId = query.supplierId;
      if (query.q) {
        const term = `%${query.q}%`;
        Object.assign(where, {
          [Op.or]: [
            { name: { [Op.like]: term } },
            { sku: { [Op.like]: term } },
            { description: { [Op.like]: term } },
          ],
        });
      }
      const stockCondition = stockFilterCondition(query.stock);
      if (stockCondition) Object.assign(where, { [Op.and]: [stockCondition] });

      const order: Array<[string, "ASC" | "DESC"]> =
        query.sort === "name"
          ? [["name", "ASC"]]
          : query.sort === "stock"
            ? [["stock", "ASC"]]
            : query.sort === "price"
              ? [["price", "DESC"]]
              : [["createdAt", "DESC"]];

      const { rows, count } = await Product.findAndCountAll({
        where,
        include: [
          { model: Category, as: "category", attributes: ["id", "name", "slug", "imageKey"] },
          { model: Supplier, as: "supplier", attributes: ["id", "name"] },
        ],
        order,
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
        distinct: true,
      });

      return sendOk(reply, rows, paginationMeta(count, query.page, query.pageSize));
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const product = await findOrFail(
        Product.findByPk(id, {
          include: [
            { model: Category, as: "category", attributes: ["id", "name", "slug", "imageKey"] },
            { model: Supplier, as: "supplier", attributes: ["id", "name"] },
          ],
        }),
        "الصنف غير موجود",
      );

      const movements = await StockMovement.findAll({
        where: { productId: product.id },
        order: [["createdAt", "DESC"]],
        limit: 20,
      });

      return sendOk(reply, {
        ...product.get({ plain: true }),
        margin: money(product.price - product.cost),
        marginPercent: product.price > 0 ? money(((product.price - product.cost) / product.price) * 100) : 0,
        movements,
      });
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const body = parseInput(writeSchema, request.body);

      const duplicate = await Product.findOne({ where: { sku: body.sku } });
      if (duplicate) throw AppError.conflict("رمز الصنف مستخدم بالفعل");

      const imageUrl = body.imageUrl ?? body.images[0] ?? null;
      const product = await Product.create({
        ...body,
        slug: await uniqueProductSlug(body.slug || slugify(body.name) || slugify(body.sku)),
        supplierId: body.supplierId ?? null,
        imageUrl,
        images: body.images.length > 0 ? body.images : imageUrl ? [imageUrl] : [],
      });

      if (product.stock > 0) {
        await StockMovement.create({
          productId: product.id,
          delta: product.stock,
          reason: "restock",
          note: "رصيد افتتاحي",
          userId: request.authUser!.id,
        });
      }

      logActivity({
        request,
        action: "product.create",
        entity: "product",
        entityId: product.id,
        summary: `إضافة منتج «${product.name}» (SKU: ${product.sku})`,
        details: { sku: product.sku, name: product.name, price: Number(product.price), stock: product.stock },
      });
      return sendCreated(reply, product);
    },
  );

  app.post(
    "/upload-image",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const data = await request.file();
      if (!data) throw AppError.badRequest("لم يتم اختيار صورة");

      const file = data.file;
      const ext = path.extname(data.filename).toLowerCase();
      const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
      if (!allowed.includes(ext)) {
        throw AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp, gif)");
      }

      const uploadDir = path.join(env.uploadsDir, "products");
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

      // لو API_BASE_URL لسه على localhost (أو مش مظبوط) والنشر على دومين حقيقي،
      // نبني الرابط من الـ host الفعلي للطلب عشان الصورة تفتح عند الكل.
      const configured = env.API_BASE_URL;
      const host = request.hostname;
      const isLocalConfigured = /localhost|127\.0\.0\.1/.test(configured);
      const isLocalHost = /localhost|127\.0\.0\.1/.test(host);
      const baseUrl = isLocalConfigured && host && !isLocalHost
        ? `${request.protocol}://${host}`
        : configured;
      const imageUrl = `${baseUrl}/uploads/products/${filename}`;

      return reply.send({
        success: true,
        data: { imageUrl, filename },
      });
    },
  );

  app.patch(
    "/:id",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(updateSchema, request.body);
      const product = await findOrFail(Product.findByPk(id), "الصنف غير موجود");

      if (body.sku && body.sku !== product.sku) {
        const duplicate = await Product.findOne({ where: { sku: body.sku } });
        if (duplicate) throw AppError.conflict("رمز الصنف مستخدم بالفعل");
      }

      const patch: Record<string, unknown> = { ...body };
      if (body.images !== undefined && body.imageUrl === undefined) {
        patch.imageUrl = body.images[0] ?? null;
      }
      if (body.slug !== undefined) {
        if (body.slug === "") delete patch.slug;
        else if (body.slug !== product.slug) {
          const duplicate = await Product.findOne({ where: { slug: body.slug } });
          if (duplicate) throw AppError.conflict("الرابط المختصر مستخدم بالفعل");
        }
      }

      await product.update(patch);
      logActivity({
        request,
        action: "product.update",
        entity: "product",
        entityId: product.id,
        summary: `تعديل منتج «${product.name}»`,
        details: { sku: product.sku, changed: Object.keys(patch) },
      });
      return sendOk(reply, product);
    },
  );

  app.post(
    "/:id/stock",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(stockSchema, request.body);
      const product = await findOrFail(Product.findByPk(id), "الصنف غير موجود");

      const delta = body.quantity - product.stock;
      await product.update({ stock: body.quantity });
      const movement = await StockMovement.create({
        productId: product.id,
        delta,
        reason: body.reason,
        note: body.note ?? null,
        userId: request.authUser!.id,
      });

      logActivity({
        request,
        action: "product.stock",
        entity: "product",
        entityId: product.id,
        summary: `تعديل مخزون «${product.name}»: ${product.stock - delta} → ${body.quantity}`,
        details: { sku: product.sku, from: product.stock - delta, to: body.quantity, reason: body.reason },
      });

      return sendOk(reply, {
        product: {
          id: product.id,
          name: product.name,
          stock: product.stock,
          status: product.stock === 0 ? "out" : product.stock <= product.reorderPoint ? "low" : "in_stock",
        },
        movement,
        delta,
      });
    },
  );

  app.delete(
    "/:id",
    { preHandler: [authenticate, requirePermission("inventory:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const product = await findOrFail(Product.findByPk(id), "الصنف غير موجود");

      // إخفاء بدل الحذف إذا كان مرتبطاً بطلبات سابقة للحفاظ على السجلات
      await product.update({ isActive: false });
      logActivity({
        request,
        action: "product.archive",
        entity: "product",
        entityId: product.id,
        summary: `إخفاء منتج «${product.name}» (SKU: ${product.sku})`,
      });
      return sendOk(reply, { id: product.id, archived: true });
    },
  );
}
