import { Injectable, UnauthorizedException } from "@nestjs/common";
import jwt, { JwtPayload } from "jsonwebtoken";

export type AuthenticatedRequestContext = {
  userId: string;
  tenantId: string;
  roles: string[];
  platformRoles: string[];
  requestId: string;
};

@Injectable()
export class RequestContextService {
  resolve(
    authorization: string | undefined,
    forwardedTenantId: string | undefined,
    requestId: string,
  ): AuthenticatedRequestContext | undefined {
    if (!authorization?.startsWith("Bearer ")) {
      if (forwardedTenantId) {
        throw new UnauthorizedException("Tenant context must come from authentication");
      }
      return undefined;
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new UnauthorizedException("Authentication is not configured");
    }

    try {
      const payload = jwt.verify(authorization.slice(7), secret, {
        issuer: process.env.JWT_ISSUER,
        audience: process.env.JWT_AUDIENCE,
      }) as JwtPayload;

      if (!payload.sub || typeof payload.sub !== "string") {
        throw new Error("Missing subject");
      }
      if (!payload.tenantId || typeof payload.tenantId !== "string") {
        throw new Error("Missing tenant");
      }

      return {
        userId: payload.sub,
        tenantId: payload.tenantId,
        roles: Array.isArray(payload.roles)
          ? payload.roles.filter((role): role is string => typeof role === "string")
          : [],
        platformRoles: Array.isArray(payload.platformRoles)
          ? payload.platformRoles.filter((role): role is string => typeof role === "string")
          : [],
        requestId,
      };
    } catch {
      throw new UnauthorizedException("Invalid or expired token");
    }
  }
}
