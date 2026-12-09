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

export const TRANSACTION_TYPES = ["income", "expense"] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export class Transaction extends Model<
  InferAttributes<Transaction>,
  InferCreationAttributes<Transaction>
> {
  declare id: CreationOptional<number>;
  declare type: TransactionType;
  declare title: string;
  declare category: string;
  declare amount: number;
  declare reference: string;
  declare method: string;
  declare occurredAt: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Transaction.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    type: { type: DataTypes.ENUM(...TRANSACTION_TYPES), allowNull: false },
    title: { type: DataTypes.STRING(160), allowNull: false },
    category: { type: DataTypes.STRING(80), allowNull: false },
    amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    reference: { type: DataTypes.STRING(60), allowNull: false },
    method: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "cod" },
    occurredAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "transactions",
    modelName: "Transaction",
    indexes: [{ fields: ["type"] }, { fields: ["occurred_at"] }],
  },
);

export const STOCK_MOVEMENT_REASONS = [
  "restock",
  "sale",
  "damage",
  "return",
  "stocktake",
  "manual",
] as const;
export type StockMovementReason = (typeof STOCK_MOVEMENT_REASONS)[number];

export class StockMovement extends Model<
  InferAttributes<StockMovement>,
  InferCreationAttributes<StockMovement>
> {
  declare id: CreationOptional<number>;
  declare productId: ForeignKey<number>;
  declare delta: number;
  declare reason: StockMovementReason;
  declare note: string | null;
  declare userId: ForeignKey<number> | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

StockMovement.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    productId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    delta: { type: DataTypes.INTEGER, allowNull: false },
    reason: {
      type: DataTypes.ENUM(...STOCK_MOVEMENT_REASONS),
      allowNull: false,
      defaultValue: "manual",
    },
    note: { type: DataTypes.STRING(255), allowNull: true },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "stock_movements",
    modelName: "StockMovement",
    indexes: [{ fields: ["product_id"] }, { fields: ["reason"] }],
  },
);

export const STOCKTAKE_STATUSES = ["open", "completed"] as const;
export type StocktakeStatus = (typeof STOCKTAKE_STATUSES)[number];

export class Stocktake extends Model<InferAttributes<Stocktake>, InferCreationAttributes<Stocktake>> {
  declare id: CreationOptional<number>;
  declare reference: string;
  declare status: CreationOptional<StocktakeStatus>;
  declare note: string | null;
  declare completedAt: Date | null;
  declare createdBy: ForeignKey<number> | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare items?: NonAttribute<StocktakeItem[]>;
}

Stocktake.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    status: { type: DataTypes.ENUM(...STOCKTAKE_STATUSES), allowNull: false, defaultValue: "open" },
    note: { type: DataTypes.TEXT, allowNull: true },
    completedAt: { type: DataTypes.DATE, allowNull: true },
    createdBy: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "stocktakes", modelName: "Stocktake" },
);

export class StocktakeItem extends Model<
  InferAttributes<StocktakeItem>,
  InferCreationAttributes<StocktakeItem>
> {
  declare id: CreationOptional<number>;
  declare stocktakeId: ForeignKey<number>;
  declare productId: ForeignKey<number>;
  declare expectedQty: number;
  declare countedQty: number | null;
  declare variance: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare product?: NonAttribute<{
    id: number;
    name: string;
    sku: string;
    stock: number;
    cost: number;
    price: number;
    reorderPoint: number;
    category?: { slug: string };
  }>;
}

StocktakeItem.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    stocktakeId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    productId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    expectedQty: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    countedQty: { type: DataTypes.INTEGER, allowNull: true },
    variance: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "stocktake_items",
    modelName: "StocktakeItem",
    indexes: [{ fields: ["stocktake_id"] }, { fields: ["product_id"] }],
  },
);

/** زيارة متجر — بتتسجل من الفرونت العام وتتحسب منها إحصائيات الزوار */
export class SiteVisit extends Model<
  InferAttributes<SiteVisit>,
  InferCreationAttributes<SiteVisit>
> {
  declare id: CreationOptional<number>;
  declare visitorKey: string;
  declare path: string;
  declare referrer: string | null;
  declare userAgent: string | null;
  declare createdAt: CreationOptional<Date>;
}

SiteVisit.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    visitorKey: { type: DataTypes.STRING(64), allowNull: false },
    path: { type: DataTypes.STRING(255), allowNull: false },
    referrer: { type: DataTypes.STRING(255), allowNull: true },
    userAgent: { type: DataTypes.STRING(255), allowNull: true },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "site_visits",
    modelName: "SiteVisit",
    indexes: [
      { fields: ["visitor_key"] },
      { fields: ["created_at"] },
      { fields: ["path"] },
    ],
  },
);
