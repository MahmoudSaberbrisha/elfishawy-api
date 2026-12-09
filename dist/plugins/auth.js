"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticate = void 0;
exports.permissionsForRole = permissionsForRole;
exports.invalidatePermissionCache = invalidatePermissionCache;
exports.requirePermission = requirePermission;
exports.registerAuth = registerAuth;
const models_1 = require("../db/models");
const errors_1 = require("../lib/errors");
const permissions_1 = require("../lib/permissions");
const permissionCache = new Map();
const CACHE_TTL_MS = 30_000;
async function permissionsForRole(roleKey) {
    const cached = permissionCache.get(roleKey);
    if (cached && cached.expiresAt > Date.now())
        return cached.permissions;
    const role = await models_1.Role.findOne({ where: { key: roleKey } });
    const permissions = role ? role.permissions : (0, permissions_1.rolePermissions)(roleKey);
    permissionCache.set(roleKey, { permissions, expiresAt: Date.now() + CACHE_TTL_MS });
    return permissions;
}
function invalidatePermissionCache(roleKey) {
    if (roleKey)
        permissionCache.delete(roleKey);
    else
        permissionCache.clear();
}
async function resolveUser(request) {
    try {
        const payload = await request.jwtVerify();
        if (payload.type !== "access")
            throw new Error("wrong token type");
        const user = {
            id: payload.sub,
            email: payload.email,
            roleKey: payload.roleKey,
            name: payload.name,
        };
        request.authUser = user;
        return user;
    }
    catch {
        throw errors_1.AppError.unauthorized("جلسة غير صالحة أو منتهية، سجّل الدخول من جديد");
    }
}
const authenticate = async (request) => {
    await resolveUser(request);
};
exports.authenticate = authenticate;
function requirePermission(permission) {
    return async (request, _reply) => {
        const user = request.authUser ?? (await resolveUser(request));
        const permissions = await permissionsForRole(user.roleKey);
        if (!permissions.includes(permission)) {
            throw errors_1.AppError.forbidden();
        }
    };
}
function registerAuth(app) {
    app.decorateRequest("authUser", null);
}
//# sourceMappingURL=auth.js.map