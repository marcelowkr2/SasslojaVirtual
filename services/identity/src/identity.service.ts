import { ConflictException, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { IdentityRepository } from "./identity.repository";

function matchesBootstrapToken(expected: string, provided: string) {
  const expectedHash = createHash("sha256").update(expected).digest();
  const providedHash = createHash("sha256").update(provided).digest();
  return timingSafeEqual(expectedHash, providedHash);
}

@Injectable()
export class IdentityService {
  constructor(private readonly repository: IdentityRepository) {}

  async register(input: { email: string; password: string; name: string; companyName?: string }) {
    const existing = await this.repository.findUserByEmail(input.email);
    if (existing) {
      throw new ConflictException("An account with this email already exists");
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.repository.createUser(input.email, passwordHash, input.name);
    const companyName = input.companyName?.trim();
    if (companyName) {
      try {
        await this.createInitialTenant(user.id, companyName);
      } catch {
        await this.repository.deleteUser(user.id);
        throw new ServiceUnavailableException("Could not create the initial tenant");
      }
    }
    return { id: user.id, email: user.email, name: user.name, status: user.status };
  }

  async login(input: { email: string; password: string; tenantId?: string }) {
    const user = await this.repository.findUserByEmail(input.email);
    if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
      throw new UnauthorizedException("Invalid credentials");
    }
    if (user.status !== "active") {
      throw new UnauthorizedException("Account is inactive");
    }

    const platformRoles = await this.repository.platformRolesForUser(user.id);
    const memberships = await this.getMemberships(user.id);
    if (!memberships.length) {
      return {
        user: { id: user.id, email: user.email, name: user.name },
        memberships,
        platformRoles,
        accessToken: null,
      };
    }
    const membership = input.tenantId
      ? memberships.find((item: { tenantId: string }) => item.tenantId === input.tenantId)
      : memberships[0];
    if (!membership) {
      throw new UnauthorizedException("User is not a member of the selected tenant");
    }

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const sessionId = await this.repository.createSession(user.id, expiresAt);
    const accessToken = jwt.sign(
      {
        sid: sessionId,
        tenantId: membership.tenantId,
        roles: membership.roles,
        platformRoles,
      },
      process.env.JWT_SECRET!,
      {
        subject: user.id,
        issuer: process.env.JWT_ISSUER,
        audience: process.env.JWT_AUDIENCE,
        expiresIn: "1h",
      },
    );

    return {
      user: { id: user.id, email: user.email, name: user.name },
      membership,
      memberships,
      platformRoles,
      accessToken,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async bootstrapFirstSuperadmin(userId: string, token: string) {
    const configuredToken = process.env.SUPERADMIN_BOOTSTRAP_TOKEN;
    if (!configuredToken) {
      throw new ServiceUnavailableException("Superadmin bootstrap is not configured");
    }
    if (!matchesBootstrapToken(configuredToken, token)) {
      throw new UnauthorizedException("Invalid superadmin bootstrap token");
    }
    const user = await this.repository.findUserById(userId);
    if (!user || user.status !== "active") {
      throw new UnauthorizedException("Active account is required");
    }
    if (!(await this.repository.addFirstPlatformAdmin(userId))) {
      throw new ConflictException("The initial superadmin has already been configured");
    }
    return { userId, platformRoles: ["superadmin"] };
  }

  async requestPasswordReset(email: string) {
    const user = await this.repository.findUserByEmail(email);
    if (user) {
      const token = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await this.repository.createPasswordReset(
        user.id,
        tokenHash,
        new Date(Date.now() + 30 * 60 * 1000),
      );
    }

    return { message: "If the account exists, password reset instructions will be sent" };
  }

  async resetPassword(token: string, password: string) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const userId = await this.repository.consumePasswordReset(tokenHash);
    if (!userId) {
      throw new UnauthorizedException("Reset token is invalid or expired");
    }
    await this.repository.updatePassword(userId, await bcrypt.hash(password, 12));
    return { message: "Password updated" };
  }

  async revokeSession(sessionId: string, userId: string) {
    await this.repository.revokeSession(sessionId, userId);
    return { sessionId, revoked: true };
  }

  private async getMemberships(userId: string) {
    const baseUrl = process.env.TENANT_SERVICE_URL;
    if (!baseUrl) return [];
    try {
      const response = await fetch(`${baseUrl}/internal/memberships/${userId}`, {
        headers: {
          "x-internal-service-token": process.env.INTERNAL_SERVICE_TOKEN ?? "",
        },
      });
      if (!response.ok) return [];
      const body = await response.json() as { memberships?: Array<{ tenantId: string; roles: string[] }> };
      return body.memberships ?? [];
    } catch {
      return [];
    }
  }

  private async createInitialTenant(userId: string, companyName: string) {
    const baseUrl = process.env.TENANT_SERVICE_URL;
    if (!baseUrl) return;
    const response = await fetch(`${baseUrl}/internal/tenants`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-service-token": process.env.INTERNAL_SERVICE_TOKEN ?? "",
        "x-authenticated-user-id": userId,
      },
      body: JSON.stringify({ name: companyName }),
    });
    if (!response.ok) throw new Error("Tenant creation failed");
  }
}
