"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Invoice = exports.INVOICE_STATUSES = exports.OrderItem = exports.Order = exports.Customer = exports.CUSTOMER_TIERS = exports.PAYMENT_STATUSES = exports.ORDER_CHANNEL_LABELS = exports.ORDER_CHANNELS = exports.PAYMENT_METHOD_LABELS = exports.PAYMENT_METHODS = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
const order_status_1 = require("../../lib/order-status");
exports.PAYMENT_METHODS = ["cod", "card", "wallet", "bank_transfer"];
exports.PAYMENT_METHOD_LABELS = {
    cod: "الدفع عند الاستلام",
    card: "بطاقة بنكية",
    wallet: "محفظة إلكترونية",
    bank_transfer: "تحويل بنكي",
};
exports.ORDER_CHANNELS = ["web", "app", "whatsapp", "instagram"];
exports.ORDER_CHANNEL_LABELS = {
    web: "المتجر الإلكتروني",
    app: "تطبيق الجوال",
    whatsapp: "واتساب",
    instagram: "إنستجرام",
};
exports.PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];
exports.CUSTOMER_TIERS = ["regular", "vip", "wholesale"];
class Customer extends sequelize_1.Model {
}
exports.Customer = Customer;
Customer.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: sequelize_1.DataTypes.STRING(140), allowNull: false },
    email: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    phone: { type: sequelize_1.DataTypes.STRING(30), allowNull: false },
    city: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, defaultValue: "القاهرة" },
    address: { type: sequelize_1.DataTypes.STRING(255), allowNull: true },
    tier: { type: sequelize_1.DataTypes.ENUM(...exports.CUSTOMER_TIERS), allowNull: false, defaultValue: "regular" },
    notes: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "customers",
    modelName: "Customer",
    indexes: [{ fields: ["email"] }, { fields: ["phone"] }],
});
class Order extends sequelize_1.Model {
}
exports.Order = Order;
Order.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    customerId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: sequelize_1.DataTypes.ENUM(...order_status_1.ORDER_STATUSES), allowNull: false, defaultValue: "pending" },
    channel: { type: sequelize_1.DataTypes.ENUM(...exports.ORDER_CHANNELS), allowNull: false, defaultValue: "web" },
    paymentMethod: { type: sequelize_1.DataTypes.ENUM(...exports.PAYMENT_METHODS), allowNull: false, defaultValue: "cod" },
    paymentStatus: {
        type: sequelize_1.DataTypes.ENUM(...exports.PAYMENT_STATUSES),
        allowNull: false,
        defaultValue: "pending",
    },
    offerCode: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    subtotal: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    discount: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    shipping: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    total: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    courier: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    tracking: { type: sequelize_1.DataTypes.STRING(60), allowNull: true },
    note: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    placedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "orders",
    modelName: "Order",
    indexes: [{ fields: ["customer_id"] }, { fields: ["status"] }, { fields: ["placed_at"] }],
});
class OrderItem extends sequelize_1.Model {
}
exports.OrderItem = OrderItem;
OrderItem.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    orderId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    productId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    name: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    imageKey: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    color: { type: sequelize_1.DataTypes.STRING(60), allowNull: true },
    size: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    quantity: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    unitPrice: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    lineTotal: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "order_items", modelName: "OrderItem", indexes: [{ fields: ["order_id"] }] });
exports.INVOICE_STATUSES = ["paid", "pending", "overdue", "refunded"];
class Invoice extends sequelize_1.Model {
}
exports.Invoice = Invoice;
Invoice.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    orderId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    customerId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.INVOICE_STATUSES), allowNull: false, defaultValue: "pending" },
    paymentMethod: { type: sequelize_1.DataTypes.ENUM(...exports.PAYMENT_METHODS), allowNull: false, defaultValue: "cod" },
    subtotal: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    taxRate: { type: sequelize_1.DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 14 },
    tax: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    total: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    issuedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    dueAt: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "invoices",
    modelName: "Invoice",
    indexes: [{ fields: ["order_id"] }, { fields: ["customer_id"] }, { fields: ["status"] }],
});
//# sourceMappingURL=sales.js.map