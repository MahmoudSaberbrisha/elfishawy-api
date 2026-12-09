import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from "sequelize";
import { sequelize } from "../sequelize";

/** حساب Gmail المربوط بإرسال/استقبال إيميلات المتجر */
export class GmailAccount extends Model<InferAttributes<GmailAccount>, InferCreationAttributes<GmailAccount>> {
  declare id: CreationOptional<number>;
  declare email: string;
  declare refreshToken: string;
  declare accessToken: string | null;
  declare accessTokenExpiresAt: Date | null;
  declare connectedAt: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

GmailAccount.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    email: { type: DataTypes.STRING(160), allowNull: false, unique: true },
    refreshToken: { type: DataTypes.TEXT, allowNull: false },
    accessToken: { type: DataTypes.TEXT, allowNull: true },
    accessTokenExpiresAt: { type: DataTypes.DATE, allowNull: true },
    connectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "gmail_accounts", modelName: "GmailAccount" },
);

/** إيميل وارد تمت مزامنته من Gmail */
export class EmailMessage extends Model<InferAttributes<EmailMessage>, InferCreationAttributes<EmailMessage>> {
  declare id: CreationOptional<number>;
  declare gmailId: string;
  declare threadId: string | null;
  declare fromName: string;
  declare fromEmail: string;
  declare toEmail: string;
  declare subject: string;
  declare snippet: string;
  declare body: string | null;
  declare direction: CreationOptional<"inbox" | "sent">;
  declare receivedAt: Date;
  declare isRead: CreationOptional<boolean>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

EmailMessage.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    gmailId: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    threadId: { type: DataTypes.STRING(80), allowNull: true },
    fromName: { type: DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    fromEmail: { type: DataTypes.STRING(160), allowNull: false },
    toEmail: { type: DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    subject: { type: DataTypes.STRING(300), allowNull: false, defaultValue: "(بدون عنوان)" },
    snippet: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    body: { type: DataTypes.TEXT, allowNull: true },
    direction: { type: DataTypes.ENUM("inbox", "sent"), allowNull: false, defaultValue: "inbox" },
    receivedAt: { type: DataTypes.DATE, allowNull: false },
    isRead: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "email_messages", modelName: "EmailMessage" },
);
