"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TABLES_TO_TRUNCATE = void 0;
exports.truncateAll = truncateAll;
exports.clearDatabase = clearDatabase;
exports.seedDatabase = seedDatabase;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const env_1 = require("../config/env");
const sequelize_1 = require("./sequelize");
const models_1 = require("./models");
const permissions_1 = require("../lib/permissions");
const sales_1 = require("./models/sales");
const catalog_data_1 = require("./catalog-data");
/** مولّد أرقام شبه عشوائي ثابت ليصبح المحتوى الأولي قابلاً للتكرار. */
function createRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const random = createRandom(20261110);
function pick(items) {
    return items[Math.floor(random() * items.length)];
}
function between(min, max) {
    return Math.floor(random() * (max - min + 1)) + min;
}
const SUPPLIERS = [
    { name: "النور للتوزيع", phone: "01001234567", email: "sales@alnour.com" },
    { name: "دلتا تريدنج", phone: "01007654321", email: "info@deltatrading.com" },
    { name: "أورينت إمبورت", phone: "01112223334", email: "orders@orient-import.com" },
    { name: "كايرو جروب", phone: "01223334445", email: "hello@cairogroup.com" },
    { name: "سكاي لاين", phone: "01555667788", email: "contact@skyline.com" },
    { name: "مصر الحديثة", phone: "01099887766", email: "support@modern-eg.com" },
];
const CUSTOMER_NAMES = [
    "دينا رؤوف",
    "حسن النجار",
    "مريم الشريف",
    "أحمد سمير",
    "نور الهدى",
    "خالد عبد الله",
    "سلمى فؤاد",
    "ياسمين ماهر",
    "طه حسين",
    "روان أشرف",
    "مصطفى كامل",
    "هبة مجدي",
    "عمر الشاذلي",
    "فاطمة الزهراء",
    "زياد عادل",
    "منة الله سامي",
    "إسلام رجب",
    "أمنية فتحي",
    "كريم الجندي",
    "شروق نبيل",
    "محمود عوض",
    "ريم سعيد",
    "أيمن صلاح",
    "جنى مصطفى",
    "سيف الدين",
    "لمياء وليد",
    "نبيل شكري",
    "هند رمضان",
    "أشرف زكي",
    "سارة يوسف",
];
const CITIES = ["القاهرة", "الجيزة", "الإسكندرية", "المنصورة", "المنوفية", "أسيوط", "بورسعيد", "الغردقة"];
const REVIEW_TITLES = [
    "جودة أعلى من المتوقع",
    "تجربة شراء ممتازة",
    "التوصيل سريع",
    "منتج رائع",
    "يستحق السعر",
    "جيد لكن التغليف بسيط",
    "لم يعجبني اللون",
    "خدمة عملاء متعاونة",
    "سأكرر الشراء",
    "منتج أصلي 100%",
];
const REVIEW_BODIES = [
    "المنتج وصل في ميعاده وبجودة عالية جداً، التغليف فخم ويليق بالماركة.",
    "تعاملت مع خدمة العملاء وكانوا متعاونين جداً، المنتج مطابق للوصف.",
    "الخامة ممتازة والسعر مناسب مقارنة بالجودة، أنصح به بشدة.",
    "التوصيل كان أسرع من المتوقع، لكن المقاس أصغر قليلاً من المتوقع.",
    "تجربة ممتازة من أول الطلب لحد الاستلام، شكراً جاليري ELFISHAWY.",
    "المنتج جميل لكن لاحظت خدش صغير عند الاستلام، تم حل الموضوع بسرعة.",
];
const EXPENSE_CATEGORIES = [
    { name: "شحن وتوصيل", weight: 0.28 },
    { name: "رواتب الفريق", weight: 0.34 },
    { name: "تسويق وإعلانات", weight: 0.18 },
    { name: "إيجار ومخازن", weight: 0.12 },
    { name: "تغليف ومستلزمات", weight: 0.08 },
];
const COURIERS = ["جاليري ELFISHAWY إكسبرس", "أرامكس مصر", "بوسطة", "مستر شيب"];
const STATUS_POOL = [
    "delivered",
    "delivered",
    "delivered",
    "delivered",
    "shipped",
    "shipped",
    "out_for_delivery",
    "processing",
    "processing",
    "packed",
    "pending",
    "cancelled",
    "refunded",
];
const CHANNEL_POOL = ["web", "web", "web", "web", "app", "app", "whatsapp", "instagram"];
exports.TABLES_TO_TRUNCATE = [
    "stocktake_items",
    "stock_movements",
    "invoices",
    "order_items",
    "reviews",
    "orders",
    "customers",
    "products",
    "categories",
    "suppliers",
    "offers",
    "transactions",
    "stocktakes",
    "users",
    "roles",
];
function statusToPayment(status) {
    if (status === "refunded")
        return "refunded";
    if (status === "cancelled")
        return "failed";
    if (status === "pending")
        return "pending";
    return "paid";
}
function monthsAgo(months, day) {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - months, Math.min(day, 27), 10, 30, 0);
    return date > now ? now : date;
}
async function truncateAll() {
    await sequelize_1.sequelize.query("SET FOREIGN_KEY_CHECKS = 0");
    try {
        for (const table of exports.TABLES_TO_TRUNCATE) {
            await sequelize_1.sequelize.query(`TRUNCATE TABLE \`${table}\``);
        }
    }
    finally {
        await sequelize_1.sequelize.query("SET FOREIGN_KEY_CHECKS = 1");
    }
}
/**
 * يفرّغ المتجر بالكامل ويبقي فقط الأدوار ومالك المتجر،
 * حتى يبدأ المستخدم ببيانات حقيقية من الصفر بدل المحتوى التجريبي.
 */
