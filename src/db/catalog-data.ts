/**
 * كتالوج المتجر الموحّد: نفس التصنيفات والأصناف التي تظهر في الواجهة.
 * تُستخدم هذه البيانات في الزراعة الأولية فقط، وبعدها تصبح قاعدة البيانات
 * هي المصدر الوحيد للحقيقة للواجهة ولوحة التحكم معاً.
 */

export interface CategorySeed {
  slug: string;
  name: string;
  tagline: string;
  icon: string;
  imageKey: string;
  sortOrder: number;
}

export const CATEGORY_SEEDS: CategorySeed[] = [
  { slug: "crystal-chandeliers", name: "نجف كريستال", tagline: "فخامة الكريستال الأصلي", icon: "💎", imageKey: "home", sortOrder: 1 },
  { slug: "classic-chandeliers", name: "نجف كلاسيكي", tagline: "تصاميم تقليدية فاخرة", icon: "👑", imageKey: "beauty", sortOrder: 2 },
  { slug: "modern-chandeliers", name: "نجف مودرن", tagline: "تصاميم عصرية معاصرة", icon: "✨", imageKey: "tech", sortOrder: 3 },
  { slug: "pendant-lights", name: "دلايات معلقة", tagline: "إضاءة أنيقة ومعلقة", icon: "🔆", imageKey: "fashion", sortOrder: 4 },
  { slug: "wall-lights", name: "إضاءة حائط", tagline: "أباليك داخلية وخارجية", icon: "🕯️", imageKey: "gaming", sortOrder: 5 },
  { slug: "floor-lamps", name: "إضاءة أرضية", tagline: "لمبات وإنارة أرضية", icon: "💡", imageKey: "sports", sortOrder: 6 },
];

/** [الاسم, الماركة, القسم الفرعي, الرابط, السعر, السعر قبل الخصم, الشارة] */
type ProductTuple = [string, string, string, string, number, number, string?];

const PRODUCT_SEEDS: Record<string, ProductTuple[]> = {
  "crystal-chandeliers": [
    ["نجفة كريستال فاخرة 12 ذراع", "Royal Light", "كريستال كلاسيكي", "crystal-chandelier-12-arms", 12500, 15000, "الأكثر مبيعاً"],
    ["نجفة كريستال مودرن 8 أذرع", "Crystal Palace", "كريستال مودرن", "modern-crystal-8-arms", 9800, 12000],
    ["نجفة كريستال ملونة", "Royal Light", "كريستال ملون", "colored-crystal-chandelier", 14200, 17500, "إصدار محدود"],
    ["نجفة كريستال صغيرة 6 أذرع", "Lumière", "كريستال صغير", "small-crystal-6-arms", 7500, 0],
    ["نجفة كريستال دائرية فخمة", "Crystal Palace", "كريستال كلاسيكي", "round-crystal-luxury", 18900, 22000, "خصم كبير"],
    ["نجفة كريستال حديثة LED", "Nova Light", "كريستال مودرن", "led-crystal-modern", 11200, 0],
  ],
  "classic-chandeliers": [
    ["نجفة نحاسية كلاسيك 8 أذرع", "Egyptian Brass", "نحاسي", "brass-classic-8-arms", 8900, 11000],
    ["نجفة مطلية بالذهب 10 أذرع", "Golden Age", "مطلي بالذهب", "gold-plated-10-arms", 16500, 19500, "جديد"],
    ["نجفة أنتيك فرنسية", "Maison Lumière", "أنتيك", "french-antique-chandelier", 21000, 0],
    ["نجفة نحاسية مع كريستال", "Royal Light", "نحاسي", "brass-crystal-mix", 13400, 16000],
    ["نجفة كلاسيك ذهبية فاخرة", "Golden Age", "مطلي بالذهب", "luxury-gold-classic", 19800, 23500],
    ["نجفة فرنسية صغيرة", "Maison Lumière", "فرنسي", "small-french-chandelier", 9200, 0],
  ],
  "modern-chandeliers": [
    ["نجفة هندسية عصرية", "Design Studio", "هندسي", "geometric-modern-chandelier", 7800, 9500, "الأكثر مبيعاً"],
    ["نجفة LED حديثة قابلة للتحكم", "Smart Light", "LED حديث", "smart-led-chandelier", 10500, 13000],
    ["نجفة مينيمال بسيطة", "Minimalist", "مينيمال", "minimal-simple-chandelier", 5900, 0],
    ["نجفة صناعية معدنية", "Industrial Co", "صناعي", "industrial-metal-chandelier", 6800, 8500],
    ["نجفة دائرية LED مودرن", "Nova Light", "LED حديث", "circular-led-modern", 9200, 11500],
    ["نجفة هندسية ذهبية", "Design Studio", "هندسي", "gold-geometric-modern", 8900, 0],
  ],
  "pendant-lights": [
    ["دلاية معلقة زجاج شفاف", "Casa Light", "للسفرة", "glass-pendant-dining", 1200, 1600],
    ["مجموعة 3 دلايات للمطبخ", "Kitchen Pro", "للمطبخ", "kitchen-3-pendants-set", 2800, 3400],
    ["دلاية معلقة نحاسية للبار", "Bar Light", "للبار", "brass-bar-pendant", 890, 0],
    ["دلايات متعددة الألوان", "Color Light", "متعددة", "multicolor-pendants", 3200, 4000],
    ["دلاية معلقة كريستال صغيرة", "Lumière", "للسفرة", "small-crystal-pendant", 1890, 2300],
    ["دلاية LED مودرن", "Smart Light", "للمطبخ", "led-modern-pendant", 1450, 0],
  ],
  "wall-lights": [
    ["أباليك حائط كلاسيك مزدوج", "Classic Wall", "أباليك كلاسيك", "classic-wall-double", 890, 1200],
    ["أباليك حائط مودرن LED", "Modern Wall", "أباليك مودرن", "modern-led-wall", 1250, 1600],
    ["أباليك خارجي مضاد للماء", "Outdoor Light", "خارجي", "waterproof-outdoor-wall", 1680, 0],
    ["أباليك LED قابل للتحكم", "Smart Wall", "LED", "smart-control-wall-light", 1890, 2400],
    ["أباليك نحاسي كلاسيك", "Egyptian Brass", "أباليك كلاسيك", "brass-classic-wall", 1120, 1450],
    ["أباليك مودرن أسود مات", "Design Studio", "أباليك مودرن", "black-matte-modern-wall", 980, 0],
  ],
  "floor-lamps": [
    ["لمبة أرضية كلاسيك نحاسية", "Classic Floor", "كلاسيك", "brass-classic-floor", 2800, 3500],
    ["لمبة أرضية مودرن طويلة", "Modern Floor", "مودرن", "tall-modern-floor-lamp", 2200, 2800],
    ["لمبة قراءة قابلة للتعديل", "Reading Light", "قراءة", "adjustable-reading-lamp", 1650, 0],
    ["كشاف أرضي LED", "Spotlight", "كشافات", "led-floor-spotlight", 1980, 2450],
    ["لمبة أرضية ثلاثية", "Triple Light", "مودرن", "triple-modern-floor", 3400, 4200],
    ["لمبة أرضية خشبية عصرية", "Wood Light", "مودرن", "wooden-modern-floor", 2650, 0],
  ],
};

