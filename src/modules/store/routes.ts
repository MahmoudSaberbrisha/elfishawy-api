import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { Op, fn, col, literal } from "sequelize";
import { z } from "zod";
import { sequelize } from "../../db/sequelize";
import {
  Category,
  Customer,
  HeroSlide,
  Invoice,
  Offer,
  Order,
  OrderItem,
  Product,
  Review,
  SiteVisit,
  StockMovement,
} from "../../db/models";
import { PAYMENT_METHODS, type PaymentMethod } from "../../db/models/sales";
import { AppError } from "../../lib/errors";
import { findOrFail, money, paginationMeta, paginationSchema, parseInput, sendCreated, sendOk } from "../../lib/http";
import { ORDER_STATUS_META, type OrderStatus } from "../../lib/order-status";
import { notifyOrderConfirmation } from "../../lib/gmail";
import { logActivity } from "../../lib/activity";
import { env } from "../../config/env";
import { sendCapiEvent } from "../../lib/capi";

const SORT_OPTIONS = ["newest", "price_asc", "price_desc", "rating", "best", "discount"] as const;

const listSchema = paginationSchema.extend({
  q: z.string().trim().optional(),
  category: z.string().trim().optional(),
  brand: z.string().trim().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(SORT_OPTIONS).default("newest"),
  deals: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .optional()
    .transform((value) => value === true || value === "true"),
});

const checkoutSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(2, "الاسم مطلوب"),
    email: z.string().trim().email("بريد إلكتروني غير صحيح"),
    phone: z
      .string()
      .trim()
      .min(8, "رقم الهاتف غير صحيح")
      .regex(/^[0-9+\s-]+$/, "رقم الهاتف يجب أن يحتوي أرقاماً فقط"),
    city: z.string().trim().min(2, "المدينة مطلوبة"),
    address: z.string().trim().max(255).optional(),
  }),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1, "الكمية يجب أن تكون 1 على الأقل").max(20),
        color: z.string().trim().max(60).nullable().optional(),
        size: z.string().trim().max(40).nullable().optional(),
      }),
    )
    .min(1, "السلة فارغة"),
  paymentMethod: z.enum(PAYMENT_METHODS).default("cod"),
  offerCode: z.string().trim().max(40).optional(),
  note: z.string().trim().max(500).optional(),
});

const reviewSchema = z.object({
  productId: z.coerce.number().int().positive(),
  rating: z.coerce.number().int().min(1, "التقييم من 1 إلى 5").max(5),
  title: z.string().trim().min(3, "عنوان المراجعة مطلوب").max(160),
  body: z.string().trim().min(3, "اكتب تفاصيل أكثر عن تجربتك").max(1500),
  name: z.string().trim().min(2, "الاسم مطلوب"),
  email: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, "بريد إلكتروني غير صحيح"),
  phone: z.string().trim().min(8, "رقم الهاتف مطلوب"),
  orderReference: z.string().trim().max(40).optional(),
});

function productDto(product: Product, category?: Category | null) {
  return {
    id: String(product.id),
    numericId: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    subcategory: product.subcategory,
    category: category?.slug ?? "",
    categoryName: category?.name ?? "",
    price: Number(product.price),
    oldPrice: product.compareAtPrice === null ? undefined : Number(product.compareAtPrice),
    rating: Number(product.rating),
    reviews: Number(product.ratingCount),
    sold: Number(product.sold),
    stock: product.stock,
    imageKey: category?.imageKey ?? "tech",
    imageUrl: product.imageUrl ?? product.images[0] ?? undefined,
    images: product.images.length > 0 ? product.images : product.imageUrl ? [product.imageUrl] : [],
    colorImages: product.colorImages,
    badge: product.badge ?? undefined,
    colors: product.colors,
    sizes: product.sizes,
    description: product.description,
    features: product.features,
    specs: product.specs,
    fastDelivery: product.fastDelivery,
    createdAt: product.createdAt.toISOString(),
  };
}

function categoryDto(category: Category, productsCount = 0) {
  return {
    slug: category.slug,
    name: category.name,
    tagline: category.tagline,
    icon: category.icon,
    imageKey: category.imageKey,
    imageUrl: category.imageUrl ?? undefined,
    productsCount,
    subcategories: [] as string[],
  };
}

