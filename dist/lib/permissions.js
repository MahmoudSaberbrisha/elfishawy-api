"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_DEFINITIONS = exports.ROLE_KEYS = exports.ALL_PERMISSIONS = exports.PERMISSIONS = void 0;
exports.isValidPermission = isValidPermission;
exports.rolePermissions = rolePermissions;
exports.PERMISSIONS = [
    { key: "dashboard:view", label: "لوحة التحكم", group: "عام" },
    { key: "orders:view", label: "عرض الطلبات", group: "المبيعات" },
    { key: "orders:write", label: "تعديل الطلبات", group: "المبيعات" },
    { key: "invoices:view", label: "عرض الفواتير", group: "المبيعات" },
    { key: "invoices:write", label: "إصدار الفواتير", group: "المبيعات" },
    { key: "inventory:view", label: "عرض المخزون", group: "المخزون" },
    { key: "inventory:write", label: "تعديل المخزون", group: "المخزون" },
    { key: "stocktake:view", label: "عرض الجرد", group: "المخزون" },
    { key: "stocktake:write", label: "اعتماد الجرد", group: "المخزون" },
    { key: "offers:view", label: "عرض العروض", group: "التسويق" },
    { key: "offers:write", label: "إدارة العروض", group: "التسويق" },
    { key: "reviews:view", label: "عرض الآراء", group: "التسويق" },
    { key: "reviews:write", label: "مراجعة الآراء", group: "التسويق" },
    { key: "customers:view", label: "عرض العملاء", group: "العملاء" },
    { key: "customers:write", label: "إدارة العملاء", group: "العملاء" },
    { key: "finance:view", label: "عرض المالية", group: "المالية" },
    { key: "finance:write", label: "إدارة المالية", group: "المالية" },
    { key: "users:view", label: "عرض الفريق", group: "الإدارة" },
    { key: "users:write", label: "إدارة الفريق", group: "الإدارة" },
];
exports.ALL_PERMISSIONS = exports.PERMISSIONS.map((permission) => permission.key);
exports.ROLE_KEYS = ["owner", "manager", "accountant", "inventory", "support"];
exports.ROLE_DEFINITIONS = [
    {
        key: "owner",
        name: "المالك",
        description: "صلاحيات كاملة على كل أجزاء لوحة التحكم.",
        permissions: exports.ALL_PERMISSIONS,
    },
    {
        key: "manager",
        name: "مدير المتجر",
        description: "يدير المبيعات والمخزون والتسويق والفريق.",
        permissions: exports.ALL_PERMISSIONS.filter((permission) => permission !== "users:write"),
    },
    {
        key: "accountant",
        name: "محاسب",
        description: "مسؤول عن الفواتير والتحصيل والتقارير المالية.",
        permissions: [
            "dashboard:view",
            "orders:view",
            "invoices:view",
            "invoices:write",
            "finance:view",
            "finance:write",
            "customers:view",
        ],
    },
    {
        key: "inventory",
        name: "مسؤول المخزون",
        description: "يتابع الأصناف والجرد وحركات المخزون.",
        permissions: [
            "dashboard:view",
            "orders:view",
            "inventory:view",
            "inventory:write",
            "stocktake:view",
            "stocktake:write",
        ],
    },
    {
        key: "support",
        name: "خدمة العملاء",
        description: "يتابع الطلبات والعملاء والآراء.",
        permissions: [
            "dashboard:view",
            "orders:view",
            "customers:view",
            "customers:write",
            "reviews:view",
            "reviews:write",
            "invoices:view",
        ],
    },
];
function isValidPermission(value) {
    return exports.ALL_PERMISSIONS.includes(value);
}
function rolePermissions(roleKey) {
    return exports.ROLE_DEFINITIONS.find((role) => role.key === roleKey)?.permissions ?? [];
}
//# sourceMappingURL=permissions.js.map