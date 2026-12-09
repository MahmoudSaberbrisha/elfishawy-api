import { Model } from "sequelize";
import { sequelize } from "./sequelize";
import * as models from "./models";

type AnyModel = typeof Model & {
  rawAttributes: Record<string, { type: unknown; allowNull?: boolean; defaultValue?: unknown; field?: string }>;
  getTableName(): string | { tableName: string };
};

/** اسم العمود الفعلي في قاعدة البيانات (يطابق تحويل underscored). */
function columnName(model: AnyModel, attribute: string): string {
  const underscored = Boolean((sequelize as unknown as { options?: { define?: { underscored?: boolean } } }).options?.define?.underscored);
  if (!underscored) return attribute;
  const field = model.rawAttributes[attribute]?.field;
  return field ?? attribute.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/**
 * يضمن وجود الجداول والأعمدة بدون لمس الفهارس.
 * sequelize.sync({ alter: true }) كان بيفشل على MariaDB بخطأ
 * "Too many keys specified; max 64 keys allowed" — هنا نضيف الأعمدة
 * الناقصة فقط عبر ADD COLUMN وهو آمن تماماً على بيانات موجودة.
 */
export async function ensureSchema(): Promise<void> {
  const queryInterface = sequelize.getQueryInterface();
  const rawTables = await queryInterface.showAllTables();
  const existingTables = new Set(
    rawTables.map((table) =>
      typeof table === "string" ? table : String((table as { tableName?: string }).tableName ?? table),
    ),
  );

  const failures: string[] = [];

  for (const value of Object.values(models)) {
    const model = value as unknown as AnyModel;
    if (typeof model !== "function" || !(model.prototype instanceof Model) || !model.rawAttributes) {
      continue;
    }

    const table = model.getTableName();
    const tableName = typeof table === "string" ? table : table.tableName;

    try {
      if (!existingTables.has(tableName)) {
        await (model as unknown as { sync: () => Promise<unknown> }).sync();
        continue;
      }

      const columns = await queryInterface.describeTable(tableName);
      for (const [attribute, attr] of Object.entries(model.rawAttributes)) {
        const column = columnName(model, attribute);
        if (columns[column]) continue;
        await queryInterface.addColumn(tableName, column, {
          type: attr.type as never,
          allowNull: attr.allowNull,
          defaultValue: attr.defaultValue as never,
        });
      }
    } catch (error) {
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
async function repairEmptyJsonColumns(existingTables: Set<string>): Promise<void> {
  const repairs: Array<[string, string, string]> = [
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
    if (!existingTables.has(table)) continue;
    try {
      await sequelize.query(
        `UPDATE \`${table}\` SET \`${column}\` = :fallback WHERE \`${column}\` = '' OR \`${column}\` IS NULL`,
        { replacements: { fallback } },
      );
    } catch {
      // العمود غير موجود أو نوعه لا يقبل المقارنة — نتجاهل
    }
  }
}
