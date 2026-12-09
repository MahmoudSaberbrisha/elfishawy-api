"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = registerRoutes;
const routes_1 = __importDefault(require("../modules/activity/routes"));
const routes_2 = __importDefault(require("../modules/auth/routes"));
const routes_3 = __importDefault(require("../modules/admin/routes"));
const routes_4 = __importDefault(require("../modules/customers/routes"));
const routes_5 = __importDefault(require("../modules/dashboard/routes"));
const routes_6 = __importDefault(require("../modules/finance/routes"));
const routes_7 = __importDefault(require("../modules/gmail/routes"));
const routes_8 = __importDefault(require("../modules/marketing/routes"));
const routes_9 = __importDefault(require("../modules/invoices/routes"));
const routes_10 = __importDefault(require("../modules/offers/routes"));
const routes_11 = __importDefault(require("../modules/orders/routes"));
const routes_12 = __importDefault(require("../modules/products/routes"));
const routes_13 = __importDefault(require("../modules/reviews/routes"));
const routes_14 = __importDefault(require("../modules/slides/routes"));
const routes_15 = __importDefault(require("../modules/stocktake/routes"));
const routes_16 = __importDefault(require("../modules/store/routes"));
const routes_17 = __importDefault(require("../modules/users/routes"));
async function registerRoutes(app) {
    await app.register(routes_2.default, { prefix: "/auth" });
    await app.register(routes_1.default, { prefix: "/activity-logs" });
    await app.register(routes_17.default, { prefix: "/users" });
    await app.register(routes_4.default, { prefix: "/customers" });
    await app.register(routes_12.default, { prefix: "/products" });
    await app.register(routes_11.default, { prefix: "/orders" });
    await app.register(routes_9.default, { prefix: "/invoices" });
    await app.register(routes_6.default, { prefix: "/finance" });
    await app.register(routes_13.default, { prefix: "/reviews" });
    await app.register(routes_14.default, { prefix: "/slides" });
    await app.register(routes_10.default, { prefix: "/offers" });
    await app.register(routes_15.default, { prefix: "/stocktakes" });
    await app.register(routes_5.default, { prefix: "/dashboard" });
    await app.register(routes_3.default, { prefix: "/admin" });
    await app.register(routes_16.default, { prefix: "/store" });
    await app.register(routes_7.default, { prefix: "/gmail" });
    await app.register(routes_8.default, { prefix: "/marketing" });
}
//# sourceMappingURL=index.js.map