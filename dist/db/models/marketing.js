"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Offer = exports.OFFER_STATUSES = exports.OFFER_TYPES = exports.HeroSlide = exports.Review = exports.REVIEW_STATUSES = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
exports.REVIEW_STATUSES = ["pending", "published", "rejected"];
class Review extends sequelize_1.Model {
}
exports.Review = Review;
Review.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    productId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    customerId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    orderId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    rating: { type: sequelize_1.DataTypes.TINYINT.UNSIGNED, allowNull: false, validate: { min: 1, max: 5 } },
    title: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    body: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.REVIEW_STATUSES), allowNull: false, defaultValue: "pending" },
    helpful: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    reply: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    repliedAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "reviews",
    modelName: "Review",
    indexes: [{ fields: ["product_id"] }, { fields: ["status"] }],
});
class HeroSlide extends sequelize_1.Model {
}
exports.HeroSlide = HeroSlide;
HeroSlide.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    kicker: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    title: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    accent: { type: sequelize_1.DataTypes.STRING(120), allowNull: false, defaultValue: "" },
    description: { type: sequelize_1.DataTypes.STRING(300), allowNull: false, defaultValue: "" },
    imageUrl: { type: sequelize_1.DataTypes.STRING(500), allowNull: true },
    ctaText: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, defaultValue: "تسوق الآن" },
    ctaLink: { type: sequelize_1.DataTypes.STRING(200), allowNull: false, defaultValue: "/shop" },
    sortOrder: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "hero_slides", modelName: "HeroSlide" });
exports.OFFER_TYPES = ["percentage", "fixed", "free_shipping", "bundle"];
exports.OFFER_STATUSES = ["active", "scheduled", "paused", "expired"];
class Offer extends sequelize_1.Model {
}
exports.Offer = Offer;
Offer.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    title: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    code: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    type: { type: sequelize_1.DataTypes.ENUM(...exports.OFFER_TYPES), allowNull: false, defaultValue: "percentage" },
    value: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    minOrder: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    usage: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    usageLimit: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.OFFER_STATUSES), allowNull: false, defaultValue: "active" },
    startsAt: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    endsAt: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    revenue: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    description: { type: sequelize_1.DataTypes.TEXT, allowNull: false, defaultValue: "" },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "offers", modelName: "Offer", indexes: [{ fields: ["status"] }] });
//# sourceMappingURL=marketing.js.map