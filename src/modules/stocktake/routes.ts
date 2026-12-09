import type { FastifyInstance } from "fastify";
import { Op, fn, col } from "sequelize";
import { z } from "zod";
import { sequelize } from "../../db/sequelize";
import { Product, StockMovement, Stocktake, StocktakeItem } from "../../db/models";
import { AppError } from "../../lib/errors";
import { findOrFail, paginationMeta, paginationSchema, parseInput, sendCreated, sendOk } from "../../lib/http";
import { authenticate, requirePermission } from "../../plugins/auth";
import { logActivity } from "../../lib/activity";

const listSchema = paginationSchema.extend({
  status: z.enum(["all", "open", "completed"]).default("all"),
});

const createSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
});

const countSchema = z.object({
  countedQty: z.coerce.number().int().min(0, "الكمية لا يمكن أن تكون سالبة").nullable(),
});

const completeSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

async function nextReference(): Promise<string> {
  const last = await Stocktake.findOne({ order: [["id", "DESC"]], attributes: ["id"] });
  const now = new Date();
  const sequence = String((last?.id ?? 0) + 1).padStart(2, "0");
  return `STK-${now.getFullYear()}-${sequence}`;
}

export default async function stocktakeRoutes(app: FastifyInstance) {
  app.get(
    "/summary",
    { preHandler: [authenticate, requirePermission("stocktake:view")] },
    async (_request, reply) => {
      const open = await Stocktake.findOne({ where: { status: "open" }, order: [["id", "DESC"]] });
      if (!open) {
        return sendOk(reply, { session: null, totals: { items: 0, counted: 0, varianceUnits: 0, varianceValue: 0 } });
      }

      const items = await StocktakeItem.findAll({
        where: { stocktakeId: open.id },
        include: [{ model: Product, as: "product", attributes: ["id", "name", "sku", "stock", "cost"] }],
      });

      const counted = items.filter((item) => item.countedQty !== null);
      const varianceUnits = counted.reduce((sum, item) => sum + item.variance, 0);
      const varianceValue = counted.reduce(
        (sum, item) => sum + item.variance * Number(item.product?.cost ?? 0),
        0,
      );

      return sendOk(reply, {
        session: open,
        totals: {
          items: items.length,
          counted: counted.length,
          pending: items.length - counted.length,
          varianceUnits,
          varianceValue: Math.round(varianceValue * 100) / 100,
          withVariance: counted.filter((item) => item.variance !== 0).length,
        },
      });
    },
  );

  app.get(
    "/",
    { preHandler: [authenticate, requirePermission("stocktake:view")] },
    async (request, reply) => {
      const query = parseInput(listSchema, request.query);
      const where = query.status === "all" ? {} : { status: query.status };
      const { rows, count } = await Stocktake.findAndCountAll({
        where,
        order: [["createdAt", "DESC"]],
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });

      const stats = rows.length
        ? await StocktakeItem.findAll({
            attributes: [
              "stocktakeId",
              [fn("COUNT", col("id")), "items"],
              [fn("SUM", fn("ABS", col("variance"))), "variance"],
            ],
            where: { stocktakeId: { [Op.in]: rows.map((row) => row.id) } },
            group: ["stocktakeId"],
            raw: true,
          })
        : [];

      const statsById = new Map(
        (stats as unknown as Array<{ stocktakeId: number; items: number; variance: number }>).map((row) => [
          Number(row.stocktakeId),
          row,
        ]),
      );

      return sendOk(
        reply,
        rows.map((row) => ({
          ...row.get({ plain: true }),
          itemsCount: Number(statsById.get(row.id)?.items ?? 0),
          varianceUnits: Number(statsById.get(row.id)?.variance ?? 0),
        })),
        paginationMeta(count, query.page, query.pageSize),
      );
    },
  );

  app.get(
    "/:id",
    { preHandler: [authenticate, requirePermission("stocktake:view")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const stocktake = await findOrFail(Stocktake.findByPk(id), "جلسة الجرد غير موجودة");

      const items = await StocktakeItem.findAll({
        where: { stocktakeId: stocktake.id },
        include: [
          {
            model: Product,
            as: "product",
            attributes: ["id", "name", "sku", "stock", "cost", "price", "reorderPoint"],
          },
        ],
        order: [["id", "ASC"]],
      });

      const counted = items.filter((item) => item.countedQty !== null);
      return sendOk(reply, {
        ...stocktake.get({ plain: true }),
        items,
        totals: {
          items: items.length,
          counted: counted.length,
          varianceUnits: counted.reduce((sum, item) => sum + item.variance, 0),
          varianceValue:
            Math.round(
              counted.reduce((sum, item) => sum + item.variance * Number(item.product?.cost ?? 0), 0) * 100,
            ) / 100,
        },
      });
    },
  );

  app.post(
    "/",
    { preHandler: [authenticate, requirePermission("stocktake:write")] },
    async (request, reply) => {
      const body = parseInput(createSchema, request.body);

      const existingOpen = await Stocktake.findOne({ where: { status: "open" } });
      if (existingOpen) {
        throw AppError.conflict("توجد جلسة جرد مفتوحة بالفعل، أكملها أولاً", {
          stocktakeId: existingOpen.id,
          reference: existingOpen.reference,
        });
      }

      const products = await Product.findAll({
        where: { isActive: true, ...(body.categoryId ? { categoryId: body.categoryId } : {}) },
        order: [["name", "ASC"]],
      });
      if (products.length === 0) throw AppError.badRequest("لا توجد أصناف لبدء الجرد");

      const stocktake = await sequelize.transaction(async (transaction) => {
        const created = await Stocktake.create(
          {
            reference: await nextReference(),
            status: "open",
            note: body.note ?? null,
            completedAt: null,
            createdBy: request.authUser!.id,
          },
          { transaction },
        );

        await StocktakeItem.bulkCreate(
          products.map((product) => ({
            stocktakeId: created.id,
            productId: product.id,
            expectedQty: product.stock,
            countedQty: null,
            variance: 0,
          })),
          { transaction },
        );

        return created;
      });

      logActivity({
        request,
        action: "stocktake.create",
        entity: "stocktake",
        entityId: stocktake.id,
        summary: `بدء جلسة جرد ${stocktake.reference} (${products.length} صنف)`,
      });
      return sendCreated(reply, stocktake);
    },
  );

  app.patch(
    "/:id/items/:itemId",
    { preHandler: [authenticate, requirePermission("stocktake:write")] },
    async (request, reply) => {
      const { id, itemId } = request.params as { id: string; itemId: string };
      const body = parseInput(countSchema, request.body);

      const stocktake = await findOrFail(Stocktake.findByPk(id), "جلسة الجرد غير موجودة");
      if (stocktake.status !== "open") throw AppError.badRequest("لا يمكن تعديل جلسة جرد مغلقة");

      const item = await findOrFail(
        StocktakeItem.findOne({ where: { id: itemId, stocktakeId: stocktake.id } }),
        "بند الجرد غير موجود",
      );

      const variance = body.countedQty === null ? 0 : body.countedQty - item.expectedQty;
      await item.update({ countedQty: body.countedQty, variance });

      return sendOk(reply, item);
    },
  );

  app.post(
    "/:id/complete",
    { preHandler: [authenticate, requirePermission("stocktake:write")] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = parseInput(completeSchema, request.body);
      const stocktake = await findOrFail(Stocktake.findByPk(id), "جلسة الجرد غير موجودة");

      if (stocktake.status !== "open") throw AppError.badRequest("جلسة الجرد مغلقة بالفعل");

      const items = await StocktakeItem.findAll({ where: { stocktakeId: stocktake.id } });
      const counted = items.filter((item) => item.countedQty !== null);
      if (counted.length === 0) throw AppError.badRequest("لم يتم عد أي صنف بعد");

      let varianceUnits = 0;

      await sequelize.transaction(async (transaction) => {
        for (const item of counted) {
          const product = await Product.findByPk(item.productId, { transaction });
          if (!product) continue;
          const countedQty = item.countedQty ?? 0;
          const delta = countedQty - product.stock;
          if (delta !== 0) {
            await product.update({ stock: countedQty }, { transaction });
            await StockMovement.create(
              {
                productId: product.id,
                delta,
                reason: "stocktake",
                note: `جرد ${stocktake.reference}`,
                userId: request.authUser!.id,
              },
              { transaction },
            );
          }
          varianceUnits += delta;
        }

        await stocktake.update(
          {
            status: "completed",
            completedAt: new Date(),
            note: body.note ?? stocktake.note,
          },
          { transaction },
        );
      });

      logActivity({
        request,
        action: "stocktake.complete",
        entity: "stocktake",
        entityId: stocktake.id,
        summary: `اعتماد جرد ${stocktake.reference} — ${counted.length} صنف، فرق ${varianceUnits} وحدة`,
        details: { reference: stocktake.reference, counted: counted.length, varianceUnits },
      });

      return sendOk(reply, {
        stocktake,
        settled: counted.length,
        varianceUnits,
        message: "تم اعتماد الجرد وتحديث المخزون",
      });
    },
  );
}
