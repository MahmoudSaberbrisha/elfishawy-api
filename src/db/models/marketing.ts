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
import type { Product } from "./catalog";
import type { Customer } from "./sales";

export const REVIEW_STATUSES = ["pending", "published", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export class Review extends Model<InferAttributes<Review>, InferCreationAttributes<Review>> {
  declare id: CreationOptional<number>;
  declare productId: ForeignKey<number>;
  declare customerId: ForeignKey<number>;
  declare orderId: ForeignKey<number> | null;
  declare rating: number;
  declare title: string;
  declare body: string;
  declare status: CreationOptional<ReviewStatus>;
  declare helpful: CreationOptional<number>;
  declare reply: string | null;
  declare repliedAt: Date | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare product?: NonAttribute<Product | null>;
  declare customer?: NonAttribute<Customer>;
}

Review.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    productId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    customerId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    orderId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    rating: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, validate: { min: 1, max: 5 } },
    title: { type: DataTypes.STRING(160), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
    status: { type: DataTypes.ENUM(...REVIEW_STATUSES), allowNull: false, defaultValue: "pending" },
    helpful: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    reply: { type: DataTypes.TEXT, allowNull: true },
    repliedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "reviews",
    modelName: "Review",
    indexes: [{ fields: ["product_id"] }, { fields: ["status"] }],
  },
);

export class HeroSlide extends Model<InferAttributes<HeroSlide>, InferCreationAttributes<HeroSlide>> {
  declare id: CreationOptional<number>;
  declare kicker: string;
  declare title: string;
  declare accent: string;
  declare description: string;
  declare imageUrl: string | null;
  declare ctaText: string;
  declare ctaLink: string;
  declare sortOrder: CreationOptional<number>;
  declare isActive: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

HeroSlide.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    kicker: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    title: { type: DataTypes.STRING(160), allowNull: false },
    accent: { type: DataTypes.STRING(120), allowNull: false, defaultValue: "" },
    description: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "" },
    imageUrl: { type: DataTypes.STRING(500), allowNull: true },
    ctaText: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "تسوق الآن" },
    ctaLink: { type: DataTypes.STRING(200), allowNull: false, defaultValue: "/shop" },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "hero_slides", modelName: "HeroSlide" },
);

export const OFFER_TYPES = ["percentage", "fixed", "free_shipping", "bundle"] as const;
export type OfferType = (typeof OFFER_TYPES)[number];

export const OFFER_STATUSES = ["active", "scheduled", "paused", "expired"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export class Offer extends Model<InferAttributes<Offer>, InferCreationAttributes<Offer>> {
  declare id: CreationOptional<number>;
  declare title: string;
  declare code: string;
  declare type: OfferType;
  declare value: number;
  declare minOrder: CreationOptional<number>;
  declare usage: CreationOptional<number>;
  declare usageLimit: CreationOptional<number>;
  declare status: CreationOptional<OfferStatus>;
  declare startsAt: Date;
  declare endsAt: Date;
  declare revenue: CreationOptional<number>;
  declare description: CreationOptional<string>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Offer.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    title: { type: DataTypes.STRING(160), allowNull: false },
    code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    type: { type: DataTypes.ENUM(...OFFER_TYPES), allowNull: false, defaultValue: "percentage" },
    value: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    minOrder: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    usage: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    usageLimit: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.ENUM(...OFFER_STATUSES), allowNull: false, defaultValue: "active" },
    startsAt: { type: DataTypes.DATE, allowNull: false },
    endsAt: { type: DataTypes.DATE, allowNull: false },
    revenue: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "offers", modelName: "Offer", indexes: [{ fields: ["status"] }] },
);
