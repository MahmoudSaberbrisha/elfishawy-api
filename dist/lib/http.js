"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paginationSchema = void 0;
exports.sendOk = sendOk;
exports.sendCreated = sendCreated;
exports.paginationMeta = paginationMeta;
exports.parseInput = parseInput;
exports.findOrFail = findOrFail;
exports.money = money;
exports.groupLiteral = groupLiteral;
const sequelize_1 = require("sequelize");
const zod_1 = require("zod");
const errors_1 = require("./errors");
function sendOk(reply, data, meta) {
    return reply.send({ success: true, data, ...(meta ? { meta } : {}) });
}
function sendCreated(reply, data) {
    return reply.status(201).send({ success: true, data });
}
exports.paginationSchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().min(1).default(1),
    pageSize: zod_1.z.coerce.number().int().min(1).max(1000).default(10),
});
function paginationMeta(total, page, pageSize) {
    return {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
}
/** يتحقق من المدخلات ويعيد رسالة عربية واضحة عند الفشل. */
function parseInput(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success) {
        const details = result.error.issues.map((issue) => ({
            field: issue.path.join(".") || "(root)",
            message: issue.message,
        }));
        throw errors_1.AppError.badRequest("بيانات غير صحيحة", details);
    }
    return result.data;
}
/** يبحث عن العنصر أو يرمي خطأ 404. */
async function findOrFail(finder, message) {
    const value = await finder;
    if (!value)
        throw errors_1.AppError.notFound(message);
    return value;
}
function money(value) {
    return Math.round(value * 100) / 100;
}
/**
 * Sequelize يقبل Literal داخل group وقت التشغيل لكن تعريفات الأنواع لا تسمح به،
 * لذا نلفّه هنا بدل تكرار التحويلات في كل استعلام.
 */
function groupLiteral(expression) {
    return (0, sequelize_1.literal)(expression);
}
//# sourceMappingURL=http.js.map