"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.env = void 0;
require("dotenv/config");
const node_path_1 = __importDefault(require("node:path"));
const zod_1 = require("zod");
const envSchema = zod_1.z.object({
    NODE_ENV: zod_1.z.enum(["development", "test", "production"]).default("development"),
    PORT: zod_1.z.coerce.number().int().positive().default(4000),
    HOST: zod_1.z.string().default("0.0.0.0"),
    API_PREFIX: zod_1.z.string().default("/api/v1"),
    API_BASE_URL: zod_1.z.string().default("http://localhost:4000"),
    // رابط الواجهة الأمامية — بيتستخدم في روابط المنتجات داخل فيد فيسبوك كتالوج
    STORE_URL: zod_1.z.string().default("https://gallery-ELFISHAWY.al-brisha.com"),
    // مكان تخزين الملفات المرفوعة — حط مسار خارج فولدر المشروع على الإنتاج
    // عشان الصور متتمسحش مع كل deploy. فاضي = <cwd>/uploads
    UPLOADS_DIR: zod_1.z.string().default(""),
    GOOGLE_CLIENT_ID: zod_1.z.string().default(""),
    GOOGLE_CLIENT_SECRET: zod_1.z.string().default(""),
    CORS_ORIGINS: zod_1.z.string().default("http://localhost:5173"),
    // ---------- Facebook / Meta (Pages + Ads + WhatsApp Cloud API) ----------
    FACEBOOK_APP_ID: zod_1.z.string().default(""),
    FACEBOOK_APP_SECRET: zod_1.z.string().default(""),
    // توكن احتياطي عام — يُستخدم لو مفيش ربط حساب من لوحة التحكم
    FACEBOOK_ACCESS_TOKEN: zod_1.z.string().default(""),
    FACEBOOK_PAGE_ID: zod_1.z.string().default(""),
    FACEBOOK_AD_ACCOUNT_ID: zod_1.z.string().default(""),
    // توكن WhatsApp Cloud API (ممكن يختلف عن توكن الصفحة)
    WHATSAPP_ACCESS_TOKEN: zod_1.z.string().default(""),
    // رقم الهاتفي ID بتاع WhatsApp (Phone Number ID) — اختياري، بيتجاب من API
    WHATSAPP_PHONE_NUMBER_ID: zod_1.z.string().default(""),
    // توكن التحقق بتاع webhook الواتساب
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: zod_1.z.string().default(""),
    // ---------- Facebook Conversions API (server-side events) ----------
    FACEBOOK_PIXEL_ID: zod_1.z.string().default(""),
    FACEBOOK_CAPI_TOKEN: zod_1.z.string().default(""),
    DB_HOST: zod_1.z.string().default("127.0.0.1"),
    DB_PORT: zod_1.z.coerce.number().int().positive().default(3306),
    DB_NAME: zod_1.z.string().default("luxora"),
    DB_USER: zod_1.z.string().default("root"),
    DB_PASSWORD: zod_1.z.string().default(""),
    DB_LOGGING: zod_1.z
        .string()
        .default("false")
        .transform((value) => value.toLowerCase() === "true"),
    DB_SYNC: zod_1.z
        .string()
        .default("false")
        .transform((value) => value.toLowerCase() === "true"),
    JWT_SECRET: zod_1.z.string().min(16, "JWT_SECRET مطلوب بطول 16 حرفاً على الأقل"),
    JWT_EXPIRES_IN: zod_1.z.string().default("8h"),
    REFRESH_TOKEN_SECRET: zod_1.z.string().min(16, "REFRESH_TOKEN_SECRET مطلوب بطول 16 حرفاً على الأقل"),
    REFRESH_TOKEN_EXPIRES_IN: zod_1.z.string().default("30d"),
    SEED_OWNER_NAME: zod_1.z.string().default("مالك المتجر"),
    SEED_OWNER_EMAIL: zod_1.z.string().email().default("admin@galaryabo3weasha.store"),
    SEED_OWNER_PASSWORD: zod_1.z.string().min(8).default("Admin@12345"),
});
const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
    const details = parsed.error.issues
        .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
        .join("\n");
    // eslint-disable-next-line no-console
    console.error(`إعدادات البيئة غير صحيحة:\n${details}`);
    process.exit(1);
}
exports.env = {
    ...parsed.data,
    isProduction: parsed.data.NODE_ENV === "production",
    uploadsDir: parsed.data.UPLOADS_DIR || node_path_1.default.join(process.cwd(), "uploads"),
    corsOrigins: parsed.data.CORS_ORIGINS.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
};
//# sourceMappingURL=env.js.map