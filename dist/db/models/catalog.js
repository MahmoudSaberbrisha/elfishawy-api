"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Product = exports.Supplier = exports.Category = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
class Category extends sequelize_1.Model {
}
exports.Category = Category;
Category.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false, unique: true },
    slug: { type: sequelize_1.DataTypes.STRING(140), allowNull: false, unique: true },
    tagline: { type: sequelize_1.DataTypes.STRING(180), allowNull: false, defaultValue: "" },
    icon: { type: sequelize_1.DataTypes.STRING(16), allowNull: false, defaultValue: "✦" },
    imageKey: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, defaultValue: "tech" },
    imageUrl: { type: sequelize_1.DataTypes.STRING(500), allowNull: true },
    sortOrder: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "categories", modelName: "Category" });
class Supplier extends sequelize_1.Model {
}
exports.Supplier = Supplier;
Supplier.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: sequelize_1.DataTypes.STRING(140), allowNull: false, unique: true },
    phone: { type: sequelize_1.DataTypes.STRING(30), allowNull: true },
    email: { type: sequelize_1.DataTypes.STRING(160), allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "suppliers", modelName: "Supplier" });
class Product extends sequelize_1.Model {
}
exports.Product = Product;
/** أعمدة JSON في MariaDB قد تُرجع كنص، لذا نفكّ الترميز دفعة واحدة. */
function jsonArrayGetter(field, fallback) {
    return function () {
        const raw = this.getDataValue(field);
        if (Array.isArray(raw))
            return raw;
        if (typeof raw === "string" && raw.trim() !== "") {
            try {
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed) ? parsed : fallback;
            }
            catch {
                return fallback;
            }
        }
        return fallback;
    };
}
Product.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    sku: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, unique: true },
    slug: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, unique: true },
    name: { type: sequelize_1.DataTypes.STRING(200), allowNull: false },
    brand: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, defaultValue: "جاليري ELFISHAWY" },
    subcategory: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, defaultValue: "" },
    description: { type: sequelize_1.DataTypes.TEXT, allowNull: false, defaultValue: "" },
    categoryId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    supplierId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    price: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    compareAtPrice: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: true },
    cost: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    stock: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    reserved: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    reorderPoint: { type: sequelize_1.DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
    warehouse: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, defaultValue: "مخزن القاهرة الرئيسي" },
    rating: { type: sequelize_1.DataTypes.DECIMAL(2, 1), allowNull: false, defaultValue: 0 },
    ratingCount: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    sold: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    badge: { type: sequelize_1.DataTypes.STRING(40), allowNull: true },
    colors: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get: jsonArrayGetter("colors", []),
    },
    sizes: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get: jsonArrayGetter("sizes", []),
    },
    features: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get: jsonArrayGetter("features", []),
    },
    specs: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: {},
        get() {
            const raw = this.getDataValue("specs");
            if (raw && typeof raw === "object" && !Array.isArray(raw))
                return raw;
            if (typeof raw === "string" && raw.trim() !== "") {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                        return parsed;
                    }
                }
                catch {
                    return {};
                }
            }
            return {};
        },
    },
    fastDelivery: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    imageUrl: { type: sequelize_1.DataTypes.STRING(500), allowNull: true },
    images: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        get() {
            const raw = this.getDataValue("images");
            if (Array.isArray(raw))
                return raw.map((item) => String(item));
            if (typeof raw === "string" && raw.trim() !== "") {
                try {
                    const parsed = JSON.parse(raw);
                    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
                }
                catch {
                    return [];
                }
            }
            return [];
        },
    },
    colorImages: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: {},
        get() {
            const raw = this.getDataValue("colorImages");
            if (raw && typeof raw === "object" && !Array.isArray(raw)) {
                return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v)]));
            }
            if (typeof raw === "string" && raw.trim() !== "") {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                        return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
                    }
                }
                catch {
                    return {};
                }
            }
            return {};
        },
    },
    isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "products",
    modelName: "Product",
    indexes: [
        { fields: ["category_id"] },
        { fields: ["supplier_id"] },
        { fields: ["name"] },
        { fields: ["slug"] },
    ],
});
//# sourceMappingURL=catalog.js.map