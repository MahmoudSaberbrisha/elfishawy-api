import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from "sequelize";
import { sequelize } from "../sequelize";
import type { User } from "./user";
import type { Customer } from "./sales";

/** ربط حساب فيسبوك/ميتا بمستخدم من لوحة التحكم */
export class FacebookIntegration extends Model<
  InferAttributes<FacebookIntegration>,
  InferCreationAttributes<FacebookIntegration>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<User["id"]>;
  declare facebookUserId: string | null;
  declare accessToken: string;
  declare pageId: string | null;
  declare pageName: string | null;
  declare adAccountId: string | null;
  declare tokenExpiresAt: Date | null;
  declare isActive: CreationOptional<boolean>;
  declare scopes: unknown;
  declare connectedAt: CreationOptional<Date>;
  declare lastSyncedAt: Date | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
}

FacebookIntegration.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    facebookUserId: { type: DataTypes.STRING(80), allowNull: true },
    accessToken: { type: DataTypes.TEXT, allowNull: false },
    pageId: { type: DataTypes.STRING(80), allowNull: true },
    pageName: { type: DataTypes.STRING(200), allowNull: true },
    adAccountId: { type: DataTypes.STRING(80), allowNull: true },
    tokenExpiresAt: { type: DataTypes.DATE, allowNull: true },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    scopes: { type: DataTypes.JSON, allowNull: true },
    connectedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    lastSyncedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "facebook_integrations",
    modelName: "FacebookIntegration",
    indexes: [{ unique: true, fields: ["user_id"] }],
  },
);

export const WHATSAPP_DIRECTIONS = ["inbound", "outbound"] as const;
export type WhatsAppDirection = (typeof WHATSAPP_DIRECTIONS)[number];

/** رسالة واتساب (Cloud API) — بتتسجل من الـ webhook أو عند الإرسال */
export class WhatsAppMessage extends Model<
  InferAttributes<WhatsAppMessage>,
  InferCreationAttributes<WhatsAppMessage>
> {
  declare id: CreationOptional<number>;
  declare messageId: string;
  declare from: string | null;
  declare to: string | null;
  declare text: string | null;
  declare timestamp: Date;
  declare direction: CreationOptional<WhatsAppDirection>;
  declare status: string | null;
  declare phoneNumberId: string | null;
  declare conversationId: string | null;
  declare rawData: unknown;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

WhatsAppMessage.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    messageId: { type: DataTypes.STRING(120), allowNull: false, unique: true },
    from: { type: DataTypes.STRING(50), allowNull: true },
    to: { type: DataTypes.STRING(50), allowNull: true },
    text: { type: DataTypes.TEXT, allowNull: true },
    timestamp: { type: DataTypes.DATE, allowNull: false },
    direction: { type: DataTypes.ENUM(...WHATSAPP_DIRECTIONS), allowNull: false, defaultValue: "inbound" },
    status: { type: DataTypes.STRING(50), allowNull: true },
    phoneNumberId: { type: DataTypes.STRING(80), allowNull: true },
    conversationId: { type: DataTypes.STRING(120), allowNull: true },
    rawData: { type: DataTypes.JSON, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "whatsapp_messages",
    modelName: "WhatsAppMessage",
    indexes: [{ fields: ["phone_number_id"] }, { fields: ["direction"] }],
  },
);

