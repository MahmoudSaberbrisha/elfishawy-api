import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from "sequelize";
import { sequelize } from "../sequelize";

export const ROLE_KEYS = ["owner", "manager", "accountant", "inventory", "support"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export class Role extends Model<InferAttributes<Role>, InferCreationAttributes<Role>> {
  declare id: CreationOptional<number>;
  declare key: RoleKey;
  declare name: string;
  declare description: string;
  declare permissions: string[];
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Role.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    key: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    description: { type: DataTypes.STRING(255), allowNull: false, defaultValue: "" },
    permissions: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      /**
       * MariaDB/MySQL تُرجع عمود JSON كنص في بعض الإصدارات،
       * لذا نفكّ الترميز هنا حتى تعمل كل المقارنات على مصفوفة فعلياً.
       */
      get(this: Role): string[] {
        const raw = this.getDataValue("permissions") as unknown;
        if (Array.isArray(raw)) return raw as string[];
        if (typeof raw === "string") {
          try {
            const parsed = JSON.parse(raw) as unknown;
            return Array.isArray(parsed) ? (parsed as string[]) : [];
          } catch {
            return [];
          }
        }
        return [];
      },
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "roles", modelName: "Role" },
);

export const USER_STATUSES = ["active", "invited", "suspended"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export class User extends Model<InferAttributes<User>, InferCreationAttributes<User>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare email: string;
  declare passwordHash: string;
  declare roleKey: RoleKey;
  declare status: CreationOptional<UserStatus>;
  declare phone: string | null;
  declare avatarColor: string | null;
  declare lastActiveAt: Date | null;
  declare joinedAt: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

User.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(120), allowNull: false },
    email: { type: DataTypes.STRING(160), allowNull: false, unique: true },
    passwordHash: { type: DataTypes.STRING(255), allowNull: false },
    roleKey: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "support" },
    status: { type: DataTypes.ENUM(...USER_STATUSES), allowNull: false, defaultValue: "active" },
    phone: { type: DataTypes.STRING(30), allowNull: true },
    avatarColor: { type: DataTypes.STRING(20), allowNull: true },
    lastActiveAt: { type: DataTypes.DATE, allowNull: true },
    joinedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "users",
    modelName: "User",
    defaultScope: { attributes: { exclude: ["passwordHash"] } },
    scopes: {
      withSecret: { attributes: { include: ["passwordHash"] } },
    },
  },
);
