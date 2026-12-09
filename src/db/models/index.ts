import { ActivityLog, type ActivityLevel } from "./activity";
import { Category, Product, Supplier } from "./catalog";
import { Customer, Invoice, Order, OrderItem } from "./sales";
import { HeroSlide, Offer, Review } from "./marketing";
import { EmailMessage, GmailAccount } from "./integrations";
import { FacebookIntegration, Lead, MarketingCampaign, WhatsAppMessage } from "./social";
import { SiteVisit, StockMovement, Stocktake, StocktakeItem, Transaction } from "./ops";
import { Role, User } from "./user";

Category.hasMany(Product, { foreignKey: "categoryId", as: "products" });
Product.belongsTo(Category, { foreignKey: "categoryId", as: "category" });

Supplier.hasMany(Product, { foreignKey: "supplierId", as: "products" });
Product.belongsTo(Supplier, { foreignKey: "supplierId", as: "supplier" });

Customer.hasMany(Order, { foreignKey: "customerId", as: "orders" });
Order.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });

Order.hasMany(OrderItem, { foreignKey: "orderId", as: "items", onDelete: "CASCADE" });
OrderItem.belongsTo(Order, { foreignKey: "orderId", as: "order" });

Product.hasMany(OrderItem, { foreignKey: "productId", as: "orderItems" });
OrderItem.belongsTo(Product, { foreignKey: "productId", as: "product" });

Order.hasOne(Invoice, { foreignKey: "orderId", as: "invoice" });
Invoice.belongsTo(Order, { foreignKey: "orderId", as: "order" });
Customer.hasMany(Invoice, { foreignKey: "customerId", as: "invoices" });
Invoice.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });

Product.hasMany(Review, { foreignKey: "productId", as: "reviews" });
Review.belongsTo(Product, { foreignKey: "productId", as: "product" });
Customer.hasMany(Review, { foreignKey: "customerId", as: "reviews" });
Review.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });

Product.hasMany(StockMovement, { foreignKey: "productId", as: "movements", onDelete: "CASCADE" });
StockMovement.belongsTo(Product, { foreignKey: "productId", as: "product" });
User.hasMany(StockMovement, { foreignKey: "userId", as: "stockMovements" });
StockMovement.belongsTo(User, { foreignKey: "userId", as: "user" });

Stocktake.hasMany(StocktakeItem, { foreignKey: "stocktakeId", as: "items", onDelete: "CASCADE" });
StocktakeItem.belongsTo(Stocktake, { foreignKey: "stocktakeId", as: "stocktake" });
StocktakeItem.belongsTo(Product, { foreignKey: "productId", as: "product" });
Product.hasMany(StocktakeItem, { foreignKey: "productId", as: "stocktakeItems" });

User.hasOne(FacebookIntegration, { foreignKey: "userId", as: "facebookIntegration" });
FacebookIntegration.belongsTo(User, { foreignKey: "userId", as: "user" });
Lead.belongsTo(Customer, { foreignKey: "customerId", as: "customer" });
Customer.hasMany(Lead, { foreignKey: "customerId", as: "leads" });
Lead.belongsTo(User, { foreignKey: "assignedTo", as: "assignedUser" });

export {
  ActivityLog,
  type ActivityLevel,
  Category,
  Customer,
  EmailMessage,
  FacebookIntegration,
  GmailAccount,
  HeroSlide,
  Invoice,
  Lead,
  MarketingCampaign,
  Offer,
  Order,
  OrderItem,
  Product,
  Review,
  Role,
  SiteVisit,
  StockMovement,
  Stocktake,
  StocktakeItem,
  Supplier,
  Transaction,
  User,
  WhatsAppMessage,
};
