"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SiteVisit = exports.StocktakeItem = exports.Stocktake = exports.STOCKTAKE_STATUSES = exports.StockMovement = exports.STOCK_MOVEMENT_REASONS = exports.Transaction = exports.TRANSACTION_TYPES = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
exports.TRANSACTION_TYPES = ["income", "expense"];
class Transaction extends sequelize_1.Model {
}
exports.Transaction = Transaction;
Transaction.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    type: { type: sequelize_1.DataTypes.ENUM(...exports.TRANSACTION_TYPES), allowNull: false },
    title: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    category: { type: sequelize_1.DataTypes.STRING(80), allowNull: false },
    amount: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false },
    reference: { type: sequelize_1.DataTypes.STRING(60), allowNull: false },
    method: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, defaultValue: "cod" },
    occurredAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "transactions",
    modelName: "Transaction",
    indexes: [{ fields: ["type"] }, { fields: ["occurred_at"] }],
});
exports.STOCK_MOVEMENT_REASONS = [
    "restock",
    "sale",
    "damage",
    "return",
    "stocktake",
    "manual",
];
class StockMovement extends sequelize_1.Model {
}
exports.StockMovement = StockMovement;
StockMovement.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    productId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    delta: { type: sequelize_1.DataTypes.INTEGER, allowNull: false },
    reason: {
        type: sequelize_1.DataTypes.ENUM(...exports.STOCK_MOVEMENT_REASONS),
        allowNull: false,
        defaultValue: "manual",
    },
    note: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    userId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "stock_movements",
    modelName: "StockMovement",
    indexes: [{ fields: ["product_id"] }, { fields: ["reason"] }],
});
exports.STOCKTAKE_STATUSES = ["open", "completed"];
class Stocktake extends sequelize_1.Model {
}
exports.Stocktake = Stocktake;
Stocktake.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.STOCKTAKE_STATUSES), allowNull: false, defaultValue: "open" },
    note: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    completedAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    createdBy: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "stocktakes", modelName: "Stocktake" });
class StocktakeItem extends sequelize_1.Model {
}
exports.StocktakeItem = StocktakeItem;
StocktakeItem.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    stocktakeId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    productId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    expectedQty: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    countedQty: { type: sequelize_1.DataTypes.INTEGER, allowNull: true },
    variance: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "stocktake_items",
    modelName: "StocktakeItem",
    indexes: [{ fields: ["stocktake_id"] }, { fields: ["product_id"] }],
});
/** زيارة متجر — بتتسجل من الفرونت العام وتتحسب منها إحصائيات الزوار */
class SiteVisit extends sequelize_1.Model {
}
exports.SiteVisit = SiteVisit;
SiteVisit.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    visitorKey: { type: sequelize_1.DataTypes.STRING(64), allowNull: false },
    path: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    referrer: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    userAgent: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "site_visits",
    modelName: "SiteVisit",
    indexes: [
        { fields: ["visitor_key"] },
        { fields: ["created_at"] },
        { fields: ["path"] },
    ],
});
//# sourceMappingURL=ops.js.map