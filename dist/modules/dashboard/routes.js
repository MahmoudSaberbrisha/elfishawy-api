"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = dashboardRoutes;
const sequelize_1 = require("sequelize");
const models_1 = require("../../db/models");
const http_1 = require("../../lib/http");
const order_status_1 = require("../../lib/order-status");
const auth_1 = require("../../plugins/auth");
async function dashboardRoutes(app) {
    app.get("/overview", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("dashboard:view")] }, async (_request, reply) => {
        const [orderTotals, statusRows, customerCount, productTotals, pendingReviews, activeOffers] = await Promise.all([
            models_1.Order.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "orders"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "gross"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("CASE WHEN status = 'delivered' THEN total ELSE 0 END")), "delivered"],
                    [(0, sequelize_1.fn)("AVG", (0, sequelize_1.col)("total")), "average"],
                ],
                raw: true,
            }),
            models_1.Order.findAll({
                attributes: ["status", [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "count"]],
                group: ["status"],
                raw: true,
            }),
            models_1.Customer.count(),
            models_1.Product.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "products"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("stock")), "units"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("stock * cost")), "stockValue"],
                ],
                where: { isActive: true },
                raw: true,
            }),
            models_1.Review.count({ where: { status: "pending" } }),
            models_1.Offer.count({ where: { status: "active" } }),
        ]);
        const statusCount = new Map(statusRows.map((row) => [row.status, Number(row.count)]));
        const groups = Object.fromEntries(order_status_1.ORDER_GROUPS.map((group) => [
            group,
            (0, order_status_1.orderStatusesForFilter)(group).reduce((sum, status) => sum + (statusCount.get(status) ?? 0), 0),
        ]));
        groups.all = Number(orderTotals?.orders ?? 0);
        const [revenueSeries, topProducts, recentOrders, lowStock, categorySplit] = await Promise.all([
            models_1.Order.findAll({
                attributes: [
                    [(0, sequelize_1.literal)("DATE_FORMAT(placed_at, '%Y-%m')"), "month"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("total")), "revenue"],
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "orders"],
                ],
                group: [(0, http_1.groupLiteral)("DATE_FORMAT(placed_at, '%Y-%m')")],
                order: [[(0, sequelize_1.literal)("month"), "ASC"]],
                limit: 12,
                raw: true,
            }),
            models_1.OrderItem.findAll({
                attributes: [
                    "productId",
                    "name",
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("quantity")), "units"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("line_total")), "revenue"],
                ],
                group: ["productId", "name"],
                order: [[(0, sequelize_1.literal)("revenue"), "DESC"]],
                limit: 5,
                raw: true,
            }),
            models_1.Order.findAll({
                include: [{ model: models_1.Customer, as: "customer", attributes: ["id", "name", "city", "tier"] }],
                order: [["placedAt", "DESC"]],
                limit: 6,
            }),
            models_1.Product.findAll({
                where: { isActive: true, stock: { [sequelize_1.Op.lte]: (0, sequelize_1.literal)("reorder_point") } },
                include: [{ model: models_1.Category, as: "category", attributes: ["id", "name"] }],
                order: [["stock", "ASC"]],
                limit: 6,
            }),
            models_1.Product.findAll({
                attributes: [
                    "categoryId",
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.literal)("stock * price")), "value"],
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("Product.id")), "products"],
                ],
                include: [{ model: models_1.Category, as: "category", attributes: ["id", "name"] }],
                group: ["Product.category_id", "category.id", "category.name"],
                raw: true,
            }),
        ]);
        return (0, http_1.sendOk)(reply, {
            kpis: {
                revenue: (0, http_1.money)(Number(orderTotals?.delivered ?? 0)),
                grossRevenue: (0, http_1.money)(Number(orderTotals?.gross ?? 0)),
                orders: Number(orderTotals?.orders ?? 0),
                averageOrder: (0, http_1.money)(Number(orderTotals?.average ?? 0)),
                customers: customerCount,
                pendingOrders: groups.pending,
                processingOrders: groups.processing,
                shippingOrders: groups.shipping,
                products: Number(productTotals?.products ?? 0),
                units: Number(productTotals?.units ?? 0),
                stockValue: (0, http_1.money)(Number(productTotals?.stockValue ?? 0)),
                pendingReviews,
                activeOffers,
            },
            orderGroups: groups,
            revenueSeries: revenueSeries.map((row) => ({
                month: row.month,
                revenue: (0, http_1.money)(Number(row.revenue)),
                orders: Number(row.orders),
            })),
            topProducts: topProducts.map((row) => ({
                productId: Number(row.productId),
                name: row.name,
                units: Number(row.units),
                revenue: (0, http_1.money)(Number(row.revenue)),
            })),
            recentOrders: recentOrders.map((order) => ({
                ...order.get({ plain: true }),
                statusMeta: order_status_1.ORDER_STATUS_META[order.status],
            })),
            lowStock: lowStock.map((product) => ({
                ...product.get({ plain: true }),
                severity: product.stock === 0 ? "out" : "low",
            })),
            categorySplit: categorySplit.map((row) => ({
                categoryId: Number(row.categoryId),
                category: row.category?.name ?? "غير مصنف",
                products: Number(row.products),
                value: (0, http_1.money)(Number(row.value)),
            })),
        });
    });
    /** إحصائيات زوار المتجر — زائر فريد = visitor_key (ip + متصفح + يوم) */
    app.get("/visitors", { preHandler: [auth_1.authenticate, (0, auth_1.requirePermission)("dashboard:view")] }, async (_request, reply) => {
        const now = new Date();
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);
        const daysAgo = (days) => {
            const d = new Date(startOfToday);
            d.setDate(d.getDate() - days);
            return d;
        };
        const countVisitors = (since) => models_1.SiteVisit.count({
            distinct: true,
            col: "visitor_key",
            ...(since ? { where: { createdAt: { [sequelize_1.Op.gte]: since } } } : {}),
        });
        const countViews = (since) => models_1.SiteVisit.count({
            ...(since ? { where: { createdAt: { [sequelize_1.Op.gte]: since } } } : {}),
        });
        const [visitorsToday, visitors7d, visitors30d, visitorsTotal, viewsToday, viewsTotal, topPages] = await Promise.all([
            countVisitors(startOfToday),
            countVisitors(daysAgo(6)),
            countVisitors(daysAgo(29)),
            countVisitors(),
            countViews(startOfToday),
            countViews(),
            models_1.SiteVisit.findAll({
                attributes: [
                    "path",
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "views"],
                    [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.literal)("DISTINCT visitor_key")), "visitors"],
                ],
                group: ["path"],
                order: [[(0, sequelize_1.literal)("views"), "DESC"]],
                limit: 8,
                raw: true,
            }),
        ]);
        // سلسلة آخر ١٤ يوم للرسوم البيانية
        const dailyRows = (await models_1.SiteVisit.findAll({
            attributes: [
                [(0, sequelize_1.literal)("DATE(created_at)"), "day"],
                [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.literal)("DISTINCT visitor_key")), "visitors"],
                [(0, sequelize_1.fn)("COUNT", (0, sequelize_1.col)("id")), "views"],
            ],
            where: { createdAt: { [sequelize_1.Op.gte]: daysAgo(13) } },
            group: [(0, http_1.groupLiteral)("DATE(created_at)")],
            order: [[(0, http_1.groupLiteral)("DATE(created_at)"), "ASC"]],
            raw: true,
        }));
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
        return (0, http_1.sendOk)(reply, {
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
    });
}
//# sourceMappingURL=routes.js.map