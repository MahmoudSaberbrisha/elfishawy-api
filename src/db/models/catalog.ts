import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from "sequelize";
import { sequelize } from "../sequelize";

export class Category extends Model<InferAttributes<Category>, InferCreationAttributes<Category>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare slug: string;
  declare tagline: CreationOptional<string>;
  declare icon: CreationOptional<string>;
  /** مفتاح صورة الواجهة (tech/fashion/...) — الواجهة تربطه بالأصل المحلي. */
  declare imageKey: CreationOptional<string>;
  /** رابط صورة مرفوعة من لوحة التحكم — يتغلب على imageKey لو موجود */
  declare imageUrl: CreationOptional<string | null>;
  declare sortOrder: CreationOptional<number>;
  declare isActive: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare products?: NonAttribute<Product[]>;
}

Category.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
    slug: { type: DataTypes.STRING(140), allowNull: false, unique: true },
    tagline: { type: DataTypes.STRING(180), allowNull: false, defaultValue: "" },
    icon: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "✦" },
    imageKey: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "tech" },
    imageUrl: { type: DataTypes.STRING(500), allowNull: true },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "categories", modelName: "Category" },
);

export class Supplier extends Model<InferAttributes<Supplier>, InferCreationAttributes<Supplier>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare phone: string | null;
  declare email: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Supplier.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(140), allowNull: false, unique: true },
    phone: { type: DataTypes.STRING(30), allowNull: true },
    email: { type: DataTypes.STRING(160), allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "suppliers", modelName: "Supplier" },
);

export class Product extends Model<InferAttributes<Product>, InferCreationAttributes<Product>> {
  declare id: CreationOptional<number>;
  declare sku: string;
  declare slug: CreationOptional<string>;
  declare name: string;
  declare brand: CreationOptional<string>;
  declare subcategory: CreationOptional<string>;
  declare description: string;
  declare categoryId: ForeignKey<Category["id"]>;
  declare supplierId: ForeignKey<Supplier["id"]> | null;
  declare price: number;
  declare compareAtPrice: number | null;
  declare cost: number;
  declare stock: number;
  declare reserved: number;
  declare reorderPoint: number;
  declare warehouse: CreationOptional<string>;
  declare rating: CreationOptional<number>;
  declare ratingCount: CreationOptional<number>;
  declare sold: CreationOptional<number>;
  declare badge: string | null;
  declare colors: CreationOptional<string[]>;
  declare sizes: CreationOptional<string[]>;
  declare features: CreationOptional<string[]>;
  declare specs: CreationOptional<Record<string, string>>;
  declare fastDelivery: CreationOptional<boolean>;
  declare imageUrl: string | null;
  /** كل صور المنتج (معرض) — أول عنصر هو الصورة الرئيسية */
  declare images: CreationOptional<string[]>;
  /** صورة مخصصة لكل لون: { "ذهبي": "https://..." } */
  declare colorImages: CreationOptional<Record<string, string>>;
  declare isActive: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare category?: NonAttribute<Category>;
  declare supplier?: NonAttribute<Supplier | null>;
}

/** أعمدة JSON في MariaDB قد تُرجع كنص، لذا نفكّ الترميز دفعة واحدة. */
function jsonArrayGetter<T>(field: "colors" | "sizes" | "features", fallback: T[]) {
  return function (this: Product): T[] {
    const raw = this.getDataValue(field) as unknown;
    if (Array.isArray(raw)) return raw as T[];
    if (typeof raw === "string" && raw.trim() !== "") {
      try {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as T[]) : fallback;
      } catch {
        return fallback;
      }
    }
    return fallback;
  };
}

Product.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    sku: { type: DataTypes.STRING(60), allowNull: false, unique: true },
    slug: { type: DataTypes.STRING(160), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(200), allowNull: false },
    brand: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "جاليري ELFISHAWY" },
    subcategory: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    categoryId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    supplierId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    price: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    compareAtPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
    cost: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    stock: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    reserved: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    reorderPoint: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    warehouse: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "مخزن القاهرة الرئيسي" },
    rating: { type: DataTypes.DECIMAL(2, 1), allowNull: false, defaultValue: 0 },
    ratingCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    sold: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    badge: { type: DataTypes.STRING(40), allowNull: true },
    colors: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get: jsonArrayGetter<string>("colors", []),
    },
    sizes: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get: jsonArrayGetter<string>("sizes", []),
    },
    features: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get: jsonArrayGetter<string>("features", []),
    },
    specs: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: {},
      get(this: Product): Record<string, string> {
        const raw = this.getDataValue("specs") as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, string>;
        if (typeof raw === "string" && raw.trim() !== "") {
          try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              return parsed as Record<string, string>;
            }
          } catch {
            return {};
          }
        }
        return {};
      },
    },
    fastDelivery: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    imageUrl: { type: DataTypes.STRING(500), allowNull: true },
    images: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get(this: Product): string[] {
        const raw = this.getDataValue("images") as unknown;
        if (Array.isArray(raw)) return raw.map((item) => String(item));
        if (typeof raw === "string" && raw.trim() !== "") {
          try {
            const parsed = JSON.parse(raw) as unknown;
            return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
          } catch {
            return [];
          }
        }
        return [];
      },
    },
    colorImages: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: {},
      get(this: Product): Record<string, string> {
        const raw = this.getDataValue("colorImages") as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          return Object.fromEntries(
            Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
          );
        }
        if (typeof raw === "string" && raw.trim() !== "") {
          try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              return Object.fromEntries(
                Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
              );
            }
          } catch {
            return {};
          }
        }
        return {};
      },
    },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "products",
    modelName: "Product",
    indexes: [
      { fields: ["category_id"] },
      { fields: ["supplier_id"] },
      { fields: ["name"] },
      { fields: ["slug"] },
    ],
  },
);
