"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.logActivity = logActivity;
const models_1 = require("../db/models");
/**
 * يسجّل حركة في activity_logs — fire-and-forget: أي فشل في التسجيل
 * لا يجب أن يكسر الطلب الأساسي.
 */
function logActivity(input) {
    const user = input.user ?? input.request?.authUser ?? null;
    void models_1.ActivityLog.create({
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
//# sourceMappingURL=activity.js.map