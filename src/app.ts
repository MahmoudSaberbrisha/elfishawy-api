import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import staticPlugin from "@fastify/static";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { ValidationError, UniqueConstraintError } from "sequelize";
import { ZodError } from "zod";
import { env } from "./config/env";
import { AppError } from "./lib/errors";
import { logActivity } from "./lib/activity";
import { registerAuth } from "./plugins/auth";
import registerRoutes from "./routes";
import fs from "node:fs";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.isProduction ? "info" : "debug",
      transport: undefined,
    },
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  registerAuth(app);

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
    } catch {
      const error = new AppError(400, "INVALID_JSON", "صيغة JSON غير صحيحة");
      done(error, undefined);
    }
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    // الصور المرفوعة بتتعرض من دومين المتجر (origin مختلف) فلازم cross-origin
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });
  await app.register(cors, {
    origin: env.corsOrigins.includes("*") ? true : env.corsOrigins,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });
  await app.register(multipart);

  const uploadsDir = env.uploadsDir;
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  await app.register(staticPlugin, {
    root: uploadsDir,
    prefix: "/uploads/",
  });
  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    allowList: [],
  });
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { expiresIn: env.JWT_EXPIRES_IN },
  });

  await app.register(swagger, {
    openapi: {
      info: {
        title: "جاليري ELFISHAWY Store API",
        description: "الواجهة الخلفية للوحة تحكم متجر جاليري ELFISHAWY — Fastify + Sequelize + MySQL",
        version: "1.0.0",
      },
      servers: [{ url: `http://localhost:${env.PORT}` }],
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
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        success: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      });
    }

    if (error instanceof ZodError) {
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

    if (error instanceof UniqueConstraintError) {
      return reply.status(409).send({
        success: false,
        error: { code: "DUPLICATE", message: "هذه القيمة مسجلة بالفعل" },
      });
    }

    if (error instanceof ValidationError) {
      return reply.status(422).send({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "بيانات غير صحيحة",
          details: error.errors.map((item) => ({ field: item.path, message: item.message })),
        },
      });
    }

    const statusCode = (error as FastifyError).statusCode ?? 500;
    if (statusCode === 429) {
      return reply.status(429).send({
        success: false,
        error: { code: "TOO_MANY_REQUESTS", message: "محاولات كثيرة، حاول لاحقاً" },
      });
    }
    if (statusCode >= 500) {
      request.log.error({ err: error, url: request.url, method: request.method }, "unhandled error");
      logActivity({
        request,
        action: "http.error",
        entity: "http",
        summary: `${request.method} ${request.url} → ${statusCode}: ${error.message}`,
        details: {
          method: request.method,
          url: request.url,
          statusCode,
          code: (error as FastifyError).code ?? null,
          stack: error.stack ?? null,
        },
        level: "error",
      });
    }

    return reply.status(statusCode >= 400 ? statusCode : 500).send({
      success: false,
      error: {
        code: (error as FastifyError).code ?? "INTERNAL_ERROR",
        message:
          statusCode >= 500 && env.isProduction
            ? "حدث خطأ غير متوقع، حاول لاحقاً"
            : (error as FastifyError).message ?? "حدث خطأ غير متوقع",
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
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    },
  }));

  await app.register(registerRoutes, { prefix: env.API_PREFIX });

  return app;
}
