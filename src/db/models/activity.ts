import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
} from "sequelize";
import { sequelize } from "../sequelize";

export const ACTIVITY_LEVELS = ["info", "warning", "error"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

export class ActivityLog extends Model<
  InferAttributes<ActivityLog>,
  InferCreationAttributes<ActivityLog>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<number> | null;
  declare actorName: string;
  declare actorEmail: string;
  declare action: string;
  declare entity: string;
  declare entityId: string;
  declare summary: string;
  declare details: CreationOptional<Record<string, unknown>>;
  declare level: CreationOptional<ActivityLevel>;
  declare ip: string | null;
  declare createdAt: CreationOptional<Date>;
}

ActivityLog.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    actorName: { type: DataTypes.STRING(160), allowNull: false, defaultValue: "النظام" },
    actorEmail: { type: DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    action: { type: DataTypes.STRING(60), allowNull: false },
    entity: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    entityId: { type: DataTypes.STRING(60), allowNull: false, defaultValue: "" },
    summary: { type: DataTypes.STRING(500), allowNull: false },
    details: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: {},
      get(this: ActivityLog): Record<string, unknown> {
        const raw = this.getDataValue("details") as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
        if (typeof raw === "string" && raw.trim() !== "") {
          try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              return parsed as Record<string, unknown>;
            }
          } catch {
            return {};
          }
        }
        return {};
      },
    },
    level: {
      type: DataTypes.ENUM(...ACTIVITY_LEVELS),
      allowNull: false,
      defaultValue: "info",
    },
    ip: { type: DataTypes.STRING(60), allowNull: true },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "activity_logs",
    modelName: "ActivityLog",
    indexes: [
      { fields: ["created_at"] },
      { fields: ["action"] },
      { fields: ["entity"] },
      { fields: ["level"] },
    ],
  },
);
