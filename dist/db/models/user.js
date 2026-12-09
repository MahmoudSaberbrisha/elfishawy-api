"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.User = exports.USER_STATUSES = exports.Role = exports.ROLE_KEYS = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
exports.ROLE_KEYS = ["owner", "manager", "accountant", "inventory", "support"];
class Role extends sequelize_1.Model {
}
exports.Role = Role;
Role.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    key: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, unique: true },
    name: { type: sequelize_1.DataTypes.STRING(80), allowNull: false },
    description: { type: sequelize_1.DataTypes.STRING(255), allowNull: false, defaultValue: "" },
    permissions: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: [],
        /**
         * MariaDB/MySQL تُرجع عمود JSON كنص في بعض الإصدارات،
         * لذا نفكّ الترميز هنا حتى تعمل كل المقارنات على مصفوفة فعلياً.
         */
        get() {
            const raw = this.getDataValue("permissions");
            if (Array.isArray(raw))
                return raw;
            if (typeof raw === "string") {
                try {
                    const parsed = JSON.parse(raw);
                    return Array.isArray(parsed) ? parsed : [];
                }
                catch {
                    return [];
                }
            }
            return [];
        },
    },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "roles", modelName: "Role" });
exports.USER_STATUSES = ["active", "invited", "suspended"];
class User extends sequelize_1.Model {
}
exports.User = User;
User.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: sequelize_1.DataTypes.STRING(120), allowNull: false },
    email: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, unique: true },
    passwordHash: { type: sequelize_1.DataTypes.STRING(255), allowNull: false },
    roleKey: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, defaultValue: "support" },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.USER_STATUSES), allowNull: false, defaultValue: "active" },
    phone: { type: sequelize_1.DataTypes.STRING(30), allowNull: true },
    avatarColor: { type: sequelize_1.DataTypes.STRING(20), allowNull: true },
    lastActiveAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    joinedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "users",
    modelName: "User",
    defaultScope: { attributes: { exclude: ["passwordHash"] } },
    scopes: {
        withSecret: { attributes: { include: ["passwordHash"] } },
    },
});
//# sourceMappingURL=user.js.map