import type { FastifyInstance } from "fastify";
import { fn, col, literal, Op } from "sequelize";
import { Customer, Order, OrderItem, Product, Review, Offer, Category, SiteVisit } from "../../db/models";
import { groupLiteral, money, sendOk } from "../../lib/http";
import { ORDER_GROUPS, ORDER_STATUS_META, orderStatusesForFilter, type OrderStatus } from "../../lib/order-status";
import { authenticate, requirePermission } from "../../plugins/auth";

export default async function dashboardRoutes(app: FastifyInstance) {
  app.get(
    "/overview",
    { preHandler: [authenticate, requirePermission("dashboard:view")] },
    async (_request, reply) => {
      const [orderTotals, statusRows, customerCount, productTotals, pendingReviews, activeOffers] =
        await Promise.all([
          Order.findOne({
            attributes: [
              [fn("COUNT", col("id")), "orders"],
              [fn("SUM", col("total")), "gross"],
              [fn("SUM", literal("CASE WHEN status = 'delivered' THEN total ELSE 0 END")), "delivered"],
              [fn("AVG", col("total")), "average"],
            ],
            raw: true,
          }) as unknown as Promise<{
            orders: number;
            gross: number | null;
            delivered: number | null;
            average: number | null;
          } | null>,
          Order.findAll({
            attributes: ["status", [fn("COUNT", col("id")), "count"]],
            group: ["status"],
            raw: true,
          }) as unknown as Promise<Array<{ status: keyof typeof ORDER_STATUS_META; count: number }>>,
          Customer.count(),
          Product.findOne({
            attributes: [
              [fn("COUNT", col("id")), "products"],
              [fn("SUM", col("stock")), "units"],
              [fn("SUM", literal("stock * cost")), "stockValue"],
            ],
            where: { isActive: true },
            raw: true,
          }) as unknown as Promise<{ products: number; units: number | null; stockValue: number | null } | null>,
          Review.count({ where: { status: "pending" } }),
          Offer.count({ where: { status: "active" } }),
        ]);

      const statusCount = new Map(statusRows.map((row) => [row.status, Number(row.count)]));
      const groups = Object.fromEntries(
        ORDER_GROUPS.map((group) => [
          group,
          orderStatusesForFilter(group).reduce((sum, status) => sum + (statusCount.get(status) ?? 0), 0),
        ]),
      ) as Record<(typeof ORDER_GROUPS)[number], number>;
      groups.all = Number(orderTotals?.orders ?? 0);

      const [revenueSeries, topProducts, recentOrders, lowStock, categorySplit] = await Promise.all([
        Order.findAll({
          attributes: [
            [literal("DATE_FORMAT(placed_at, '%Y-%m')"), "month"],
            [fn("SUM", col("total")), "revenue"],
            [fn("COUNT", col("id")), "orders"],
          ],
          group: [groupLiteral("DATE_FORMAT(placed_at, '%Y-%m')")],
          order: [[literal("month"), "ASC"]],
          limit: 12,
          raw: true,
        }) as unknown as Promise<Array<{ month: string; revenue: number; orders: number }>>,
        OrderItem.findAll({
          attributes: [
            "productId",
            "name",
            [fn("SUM", col("quantity")), "units"],
            [fn("SUM", col("line_total")), "revenue"],
          ],
          group: ["productId", "name"],
          order: [[literal("revenue"), "DESC"]],
          limit: 5,
          raw: true,
        }) as unknown as Promise<Array<{ productId: number; name: string; units: number; revenue: number }>>,
        Order.findAll({
          include: [{ model: Customer, as: "customer", attributes: ["id", "name", "city", "tier"] }],
          order: [["placedAt", "DESC"]],
          limit: 6,
        }),
        Product.findAll({
          where: { isActive: true, stock: { [Op.lte]: literal("reorder_point") } },
          include: [{ model: Category, as: "category", attributes: ["id", "name"] }],
          order: [["stock", "ASC"]],
          limit: 6,
        }),
        Product.findAll({
          attributes: [
            "categoryId",
            [fn("SUM", literal("stock * price")), "value"],
            [fn("COUNT", col("Product.id")), "products"],
          ],
          include: [{ model: Category, as: "category", attributes: ["id", "name"] }],
          group: ["Product.category_id", "category.id", "category.name"],
          raw: true,
        }) as unknown as Promise<
          Array<{ categoryId: number; value: number; products: number; category?: { name: string } }>
        >,
      ]);

      return sendOk(reply, {
        kpis: {
          revenue: money(Number(orderTotals?.delivered ?? 0)),
          grossRevenue: money(Number(orderTotals?.gross ?? 0)),
          orders: Number(orderTotals?.orders ?? 0),
          averageOrder: money(Number(orderTotals?.average ?? 0)),
          customers: customerCount,
          pendingOrders: groups.pending,
          processingOrders: groups.processing,
          shippingOrders: groups.shipping,
          products: Number(productTotals?.products ?? 0),
          units: Number(productTotals?.units ?? 0),
          stockValue: money(Number(productTotals?.stockValue ?? 0)),
          pendingReviews,
          activeOffers,
        },
        orderGroups: groups,
        revenueSeries: revenueSeries.map((row) => ({
          month: row.month,
          revenue: money(Number(row.revenue)),
          orders: Number(row.orders),
        })),
        topProducts: topProducts.map((row) => ({
          productId: Number(row.productId),
          name: row.name,
          units: Number(row.units),
          revenue: money(Number(row.revenue)),
        })),
        recentOrders: recentOrders.map((order) => ({
          ...order.get({ plain: true }),
          statusMeta: ORDER_STATUS_META[order.status as OrderStatus],
        })),
        lowStock: lowStock.map((product) => ({
          ...product.get({ plain: true }),
          severity: product.stock === 0 ? "out" : "low",
        })),
        categorySplit: categorySplit.map((row) => ({
          categoryId: Number(row.categoryId),
          category: row.category?.name ?? "غير مصنف",
          products: Number(row.products),
          value: money(Number(row.value)),
        })),
      });
    },
  );

  /** إحصائيات زوار المتجر — زائر فريد = visitor_key (ip + متصفح + يوم) */
  app.get(
    "/visitors",
    { preHandler: [authenticate, requirePermission("dashboard:view")] },
    async (_request, reply) => {
      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      const daysAgo = (days: number) => {
        const d = new Date(startOfToday);
        d.setDate(d.getDate() - days);
        return d;
      };

      const countVisitors = (since?: Date) =>
        SiteVisit.count({
          distinct: true,
          col: "visitor_key",
          ...(since ? { where: { createdAt: { [Op.gte]: since } } } : {}),
        });
      const countViews = (since?: Date) =>
        SiteVisit.count({
          ...(since ? { where: { createdAt: { [Op.gte]: since } } } : {}),
        });

      const [visitorsToday, visitors7d, visitors30d, visitorsTotal, viewsToday, viewsTotal, topPages] =
        await Promise.all([
          countVisitors(startOfToday),
          countVisitors(daysAgo(6)),
          countVisitors(daysAgo(29)),
          countVisitors(),
          countViews(startOfToday),
          countViews(),
          SiteVisit.findAll({
            attributes: [
              "path",
              [fn("COUNT", col("id")), "views"],
              [fn("COUNT", literal("DISTINCT visitor_key")), "visitors"],
            ],
            group: ["path"],
            order: [[literal("views"), "DESC"]],
            limit: 8,
            raw: true,
          }) as unknown as Promise<Array<{ path: string; views: number; visitors: number }>>,
        ]);

      // سلسلة آخر ١٤ يوم للرسوم البيانية
      const dailyRows = (await SiteVisit.findAll({
        attributes: [
          [literal("DATE(created_at)"), "day"],
          [fn("COUNT", literal("DISTINCT visitor_key")), "visitors"],
          [fn("COUNT", col("id")), "views"],
        ],
        where: { createdAt: { [Op.gte]: daysAgo(13) } },
        group: [groupLiteral("DATE(created_at)")],
        order: [[groupLiteral("DATE(created_at)"), "ASC"]],
        raw: true,
      })) as unknown as Array<{ day: string; visitors: number; views: number }>;

      const byDay = new Map(dailyRows.map((row) => [String(row.day).slice(0, 10), row]));
      const daily = Array.from({ length: 14 }, (_, i) => {
        const d = daysAgo(13 - i);
        const key = d.toISOString().slice(0, 10);
        const row = byDay.get(key);
        return {
          day: key,
          visitors: Number(row?.visitors ?? 0),
          views: Number(row?.views ?? 0),
        };
      });

      return sendOk(reply, {
        visitorsToday: Number(visitorsToday),
        visitors7d: Number(visitors7d),
        visitors30d: Number(visitors30d),
        visitorsTotal: Number(visitorsTotal),
        viewsToday: Number(viewsToday),
        viewsTotal: Number(viewsTotal),
        topPages: topPages.map((row) => ({
          path: row.path,
          views: Number(row.views),
          visitors: Number(row.visitors),
        })),
        daily,
      });
    },
  );
}

