export const ORDER_STATUSES = [
  "pending",
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "refunded",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; description: string; group: OrderGroupKey }
> = {
  pending: {
    label: "بانتظار الدفع",
    description: "الطلب مسجل ولم يتم تأكيد الدفع بعد.",
    group: "pending",
  },
  processing: {
    label: "قيد التجهيز",
    description: "تم تأكيد الدفع وجارٍ تجهيز الأصناف.",
    group: "processing",
  },
  packed: {
    label: "تم التغليف",
    description: "الطلب مغلف وجاهز للتسليم للشحن.",
    group: "processing",
  },
  shipped: {
    label: "تم الشحن",
    description: "تم تسليم الطلب لشركة الشحن.",
    group: "shipping",
  },
  out_for_delivery: {
    label: "خارج للتوصيل",
    description: "الطلب مع مندوب التوصيل الآن.",
    group: "shipping",
  },
  delivered: {
    label: "تم التسليم",
    description: "تم تسليم الطلب للعميل بنجاح.",
    group: "completed",
  },
  cancelled: {
    label: "ملغي",
    description: "تم إلغاء الطلب قبل التسليم.",
    group: "cancelled",
  },
  refunded: {
    label: "مسترد",
    description: "تم استرداد قيمة الطلب للعميل.",
    group: "cancelled",
  },
};

export const ORDER_GROUPS = [
  "all",
  "pending",
  "processing",
  "shipping",
  "completed",
  "cancelled",
] as const;

export type OrderGroupKey = Exclude<(typeof ORDER_GROUPS)[number], "all">;
export type OrderFilterKey = (typeof ORDER_GROUPS)[number];

export function getOrderGroup(status: OrderStatus): OrderGroupKey {
  return ORDER_STATUS_META[status].group;
}

export function isOrderInGroup(status: OrderStatus, group: OrderFilterKey): boolean {
  return group === "all" || getOrderGroup(status) === group;
}

export function orderStatusesForFilter(group: OrderFilterKey): OrderStatus[] {
  return ORDER_STATUSES.filter((status) => isOrderInGroup(status, group));
}

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}
