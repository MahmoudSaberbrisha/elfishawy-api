"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MarketingCampaign = exports.CAMPAIGN_STATUSES = exports.CAMPAIGN_CHANNELS = exports.Lead = exports.LEAD_SOURCES = exports.LEAD_STATUSES = exports.WhatsAppMessage = exports.WHATSAPP_DIRECTIONS = exports.FacebookIntegration = void 0;
const sequelize_1 = require("sequelize");
const sequelize_2 = require("../sequelize");
/** ربط حساب فيسبوك/ميتا بمستخدم من لوحة التحكم */
class FacebookIntegration extends sequelize_1.Model {
}
exports.FacebookIntegration = FacebookIntegration;
FacebookIntegration.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false },
    facebookUserId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    accessToken: { type: sequelize_1.DataTypes.TEXT, allowNull: false },
    pageId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    pageName: { type: sequelize_1.DataTypes.STRING(200), allowNull: true },
    adAccountId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    tokenExpiresAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    isActive: { type: sequelize_1.DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    scopes: { type: sequelize_1.DataTypes.JSON, allowNull: true },
    connectedAt: { type: sequelize_1.DataTypes.DATE, allowNull: false, defaultValue: sequelize_1.DataTypes.NOW },
    lastSyncedAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "facebook_integrations",
    modelName: "FacebookIntegration",
    indexes: [{ unique: true, fields: ["user_id"] }],
});
exports.WHATSAPP_DIRECTIONS = ["inbound", "outbound"];
/** رسالة واتساب (Cloud API) — بتتسجل من الـ webhook أو عند الإرسال */
class WhatsAppMessage extends sequelize_1.Model {
}
exports.WhatsAppMessage = WhatsAppMessage;
WhatsAppMessage.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    messageId: { type: sequelize_1.DataTypes.STRING(120), allowNull: false, unique: true },
    from: { type: sequelize_1.DataTypes.STRING(50), allowNull: true },
    to: { type: sequelize_1.DataTypes.STRING(50), allowNull: true },
    text: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    timestamp: { type: sequelize_1.DataTypes.DATE, allowNull: false },
    direction: { type: sequelize_1.DataTypes.ENUM(...exports.WHATSAPP_DIRECTIONS), allowNull: false, defaultValue: "inbound" },
    status: { type: sequelize_1.DataTypes.STRING(50), allowNull: true },
    phoneNumberId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    conversationId: { type: sequelize_1.DataTypes.STRING(120), allowNull: true },
    rawData: { type: sequelize_1.DataTypes.JSON, allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "whatsapp_messages",
    modelName: "WhatsAppMessage",
    indexes: [{ fields: ["phone_number_id"] }, { fields: ["direction"] }],
});
exports.LEAD_STATUSES = ["new", "contacted", "qualified", "converted", "lost"];
exports.LEAD_SOURCES = [
    "Facebook",
    "Facebook Messenger",
    "WhatsApp",
    "Instagram",
    "Website",
    "Phone",
    "Walk-in",
    "Referral",
    "Other",
];
/** عميل محتمل — من إعلانات فيسبوك أو إدخال يدوي أو واتساب */
class Lead extends sequelize_1.Model {
}
exports.Lead = Lead;
Lead.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    fullName: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    phone: { type: sequelize_1.DataTypes.STRING(50), allowNull: true },
    email: { type: sequelize_1.DataTypes.STRING(160), allowNull: true },
    source: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.LEAD_STATUSES), allowNull: false, defaultValue: "new" },
    interest: { type: sequelize_1.DataTypes.STRING(200), allowNull: true },
    notes: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    obtainedAt: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    lastContactAt: { type: sequelize_1.DataTypes.DATE, allowNull: true },
    nextFollowUpAt: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    city: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    campaign: { type: sequelize_1.DataTypes.STRING(200), allowNull: true },
    campaignId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    campaignName: { type: sequelize_1.DataTypes.STRING(200), allowNull: true },
    conversionStatus: { type: sequelize_1.DataTypes.STRING(40), allowNull: false, defaultValue: "pending" },
    communicationMethod: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    customerId: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    assignedTo: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdBy: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "leads",
    modelName: "Lead",
    indexes: [
        { fields: ["status"] },
        { fields: ["source"] },
        { fields: ["phone"] },
        { fields: ["email"] },
    ],
});
exports.CAMPAIGN_CHANNELS = [
    "facebook",
    "instagram",
    "whatsapp",
    "sms",
    "email",
    "google",
    "other",
];
exports.CAMPAIGN_STATUSES = ["draft", "active", "paused", "completed"];
/** حملة تسويقية — يدوية أو مترابطة مع حملة إعلانية على فيسبوك */
class MarketingCampaign extends sequelize_1.Model {
}
exports.MarketingCampaign = MarketingCampaign;
MarketingCampaign.init({
    id: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: sequelize_1.DataTypes.STRING(160), allowNull: false },
    channel: { type: sequelize_1.DataTypes.ENUM(...exports.CAMPAIGN_CHANNELS), allowNull: false, defaultValue: "facebook" },
    objective: { type: sequelize_1.DataTypes.STRING(300), allowNull: true },
    budget: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    spent: { type: sequelize_1.DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    status: { type: sequelize_1.DataTypes.ENUM(...exports.CAMPAIGN_STATUSES), allowNull: false, defaultValue: "draft" },
    startsAt: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    endsAt: { type: sequelize_1.DataTypes.DATEONLY, allowNull: true },
    reach: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    leadsCount: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    conversions: { type: sequelize_1.DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    facebookCampaignId: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    notes: { type: sequelize_1.DataTypes.TEXT, allowNull: true },
    createdBy: { type: sequelize_1.DataTypes.STRING(80), allowNull: true },
    createdAt: sequelize_1.DataTypes.DATE,
    updatedAt: sequelize_1.DataTypes.DATE,
}, {
    sequelize: sequelize_2.sequelize,
    tableName: "marketing_campaigns",
    modelName: "MarketingCampaign",
    indexes: [{ fields: ["status"] }, { fields: ["channel"] }],
});
//# sourceMappingURL=social.js.map