"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureSchema = ensureSchema;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("./sequelize");
const models = __importStar(require("./models"));
/** اسم العمود الفعلي في قاعدة البيانات (يطابق تحويل underscored). */
function columnName(model, attribute) {
    const underscored = Boolean(sequelize_2.sequelize.options?.define?.underscored);
    if (!underscored)
        return attribute;
    const field = model.rawAttributes[attribute]?.field;
    return field ?? attribute.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}
/**
 * يضمن وجود الجداول والأعمدة بدون لمس الفهارس.
 * sequelize.sync({ alter: true }) كان بيفشل على MariaDB بخطأ
 * "Too many keys specified; max 64 keys allowed" — هنا نضيف الأعمدة
 * الناقصة فقط عبر ADD COLUMN وهو آمن تماماً على بيانات موجودة.
 */
async function ensureSchema() {
    const queryInterface = sequelize_2.sequelize.getQueryInterface();
    const rawTables = await queryInterface.showAllTables();
    const existingTables = new Set(rawTables.map((table) => typeof table === "string" ? table : String(table.tableName ?? table)));
    const failures = [];
    for (const value of Object.values(models)) {
        const model = value;
        if (typeof model !== "function" || !(model.prototype instanceof sequelize_1.Model) || !model.rawAttributes) {
            continue;
        }
        const table = model.getTableName();
        const tableName = typeof table === "string" ? table : table.tableName;
        try {
            if (!existingTables.has(tableName)) {
                await model.sync();
                continue;
            }
            const columns = await queryInterface.describeTable(tableName);
            for (const [attribute, attr] of Object.entries(model.rawAttributes)) {
                const column = columnName(model, attribute);
                if (columns[column])
                    continue;
                await queryInterface.addColumn(tableName, column, {
                    type: attr.type,
                    allowNull: attr.allowNull,
                    defaultValue: attr.defaultValue,
                });
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            failures.push(`${tableName}: ${message}`);
            console.error(`[db] Failed to ensure table "${tableName}": ${message}`);
        }
    }
    if (failures.length > 0) {
        throw new Error(`Schema sync failed for ${failures.length} table(s):\n${failures.join("\n")}`);
    }
    await repairEmptyJsonColumns(existingTables);
}
/**
 * الأعمدة الجديدة من نوع JSON في MariaDB قد تحتوي '' للصفوف القديمة
 * (لأن TEXT لا يأخذ DEFAULT في إصدارات قديمة). نص فارغ يكسر
 * JSON.parse في mysql2 فيسقط كل استعلام يقرأ الجدول — لذا نعيدها
 * للقيمة الافتراضية المناسبة. أي فشل يُتجاهل (العمود قد لا يكون JSON).
 */
async function repairEmptyJsonColumns(existingTables) {
    const repairs = [
        ["products", "colors", "[]"],
        ["products", "sizes", "[]"],
        ["products", "features", "[]"],
        ["products", "specs", "{}"],
        ["products", "images", "[]"],
        ["products", "color_images", "{}"],
        ["roles", "permissions", "[]"],
        ["activity_logs", "details", "{}"],
    ];
    for (const [table, column, fallback] of repairs) {
        if (!existingTables.has(table))
            continue;
        try {
            await sequelize_2.sequelize.query(`UPDATE \`${table}\` SET \`${column}\` = :fallback WHERE \`${column}\` = '' OR \`${column}\` IS NULL`, { replacements: { fallback } });
        }
        catch {
            // العمود غير موجود أو نوعه لا يقبل المقارنة — نتجاهل
        }
    }
}
//# sourceMappingURL=ensure-schema.js.map