const productInclude = [
  { model: Category, as: "category", attributes: ["id", "slug", "name", "imageKey"] },
];

function orderByFor(sort: (typeof SORT_OPTIONS)[number]): Array<[string, "ASC" | "DESC"]> {
  switch (sort) {
    case "price_asc":
      return [["price", "ASC"]];
    case "price_desc":
      return [["price", "DESC"]];
    case "rating":
      return [
        ["rating", "DESC"],
        ["ratingCount", "DESC"],
      ];
    case "best":
      return [["sold", "DESC"]];
    case "discount":
      return [["compareAtPrice", "DESC"]];
    default:
      return [["createdAt", "DESC"]];
  }
}

async function resolveOffer(code: string, subtotal: number) {
  const offer = await Offer.findOne({ where: { code: code.toUpperCase() } });
  if (!offer) throw AppError.badRequest("كود الخصم غير صحيح");
  if (offer.status !== "active") throw AppError.badRequest("هذا العرض غير متاح حالياً");

  const now = new Date();
  if (now < offer.startsAt || now > offer.endsAt) throw AppError.badRequest("هذا العرض خارج فترة الصلاحية");
  if (offer.usageLimit > 0 && offer.usage >= offer.usageLimit) throw AppError.badRequest("تم استهلاك حد استخدام هذا العرض");
  if (subtotal < Number(offer.minOrder)) {
    throw AppError.badRequest(`الحد الأدنى لاستخدام الكود ${Number(offer.minOrder)} ج.م.`);
  }

  const discount =
    offer.type === "percentage"
      ? money((subtotal * Number(offer.value)) / 100)
      : offer.type === "fixed"
        ? money(Math.min(Number(offer.value), subtotal))
        : 0;

  return { offer, discount, freeShipping: offer.type === "free_shipping" };
}

const visitSchema = z.object({
  path: z.string().trim().min(1).max(255),
  referrer: z.string().trim().max(255).optional(),
});

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless/i;

