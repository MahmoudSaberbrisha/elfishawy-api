"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = productsRoutes;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const models_1 = require("../../db/models");
const ops_1 = require("../../db/models/ops");
const errors_1 = require("../../lib/errors");
const http_1 = require("../../lib/http");
const auth_1 = require("../../plugins/auth");
const activity_1 = require("../../lib/activity");
const env_1 = require("../../config/env");
const STOCK_FILTERS = ["all", "in_stock", "low", "out"];
const listSchema = http_1.paginationSchema.extend({
    q: zod_1.z.string().trim().optional(),
    categoryId: zod_1.z.coerce.number().int().positive().optional(),
    supplierId: zod_1.z.coerce.number().int().positive().optional(),
    stock: zod_1.z.enum(STOCK_FILTERS).default("all"),
    sort: zod_1.z.enum(["recent", "name", "stock", "price"]).default("recent"),
});
const writeSchema = zod_1.z.object({
    sku: zod_1.z.string().trim().min(3, "رمز الصنف مطلوب"),
    name: zod_1.z.string().trim().min(2, "اسم الصنف مطلوب"),
    slug: zod_1.z
        .string()
        .trim()
        .max(160)
        .regex(/^[a-z0-9-]*$/, "الرابط المختصر بحروف إنجليزية صغيرة وأرقام وشرطات فقط")
        .optional(),
    brand: zod_1.z.string().trim().max(80).default("جاليري ELFISHAWY"),
    subcategory: zod_1.z.string().trim().max(80).default(""),
    description: zod_1.z.string().trim().default(""),
    categoryId: zod_1.z.coerce.number().int().positive("التصنيف مطلوب"),
    supplierId: zod_1.z.coerce.number().int().positive().nullable().optional(),
    price: zod_1.z.coerce.number().min(0, "سعر البيع لا يمكن أن يكون سالباً"),
    cost: zod_1.z.coerce.number().min(0, "سعر التكلفة لا يمكن أن يكون سالباً"),
    stock: zod_1.z.coerce.number().int().min(0).default(0),
    reserved: zod_1.z.coerce.number().int().min(0).default(0),
    reorderPoint: zod_1.z.coerce.number().int().min(0).default(5),
    compareAtPrice: zod_1.z.coerce.number().min(0).nullable().optional(),
    warehouse: zod_1.z.string().trim().max(80).default("مخزن القاهرة الرئيسي"),
    features: zod_1.z.array(zod_1.z.string().trim().min(1).max(120)).max(50).default([]),
    specs: zod_1.z.record(zod_1.z.string().trim().max(60), zod_1.z.string().trim().max(200)).default({}),
    badge: zod_1.z.string().trim().max(40).nullable().optional(),
    colors: zod_1.z.array(zod_1.z.string().trim().min(1).max(40)).max(30).default([]),
    sizes: zod_1.z.array(zod_1.z.string().trim().min(1).max(40)).max(30).default([]),
    fastDelivery: zod_1.z.boolean().default(true),
    imageUrl: zod_1.z.string().trim().max(500).nullable().optional(),
    images: zod_1.z.array(zod_1.z.string().trim().max(500)).max(30).default([]),
    colorImages: zod_1.z.record(zod_1.z.string().trim().max(40), zod_1.z.string().trim().max(500)).default({}),
    isActive: zod_1.z.boolean().default(true),
});
const updateSchema = writeSchema.partial();
const stockSchema = zod_1.z.object({
    quantity: zod_1.z.coerce.number().int().min(0, "الكمية لا يمكن أن تكون سالبة"),
    reason: zod_1.z.enum(ops_1.STOCK_MOVEMENT_REASONS).default("manual"),
    note: zod_1.z.string().trim().max(255).nullable().optional(),
});
const categorySchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "اسم التصنيف مطلوب"),
    slug: zod_1.z
        .string()
        .trim()
        .min(2)
        .regex(/^[a-z0-9-]+$/, "الرابط المختصر بحروف إنجليزية صغيرة وأرقام وشرطات فقط"),
    tagline: zod_1.z.string().trim().max(180).default(""),
    icon: zod_1.z.string().trim().max(16).default("✦"),
    imageKey: zod_1.z.string().trim().max(40).default("tech"),
    imageUrl: zod_1.z.string().trim().max(500).nullable().optional(),
    sortOrder: zod_1.z.coerce.number().int().default(0),
    isActive: zod_1.z.boolean().default(true),
});
const categoryUpdateSchema = categorySchema.partial();
const supplierSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, "اسم المورد مطلوب"),
    phone: zod_1.z.string().trim().max(30).nullable().optional(),
    email: zod_1.z.string().email().nullable().optional(),
});
/** يولّد رابطاً مختصراً آمناً للصنف من الاسم أو رمز الصنف. */
function slugify(value) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}
async function uniqueProductSlug(base) {
    const seed = base || `product-${Date.now().toString(36)}`;
    let candidate = seed;
    let counter = 1;
    while (await models_1.Product.findOne({ where: { slug: candidate } })) {
        counter += 1;
        candidate = `${seed}-${counter}`;
    }
    return candidate;
}
function stockFilterCondition(filter) {
    switch (filter) {
        case "in_stock":
            return (0, sequelize_1.literal)("stock > reorder_point");
        case "low":
            return (0, sequelize_1.literal)("stock > 0 AND stock <= reorder_point");
        case "out":
            return (0, sequelize_1.literal)("stock = 0");
        default:
            return undefined;
    }
}
async function productsRoutes(app) {
    app.get("/categories", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:view")] }, async (_request, reply) => {
        const categories = await models_1.Category.findAll({ order: [["name", "ASC"]] });
        return (0, http_1.sendOk)(reply, categories);
    });
    app.post("/categories", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(categorySchema, request.body);
        const duplicate = await models_1.Category.findOne({
            where: { [sequelize_1.Op.or]: [{ name: body.name }, { slug: body.slug }] },
        });
        if (duplicate)
            throw errors_1.AppError.conflict("يوجد تصنيف بنفس الاسم أو الرابط المختصر");
        const category = await models_1.Category.create(body);
        (0, activity_1.logActivity)({
            request,
            action: "category.create",
            entity: "category",
            entityId: category.id,
            summary: `إضافة تصنيف «${category.name}»`,
            details: { name: category.name, slug: category.slug },
        });
        return (0, http_1.sendCreated)(reply, category);
    });
    app.post("/categories/upload-image", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const data = await request.file();
        if (!data)
            throw errors_1.AppError.badRequest("لم يتم اختيار صورة");
        const file = data.file;
        const ext = node_path_1.default.extname(data.filename).toLowerCase();
        const allowed = [".jpg", ".jpeg", ".png", ".webp"];
        if (!allowed.includes(ext)) {
            throw errors_1.AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp)");
        }
        const uploadDir = node_path_1.default.join(env_1.env.uploadsDir, "categories");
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
        const imageUrl = `${baseUrl}/uploads/categories/${filename}`;
        return reply.send({
            success: true,
            data: { imageUrl, filename },
        });
    });
    app.patch("/categories/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(categoryUpdateSchema, request.body);
        const category = await (0, http_1.findOrFail)(models_1.Category.findByPk(id), "التصنيف غير موجود");
        if (body.slug && body.slug !== category.slug) {
            const duplicate = await models_1.Category.findOne({ where: { slug: body.slug } });
            if (duplicate)
                throw errors_1.AppError.conflict("الرابط المختصر مستخدم بالفعل");
        }
        if (body.name && body.name !== category.name) {
            const duplicate = await models_1.Category.findOne({ where: { name: body.name } });
            if (duplicate)
                throw errors_1.AppError.conflict("اسم التصنيف مستخدم بالفعل");
        }
        await category.update(body);
        (0, activity_1.logActivity)({
            request,
            action: "category.update",
            entity: "category",
            entityId: category.id,
            summary: `تعديل تصنيف «${category.name}»`,
            details: body,
        });
        return (0, http_1.sendOk)(reply, category);
    });
    app.delete("/categories/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const { id } = request.params;
        const category = await (0, http_1.findOrFail)(models_1.Category.findByPk(id), "التصنيف غير موجود");
        const productCount = await models_1.Product.count({ where: { categoryId: category.id } });
        if (productCount > 0) {
            // إخفاء بدل الحذف — المنتجات القديمة تفضل مرتبطة بالتصنيف
            await category.update({ isActive: false });
            (0, activity_1.logActivity)({
                request,
                action: "category.archive",
                entity: "category",
                entityId: category.id,
                summary: `إخفاء تصنيف «${category.name}» (مرتبط بـ ${productCount} منتج)`,
            });
            return (0, http_1.sendOk)(reply, { id: category.id, archived: true, productCount });
        }
        await category.destroy();
        (0, activity_1.logActivity)({
            request,
            action: "category.delete",
            entity: "category",
            entityId: category.id,
            summary: `حذف تصنيف «${category.name}»`,
        });
        return (0, http_1.sendOk)(reply, { id: category.id, deleted: true });
    });
    app.get("/suppliers", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:view")] }, async (_request, reply) => {
        const suppliers = await models_1.Supplier.findAll({ order: [["name", "ASC"]] });
        return (0, http_1.sendOk)(reply, suppliers);
    });
    app.post("/suppliers", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(supplierSchema, request.body);
        const supplier = await models_1.Supplier.create({
            name: body.name,
            phone: body.phone ?? null,
            email: body.email ?? null,
        });
        return (0, http_1.sendCreated)(reply, supplier);
    });
    app.get("/summary", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:view")] }, async (_request, reply) => {
        const [totals, byCategory, lowStock] = await Promise.all([
            models_1.Product.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "products"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("stock")), "units"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("stock * cost")), "stockValue"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("stock * price")), "retailValue"],
                ],
                where: { isActive: true },
                raw: true,
            }),
            models_1.Product.findAll({
                attributes: [
                    "categoryId",
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("Product.id")), "products"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("Product.stock * Product.cost")), "value"],
                ],
                include: [{ model: models_1.Category, as: "category", attributes: [] }],
                group: ["Product.category_id"],
                raw: true,
            }),
            models_1.Product.count({ where: { isActive: true, stock: { [sequelize_1.Op.lte]: (0, sequelize_1.literal)("reorder_point") } } }),
        ]);
        const categories = await models_1.Category.findAll({ order: [["name", "ASC"]] });
        const categoryMap = new Map(categories.map((category) => [category.id, category.name]));
        return (0, http_1.sendOk)(reply, {
            products: Number(totals?.products ?? 0),
            units: Number(totals?.units ?? 0),
            stockValue: (0, http_1.money)(Number(totals?.stockValue ?? 0)),
            retailValue: (0, http_1.money)(Number(totals?.retailValue ?? 0)),
            lowStock,
            byCategory: byCategory.map((row) => ({
                categoryId: row.categoryId,
                category: categoryMap.get(row.categoryId) ?? "غير مصنف",
                products: Number(row.products),
                value: (0, http_1.money)(Number(row.value)),
            })),
        });
    });
    app.get("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:view")] }, async (request, reply) => {
        const query = (0, http_1.parseInput)(listSchema, request.query);
        const where = {};
        if (query.categoryId)
            where.categoryId = query.categoryId;
        if (query.supplierId)
            where.supplierId = query.supplierId;
        if (query.q) {
            const term = `%${query.q}%`;
            Object.assign(where, {
                [sequelize_1.Op.or]: [
                    { name: { [sequelize_1.Op.like]: term } },
                    { sku: { [sequelize_1.Op.like]: term } },
                    { description: { [sequelize_1.Op.like]: term } },
                ],
            });
        }
        const stockCondition = stockFilterCondition(query.stock);
        if (stockCondition)
            Object.assign(where, { [sequelize_1.Op.and]: [stockCondition] });
        const order = query.sort === "name"
            ? [["name", "ASC"]]
            : query.sort === "stock"
                ? [["stock", "ASC"]]
                : query.sort === "price"
                    ? [["price", "DESC"]]
                    : [["createdAt", "DESC"]];
        const { rows, count } = await models_1.Product.findAndCountAll({
            where,
            include: [
                { model: models_1.Category, as: "category", attributes: ["id", "name", "slug", "imageKey"] },
                { model: models_1.Supplier, as: "supplier", attributes: ["id", "name"] },
            ],
            order,
            limit: query.pageSize,
            offset: (query.page - 1) * query.pageSize,
            distinct: true,
        });
        return (0, http_1.sendOk)(reply, rows, (0, http_1.paginationMeta)(count, query.page, query.pageSize));
    });
    app.get("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:view")] }, async (request, reply) => {
        const { id } = request.params;
        const product = await (0, http_1.findOrFail)(models_1.Product.findByPk(id, {
            include: [
                { model: models_1.Category, as: "category", attributes: ["id", "name", "slug", "imageKey"] },
                { model: models_1.Supplier, as: "supplier", attributes: ["id", "name"] },
            ],
        }), "الصنف غير موجود");
        const movements = await models_1.StockMovement.findAll({
            where: { productId: product.id },
            order: [["createdAt", "DESC"]],
            limit: 20,
        });
        return (0, http_1.sendOk)(reply, {
            ...product.get({ plain: true }),
            margin: (0, http_1.money)(product.price - product.cost),
            marginPercent: product.price > 0 ? (0, http_1.money)(((product.price - product.cost) / product.price) * 100) : 0,
            movements,
        });
    });
    app.post("/", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const body = (0, http_1.parseInput)(writeSchema, request.body);
        const duplicate = await models_1.Product.findOne({ where: { sku: body.sku } });
        if (duplicate)
            throw errors_1.AppError.conflict("رمز الصنف مستخدم بالفعل");
        const imageUrl = body.imageUrl ?? body.images[0] ?? null;
        const product = await models_1.Product.create({
            ...body,
            slug: await uniqueProductSlug(body.slug || slugify(body.name) || slugify(body.sku)),
            supplierId: body.supplierId ?? null,
            imageUrl,
            images: body.images.length > 0 ? body.images : imageUrl ? [imageUrl] : [],
        });
        if (product.stock > 0) {
            await models_1.StockMovement.create({
                productId: product.id,
                delta: product.stock,
                reason: "restock",
                note: "رصيد افتتاحي",
                userId: request.authUser.id,
            });
        }
        (0, activity_1.logActivity)({
            request,
            action: "product.create",
            entity: "product",
            entityId: product.id,
            summary: `إضافة منتج «${product.name}» (SKU: ${product.sku})`,
            details: { sku: product.sku, name: product.name, price: Number(product.price), stock: product.stock },
        });
        return (0, http_1.sendCreated)(reply, product);
    });
    app.post("/upload-image", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const data = await request.file();
        if (!data)
            throw errors_1.AppError.badRequest("لم يتم اختيار صورة");
        const file = data.file;
        const ext = node_path_1.default.extname(data.filename).toLowerCase();
        const allowed = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
        if (!allowed.includes(ext)) {
            throw errors_1.AppError.badRequest("نوع الملف غير مسموح (jpg, jpeg, png, webp, gif)");
        }
        const uploadDir = node_path_1.default.join(env_1.env.uploadsDir, "products");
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
        // لو API_BASE_URL لسه على localhost (أو مش مظبوط) والنشر على دومين حقيقي،
        // نبني الرابط من الـ host الفعلي للطلب عشان الصورة تفتح عند الكل.
        const configured = env_1.env.API_BASE_URL;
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
    });
    app.patch("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(updateSchema, request.body);
        const product = await (0, http_1.findOrFail)(models_1.Product.findByPk(id), "الصنف غير موجود");
        if (body.sku && body.sku !== product.sku) {
            const duplicate = await models_1.Product.findOne({ where: { sku: body.sku } });
            if (duplicate)
                throw errors_1.AppError.conflict("رمز الصنف مستخدم بالفعل");
        }
        const patch = { ...body };
        if (body.images !== undefined && body.imageUrl === undefined) {
            patch.imageUrl = body.images[0] ?? null;
        }
        if (body.slug !== undefined) {
            if (body.slug === "")
                delete patch.slug;
            else if (body.slug !== product.slug) {
                const duplicate = await models_1.Product.findOne({ where: { slug: body.slug } });
                if (duplicate)
                    throw errors_1.AppError.conflict("الرابط المختصر مستخدم بالفعل");
            }
        }
        await product.update(patch);
        (0, activity_1.logActivity)({
            request,
            action: "product.update",
            entity: "product",
            entityId: product.id,
            summary: `تعديل منتج «${product.name}»`,
            details: { sku: product.sku, changed: Object.keys(patch) },
        });
        return (0, http_1.sendOk)(reply, product);
    });
    app.post("/:id/stock", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const { id } = request.params;
        const body = (0, http_1.parseInput)(stockSchema, request.body);
        const product = await (0, http_1.findOrFail)(models_1.Product.findByPk(id), "الصنف غير موجود");
        const delta = body.quantity - product.stock;
        await product.update({ stock: body.quantity });
        const movement = await models_1.StockMovement.create({
            productId: product.id,
            delta,
            reason: body.reason,
            note: body.note ?? null,
            userId: request.authUser.id,
        });
        (0, activity_1.logActivity)({
            request,
            action: "product.stock",
            entity: "product",
            entityId: product.id,
            summary: `تعديل مخزون «${product.name}»: ${product.stock - delta} → ${body.quantity}`,
            details: { sku: product.sku, from: product.stock - delta, to: body.quantity, reason: body.reason },
        });
        return (0, http_1.sendOk)(reply, {
            product: {
                id: product.id,
                name: product.name,
                stock: product.stock,
                status: product.stock === 0 ? "out" : product.stock <= product.reorderPoint ? "low" : "in_stock",
            },
            movement,
            delta,
        });
    });
    app.delete("/:id", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("inventory:write")] }, async (request, reply) => {
        const { id } = request.params;
        const product = await (0, http_1.findOrFail)(models_1.Product.findByPk(id), "الصنف غير موجود");
        // إخفاء بدل الحذف إذا كان مرتبطاً بطلبات سابقة للحفاظ على السجلات
        await product.update({ isActive: false });
        (0, activity_1.logActivity)({
            request,
            action: "product.archive",
            entity: "product",
            entityId: product.id,
            summary: `إخفاء منتج «${product.name}» (SKU: ${product.sku})`,
        });
        return (0, http_1.sendOk)(reply, { id: product.id, archived: true });
    });
}
//# sourceMappingURL=routes.js.map