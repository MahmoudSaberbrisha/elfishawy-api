import { Model } from "sequelize";
import { sequelize } from "./sequelize";
import * as models from "./models";

type AnyModel = typeof Model & {
  rawAttributes: Record<string, { type: unknown; allowNull?: boolean; defaultValue?: unknown; field?: string }>;
  getTableName(): string | { tableName: string };
};

interface PendingModel {
  model: AnyModel;
  tableName: string;
}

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
 *
 * الترتيب_iteration_ عشوائي نسبياً: جدول فيه Foreign Key لجدول لسه
 * مش متعمل (زي facebook_integrations → users) بيفشل بـ errno 150.
 * لذلك نعيد المحاولة على الفاشلين في passes متتالية — أول ما الجدول
 * المرجعي يتعمل، الـ FK ينجح في الـ pass التالية.
 */
export async function ensureSchema(): Promise<void> {
  const queryInterface = sequelize.getQueryInterface();
  const rawTables = await queryInterface.showAllTables();
  const existingTables = new Set(
    rawTables.map((table) =>
      typeof table === "string" ? table : String((table as { tableName?: string }).tableName ?? table),
    ),
  );

  const pending: PendingModel[] = [];
  for (const value of Object.values(models)) {
    const model = value as unknown as AnyModel;
    if (typeof model !== "function" || !(model.prototype instanceof Model) || !model.rawAttributes) {
      continue;
    }
    const table = model.getTableName();
    pending.push({ model, tableName: typeof table === "string" ? table : table.tableName });
  }

  const lastErrors = new Map<string, string>();

  while (pending.length > 0) {
    const deferred: PendingModel[] = [];
    let progressed = false;

    for (const item of pending) {
      try {
        await ensureOne(item, existingTables, queryInterface);
        existingTables.add(item.tableName);
        lastErrors.delete(item.tableName);
        progressed = true;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        lastErrors.set(item.tableName, message);
        deferred.push(item);
      }
    }

    if (!progressed) {
      const details = [...lastErrors.entries()]
        .map(([table, message]) => `${table}: ${message}`)
        .join("\n");
      throw new Error(`Schema sync failed for ${deferred.length} table(s):\n${details}`);
    }

    pending.length = 0;
    pending.push(...deferred);
  }

  await repairEmptyJsonColumns(existingTables);
}

async function ensureOne(
  { model, tableName }: PendingModel,
  existingTables: Set<string>,
  queryInterface: ReturnType<typeof sequelize.getQueryInterface>,
): Promise<void> {
  if (!existingTables.has(tableName)) {
    await (model as unknown as { sync: () => Promise<unknown> }).sync();
    return;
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
