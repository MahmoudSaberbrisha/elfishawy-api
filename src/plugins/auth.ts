import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify";
import { Role } from "../db/models";
import { AppError } from "../lib/errors";
import { rolePermissions, type PermissionKey } from "../lib/permissions";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  roleKey: string;
}

export interface AccessTokenPayload {
  sub: number;
  email: string;
  roleKey: string;
  name: string;
  type: "access";
}

export interface RefreshTokenPayload {
  sub: number;
  type: "refresh";
}

declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

const permissionCache = new Map<string, { permissions: string[]; expiresAt: number }>();
const CACHE_TTL_MS = 30_000;

export async function permissionsForRole(roleKey: string): Promise<string[]> {
  const cached = permissionCache.get(roleKey);
  if (cached && cached.expiresAt > Date.now()) return cached.permissions;

  const role = await Role.findOne({ where: { key: roleKey } });
  const permissions = role ? role.permissions : rolePermissions(roleKey);
  permissionCache.set(roleKey, { permissions, expiresAt: Date.now() + CACHE_TTL_MS });
  return permissions;
}

export function invalidatePermissionCache(roleKey?: string): void {
  if (roleKey) permissionCache.delete(roleKey);
  else permissionCache.clear();
}

async function resolveUser(request: FastifyRequest): Promise<AuthUser> {
  try {
    const payload = await request.jwtVerify<AccessTokenPayload>();
    if (payload.type !== "access") throw new Error("wrong token type");
    const user: AuthUser = {
      id: payload.sub,
      email: payload.email,
      roleKey: payload.roleKey,
      name: payload.name,
    };
    request.authUser = user;
    return user;
  } catch {
    throw AppError.unauthorized("جلسة غير صالحة أو منتهية، سجّل الدخول من جديد");
  }
}

export const authenticate: preHandlerHookHandler = async (request: FastifyRequest) => {
  await resolveUser(request);
};

export function requirePermission(permission: PermissionKey): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const user = request.authUser ?? (await resolveUser(request));
    const permissions = await permissionsForRole(user.roleKey);
    if (!permissions.includes(permission)) {
      throw AppError.forbidden();
    }
  };
}

export function registerAuth(app: FastifyInstance): void {
  app.decorateRequest("authUser", null);
}