const CAPI_EVENTS = new Set(["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]);

const trackSchema = z.object({
  event: z.string().trim().max(40),
  eventId: z.string().trim().max(80).optional(),
  eventSourceUrl: z.string().trim().url().optional(),
  fbp: z.string().trim().max(200).optional(),
  fbc: z.string().trim().max(500).optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().max(30).optional(),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  value: z.number().min(0).optional(),
  currency: z.string().trim().max(8).optional(),
  contentIds: z.array(z.string().trim().max(80)).max(50).optional(),
  numItems: z.number().int().min(0).optional(),
});

export default async function storeRoutes(app: FastifyInstance) {
  /** تسجيل زيارة متجر — عامة، الزائر بيتحسب مرة واحدة في اليوم (ip + user-agent + تاريخ) */
  app.post("/visit", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(visitSchema, request.body ?? {});
    const rawPath = body.path.startsWith("/") ? body.path : `/${body.path}`;
    const path = rawPath.slice(0, 255);
    if (path.startsWith("/admin") || path.startsWith("/api")) {
      return sendOk(reply, { tracked: false });
    }
    const userAgent = String(request.headers["user-agent"] ?? "").slice(0, 255);
    if (BOT_UA.test(userAgent)) return sendOk(reply, { tracked: false });

    const day = new Date().toISOString().slice(0, 10);
    const visitorKey = createHash("sha256")
      .update(`${request.ip}|${userAgent}|${day}`)
      .digest("hex");
    await SiteVisit.create({
      visitorKey,
      path,
      referrer: body.referrer ?? null,
      userAgent: userAgent || null,
    });
    return sendOk(reply, { tracked: true });
  });

  /**
   * أحداث Facebook Conversions API — الفرونت بيبعتها من المتصفح
   * والسيرفر بيحوّلها لـ CAPI مع نفس event_id (إلغاء التكرار مع البيكسل).
   */
  app.post("/track", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(trackSchema, request.body ?? {});
    if (!CAPI_EVENTS.has(body.event)) return sendOk(reply, { tracked: false });

    const contentIds = body.contentIds ?? [];
    const customData: Record<string, unknown> = {};
    if (body.value !== undefined) customData.value = body.value;
    if (body.currency) customData.currency = body.currency;
    if (body.numItems !== undefined) customData.num_items = body.numItems;
    if (contentIds.length) {
      customData.content_ids = contentIds;
      customData.content_type = "product";
    }

    const parts = (body.firstName ?? "").trim().split(/\s+/).filter(Boolean);
    const sent = await sendCapiEvent({
      eventName: body.event,
      eventId: body.eventId,
      eventSourceUrl: body.eventSourceUrl,
      userData: {
        email: body.email,
        phone: body.phone,
        firstName: body.firstName ? parts[0] : undefined,
        lastName: body.lastName ?? (parts.length > 1 ? parts.slice(1).join(" ") : undefined),
        city: body.city,
        country: body.country,
        clientIp: request.ip,
        clientUserAgent: String(request.headers["user-agent"] ?? "").slice(0, 512),
        fbp: body.fbp,
        fbc: body.fbc,
      },
      customData: Object.keys(customData).length ? customData : undefined,
    });
    return sendOk(reply, { tracked: sent });
  });

  app.get("/categories", async (_request, reply) => {
    const categories = await Category.findAll({
      where: { isActive: true },
      order: [
        ["sortOrder", "ASC"],
        ["name", "ASC"],
      ],
    });

    const counts = (await Product.findAll({
      attributes: ["categoryId", [fn("COUNT", col("id")), "count"]],
      where: { isActive: true },
      group: ["categoryId"],
      raw: true,
    })) as unknown as Array<{ categoryId: number; count: number }>;
    const countById = new Map(counts.map((row) => [Number(row.categoryId), Number(row.count)]));

    return sendOk(
      reply,
      categories.map((category) => categoryDto(category, countById.get(category.id) ?? 0)),
    );
  });

  app.get("/products", async (request, reply) => {
    const query = parseInput(listSchema, request.query);
    const where: Record<string, unknown> = { isActive: true };

    if (query.category) {
      const category = await Category.findOne({ where: { slug: query.category } });
      if (!category) return sendOk(reply, [], paginationMeta(0, query.page, query.pageSize));
      where.categoryId = category.id;
    }
    if (query.brand) where.brand = query.brand;
    if (query.q) {
      const term = `%${query.q}%`;
      Object.assign(where, {
        [Op.or]: [
          { name: { [Op.like]: term } },
          { brand: { [Op.like]: term } },
          { subcategory: { [Op.like]: term } },
          { description: { [Op.like]: term } },
        ],
      });
    }
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      where.price = {
        ...(query.minPrice !== undefined ? { [Op.gte]: query.minPrice } : {}),
        ...(query.maxPrice !== undefined ? { [Op.lte]: query.maxPrice } : {}),
      };
    }
    if (query.deals) Object.assign(where, { compareAtPrice: { [Op.ne]: null } });

    const { rows, count } = await Product.findAndCountAll({
      where,
      include: [...productInclude],
      order: orderByFor(query.sort),
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
      distinct: true,
    });

    return sendOk(
      reply,
      rows.map((product) => productDto(product, product.category)),
      paginationMeta(count, query.page, query.pageSize),
    );
  });

  // فيد منتجات Facebook Commerce — بيقراه فيسبوك بشكل دوري من:
  // GET /api/v1/store/facebook-feed
  app.get("/facebook-feed", async (_request, reply) => {
    const products = await Product.findAll({
      where: { isActive: true },
      include: productInclude,
      order: [["id", "ASC"]],
    });

    const storeUrl = env.STORE_URL.replace(/\/+$/, "");
    const apiOrigin = new URL(env.API_BASE_URL).origin;
    const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const abs = (url?: string | null) => {
      if (!url) return "";
      if (/^https?:\/\//.test(url)) return url;
      return `${apiOrigin}${url.startsWith("/") ? "" : "/"}${url}`;
    };

    const header = [
      "id",
      "title",
      "description",
      "availability",
      "condition",
      "price",
      "link",
      "image_link",
      "brand",
      "sale_price",
      "item_group_id",
    ].join(",");

    const rows = products.map((p) => {
      const price = Number(p.price);
      const compareAt = p.compareAtPrice === null ? null : Number(p.compareAtPrice);
      const onSale = compareAt !== null && compareAt > 0 && compareAt < price;
      return [
        esc(p.id),
        esc(p.name),
        esc(String(p.description ?? "").slice(0, 5000)),
        esc(p.stock > 0 ? "in stock" : "out of stock"),
        esc("new"),
        esc(`${price.toFixed(2)} EGP`),
        esc(`${storeUrl}/product/${p.slug}`),
        esc(abs(p.imageUrl ?? p.images?.[0])),
        esc(p.brand ?? ""),
        esc(onSale ? `${compareAt.toFixed(2)} EGP` : ""),
        esc(p.category?.slug ?? ""),
      ].join(",");
    });

    reply.header("content-type", "text/csv; charset=utf-8");
    reply.header("cache-control", "public, max-age=3600");
    return `${header}\n${rows.join("\n")}`;
  });

  app.get("/products/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const product = await findOrFail(
      Product.findOne({
        where: { slug, isActive: true },
        include: [...productInclude],
      }),
      "الصنف غير موجود",
    );

    const [reviews, ratingRows, related] = await Promise.all([
      Review.findAll({
        where: { productId: product.id, status: "published" },
        include: [{ model: Customer, as: "customer", attributes: ["id", "name"] }],
        order: [["createdAt", "DESC"]],
        limit: 8,
      }),
      Review.findAll({
        attributes: ["rating", [fn("COUNT", col("id")), "count"]],
        where: { productId: product.id, status: "published" },
        group: ["rating"],
        raw: true,
      }) as unknown as Promise<Array<{ rating: number; count: number }>>,
      Product.findAll({
        where: { isActive: true, categoryId: product.categoryId, id: { [Op.ne]: product.id } },
        include: [...productInclude],
        order: [["sold", "DESC"]],
        limit: 4,
      }),
    ]);

    const breakdown = [5, 4, 3, 2, 1].map((star) => ({
      stars: star,
      count: Number(ratingRows.find((row) => Number(row.rating) === star)?.count ?? 0),
    }));
    const reviewCount = breakdown.reduce((sum, row) => sum + row.count, 0);
    const ratingTotal = breakdown.reduce((sum, row) => sum + row.stars * row.count, 0);
    const ratingStats = {
      average: reviewCount > 0 ? Math.round((ratingTotal / reviewCount) * 10) / 10 : null,
      count: reviewCount,
    };

    return sendOk(reply, {
      product: productDto(product, product.category),
      ratingStats,
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        reply: review.reply,
        createdAt: review.createdAt.toISOString(),
        author: review.customer?.name ?? "عميل جاليري ELFISHAWY",
      })),
      ratingBreakdown: breakdown,
      related: related.map((item) => productDto(item, item.category)),
    });
  });

  app.get("/home", async (_request, reply) => {
    const [categories, counts, bestSellers, newArrivals, deals, offers, heroSlides, reviewRatingRows, latestReviews] =
      await Promise.all([
      Category.findAll({
        where: { isActive: true },
        order: [
          ["sortOrder", "ASC"],
          ["name", "ASC"],
        ],
      }),
      Product.findAll({
        attributes: ["categoryId", [fn("COUNT", col("id")), "count"]],
        where: { isActive: true },
        group: ["categoryId"],
        raw: true,
      }) as unknown as Promise<Array<{ categoryId: number; count: number }>>,
      Product.findAll({
        where: { isActive: true },
        include: [...productInclude],
        order: [["sold", "DESC"]],
        limit: 8,
      }),
      Product.findAll({
        where: { isActive: true },
        include: [...productInclude],
        order: [["createdAt", "DESC"]],
        limit: 8,
      }),
      Product.findAll({
        where: { isActive: true, compareAtPrice: { [Op.ne]: null } },
        include: [...productInclude],
        order: [["compareAtPrice", "DESC"]],
        limit: 6,
      }),
      Offer.findAll({
        where: { status: "active" },
        order: [["revenue", "DESC"]],
        limit: 3,
      }),
      HeroSlide.findAll({
        where: { isActive: true },
        order: [
          ["sortOrder", "ASC"],
          ["id", "ASC"],
        ],
      }),
      Review.findAll({
        attributes: ["rating", [fn("COUNT", col("id")), "count"]],
        where: { status: "published" },
        group: ["rating"],
        raw: true,
      }) as unknown as Promise<Array<{ rating: number; count: number }>>,
      Review.findAll({
        where: { status: "published" },
        include: [
          { model: Customer, as: "customer", attributes: ["name"] },
          { model: Product, as: "product", attributes: ["name"] },
        ],
        order: [["createdAt", "DESC"]],
        limit: 4,
      }),
    ]);

    const countById = new Map(counts.map((row) => [Number(row.categoryId), Number(row.count)]));
    const reviewCount = reviewRatingRows.reduce((sum, row) => sum + Number(row.count), 0);
    const reviewTotal = reviewRatingRows.reduce((sum, row) => sum + Number(row.rating) * Number(row.count), 0);

    return sendOk(reply, {
      categories: categories.map((category) => categoryDto(category, countById.get(category.id) ?? 0)),
      bestSellers: bestSellers.map((product) => productDto(product, product.category)),
      newArrivals: newArrivals.map((product) => productDto(product, product.category)),
      deals: deals.map((product) => productDto(product, product.category)),
      offers: offers.map((offer) => ({
        code: offer.code,
        title: offer.title,
        type: offer.type,
        value: Number(offer.value),
        minOrder: Number(offer.minOrder),
        description: offer.description,
      })),
      heroSlides: heroSlides.map((slide) => ({
        id: slide.id,
        kicker: slide.kicker,
        title: slide.title,
        accent: slide.accent,
        description: slide.description,
        imageUrl: slide.imageUrl,
        ctaText: slide.ctaText,
        ctaLink: slide.ctaLink,
      })),
      brands: Array.from(new Set(bestSellers.map((product) => product.brand))).sort(),
      reviewStats: {
        average: reviewCount > 0 ? Math.round((reviewTotal / reviewCount) * 10) / 10 : null,
        count: reviewCount,
      },
      latestReviews: latestReviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        author: review.customer?.name ?? "عميل جاليري ELFISHAWY",
        productName: review.product?.name ?? null,
        createdAt: review.createdAt.toISOString(),
      })),
      totals: {
        products: await Product.count({ where: { isActive: true } }),
        customers: await Customer.count(),
        orders: await Order.count(),
      },
    });
  });

  app.get("/offers", async (_request, reply) => {
    const offers = await Offer.findAll({ where: { status: "active" }, order: [["revenue", "DESC"]] });
    return sendOk(
      reply,
      offers.map((offer) => ({
        id: offer.id,
        code: offer.code,
        title: offer.title,
        description: offer.description,
        type: offer.type,
        value: Number(offer.value),
        minOrder: Number(offer.minOrder),
        endsAt: offer.endsAt.toISOString(),
      })),
    );
  });

  app.get("/offers/validate", async (request, reply) => {
    const { code, subtotal } = parseInput(
      z.object({
        code: z.string().trim().min(2, "أدخل كود الخصم"),
        subtotal: z.coerce.number().min(0).default(0),
      }),
      request.query,
    );

    const { offer, discount, freeShipping } = await resolveOffer(code, subtotal);
    return sendOk(reply, {
      code: offer.code,
      title: offer.title,
      discount,
      freeShipping,
      value: Number(offer.value),
      type: offer.type,
    });
  });

  app.post("/checkout", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(checkoutSchema, request.body);

    const productIds = [...new Set(body.items.map((item) => item.productId))];
    const products = await Product.findAll({
      where: { id: { [Op.in]: productIds }, isActive: true },
      include: [...productInclude],
    });
    if (products.length !== productIds.length) throw AppError.badRequest("بعض الأصناف في السلة لم تعد متاحة");
    const productById = new Map(products.map((product) => [product.id, product]));

    const lines = body.items.map((item) => {
      const product = productById.get(item.productId)!;
      if (product.stock < item.quantity) {
        throw AppError.badRequest(`الكمية المتاحة من «${product.name}» هي ${product.stock} فقط`);
      }
      return {
        product,
        quantity: item.quantity,
        color: item.color ?? (product.colors[0] ?? null),
        size: item.size ?? (product.sizes[0] ?? null),
        lineTotal: money(Number(product.price) * item.quantity),
      };
    });

    const subtotal = money(lines.reduce((sum, line) => sum + line.lineTotal, 0));
    let discount = 0;
    let freeShipping = false;
    let offerId: number | null = null;

    if (body.offerCode) {
      const resolved = await resolveOffer(body.offerCode, subtotal);
      discount = resolved.discount;
      freeShipping = resolved.freeShipping;
      offerId = resolved.offer.id;
    }

    const shipping = freeShipping || subtotal - discount >= 3000 ? 0 : 60;
    const total = money(subtotal - discount + shipping);
    const paymentMethod = body.paymentMethod as PaymentMethod;

    const result = await sequelize.transaction(async (transaction) => {
      const email = body.customer.email.toLowerCase().trim();
      let customer = await Customer.findOne({
        where: { [Op.or]: [{ phone: body.customer.phone }, { email }] },
        transaction,
      });
      if (customer) {
        await customer.update(
          {
            name: body.customer.name,
            email,
            phone: body.customer.phone,
            city: body.customer.city,
            address: body.customer.address ?? customer.address,
          },
          { transaction },
        );
      } else {
        customer = await Customer.create(
          {
            name: body.customer.name,
            email,
            phone: body.customer.phone,
            city: body.customer.city,
            address: body.customer.address ?? null,
            tier: "regular",
            notes: null,
          },
          { transaction },
        );
      }

      const lastOrder = await Order.findOne({
        order: [["id", "DESC"]],
        attributes: ["id"],
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const reference = `LX-${101000 + (lastOrder?.id ?? 0) + 1}`;

      const order = await Order.create(
        {
          reference,
          customerId: customer.id,
          status: "pending",
          channel: "web",
          paymentMethod,
          paymentStatus: "pending",
          offerCode: body.offerCode ? body.offerCode.toUpperCase() : null,
          subtotal,
          discount,
          shipping,
          total,
          courier: "جاليري ELFISHAWY إكسبرس",
          tracking: `EG${Date.now().toString().slice(-8)}`,
          note: body.note ?? null,
          placedAt: new Date(),
        },
        { transaction },
      );

      await OrderItem.bulkCreate(
        lines.map((line) => ({
          orderId: order.id,
          productId: line.product.id,
          name: line.product.name,
          imageKey: line.product.category?.slug ?? "tech",
          color: line.color,
          size: line.size,
          quantity: line.quantity,
          unitPrice: Number(line.product.price),
          lineTotal: line.lineTotal,
        })),
        { transaction },
      );

      for (const line of lines) {
        await line.product.update(
          { stock: line.product.stock - line.quantity },
          { transaction },
        );
        await StockMovement.create(
          {
            productId: line.product.id,
            delta: -line.quantity,
            reason: "sale",
            note: reference,
            userId: null,
          },
          { transaction },
        );
      }

      const invoice = await Invoice.create(
        {
          reference: `INV-${new Date().getFullYear()}-${5000 + order.id}`,
          orderId: order.id,
          customerId: customer.id,
          status: "pending",
          paymentMethod,
          subtotal: money(subtotal - discount),
          taxRate: 14,
          tax: money((subtotal - discount) * 0.14),
          total: money(subtotal - discount + (subtotal - discount) * 0.14 + shipping),
          issuedAt: new Date(),
          dueAt: new Date(Date.now() + 7 * 24 * 3600_000),
        },
        { transaction },
      );

      if (offerId) {
        const offer = await Offer.findByPk(offerId, { transaction });
        if (offer) {
          await offer.update(
            { usage: offer.usage + 1, revenue: money(Number(offer.revenue) + total) },
            { transaction },
          );
        }
      }

      return { order, invoice, customer };
    });

    // إيميل تأكيد الطلب للعميل — fire & forget، مش بيأخر الرد
    void notifyOrderConfirmation(
      result.order,
      result.customer,
      lines.map((line) => ({
        name: line.product.name,
        quantity: line.quantity,
        unitPrice: Number(line.product.price),
        lineTotal: line.lineTotal,
      })),
      result.invoice.reference,
    );

    logActivity({
      request,
      action: "order.checkout",
      entity: "order",
      entityId: result.order.id,
      summary: `طلب جديد ${result.order.reference} — ${result.customer.name} — ${Number(result.order.total)} ج.م`,
      details: {
        reference: result.order.reference,
        customer: result.customer.name,
        email: result.customer.email,
        city: result.customer.city,
        total: Number(result.order.total),
        items: lines.length,
        paymentMethod: result.order.paymentMethod,
      },
    });

    return sendCreated(reply, {
      order: {
        id: result.order.id,
        reference: result.order.reference,
        tracking: result.order.tracking,
        status: result.order.status,
        statusMeta: ORDER_STATUS_META[result.order.status as OrderStatus],
        placedAt: result.order.placedAt.toISOString(),
        subtotal: Number(result.order.subtotal),
        discount: Number(result.order.discount),
        shipping: Number(result.order.shipping),
        total: Number(result.order.total),
        paymentMethod: result.order.paymentMethod,
        itemsCount: lines.reduce((sum, line) => sum + line.quantity, 0),
        customer: {
          name: result.customer.name,
          city: result.customer.city,
        },
        estimatedDelivery: new Date(Date.now() + 3 * 24 * 3600_000).toISOString(),
      },
      invoice: {
        reference: result.invoice.reference,
        total: Number(result.invoice.total),
      },
      message: "تم استلام طلبك بنجاح، سنتواصل معك لتأكيد التسليم.",
    });
  });

  app.get("/orders/:reference", async (request, reply) => {
    const { reference } = request.params as { reference: string };
    const order = await findOrFail(
      Order.findOne({
        where: { reference: reference.trim().toUpperCase() },
        include: [
          {
            model: OrderItem,
            as: "items",
            include: [{ model: Product, as: "product", attributes: ["id", "imageUrl"] }],
          },
          { model: Customer, as: "customer", attributes: ["id", "name", "city", "phone"] },
          { model: Invoice, as: "invoice", attributes: ["reference", "total", "status"] },
        ],
      }),
      "لا يوجد طلب بهذا الرقم",
    );

    const phone = order.customer?.phone ?? "";
    const statusMeta = ORDER_STATUS_META[order.status as OrderStatus];

    return sendOk(reply, {
      reference: order.reference,
      status: order.status,
      statusMeta,
      placedAt: order.placedAt.toISOString(),
      total: Number(order.total),
      subtotal: Number(order.subtotal),
      discount: Number(order.discount),
      shipping: Number(order.shipping),
      paymentMethod: order.paymentMethod,
      courier: order.courier,
      tracking: order.tracking,
      city: order.customer?.city ?? "",
      customerName: order.customer?.name ?? "",
      phoneMasked: phone.length > 4 ? `${phone.slice(0, 3)}****${phone.slice(-2)}` : phone,
      items: (order.items ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        imageKey: item.imageKey,
        imageUrl: item.product?.imageUrl ?? null,
        color: item.color,
        size: item.size,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.lineTotal),
      })),
      invoice: order.invoice
        ? {
            reference: order.invoice.reference,
            total: Number(order.invoice.total),
            status: order.invoice.status,
          }
        : null,
    });
  });

  app.post("/reviews", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const body = parseInput(reviewSchema, request.body);
    const product = await findOrFail(Product.findOne({ where: { id: body.productId, isActive: true } }), "الصنف غير موجود");

    const email = (body.email ?? "").toLowerCase().trim();
    const customerMatchers = email ? [{ email }, { phone: body.phone }] : [{ phone: body.phone }];
    let customer = await Customer.findOne({ where: { [Op.or]: customerMatchers } });
    if (!customer) {
      customer = await Customer.create({
        name: body.name,
        email,
        phone: body.phone,
        city: "غير محدد",
        address: null,
        tier: "regular",
        notes: "عميل أضاف مراجعة من المتجر",
      });
    }

    let orderId: number | null = null;
    if (body.orderReference) {
      const order = await Order.findOne({ where: { reference: body.orderReference.trim().toUpperCase() } });
      if (order && order.customerId === customer.id) orderId = order.id;
    }

    const review = await Review.create({
      productId: product.id,
      customerId: customer.id,
      orderId,
      rating: body.rating,
      title: body.title,
      body: body.body,
      status: "pending",
      reply: null,
      repliedAt: null,
    });

    return sendCreated(reply, {
      review: {
        id: review.id,
        status: review.status,
        createdAt: review.createdAt.toISOString(),
      },
      message: "تم إرسال مراجعتك، وستظهر بعد مراجعة الفريق.",
    });
  });
}
