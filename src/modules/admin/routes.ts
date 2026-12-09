import type { FastifyInstance } from "fastify";
import {
  Category,
  Customer,
  Invoice,
  Offer,
  Order,
  OrderItem,
  Product,
  Review,
  Role,
  Stocktake,
  StocktakeItem,
  Supplier,
  Transaction,
  User,
} from "../../db/models";
import { money, sendOk } from "../../lib/http";
import type { OrderStatus } from "../../lib/order-status";
import { PERMISSIONS } from "../../lib/permissions";
import { authenticate, requirePermission } from "../../plugins/auth";

const DAY = 86_400_000;

/** يحوّل التاريخ إلى ميلي ثانية حتى تتطابق نماذج الواجهة (timestamps). */
function ms(value: Date | string | null | undefined): number {
  if (!value) return 0;
  return new Date(value).getTime();
}

/** حالة الطلب في قاعدة البيانات → الحالة المستخدمة في الواجهة. */
function uiStatus(status: OrderStatus): string {
  return status === "out_for_delivery" ? "out" : status;
}

/** طريقة الدفع في قاعدة البيانات → القيمة المستخدمة في الواجهة. */
function uiPayment(method: string): string {
  return method === "bank_transfer" ? "bank" : method;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function isSale(status: string): boolean {
  return status !== "cancelled" && status !== "refunded";
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayKey(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function growth(current: number, previous: number): number {
  return previous === 0 ? 0 : ((current - previous) / previous) * 100;
}

/** يبني سلاسل يومية متصلة (بدون فجوات) لآخر عدد من الأيام. */
function dailyBuckets(days: number): { key: string; ts: number }[] {
  const buckets: { key: string; ts: number }[] = [];
  const today = startOfDay(new Date());
  for (let index = days - 1; index >= 0; index -= 1) {
    const ts = today - index * DAY;
    buckets.push({ key: dayKey(ts), ts });
  }
  return buckets;
}

interface OrderRow {
  id: number;
  reference: string;
  customerId: number;
  status: OrderStatus;
  paymentMethod: string;
  channel: string;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  courier: string | null;
  tracking: string | null;
  note: string | null;
  placedAt: Date;
}

export default async function adminRoutes(app: FastifyInstance) {
  /* ---------------------------------------------------------------------- */
  /*  لوحة التحكم                                                            */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/overview",
    { preHandler: [authenticate, requirePermission("dashboard:view")] },
    async (_request, reply) => {
      const [orderRows, items, transactions, invoices, reviews, offers, products, customers] =
        await Promise.all([
          Order.findAll({
            attributes: [
              "id",
              "reference",
              "customerId",
              "status",
              "total",
              "paymentMethod",
              "placedAt",
            ],
            raw: true,
          }) as unknown as Promise<OrderRow[]>,
          OrderItem.findAll({
            attributes: ["orderId", "productId", "name", "quantity", "lineTotal"],
            include: [
              {
                model: Product,
                as: "product",
                attributes: ["id", "cost", "slug"],
                include: [{ model: Category, as: "category", attributes: ["slug", "name", "icon"] }],
              },
              {
                model: Order,
                as: "order",
                attributes: ["status", "placedAt"],
              },
            ],
          }),
          Transaction.findAll({
            attributes: ["type", "category", "amount", "occurredAt"],
            raw: true,
          }),
          Invoice.findAll({ attributes: ["status", "total", "tax", "issuedAt"], raw: true }),
          Review.findAll({ attributes: ["status", "rating"], raw: true }),
          Offer.findAll({ raw: true }),
          Product.findAll({
            attributes: [
              "id",
              "name",
              "sku",
              "stock",
              "cost",
              "price",
              "reorderPoint",
              "warehouse",
              "categoryId",
              "sold",
            ],
            include: [{ model: Category, as: "category", attributes: ["slug", "name"] }],
          }),
          Customer.findAll({ attributes: ["id", "name", "createdAt"], raw: true }),
        ]);

      const now = Date.now();
      const last30 = now - 30 * DAY;
      const prev30 = now - 60 * DAY;

      const inWindow = (ts: number, from: number, to: number) => ts >= from && ts <= to;

      const last30Orders = orderRows.filter((order) => inWindow(ms(order.placedAt), last30, now));
      const prev30Orders = orderRows.filter((order) =>
        inWindow(ms(order.placedAt), prev30, last30 - 1),
      );
      const last30Sales = last30Orders.filter((order) => isSale(order.status));
      const prev30Sales = prev30Orders.filter((order) => isSale(order.status));

      const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
      const last30Revenue = sum(last30Sales.map((order) => Number(order.total)));
      const prev30Revenue = sum(prev30Sales.map((order) => Number(order.total)));

      // تكلفة البضاعة المباعة خلال آخر 30 يوم من بنود الطلبات الفعلية.
      const orderById = new Map(orderRows.map((order) => [order.id, order]));
      let last30Cogs = 0;
      for (const item of items) {
        const order = item.orderId ? orderById.get(item.orderId) : undefined;
        if (!order || !isSale(order.status)) continue;
        if (!inWindow(ms(order.placedAt), last30, now)) continue;
        last30Cogs += Number(item.product?.cost ?? 0) * item.quantity;
      }

      const last30Expenses = sum(
        transactions
          .filter(
            (row) => row.type === "expense" && inWindow(ms(row.occurredAt), last30, now),
          )
          .map((row) => Number(row.amount)),
      );

      const statusCounts = orderRows.reduce<Record<string, number>>((acc, order) => {
        acc[order.status] = (acc[order.status] ?? 0) + 1;
        return acc;
      }, {});

      const customersWithOrders = new Map<number, { count: number; spent: number; last: number }>();
      for (const order of orderRows) {
        const entry = customersWithOrders.get(order.customerId) ?? { count: 0, spent: 0, last: 0 };
        entry.count += 1;
        if (isSale(order.status)) entry.spent += Number(order.total);
        entry.last = Math.max(entry.last, ms(order.placedAt));
        customersWithOrders.set(order.customerId, entry);
      }

      let vip = 0;
      let atRisk = 0;
      let active = 0;
      let loyaltyRevenue = 0;
      for (const customer of customers) {
        const stat = customersWithOrders.get(customer.id);
        const ordersCount = stat?.count ?? 0;
        const totalSpent = stat?.spent ?? 0;
        const daysSinceLast = stat?.last ? (now - stat.last) / DAY : Number.POSITIVE_INFINITY;
        let segment: "vip" | "loyal" | "active" | "new" | "at_risk";
        if (totalSpent >= 22_000) segment = "vip";
        else if (daysSinceLast > 45 && ordersCount > 0) segment = "at_risk";
        else if (ordersCount >= 5) segment = "loyal";
        else if (ordersCount <= 1) segment = "new";
        else segment = "active";

        if (segment === "vip") vip += 1;
        if (segment === "at_risk") atRisk += 1;
        if (segment === "active" || segment === "loyal" || segment === "vip") active += 1;
        if (segment === "vip" || segment === "loyal") loyaltyRevenue += totalSpent;
      }

      const repeatCustomers = [...customersWithOrders.values()].filter((entry) => entry.count > 1).length;

      const seriesBuckets = dailyBuckets(30);
      const seriesByKey = new Map(seriesBuckets.map((bucket) => [bucket.key, bucket]));
      const dailyRevenue = new Map<string, { revenue: number; orders: number }>();
      for (const order of last30Sales) {
        const key = dayKey(ms(order.placedAt));
        if (!seriesByKey.has(key)) continue;
        const entry = dailyRevenue.get(key) ?? { revenue: 0, orders: 0 };
        entry.revenue += Number(order.total);
        entry.orders += 1;
        dailyRevenue.set(key, entry);
      }

      const categoryMap = new Map<string, { name: string; icon: string; revenue: number; units: number; orderIds: Set<number> }>();
      const productMap = new Map<
        number,
        { name: string; imageKey: string; units: number; revenue: number }
      >();
      for (const item of items) {
        const order = item.orderId ? orderById.get(item.orderId) : undefined;
        if (!order || !isSale(order.status)) continue;
        const categorySlug = item.product?.category?.slug ?? "tech";
        const categoryName = item.product?.category?.name ?? "غير مصنف";
        const icon = item.product?.category?.icon ?? "✦";
        const revenue = Number(item.lineTotal);
        const entry = categoryMap.get(categorySlug) ?? {
          name: categoryName,
          icon,
          revenue: 0,
          units: 0,
          orderIds: new Set<number>(),
        };
        entry.revenue += revenue;
        entry.units += item.quantity;
        entry.orderIds.add(order.id);
        categoryMap.set(categorySlug, entry);

        if (item.productId) {
          const productEntry = productMap.get(item.productId) ?? {
            name: item.name,
            imageKey: categorySlug,
            units: 0,
            revenue: 0,
          };
          productEntry.units += item.quantity;
          productEntry.revenue += revenue;
          productMap.set(item.productId, productEntry);
        }
      }

      const inventoryStats = {
        skus: products.length,
        units: sum(products.map((product) => product.stock)),
        unitsReserved: sum(products.map((product) => product.reserved)),
        retailValue: round(sum(products.map((product) => Number(product.price) * product.stock))),
        costValue: round(sum(products.map((product) => Number(product.cost) * product.stock))),
        low: products.filter((product) => product.stock > 0 && product.stock <= product.reorderPoint).length,
        out: products.filter((product) => product.stock <= 0).length,
      };

      const invoiceStats = {
        total: invoices.length,
        paid: invoices.filter((invoice) => invoice.status === "paid").length,
        pending: invoices.filter((invoice) => invoice.status === "pending").length,
        overdue: invoices.filter((invoice) => invoice.status === "overdue").length,
        refunded: invoices.filter((invoice) => invoice.status === "refunded").length,
        collected: round(
          sum(invoices.filter((invoice) => invoice.status === "paid").map((invoice) => Number(invoice.total))),
        ),
        outstanding: round(
          sum(
            invoices
              .filter((invoice) => invoice.status === "pending" || invoice.status === "overdue")
              .map((invoice) => Number(invoice.total)),
          ),
        ),
      };

      const publishedReviews = reviews.filter((review) => review.status === "published");
      const reviewStats = {
        total: reviews.length,
        average:
          publishedReviews.length === 0
            ? 0
            : round(sum(publishedReviews.map((review) => review.rating)) / publishedReviews.length),
        pending: reviews.filter((review) => review.status === "pending").length,
        distribution: [5, 4, 3, 2, 1].map((stars) => ({
          stars,
          count: reviews.filter((review) => review.rating === stars).length,
        })),
      };

      const bestOffer = [...offers].sort((a, b) => Number(b.revenue) - Number(a.revenue))[0] ?? null;
      const offerStats = {
        active: offers.filter((offer) => offer.status === "active").length,
        totalUsage: sum(offers.map((offer) => offer.usage)),
        revenue: round(sum(offers.map((offer) => Number(offer.revenue)))),
        best: bestOffer
          ? {
              id: bestOffer.code,
              title: bestOffer.title,
              code: bestOffer.code,
              type: bestOffer.type,
              value: Number(bestOffer.value),
              revenue: Number(bestOffer.revenue),
              usage: bestOffer.usage,
              usageLimit: bestOffer.usageLimit,
              status: bestOffer.status,
            }
          : null,
      };

      const customerStats = {
        total: customers.length,
        vip,
        atRisk,
        newCount: customers.length - customersWithOrders.size,
        loyaltyRevenue: round(loyaltyRevenue),
        averageSpend:
          customers.length === 0
            ? 0
            : round(sum([...customersWithOrders.values()].map((entry) => entry.spent)) / customers.length),
        active,
      };

      const last30CogsRounded = round(last30Cogs);
      const stats = {
        revenue: round(last30Revenue),
        revenueDelta: round(growth(last30Revenue, prev30Revenue)),
        orders: last30Orders.length,
        ordersDelta: round(growth(last30Orders.length, prev30Orders.length)),
        averageOrder: last30Sales.length ? round(last30Revenue / last30Sales.length) : 0,
        averageOrderDelta: round(
          growth(
            last30Sales.length ? last30Revenue / last30Sales.length : 0,
            prev30Sales.length ? prev30Revenue / prev30Sales.length : 0,
          ),
        ),
        netProfit: round(last30Revenue - last30CogsRounded - last30Expenses),
        cogs: last30CogsRounded,
        expenses: round(last30Expenses),
        margin: last30Revenue
          ? round(((last30Revenue - last30CogsRounded - last30Expenses) / last30Revenue) * 100)
          : 0,
        revenuePrev: round(prev30Revenue),
        ordersPrev: prev30Orders.length,
        totalRevenue: round(
          sum(orderRows.filter((order) => isSale(order.status)).map((order) => Number(order.total))),
        ),
        totalOrders: orderRows.length,
        totalCustomers: customers.length,
        activeCustomers: active,
        repeatRate:
          customers.length === 0 ? 0 : round((repeatCustomers / customers.length) * 100),
        deliveryRate:
          orderRows.length === 0
            ? 0
            : round(
                (orderRows.filter((order) => order.status === "delivered").length / orderRows.length) *
                  100,
              ),
      };

      const recentOrders = [...orderRows]
        .sort((a, b) => ms(b.placedAt) - ms(a.placedAt))
        .slice(0, 8);

      const customerById = new Map(customers.map((customer) => [customer.id, customer]));

      const lowStock = products
        .filter((product) => product.stock <= product.reorderPoint)
        .sort((a, b) => a.stock - b.stock)
        .slice(0, 8)
        .map((product) => ({
          productId: String(product.id),
          sku: product.sku,
          name: product.name,
          imageKey: product.category?.slug ?? "tech",
          stock: product.stock,
          warehouse: product.warehouse,
          status: product.stock <= 0 ? "out" : "low",
        }));

      const recentReviews = await Review.findAll({
        attributes: ["id", "rating", "createdAt", "productId"],
        include: [{ model: Product, as: "product", attributes: ["name"] }],
        order: [["createdAt", "DESC"]],
        limit: 2,
      });

      const paidInvoices = invoices
        .filter((invoice) => invoice.status === "paid")
        .sort((a, b) => ms(b.issuedAt) - ms(a.issuedAt))
        .slice(0, 2);

      const activity = [
        ...recentOrders.slice(0, 4).map((order) => ({
          id: `order-${order.id}`,
          kind: "order" as const,
          title: `طلب جديد ${order.reference}`,
          detail: `${customerById.get(order.customerId)?.name ?? "عميل"} · ${Number(order.total).toLocaleString("ar-EG")} ج.م`,
          at: ms(order.placedAt),
        })),
        ...recentReviews.map((review) => ({
          id: `review-${review.id}`,
          kind: "review" as const,
          title: `مراجعة جديدة على ${review.product?.name ?? "صنف"}`,
          detail: `تقييم ${review.rating} من 5`,
          at: ms(review.createdAt),
        })),
        ...paidInvoices.map((invoice) => ({
          id: `invoice-${invoice.issuedAt}`,
          kind: "invoice" as const,
          title: "تم تحصيل فاتورة",
          detail: `${Number(invoice.total).toLocaleString("ar-EG")} ج.م`,
          at: ms(invoice.issuedAt),
        })),
        ...lowStock.slice(0, 2).map((item) => ({
          id: `stock-${item.productId}`,
          kind: "stock" as const,
          title: `تنبيه مخزون: ${item.name}`,
          detail: item.status === "out" ? "نفد المخزون بالكامل" : `متبقي ${item.stock} قطعة فقط`,
          at: now,
        })),
      ].sort((a, b) => b.at - a.at);

      return sendOk(reply, {
        stats,
        statusCounts,
        series: seriesBuckets.map((bucket) => ({
          key: bucket.key,
          ts: bucket.ts,
          revenue: round(dailyRevenue.get(bucket.key)?.revenue ?? 0),
          orders: dailyRevenue.get(bucket.key)?.orders ?? 0,
        })),
        categoryRevenue: [...categoryMap.entries()]
          .map(([slug, entry]) => ({
            slug,
            name: entry.name,
            icon: entry.icon,
            revenue: round(entry.revenue),
            units: entry.units,
            orders: entry.orderIds.size,
          }))
          .sort((a, b) => b.revenue - a.revenue),
        topProducts: [...productMap.entries()]
          .map(([productId, entry]) => ({
            productId: String(productId),
            name: entry.name,
            imageKey: entry.imageKey,
            units: entry.units,
            revenue: round(entry.revenue),
          }))
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 10),
        recentOrders: recentOrders.map((order) => ({
          id: order.reference,
          customerName: customerById.get(order.customerId)?.name ?? "عميل",
          city: "",
          status: uiStatus(order.status),
          createdAt: ms(order.placedAt),
          total: Number(order.total),
        })),
        activity,
        lowStock,
        inventoryStats,
        invoiceStats,
        reviewStats,
        customerStats,
        offerStats,
      });
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  الطلبات                                                                */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/orders",
    { preHandler: [authenticate, requirePermission("orders:view")] },
    async (_request, reply) => {
      const orders = await Order.findAll({
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name", "city"] },
          {
            model: OrderItem,
            as: "items",
            include: [
              {
                model: Product,
                as: "product",
                attributes: ["id", "slug", "cost"],
                include: [{ model: Category, as: "category", attributes: ["slug"] }],
              },
            ],
          },
        ],
        order: [["placedAt", "DESC"]],
      });

      return sendOk(
        reply,
        orders.map((order) => ({
          id: order.reference,
          dbId: order.id,
          customerId: String(order.customerId),
          customerName: order.customer?.name ?? "عميل",
          city: order.customer?.city ?? "",
          createdAt: ms(order.placedAt),
          status: uiStatus(order.status),
          lines: (order.items ?? []).map((item) => {
            const product = item.product;
            return {
              productId: item.productId ? String(item.productId) : "",
              slug: product?.slug ?? "",
              name: item.name,
              imageKey: item.imageKey ?? product?.category?.slug ?? "tech",
              category: product?.category?.slug ?? item.imageKey ?? "tech",
              qty: item.quantity,
              price: Number(item.unitPrice),
              cost: Number(product?.cost ?? 0),
              color: item.color ?? "",
              size: item.size,
            };
          }),
          subtotal: Number(order.subtotal),
          discount: Number(order.discount),
          shipping: Number(order.shipping),
          total: Number(order.total),
          payment: uiPayment(order.paymentMethod),
          channel: order.channel,
          courier: order.courier ?? "",
          tracking: order.tracking ?? "",
          note: order.note ?? "",
        })),
      );
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  العملاء                                                                */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/customers",
    { preHandler: [authenticate, requirePermission("customers:view")] },
    async (_request, reply) => {
      const [customers, orderRows] = await Promise.all([
        Customer.findAll({ order: [["createdAt", "DESC"]] }),
        Order.findAll({
          attributes: ["customerId", "status", "total", "placedAt"],
          raw: true,
        }) as unknown as Promise<
          Array<{ customerId: number; status: OrderStatus; total: number; placedAt: Date }>
        >,
      ]);

      const now = Date.now();
      const statsByCustomer = new Map<
        number,
        { count: number; spent: number; last: number }
      >();
      for (const order of orderRows) {
        const entry = statsByCustomer.get(order.customerId) ?? { count: 0, spent: 0, last: 0 };
        entry.count += 1;
        if (isSale(order.status)) entry.spent += Number(order.total);
        entry.last = Math.max(entry.last, ms(order.placedAt));
        statsByCustomer.set(order.customerId, entry);
      }

      return sendOk(
        reply,
        customers.map((customer) => {
          const stat = statsByCustomer.get(customer.id);
          const ordersCount = stat?.count ?? 0;
          const totalSpent = round(stat?.spent ?? 0);
          const lastOrderAt = stat?.last ? stat.last : null;
          const daysSinceLast = lastOrderAt ? (now - lastOrderAt) / DAY : Number.POSITIVE_INFINITY;

          let segment: "vip" | "loyal" | "active" | "new" | "at_risk";
          if (totalSpent >= 22_000) segment = "vip";
          else if (daysSinceLast > 45 && ordersCount > 0) segment = "at_risk";
          else if (ordersCount >= 5) segment = "loyal";
          else if (ordersCount <= 1) segment = "new";
          else segment = "active";

          return {
            id: String(customer.id),
            name: customer.name,
            email: customer.email,
            phone: customer.phone,
            city: customer.city,
            segment,
            ordersCount,
            totalSpent,
            lastOrderAt,
            joinedAt: ms(customer.createdAt),
            points: Math.round(totalSpent / 10),
          };
        }),
      );
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  الفواتير                                                               */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/invoices",
    { preHandler: [authenticate, requirePermission("invoices:view")] },
    async (_request, reply) => {
      const invoices = await Invoice.findAll({
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name"] },
          { model: Order, as: "order", attributes: ["id", "reference"] },
        ],
        order: [["issuedAt", "DESC"]],
      });

      return sendOk(
        reply,
        invoices.map((invoice) => ({
          id: invoice.reference,
          dbId: invoice.id,
          orderId: invoice.order?.reference ?? "",
          orderDbId: invoice.orderId,
          customerId: String(invoice.customerId),
          customerName: invoice.customer?.name ?? "عميل",
          issuedAt: ms(invoice.issuedAt),
          dueAt: ms(invoice.dueAt),
          subtotal: Number(invoice.subtotal),
          tax: Number(invoice.tax),
          total: Number(invoice.total),
          status: invoice.status,
          payment: uiPayment(invoice.paymentMethod),
        })),
      );
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  المالية                                                                */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/finance",
    { preHandler: [authenticate, requirePermission("finance:view")] },
    async (_request, reply) => {
      const [transactions, orderRows, invoices] = await Promise.all([
        Transaction.findAll({ order: [["occurredAt", "DESC"]] }),
        Order.findAll({ attributes: ["status", "total", "placedAt"], raw: true }) as unknown as Promise<
          Array<{ status: OrderStatus; total: number; placedAt: Date }>
        >,
        Invoice.findAll({ attributes: ["status", "total", "tax", "issuedAt"], raw: true }),
      ]);

      const now = Date.now();
      const last30 = now - 30 * DAY;
      const inLast30 = (ts: number) => ts >= last30 && ts <= now;
      const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

      const saleOrders = orderRows.filter((order) => isSale(order.status));
      const revenue = sum(
        saleOrders.filter((order) => inLast30(ms(order.placedAt))).map((order) => Number(order.total)),
      );
      const expenses = sum(
        transactions
          .filter((row) => row.type === "expense" && inLast30(ms(row.occurredAt)))
          .map((row) => Number(row.amount)),
      );

      const collected = sum(
        invoices
          .filter((invoice) => invoice.status === "paid" && inLast30(ms(invoice.issuedAt)))
          .map((invoice) => Number(invoice.total)),
      );

      // الأشهر الستة الأخيرة: إيرادات الطلبات مقابل المصروفات المسجلة.
      const monthly: Array<{ month: string; revenue: number; expenses: number; profit: number }> = [];
      for (let index = 5; index >= 0; index -= 1) {
        const cursor = new Date();
        cursor.setDate(1);
        cursor.setMonth(cursor.getMonth() - index);
        const start = new Date(cursor.getFullYear(), cursor.getMonth(), 1).getTime();
        const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
        const monthRevenue = sum(
          saleOrders
            .filter((order) => {
              const ts = ms(order.placedAt);
              return ts >= start && ts <= end;
            })
            .map((order) => Number(order.total)),
        );
        const monthExpenses = sum(
          transactions
            .filter((row) => {
              if (row.type !== "expense") return false;
              const ts = ms(row.occurredAt);
              return ts >= start && ts <= end;
            })
            .map((row) => Number(row.amount)),
        );
        monthly.push({
          month: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`,
          revenue: round(monthRevenue),
          expenses: round(monthExpenses),
          profit: round(monthRevenue - monthExpenses),
        });
      }

      const buckets = dailyBuckets(30);
      const bucketKeys = new Set(buckets.map((bucket) => bucket.key));
      const cashflow = new Map<string, { income: number; expense: number }>();
      for (const row of transactions) {
        const ts = ms(row.occurredAt);
        if (!inLast30(ts)) continue;
        const key = dayKey(ts);
        if (!bucketKeys.has(key)) continue;
        const entry = cashflow.get(key) ?? { income: 0, expense: 0 };
        if (row.type === "income") entry.income += Number(row.amount);
        else entry.expense += Number(row.amount);
        cashflow.set(key, entry);
      }

      const expenseByCategory = new Map<string, number>();
      for (const row of transactions) {
        if (row.type !== "expense") continue;
        expenseByCategory.set(
          row.category,
          (expenseByCategory.get(row.category) ?? 0) + Number(row.amount),
        );
      }

      const cogs = await (async () => {
        // تكلفة البضاعة المباعة لآخر 30 يوم من بنود الطلبات.
        const items = await OrderItem.findAll({
          attributes: ["quantity"],
          include: [
            { model: Product, as: "product", attributes: ["cost"] },
            { model: Order, as: "order", attributes: ["status", "placedAt"] },
          ],
        });
        let total = 0;
        for (const item of items) {
          const order = item.order;
          if (!order || !isSale(order.status)) continue;
          if (!inLast30(ms(order.placedAt))) continue;
          total += Number(item.product?.cost ?? 0) * item.quantity;
        }
        return round(total);
      })();

      return sendOk(reply, {
        transactions: transactions.map((row) => ({
          id: `TRX-${row.id}`,
          dbId: row.id,
          type: row.type,
          title: row.title,
          category: row.category,
          method: row.method,
          amount: Number(row.amount),
          date: ms(row.occurredAt),
          status: "completed",
          reference: row.reference,
        })),
        stats: {
          revenue: round(revenue),
          expenses: round(expenses),
          cogs,
          netProfit: round(revenue - cogs - expenses),
          margin: revenue ? round(((revenue - cogs - expenses) / revenue) * 100) : 0,
          collected: round(collected),
          pendingInvoices: round(
            sum(
              invoices
                .filter((invoice) => invoice.status === "pending")
                .map((invoice) => Number(invoice.total)),
            ),
          ),
          overdueInvoices: round(
            sum(
              invoices
                .filter((invoice) => invoice.status === "overdue")
                .map((invoice) => Number(invoice.total)),
            ),
          ),
          refunds: round(
            sum(
              invoices
                .filter((invoice) => invoice.status === "refunded")
                .map((invoice) => Number(invoice.total)),
            ),
          ),
          taxes: round(
            sum(
              invoices
                .filter((invoice) => invoice.status === "paid")
                .map((invoice) => Number(invoice.tax)),
            ),
          ),
        },
        monthly,
        cashflow: buckets.map((bucket) => ({
          key: bucket.key,
          ts: bucket.ts,
          income: round(cashflow.get(bucket.key)?.income ?? 0),
          expense: round(cashflow.get(bucket.key)?.expense ?? 0),
        })),
        expenseBreakdown: [...expenseByCategory.entries()]
          .map(([name, value]) => ({ name, value: round(value) }))
          .sort((a, b) => b.value - a.value),
      });
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  المخزون                                                                */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/inventory",
    { preHandler: [authenticate, requirePermission("inventory:view")] },
    async (_request, reply) => {
      const products = await Product.findAll({
        include: [
          { model: Category, as: "category", attributes: ["slug", "name"] },
          { model: Supplier, as: "supplier", attributes: ["name"] },
        ],
        order: [["name", "ASC"]],
      });

      const items = products.map((product) => {
        const stock = product.stock;
        return {
          productId: String(product.id),
          slug: product.slug,
          sku: product.sku,
          name: product.name,
          brand: product.brand,
          category: product.category?.slug ?? "tech",
          categoryName: product.category?.name ?? "غير مصنف",
          imageKey: product.category?.slug ?? "tech",
          price: Number(product.price),
          cost: Number(product.cost),
          stock,
          reserved: product.reserved,
          reorderPoint: product.reorderPoint,
          warehouse: product.warehouse,
          supplier: product.supplier?.name ?? "—",
          status: stock <= 0 ? "out" : stock <= product.reorderPoint ? "low" : "healthy",
          updatedAt: ms(product.updatedAt),
          sold: product.sold,
        };
      });

      const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

      return sendOk(reply, {
        items,
        stats: {
          skus: items.length,
          units: sum(items.map((item) => item.stock)),
          unitsReserved: sum(items.map((item) => item.reserved)),
          retailValue: round(sum(items.map((item) => item.price * item.stock))),
          costValue: round(sum(items.map((item) => item.cost * item.stock))),
          low: items.filter((item) => item.status === "low").length,
          out: items.filter((item) => item.status === "out").length,
        },
        categories: [...new Map(products.map((product) => [
          product.category?.slug ?? "tech",
          { slug: product.category?.slug ?? "tech", name: product.category?.name ?? "غير مصنف" },
        ])).values()],
      });
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  الآراء                                                                 */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/reviews",
    { preHandler: [authenticate, requirePermission("reviews:view")] },
    async (_request, reply) => {
      const reviews = await Review.findAll({
        include: [
          { model: Customer, as: "customer", attributes: ["id", "name"] },
          {
            model: Product,
            as: "product",
            attributes: ["id", "name"],
            include: [{ model: Category, as: "category", attributes: ["slug"] }],
          },
        ],
        order: [["createdAt", "DESC"]],
      });

      return sendOk(
        reply,
        reviews.map((review) => ({
          id: `REV-${review.id}`,
          dbId: review.id,
          productId: String(review.productId),
          productName: review.product?.name ?? "صنف",
          imageKey: review.product?.category?.slug ?? "tech",
          customerName: review.customer?.name ?? "عميل",
          rating: review.rating,
          title: review.title,
          body: review.body,
          createdAt: ms(review.createdAt),
          status: review.status,
          helpful: review.helpful,
          verified: review.orderId !== null,
          reply: review.reply,
        })),
      );
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  العروض                                                                 */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/offers",
    { preHandler: [authenticate, requirePermission("offers:view")] },
    async (_request, reply) => {
      const offers = await Offer.findAll({ order: [["createdAt", "DESC"]] });
      return sendOk(
        reply,
        offers.map((offer) => ({
          id: `OF-${offer.id}`,
          dbId: offer.id,
          title: offer.title,
          code: offer.code,
          type: offer.type === "free_shipping" ? "shipping" : offer.type,
          value: Number(offer.value),
          minOrder: Number(offer.minOrder),
          usage: offer.usage,
          usageLimit: offer.usageLimit,
          status: offer.status,
          startsAt: ms(offer.startsAt),
          endsAt: ms(offer.endsAt),
          revenue: Number(offer.revenue),
          description: offer.description,
        })),
      );
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  الفريق والصلاحيات                                                      */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/users",
    { preHandler: [authenticate, requirePermission("users:view")] },
    async (_request, reply) => {
      const [users, roles] = await Promise.all([
        User.findAll({ order: [["createdAt", "ASC"]] }),
        Role.findAll({ order: [["id", "ASC"]] }),
      ]);

      return sendOk(reply, {
        team: users.map((user) => ({
          id: String(user.id),
          name: user.name,
          email: user.email,
          roleKey: user.roleKey,
          status: user.status,
          lastActive: user.lastActiveAt ? ms(user.lastActiveAt) : null,
          joinedAt: ms(user.joinedAt),
          ordersHandled: 0,
        })),
        roles: roles.map((role) => ({
          key: role.key,
          name: role.name,
          description: role.description,
          permissions: role.permissions,
        })),
        permissions: PERMISSIONS,
      });
    },
  );

  /* ---------------------------------------------------------------------- */
  /*  الجرد                                                                  */
  /* ---------------------------------------------------------------------- */
  app.get(
    "/stocktakes",
    { preHandler: [authenticate, requirePermission("stocktake:view")] },
    async (_request, reply) => {
      const sessions = await Stocktake.findAll({
        include: [
          {
            model: StocktakeItem,
            as: "items",
            include: [
              {
                model: Product,
                as: "product",
                attributes: ["id", "name", "sku", "cost"],
                include: [{ model: Category, as: "category", attributes: ["slug"] }],
              },
            ],
          },
        ],
        order: [["createdAt", "DESC"]],
      });

      return sendOk(
        reply,
        sessions.map((session) => ({
          id: session.reference,
          dbId: session.id,
          startedAt: ms(session.createdAt),
          completedAt: session.completedAt ? ms(session.completedAt) : null,
          status: session.status === "open" ? "in_progress" : "completed",
          note: session.note ?? "",
          lines: (session.items ?? []).map((item) => ({
            itemId: item.id,
            productId: String(item.productId),
            name: item.product?.name ?? "صنف",
            sku: item.product?.sku ?? "",
            imageKey: item.product?.category?.slug ?? "tech",
            system: item.expectedQty,
            counted: item.countedQty,
            cost: Number(item.product?.cost ?? 0),
          })),
        })),
      );
    },
  );
}
