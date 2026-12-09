"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ActivityLog = exports.ACTIVITY_LEVELS = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
exports.ACTIVITY_LEVELS = ["info", "warning", "error"];
class ActivityLog extends sequelize_1.Model {
}
exports.ActivityLog = ActivityLog;
ActivityLog.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    actorName: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, defaultValue: "النظام" },
    actorEmail: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    action: { type: sequelize_1.DataTypes.STRING(60), allowNull: false },
    entity: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    entityId: { type: sequelize_1.DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    summary: { type: sequelize_1.DataTypes.STRING(500), allowNull: false },
    details: {
        type: sequelize_1.DataTypes.JSON,
        allowNull: false,
        defaultValue: {},
        get() {
            const raw = this.getDataValue("details");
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
    level: {
        type: sequelize_1.DataTypes.ENUM(...exports.ACTIVITY_LEVELS),
        allowNull: false,
        defaultValue: "info",
    },
    ip: { type: sequelize_1.DataTypes.STRING(60), allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "activity_logs",
    modelName: "ActivityLog",
    indexes: [
        { fields: ["created_at"] },
        { fields: ["action"] },
        { fields: ["entity"] },
        { fields: ["level"] },
    ],
});
//# sourceMappingURL=activity.js.map