const COLOR_SETS = ["ذهبي", "فضي", "نحاسي", "أسود مات", "كروم"];
const SIZE_SETS = ["صغير", "متوسط", "كبير", "كبير جداً"];

export interface ProductSeed {
  sku: string;
  slug: string;
  name: string;
  brand: string;
  subcategory: string;
  categorySlug: string;
  description: string;
  price: number;
  compareAtPrice: number | null;
  cost: number;
  stock: number;
  reorderPoint: number;
  badge: string | null;
  colors: string[];
  sizes: string[];
  features: string[];
  specs: Record<string, string>;
  fastDelivery: boolean;
  supplierIndex: number;
}

export const PRODUCT_SEED_LIST: ProductSeed[] = Object.entries(PRODUCT_SEEDS).flatMap(
  ([categorySlug, list], categoryIndex) =>
    list.map(([name, brand, subcategory, slug, price, oldPrice, badge], index) => ({
      sku: `LX-${categorySlug.slice(0, 2).toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
      slug,
      name,
      brand,
      subcategory,
      categorySlug,
      description: `${name} من ${brand} — تصميم فاخر يجمع بين الجمال والأناقة. مصنوع من مواد عالية الجودة لإضاءة مثالية وديكور راقي. منتج أصلي مع ضمان رسمي وشحن آمن لجميع المدن.`,
      price,
      compareAtPrice: oldPrice > 0 ? oldPrice : null,
      cost: Math.round(price * 0.58 * 100) / 100,
      stock: ((index * 5 + categoryIndex * 3) % 25) + 2,
      reorderPoint: 2,
      badge: badge ?? null,
      colors: COLOR_SETS.slice(0, (index % 3) + 2),
      sizes: [],
      features: [
        "مواد عالية الجودة ومقاومة للصدأ",
        "ضمان رسمي لمدة سنتين",
        "تركيب مجاني داخل القاهرة والجيزة",
        "إمكانية الإرجاع خلال 7 أيام",
        "استهلاك منخفض للطاقة",
      ],
      specs: {
        "العلامة التجارية": brand,
        "النوع": subcategory,
        "المادة": categorySlug.includes("crystal") ? "كريستال + نحاس" : categorySlug.includes("classic") ? "نحاس مطلي" : "معدن + زجاج",
        "نوع اللمبة": categorySlug.includes("modern") || categorySlug.includes("pendant") || categorySlug.includes("wall") ? "E14 / GU10" : "E14",
        "عدد اللمبات": categorySlug.includes("chandelier") ? String((index % 4) * 2 + 6) : categorySlug.includes("pendant") ? "1-3" : "1-2",
        "الفولت": "220V",
        "القوة": categorySlug.includes("chandelier") ? `${((index % 4) * 2 + 6) * 40}W` : "40-120W",
        "بلد المنشأ": categorySlug.includes("crystal") ? "إيطاليا" : categorySlug.includes("classic") ? "مصر" : "تركيا",
        "الضمان": "سنتان",
        "رقم الموديل": slug.toUpperCase(),
      },
      fastDelivery: index % 2 === 0,
      supplierIndex: (categoryIndex + index) % 6,
    })),
);