export const LEAD_STATUSES = ["new", "contacted", "qualified", "converted", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_SOURCES = [
  "Facebook",
  "Facebook Messenger",
  "WhatsApp",
  "Instagram",
  "Website",
  "Phone",
  "Walk-in",
  "Referral",
  "Other",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** عميل محتمل — من إعلانات فيسبوك أو إدخال يدوي أو واتساب */
export class Lead extends Model<InferAttributes<Lead>, InferCreationAttributes<Lead>> {
  declare id: CreationOptional<number>;
  declare fullName: string;
  declare phone: string | null;
  declare email: string | null;
  declare source: string | null;
  declare status: CreationOptional<LeadStatus>;
  declare interest: string | null;
  declare notes: string | null;
  declare obtainedAt: string | null;
  declare lastContactAt: Date | null;
  declare nextFollowUpAt: string | null;
  declare city: string | null;
  declare campaign: string | null;
  declare campaignId: string | null;
  declare campaignName: string | null;
  declare conversionStatus: CreationOptional<string>;
  declare communicationMethod: string | null;
  declare customerId: ForeignKey<Customer["id"]> | null;
  declare assignedTo: ForeignKey<User["id"]> | null;
  declare createdBy: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare customer?: NonAttribute<Customer | null>;
  declare assignedUser?: NonAttribute<User | null>;
}

Lead.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    fullName: { type: DataTypes.STRING(160), allowNull: false },
    phone: { type: DataTypes.STRING(50), allowNull: true },
    email: { type: DataTypes.STRING(160), allowNull: true },
    source: { type: DataTypes.STRING(80), allowNull: true },
    status: { type: DataTypes.ENUM(...LEAD_STATUSES), allowNull: false, defaultValue: "new" },
    interest: { type: DataTypes.STRING(200), allowNull: true },
    notes: { type: DataTypes.TEXT, allowNull: true },
    obtainedAt: { type: DataTypes.DATEONLY, allowNull: true },
    lastContactAt: { type: DataTypes.DATE, allowNull: true },
    nextFollowUpAt: { type: DataTypes.DATEONLY, allowNull: true },
    city: { type: DataTypes.STRING(80), allowNull: true },
    campaign: { type: DataTypes.STRING(200), allowNull: true },
    campaignId: { type: DataTypes.STRING(80), allowNull: true },
    campaignName: { type: DataTypes.STRING(200), allowNull: true },
    conversionStatus: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "pending" },
    communicationMethod: { type: DataTypes.STRING(80), allowNull: true },
    customerId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    assignedTo: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    createdBy: { type: DataTypes.STRING(80), allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "leads",
    modelName: "Lead",
    indexes: [
      { fields: ["status"] },
      { fields: ["source"] },
      { fields: ["phone"] },
      { fields: ["email"] },
    ],
  },
);

export const CAMPAIGN_CHANNELS = [
  "facebook",
  "instagram",
  "whatsapp",
  "sms",
  "email",
  "google",
  "other",
] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

export const CAMPAIGN_STATUSES = ["draft", "active", "paused", "completed"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

/** حملة تسويقية — يدوية أو مترابطة مع حملة إعلانية على فيسبوك */
export class MarketingCampaign extends Model<
  InferAttributes<MarketingCampaign>,
  InferCreationAttributes<MarketingCampaign>
> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare channel: CreationOptional<CampaignChannel>;
  declare objective: string | null;
  declare budget: CreationOptional<number>;
  declare spent: CreationOptional<number>;
  declare status: CreationOptional<CampaignStatus>;
  declare startsAt: string | null;
  declare endsAt: string | null;
  declare reach: CreationOptional<number>;
  declare leadsCount: CreationOptional<number>;
  declare conversions: CreationOptional<number>;
  declare facebookCampaignId: string | null;
  declare notes: string | null;
  declare createdBy: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

MarketingCampaign.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(160), allowNull: false },
    channel: { type: DataTypes.ENUM(...CAMPAIGN_CHANNELS), allowNull: false, defaultValue: "facebook" },
    objective: { type: DataTypes.STRING(300), allowNull: true },
    budget: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    spent: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.ENUM(...CAMPAIGN_STATUSES), allowNull: false, defaultValue: "draft" },
    startsAt: { type: DataTypes.DATEONLY, allowNull: true },
    endsAt: { type: DataTypes.DATEONLY, allowNull: true },
    reach: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    leadsCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    conversions: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    facebookCampaignId: { type: DataTypes.STRING(80), allowNull: true },
    notes: { type: DataTypes.TEXT, allowNull: true },
    createdBy: { type: DataTypes.STRING(80), allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "marketing_campaigns",
    modelName: "MarketingCampaign",
    indexes: [{ fields: ["status"] }, { fields: ["channel"] }],
  },
);
