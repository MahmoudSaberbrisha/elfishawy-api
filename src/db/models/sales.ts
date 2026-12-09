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
import { ORDER_STATUSES, type OrderStatus } from "../../lib/order-status";
import type { Product } from "./catalog";

export const PAYMENT_METHODS = ["cod", "card", "wallet", "bank_transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cod: "الدفع عند الاستلام",
  card: "بطاقة بنكية",
  wallet: "محفظة إلكترونية",
  bank_transfer: "تحويل بنكي",
};

export const ORDER_CHANNELS = ["web", "app", "whatsapp", "instagram"] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  web: "المتجر الإلكتروني",
  app: "تطبيق الجوال",
  whatsapp: "واتساب",
  instagram: "إنستجرام",
};

export const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CUSTOMER_TIERS = ["regular", "vip", "wholesale"] as const;
export type CustomerTier = (typeof CUSTOMER_TIERS)[number];

export class Customer extends Model<InferAttributes<Customer>, InferCreationAttributes<Customer>> {
  declare id: CreationOptional<number>;
  declare name: string;
  declare email: string;
  declare phone: string;
  declare city: string;
  declare address: string | null;
  declare tier: CreationOptional<CustomerTier>;
  declare notes: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Customer.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(140), allowNull: false },
    email: { type: DataTypes.STRING(160), allowNull: false },
    phone: { type: DataTypes.STRING(30), allowNull: false },
    city: { type: DataTypes.STRING(80), allowNull: false, defaultValue: "القاهرة" },
    address: { type: DataTypes.STRING(255), allowNull: true },
    tier: { type: DataTypes.ENUM(...CUSTOMER_TIERS), allowNull: false, defaultValue: "regular" },
    notes: { type: DataTypes.TEXT, allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "customers",
    modelName: "Customer",
    indexes: [{ fields: ["email"] }, { fields: ["phone"] }],
  },
);

export class Order extends Model<InferAttributes<Order>, InferCreationAttributes<Order>> {
  declare id: CreationOptional<number>;
  declare reference: string;
  declare customerId: ForeignKey<Customer["id"]>;
  declare status: CreationOptional<OrderStatus>;
  declare channel: CreationOptional<OrderChannel>;
  declare paymentMethod: PaymentMethod;
  declare paymentStatus: CreationOptional<PaymentStatus>;
  declare offerCode: string | null;
  declare subtotal: number;
  declare discount: CreationOptional<number>;
  declare shipping: CreationOptional<number>;
  declare total: number;
  declare courier: string | null;
  declare tracking: string | null;
  declare note: string | null;
  declare placedAt: CreationOptional<Date>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare customer?: NonAttribute<Customer>;
  declare items?: NonAttribute<OrderItem[]>;
  declare invoice?: NonAttribute<Invoice | null>;
}

Order.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    customerId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: DataTypes.ENUM(...ORDER_STATUSES), allowNull: false, defaultValue: "pending" },
    channel: { type: DataTypes.ENUM(...ORDER_CHANNELS), allowNull: false, defaultValue: "web" },
    paymentMethod: { type: DataTypes.ENUM(...PAYMENT_METHODS), allowNull: false, defaultValue: "cod" },
    paymentStatus: {
      type: DataTypes.ENUM(...PAYMENT_STATUSES),
      allowNull: false,
      defaultValue: "pending",
    },
    offerCode: { type: DataTypes.STRING(40), allowNull: true },
    subtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    discount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    shipping: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    total: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    courier: { type: DataTypes.STRING(80), allowNull: true },
    tracking: { type: DataTypes.STRING(60), allowNull: true },
    note: { type: DataTypes.TEXT, allowNull: true },
    placedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "orders",
    modelName: "Order",
    indexes: [{ fields: ["customer_id"] }, { fields: ["status"] }, { fields: ["placed_at"] }],
  },
);

export class OrderItem extends Model<InferAttributes<OrderItem>, InferCreationAttributes<OrderItem>> {
  declare id: CreationOptional<number>;
  declare orderId: ForeignKey<Order["id"]>;
  declare productId: ForeignKey<number> | null;
  declare name: string;
  declare imageKey: string | null;
  declare color: string | null;
  declare size: string | null;
  declare quantity: number;
  declare unitPrice: number;
  declare lineTotal: number;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare product?: NonAttribute<Product | null>;
  declare order?: NonAttribute<Order>;
}

OrderItem.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    orderId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    productId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    name: { type: DataTypes.STRING(200), allowNull: false },
    imageKey: { type: DataTypes.STRING(40), allowNull: true },
    color: { type: DataTypes.STRING(60), allowNull: true },
    size: { type: DataTypes.STRING(40), allowNull: true },
    quantity: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    unitPrice: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    lineTotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize, tableName: "order_items", modelName: "OrderItem", indexes: [{ fields: ["order_id"] }] },
);

export const INVOICE_STATUSES = ["paid", "pending", "overdue", "refunded"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export class Invoice extends Model<InferAttributes<Invoice>, InferCreationAttributes<Invoice>> {
  declare id: CreationOptional<number>;
  declare reference: string;
  declare orderId: ForeignKey<Order["id"]>;
  declare customerId: ForeignKey<Customer["id"]>;
  declare status: CreationOptional<InvoiceStatus>;
  declare paymentMethod: PaymentMethod;
  declare subtotal: number;
  declare taxRate: CreationOptional<number>;
  declare tax: number;
  declare total: number;
  declare issuedAt: CreationOptional<Date>;
  declare dueAt: Date;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare order?: NonAttribute<Order>;
  declare customer?: NonAttribute<Customer>;
}

Invoice.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    reference: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    orderId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    customerId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: DataTypes.ENUM(...INVOICE_STATUSES), allowNull: false, defaultValue: "pending" },
    paymentMethod: { type: DataTypes.ENUM(...PAYMENT_METHODS), allowNull: false, defaultValue: "cod" },
    subtotal: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    taxRate: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 14 },
    tax: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    total: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    issuedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    dueAt: { type: DataTypes.DATE, allowNull: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: "invoices",
    modelName: "Invoice",
    indexes: [{ fields: ["order_id"] }, { fields: ["customer_id"] }, { fields: ["status"] }],
  },
);
