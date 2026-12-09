"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ORDER_GROUPS = exports.ORDER_STATUS_META = exports.ORDER_STATUSES = void 0;
exports.getOrderGroup = getOrderGroup;
exports.isOrderInGroup = isOrderInGroup;
exports.orderStatusesForFilter = orderStatusesForFilter;
exports.isOrderStatus = isOrderStatus;
exports.ORDER_STATUSES = [
    "pending",
    "processing",
    "packed",
    "shipped",
    "out_for_delivery",
    "delivered",
    "cancelled",
    "refunded",
];
exports.ORDER_STATUS_META = {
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
exports.ORDER_GROUPS = [
    "all",
    "pending",
    "processing",
    "shipping",
    "completed",
    "cancelled",
];
function getOrderGroup(status) {
    return exports.ORDER_STATUS_META[status].group;
}
function isOrderInGroup(status, group) {
    return group === "all" || getOrderGroup(status) === group;
}
function orderStatusesForFilter(group) {
    return exports.ORDER_STATUSES.filter((status) => isOrderInGroup(status, group));
}
function isOrderStatus(value) {
    return exports.ORDER_STATUSES.includes(value);
}
//# sourceMappingURL=order-status.js.map