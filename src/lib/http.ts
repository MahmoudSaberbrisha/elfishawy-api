import type { FastifyReply } from "fastify";
import { literal } from "sequelize";
import { z, type ZodTypeAny } from "zod";
import { AppError } from "./errors";

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function sendOk<T>(reply: FastifyReply, data: T, meta?: unknown) {
  return reply.send({ success: true, data, ...(meta ? { meta } : {}) });
}

export function sendCreated<T>(reply: FastifyReply, data: T) {
  return reply.status(201).send({ success: true, data });
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(1000).default(10),
});

export function paginationMeta(total: number, page: number, pageSize: number): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** يتحقق من المدخلات ويعيد رسالة عربية واضحة عند الفشل. */
export function parseInput<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join(".") || "(root)",
      message: issue.message,
    }));
    throw AppError.badRequest("بيانات غير صحيحة", details);
  }
  return result.data;
}

/** يبحث عن العنصر أو يرمي خطأ 404. */
export async function findOrFail<T>(finder: Promise<T | null>, message?: string): Promise<T> {
  const value = await finder;
  if (!value) throw AppError.notFound(message);
  return value;
}

export function money(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Sequelize يقبل Literal داخل group وقت التشغيل لكن تعريفات الأنواع لا تسمح به،
 * لذا نلفّه هنا بدل تكرار التحويلات في كل استعلام.
 */
export function groupLiteral(expression: string): string {
  return literal(expression) as unknown as string;
}
