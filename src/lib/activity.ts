import type { FastifyRequest } from "fastify";
import { ActivityLog, type ActivityLevel } from "../db/models";
import type { AuthUser } from "../plugins/auth";

type LogActivityInput = {
  /** المستخدم المنفّذ — يُستخرج تلقائياً من request.authUser لو متاح */
  user?: AuthUser | null;
  request?: FastifyRequest;
  action: string;
  entity?: string;
  entityId?: string | number | null;
  summary: string;
  details?: Record<string, unknown>;
  level?: ActivityLevel;
};

/**
 * يسجّل حركة في activity_logs — fire-and-forget: أي فشل في التسجيل
 * لا يجب أن يكسر الطلب الأساسي.
 */
export function logActivity(input: LogActivityInput): void {
  const user = input.user ?? input.request?.authUser ?? null;

  void ActivityLog.create({
    userId: user?.id ?? null,
    actorName: user?.name ?? "النظام",
    actorEmail: user?.email ?? "",
    action: input.action,
    entity: input.entity ?? "",
    entityId: input.entityId != null ? String(input.entityId) : "",
    summary: input.summary.slice(0, 500),
    details: input.details ?? {},
    level: input.level ?? "info",
    ip: input.request?.ip ?? null,
  }).catch((error) => {
    // لا نرمي الخطأ — التسجيل مساعد وليس جزءاً من منطق الطلب
    console.error("[activity] failed to write log:", error);
  });
}
