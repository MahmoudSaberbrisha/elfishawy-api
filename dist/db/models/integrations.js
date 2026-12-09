"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmailMessage = exports.GmailAccount = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
/** حساب Gmail المربوط بإرسال/استقبال إيميلات المتجر */
class GmailAccount extends sequelize_1.Model {
}
exports.GmailAccount = GmailAccount;
GmailAccount.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    email: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, unique: true },
    refreshToken: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
    accessToken: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    accessTokenExpiresAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    connectedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "gmail_accounts", modelName: "GmailAccount" });
/** إيميل وارد تمت مزامنته من Gmail */
class EmailMessage extends sequelize_1.Model {
}
exports.EmailMessage = EmailMessage;
EmailMessage.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    gmailId: { type: sequelize_1.DataTypes.STRING(80), allowNull: false, unique: true },
    threadId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    fromName: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    fromEmail: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    toEmail: { type: sequelize_1.DataTypes.STRING(160), allowNull: false, defaultValue: "" },
    subject: { type: sequelize_1.DataTypes.STRING(300), allowNull: false, defaultValue: "(بدون عنوان)" },
    snippet: { type: sequelize_1.DataTypes.STRING(500), allowNull: false, defaultValue: "" },
    body: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    direction: { type: sequelize_1.DataTypes.ENUM("inbox", "sent"), allowNull: false, defaultValue: "inbox" },
    receivedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    isRead: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, { sequelize: sequelize_2.sequelize, tableName: "email_messages", modelName: "EmailMessage" });
//# sourceMappingURL=integrations.js.map