async function clearDatabase() {
    await truncateAll();
    await sequelize_1.sequelize.transaction(async (transaction) => {
        await models_1.Role.bulkCreate(permissions_1.ROLE_DEFINITIONS.map((role) => ({
            key: role.key,
            name: role.name,
            description: role.description,
            permissions: role.permissions,
        })), { transaction });
        await models_1.User.create({
            name: env_1.env.SEED_OWNER_NAME,
            email: env_1.env.SEED_OWNER_EMAIL.toLowerCase(),
            roleKey: "owner",
            status: "active",
            phone: null,
            passwordHash: await bcryptjs_1.default.hash(env_1.env.SEED_OWNER_PASSWORD, 10),
            lastActiveAt: new Date(),
            joinedAt: new Date(),
        }, { transaction });
    });
}
async function seedDatabase() {
    await truncateAll();
    await sequelize_1.sequelize.transaction(async (transaction) => {
        await models_1.Role.bulkCreate(permissions_1.ROLE_DEFINITIONS.map((role) => ({
            key: role.key,
            name: role.name,
            description: role.description,
            permissions: role.permissions,
        })), { transaction });
        const passwordHash = await bcryptjs_1.default.hash(env_1.env.SEED_OWNER_PASSWORD, 10);
        const teamSeed = [
            { name: env_1.env.SEED_OWNER_NAME, email: env_1.env.SEED_OWNER_EMAIL, roleKey: "owner", status: "active" },
            { name: "أحمد فتحي", email: "ahmed.fathy@galaryabo3weasha.store", roleKey: "manager", status: "active" },
            { name: "منى عبد الرحمن", email: "mona.abdelrahman@galaryabo3weasha.store", roleKey: "accountant", status: "active" },
            { name: "كريم مصطفى", email: "karim.mostafa@galaryabo3weasha.store", roleKey: "inventory", status: "active" },
            { name: "سارة إبراهيم", email: "sara.ibrahim@galaryabo3weasha.store", roleKey: "support", status: "active" },
            { name: "يوسف حسن", email: "youssef.hassan@galaryabo3weasha.store", roleKey: "support", status: "invited" },
            { name: "ليلى سمير", email: "laila.samir@galaryabo3weasha.store", roleKey: "accountant", status: "active" },
            { name: "عمر خالد", email: "omar.khaled@galaryabo3weasha.store", roleKey: "inventory", status: "active" },
            { name: "ندى مجدي", email: "nada.magdy@galaryabo3weasha.store", roleKey: "support", status: "suspended" },
        ];
        await models_1.User.bulkCreate(teamSeed.map((member, index) => ({
            ...member,
            passwordHash,
            phone: `0101000${String(1000 + index)}`,
            lastActiveAt: member.status === "active" ? new Date(Date.now() - index * 3600_000) : null,
            joinedAt: new Date(Date.now() - (index + 1) * 45 * 24 * 3600_000),
        })), { transaction });
        const categories = await models_1.Category.bulkCreate(catalog_data_1.CATEGORY_SEEDS, { transaction, returning: true });
        const suppliers = await models_1.Supplier.bulkCreate(SUPPLIERS, { transaction, returning: true });
        const categoryBySlug = new Map(categories.map((category) => [category.slug, category]));
        const products = await models_1.Product.bulkCreate(catalog_data_1.PRODUCT_SEED_LIST.map((item) => ({
            sku: item.sku,
            slug: item.slug,
            name: item.name,
            brand: item.brand,
            subcategory: item.subcategory,
            description: item.description,
            categoryId: categoryBySlug.get(item.categorySlug).id,
            supplierId: suppliers[item.supplierIndex]?.id ?? null,
            price: item.price,
            compareAtPrice: item.compareAtPrice,
            cost: item.cost,
            stock: item.stock,
            reserved: between(0, 3),
            reorderPoint: item.reorderPoint,
            badge: item.badge,
            colors: item.colors,
            sizes: item.sizes,
            features: item.features,
            specs: item.specs,
            fastDelivery: item.fastDelivery,
            rating: 0,
            ratingCount: 0,
            sold: 0,
            warehouse: item.supplierIndex % 3 === 0
                ? "مخزن الإسكندرية"
                : item.supplierIndex % 5 === 0
                    ? "مخزن أسيوط"
                    : "مخزن القاهرة الرئيسي",
            imageUrl: null,
            isActive: true,
        })), { transaction, returning: true });
        const productCategorySlug = new Map(products.map((product) => {
            const category = categories.find((row) => row.id === product.categoryId);
            return [product.id, category?.slug ?? "tech"];
        }));
        const customers = await models_1.Customer.bulkCreate(CUSTOMER_NAMES.map((name, index) => ({
            name,
            email: `customer${index + 1}@example.com`,
            phone: `010${String(20000000 + index * 137).padStart(8, "0")}`,
            city: pick(CITIES),
            address: `شارع ${between(1, 90)}، ${pick(CITIES)}`,
            tier: (index % 9 === 0 ? "vip" : index % 13 === 0 ? "wholesale" : "regular"),
            notes: null,
        })), { transaction, returning: true });
        const ordersPayload = [];
        const linesByReference = new Map();
        let orderSequence = 101000;
        for (let index = 0; index < 360; index += 1) {
            const customer = pick(customers);
            const status = index < 8 ? "pending" : pick(STATUS_POOL);
            const monthsBack = index < 60 ? between(0, 1) : between(0, 11);
            const placedAt = monthsAgo(monthsBack, between(1, 27));
            const linesCount = between(1, 3);
            const chosen = new Set();
            const lines = [];
            let subtotal = 0;
            for (let line = 0; line < linesCount; line += 1) {
                const product = pick(products);
                if (chosen.has(product.id))
                    continue;
                chosen.add(product.id);
                const quantity = between(1, 3);
                const lineTotal = Math.round(product.price * quantity * 100) / 100;
                subtotal += lineTotal;
                lines.push({
                    product,
                    categorySlug: productCategorySlug.get(product.id) ?? "tech",
                    quantity,
                    color: product.colors.length > 0 ? pick(product.colors) : null,
                    size: product.sizes.length > 0 ? pick(product.sizes) : null,
                    lineTotal,
                });
            }
            subtotal = Math.round(subtotal * 100) / 100;
            const discount = random() > 0.75 ? Math.round(subtotal * 0.1 * 100) / 100 : 0;
            const shipping = subtotal > 3000 ? 0 : 60;
            const paymentMethod = pick(sales_1.PAYMENT_METHODS);
            orderSequence += 1;
            const reference = `LX-${orderSequence}`;
            linesByReference.set(reference, lines);
            ordersPayload.push({
                reference,
                customerId: customer.id,
                status,
                channel: pick(CHANNEL_POOL),
                paymentMethod,
                paymentStatus: statusToPayment(status),
                offerCode: discount > 0 ? "LUX25" : null,
                subtotal,
                discount,
                shipping,
                total: Math.round((subtotal - discount + shipping) * 100) / 100,
                courier: pick(COURIERS),
                tracking: `EG${between(10_000_000, 99_999_999)}`,
                note: random() > 0.85 ? "العميل طلب التوصيل بعد الخامسة مساءً." : null,
                placedAt,
                createdAt: placedAt,
                updatedAt: placedAt,
            });
        }
        await models_1.Order.bulkCreate(ordersPayload, { transaction, validate: true });
        const createdOrders = await models_1.Order.findAll({ transaction, order: [["id", "ASC"]] });
        const itemsPayload = createdOrders.flatMap((order) => (linesByReference.get(order.reference) ?? []).map((line) => ({
            orderId: order.id,
            productId: line.product.id,
            name: line.product.name,
            imageKey: line.categorySlug,
            color: line.color,
            size: line.size,
            quantity: line.quantity,
            unitPrice: line.product.price,
            lineTotal: line.lineTotal,
        })));
        await models_1.OrderItem.bulkCreate(itemsPayload, { transaction, validate: true });
        const invoicesPayload = createdOrders.map((order, index) => {
            const base = Math.round((order.subtotal - order.discount) * 100) / 100;
            const tax = Math.round(base * 0.14 * 100) / 100;
            const total = Math.round((base + tax + order.shipping) * 100) / 100;
            const issuedAt = order.placedAt;
            const dueAt = new Date(issuedAt.getTime() + 7 * 24 * 3600_000);
            const status = order.paymentStatus === "paid"
                ? "paid"
                : order.paymentStatus === "refunded"
                    ? "refunded"
                    : dueAt < new Date()
                        ? "overdue"
                        : "pending";
            return {
                reference: `INV-${issuedAt.getFullYear()}-${1000 + index + 1}`,
                orderId: order.id,
                customerId: order.customerId,
                status,
                paymentMethod: order.paymentMethod,
                subtotal: base,
                taxRate: 14,
                tax,
                total,
                issuedAt,
                dueAt,
                createdAt: issuedAt,
                updatedAt: issuedAt,
            };
        });
        await models_1.Invoice.bulkCreate(invoicesPayload, { transaction, validate: true });
        // مراجعات حقيقية مرتبطة بالعملاء والأصناف، ونحسب منها تقييم كل صنف.
        const reviewStatuses = ["published", "published", "published", "published", "pending", "rejected"];
        await models_1.Review.bulkCreate(Array.from({ length: 96 }).map((_, index) => {
            const product = products[index % products.length];
            const customer = customers[(index * 7) % customers.length];
            const createdAt = monthsAgo(between(0, 5), between(1, 27));
            const published = index % 6 !== 4 && index % 6 !== 5;
            return {
                productId: product.id,
                customerId: customer.id,
                orderId: null,
                rating: pick([5, 5, 4, 4, 3, 2]),
                title: pick(REVIEW_TITLES),
                body: pick(REVIEW_BODIES),
                status: pick(reviewStatuses),
                reply: published && random() > 0.7 ? "شكراً لك على ثقتك في جاليري ELFISHAWY، سعداء بتجربتك معنا." : null,
                repliedAt: null,
                createdAt,
                updatedAt: createdAt,
            };
        }), { transaction });
        const publishedRatings = await models_1.Review.findAll({
            attributes: [
                "productId",
                [sequelize_1.sequelize.fn("AVG", sequelize_1.sequelize.col("rating")), "avgRating"],
                [sequelize_1.sequelize.fn("COUNT", sequelize_1.sequelize.col("id")), "count"],
            ],
            where: { status: "published" },
            group: ["productId"],
            raw: true,
            transaction,
        });
        for (const row of publishedRatings) {
            await models_1.Product.update({
                rating: Math.round(Number(row.avgRating) * 10) / 10,
                ratingCount: Number(row.count),
            }, { where: { id: Number(row.productId) }, transaction });
        }
        // المبيعات الحقيقية = مجموع كميات الطلبات غير الملغاة.
        const soldRows = (await models_1.OrderItem.findAll({
            attributes: [
                "productId",
                [sequelize_1.sequelize.fn("SUM", sequelize_1.sequelize.col("quantity")), "units"],
            ],
            group: ["productId"],
            raw: true,
            transaction,
        }));
        for (const row of soldRows) {
            await models_1.Product.update({ sold: Number(row.units) }, { where: { id: Number(row.productId) }, transaction });
        }
        const now = new Date();
        const offerSeed = [
            { title: "خصم نهاية العام", code: "LUX25", type: "percentage", value: 25, minOrder: 3000, usage: 184, usageLimit: 500, status: "active", revenue: 412_500 },
            { title: "شحن مجاني لكل المحافظات", code: "FREESHIP", type: "free_shipping", value: 0, minOrder: 1500, usage: 92, usageLimit: 0, status: "active", revenue: 138_000 },
            { title: "هدية مع كل طلب", code: "GIFT3", type: "bundle", value: 0, minOrder: 5000, usage: 37, usageLimit: 100, status: "active", revenue: 96_400 },
            { title: "خصم العملاء الجدد", code: "NEW300", type: "fixed", value: 300, minOrder: 2000, usage: 61, usageLimit: 0, status: "active", revenue: 74_900 },
            { title: "الجمعة البيضاء", code: "BLACK40", type: "percentage", value: 40, minOrder: 4000, usage: 210, usageLimit: 300, status: "expired", revenue: 630_000 },
            { title: "عيد الأم", code: "MOM15", type: "percentage", value: 15, minOrder: 2500, usage: 0, usageLimit: 200, status: "scheduled", revenue: 0 },
            { title: "ولاء العملاء", code: "LOYAL10", type: "percentage", value: 10, minOrder: 1000, usage: 143, usageLimit: 0, status: "paused", revenue: 58_200 },
        ];
        await models_1.Offer.bulkCreate(offerSeed.map((offer, index) => ({
            ...offer,
            startsAt: new Date(now.getTime() - (index + 1) * 20 * 24 * 3600_000),
            endsAt: new Date(now.getTime() + (30 - index * 3) * 24 * 3600_000),
            description: `${offer.title} — عرض ترويجي على تشكيلة مختارة من جاليري ELFISHAWY.`,
        })), { transaction });
        const transactionsPayload = [];
        const deliveredOrders = createdOrders.filter((order) => order.status === "delivered").slice(0, 120);
        deliveredOrders.forEach((order, index) => {
            transactionsPayload.push({
                type: "income",
                title: `تحصيل طلب ${order.reference}`,
                category: "مبيعات المتجر",
                amount: order.total,
                reference: `TRX-IN-${1000 + index}`,
                method: order.paymentMethod,
                occurredAt: order.placedAt,
                createdAt: order.placedAt,
                updatedAt: order.placedAt,
            });
        });
        for (let index = 0; index < 70; index += 1) {
            const category = pick(EXPENSE_CATEGORIES);
            const occurredAt = monthsAgo(between(0, 5), between(1, 27));
            transactionsPayload.push({
                type: "expense",
                title: `${category.name} — ${pick(["دفعة شهرية", "فاتورة", "مستحقات", "طلب شراء"])}`,
                category: category.name,
                amount: Math.round(between(1500, 42_000) * category.weight * 10) / 10,
                reference: `TRX-OUT-${2000 + index}`,
                method: pick(["bank_transfer", "card", "cod"]),
                occurredAt,
                createdAt: occurredAt,
                updatedAt: occurredAt,
            });
        }
        await models_1.Transaction.bulkCreate(transactionsPayload, { transaction, validate: true });
        // جلسات جرد: ثلاث مغلقة سابقاً وجلسة مفتوحة حالياً بانتظار العد.
        const stocktakePlan = [
            { monthsBack: 3, offset: 0, open: false },
            { monthsBack: 2, offset: 6, open: false },
            { monthsBack: 1, offset: 12, open: false },
            { monthsBack: 0, offset: 3, open: true },
        ];
        for (const plan of stocktakePlan) {
            const sessionAt = monthsAgo(plan.monthsBack, plan.open ? 8 : 20);
            const slice = products.slice(plan.offset, plan.offset + 16);
            const session = await models_1.Stocktake.create({
                reference: `STK-${sessionAt.getFullYear()}-${String(plan.monthsBack + 1).padStart(2, "0")}`,
                status: plan.open ? "open" : "completed",
                note: plan.open
                    ? "الجرد الشهري لمخزن القاهرة الرئيسي — جارٍ العد"
                    : `جرد دوري لمخزن القاهرة الرئيسي`,
                completedAt: plan.open ? null : new Date(sessionAt.getTime() + 6 * 3600_000),
                createdBy: 1,
                createdAt: sessionAt,
                updatedAt: sessionAt,
            }, { transaction });
            await models_1.StocktakeItem.bulkCreate(slice.map((product, index) => {
                const counted = plan.open && index >= 11 ? null : product.stock + between(-3, 2);
                return {
                    stocktakeId: session.id,
                    productId: product.id,
                    expectedQty: product.stock,
                    countedQty: counted,
                    variance: counted === null ? 0 : counted - product.stock,
                };
            }), { transaction });
        }
        await models_1.StockMovement.bulkCreate(products.map((product, index) => ({
            productId: product.id,
            delta: product.stock,
            reason: "restock",
            note: "رصيد افتتاحي",
            userId: 1,
            createdAt: new Date(now.getTime() - (index + 1) * 6 * 3600_000),
            updatedAt: new Date(now.getTime() - (index + 1) * 6 * 3600_000),
        })), { transaction, validate: true });
    });
}
//# sourceMappingURL=seed.js.map