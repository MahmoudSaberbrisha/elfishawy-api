"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildApp = buildApp;
const fastify_1 = __importDefault(require("fastify"));
const cors_1 = __importDefault(require("@fastify/cors"));
const helmet_1 = __importDefault(require("@fastify/helmet"));
const jwt_1 = __importDefault(require("@fastify/jwt"));
const rate_limit_1 = __importDefault(require("@fastify/rate-limit"));
const multipart_1 = __importDefault(require("@fastify/multipart"));
const static_1 = __importDefault(require("@fastify/static"));
const swagger_1 = __importDefault(require("@fastify/swagger"));
const swagger_ui_1 = __importDefault(require("@fastify/swagger-ui"));
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const env_1 = require("./config/env");
const errors_1 = require("./lib/errors");
const activity_1 = require("./lib/activity");
const auth_1 = require("./plugins/auth");
const routes_1 = __importDefault(require("./routes"));
const node_fs_1 = __importDefault(require("node:fs"));
async function buildApp() {
    const app = (0, fastify_1.default)({
        logger: {
            level: env_1.env.isProduction ? "info" : "debug",
            transport: undefined,
        },
        trustProxy: true,
        bodyLimit: 2 * 1024 * 1024,
    });
    (0, auth_1.registerAuth)(app);
    /**
     * بعض العملاء (وطلبات DELETE بدون جسم) يرسلون Content-Type: application/json
     * مع جسم فارغ. Fastify يرفضها افتراضياً بـ400، لذا نعتبر الجسم الفارغ "لا بيانات".
     */
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
        const raw = typeof body === "string" ? body : body.toString("utf8");
        if (raw.trim() === "") {
            done(null, undefined);
            return;
        }
        try {
            done(null, JSON.parse(raw));
        }
        catch {
            const error = new errors_1.AppError(400, "INVALID_JSON", "صيغة JSON غير صحيحة");
            done(error, undefined);
        }
    });
    await app.register(helmet_1.default, {
        contentSecurityPolicy: false,
        // الصور المرفوعة بتتعرض من دومين المتجر (origin مختلف) فلازم cross-origin
        crossOriginResourcePolicy: { policy: "cross-origin" },
    });
    await app.register(cors_1.default, {
        origin: env_1.env.corsOrigins.includes("*") ? true : env_1.env.corsOrigins,
        credentials: true,
        methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    });
    await app.register(multipart_1.default);
    const uploadsDir = env_1.env.uploadsDir;
    if (!node_fs_1.default.existsSync(uploadsDir)) {
        node_fs_1.default.mkdirSync(uploadsDir, { recursive: true });
    }
    await app.register(static_1.default, {
        root: uploadsDir,
        prefix: "/uploads/",
    });
    await app.register(rate_limit_1.default, {
        max: 300,
        timeWindow: "1 minute",
        allowList: [],
    });
    await app.register(jwt_1.default, {
        secret: env_1.env.JWT_SECRET,
        sign: { expiresIn: env_1.env.JWT_EXPIRES_IN },
    });
    await app.register(swagger_1.default, {
        openapi: {
            info: {
                title: "جاليري ELFISHAWY Store API",
                description: "الواجهة الخلفية للوحة تحكم متجر جاليري ELFISHAWY — Fastify + Sequelize + MySQL",
                version: "1.0.0",
            },
            servers: [{ url: `http://localhost:${env_1.env.PORT}` }],
            tags: [
                { name: "auth", description: "تسجيل الدخول والجلسات" },
                { name: "users", description: "الفريق والصلاحيات" },
                { name: "customers", description: "العملاء" },
                { name: "products", description: "المنتجات والمخزون" },
                { name: "orders", description: "الطلبات" },
                { name: "invoices", description: "الفواتير" },
                { name: "finance", description: "المالية" },
                { name: "reviews", description: "آراء العملاء" },
                { name: "offers", description: "العروض والخصومات" },
                { name: "stocktakes", description: "الجرد" },
                { name: "dashboard", description: "نظرة عامة" },
            ],
            components: {
                securitySchemes: {
                    bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
                },
            },
        },
    });
    await app.register(swagger_ui_1.default, { routePrefix: "/docs" });
    app.setErrorHandler((error, request, reply) => {
        if (error instanceof errors_1.AppError) {
            return reply.status(error.statusCode).send({
                success: false,
                error: {
                    code: error.code,
                    message: error.message,
                    ...(error.details ? { details: error.details } : {}),
                },
            });
        }
        if (error instanceof zod_1.ZodError) {
            return reply.status(400).send({
                success: false,
                error: {
                    code: "VALIDATION_ERROR",
                    message: "بيانات غير صحيحة",
                    details: error.issues.map((issue) => ({
                        field: issue.path.join(".") || "(root)",
                        message: issue.message,
                    })),
                },
            });
        }
        if (error instanceof sequelize_1.UniqueConstraintError) {
            return reply.status(409).send({
                success: false,
                error: { code: "DUPLICATE", message: "هذه القيمة مسجلة بالفعل" },
            });
        }
        if (error instanceof sequelize_1.ValidationError) {
            return reply.status(422).send({
                success: false,
                error: {
                    code: "VALIDATION_ERROR",
                    message: "بيانات غير صحيحة",
                    details: error.errors.map((item) => ({ field: item.path, message: item.message })),
                },
            });
        }
        const statusCode = error.statusCode ?? 500;
        if (statusCode === 429) {
            return reply.status(429).send({
                success: false,
                error: { code: "TOO_MANY_REQUESTS", message: "محاولات كثيرة، حاول لاحقاً" },
            });
        }
        if (statusCode >= 500) {
            request.log.error({ err: error, url: request.url, method: request.method }, "unhandled error");
            (0, activity_1.logActivity)({
                request,
                action: "http.error",
                entity: "http",
                summary: `${request.method} ${request.url} → ${statusCode}: ${error.message}`,
                details: {
                    method: request.method,
                    url: request.url,
                    statusCode,
                    code: error.code ?? null,
                    stack: error.stack ?? null,
                },
                level: "error",
            });
        }
        return reply.status(statusCode >= 400 ? statusCode : 500).send({
            success: false,
            error: {
                code: error.code ?? "INTERNAL_ERROR",
                message: statusCode >= 500 && env_1.env.isProduction
                    ? "حدث خطأ غير متوقع، حاول لاحقاً"
                    : error.message ?? "حدث خطأ غير متوقع",
            },
        });
    });
    app.setNotFoundHandler((request, reply) => {
        reply.status(404).send({
            success: false,
            error: { code: "NOT_FOUND", message: `المسار غير موجود: ${request.method} ${request.url}` },
        });
    });
    app.get("/health", async () => ({
        success: true,
        data: {
            status: "ok",
            uptime: Math.round(process.uptime()),
            environment: env_1.env.NODE_ENV,
            timestamp: new Date().toISOString(),
        },
    }));
    await app.register(routes_1.default, { prefix: env_1.env.API_PREFIX });
    return app;
}
//# sourceMappingURL=app.js.map