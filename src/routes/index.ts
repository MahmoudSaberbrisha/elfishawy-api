import type { FastifyInstance } from "fastify";
import activityRoutes from "../modules/activity/routes";
import authRoutes from "../modules/auth/routes";
import adminRoutes from "../modules/admin/routes";
import customersRoutes from "../modules/customers/routes";
import dashboardRoutes from "../modules/dashboard/routes";
import financeRoutes from "../modules/finance/routes";
import gmailRoutes from "../modules/gmail/routes";
import marketingRoutes from "../modules/marketing/routes";
import invoicesRoutes from "../modules/invoices/routes";
import offersRoutes from "../modules/offers/routes";
import ordersRoutes from "../modules/orders/routes";
import productsRoutes from "../modules/products/routes";
import reviewsRoutes from "../modules/reviews/routes";
import slidesRoutes from "../modules/slides/routes";
import stocktakeRoutes from "../modules/stocktake/routes";
import storeRoutes from "../modules/store/routes";
import usersRoutes from "../modules/users/routes";

export default async function registerRoutes(app: FastifyInstance): Promise<void> {
  await app.register(authRoutes, { prefix: "/auth" });
  await app.register(activityRoutes, { prefix: "/activity-logs" });
  await app.register(usersRoutes, { prefix: "/users" });
  await app.register(customersRoutes, { prefix: "/customers" });
  await app.register(productsRoutes, { prefix: "/products" });
  await app.register(ordersRoutes, { prefix: "/orders" });
  await app.register(invoicesRoutes, { prefix: "/invoices" });
  await app.register(financeRoutes, { prefix: "/finance" });
  await app.register(reviewsRoutes, { prefix: "/reviews" });
  await app.register(slidesRoutes, { prefix: "/slides" });
  await app.register(offersRoutes, { prefix: "/offers" });
  await app.register(stocktakeRoutes, { prefix: "/stocktakes" });
  await app.register(dashboardRoutes, { prefix: "/dashboard" });
  await app.register(adminRoutes, { prefix: "/admin" });
  await app.register(storeRoutes, { prefix: "/store" });
  await app.register(gmailRoutes, { prefix: "/gmail" });
  await app.register(marketingRoutes, { prefix: "/marketing" });
}
