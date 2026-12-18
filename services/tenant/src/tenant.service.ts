import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { TenantRepository } from "./tenant.repository";

@Injectable()
export class TenantService {
  constructor(private readonly repository: TenantRepository) {}

  async createInternalTenant(ownerUserId: string, name: string) {
    const slug = this.slugify(name);
    try {
      return await this.repository.createTenant(name, slug, ownerUserId);
    } catch (error: unknown) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        throw new ConflictException("A tenant with this name already exists");
      }
      throw error;
    }
  }

  async getTenant(tenantId: string) {
    const tenant = await this.repository.findTenant(tenantId);
    if (!tenant) throw new NotFoundException("Tenant not found");
    return tenant;
  }

  membershipsForUser(userId: string) {
    return this.repository.membershipsForUser(userId).then((rows) =>
      rows.map((row) => ({
        tenantId: row.tenant_id,
        tenantName: row.tenant_name,
        roles: row.roles,
      })),
    );
  }

  addMember(tenantId: string, actorRoles: string[], invitedBy: string, userId: string, memberRoles: string[]) {
    this.requireRole(actorRoles, ["owner", "administrator"]);
    return this.repository.addMember(tenantId, userId, memberRoles, invitedBy);
  }

  removeMember(tenantId: string, actorRoles: string[], actorUserId: string, memberUserId: string) {
    this.requireRole(actorRoles, ["owner", "administrator"]);
    if (actorUserId === memberUserId) throw new ForbiddenException("You cannot remove yourself");
    return this.repository.removeMember(tenantId, memberUserId);
  }

  async createStore(tenantId: string, actorRoles: string[], name: string) {
    this.requireRole(actorRoles, ["owner", "administrator", "manager"]);
    const currentCount = await this.repository.countStores(tenantId);
    const serviceUrl = process.env.SUBSCRIPTION_SERVICE_URL;
    if (!serviceUrl) {
      throw new ServiceUnavailableException("Subscription limit service is not configured");
    }

    let response: Response;
    try {
      response = await fetch(
        `${serviceUrl}/internal/limits/stores?tenantId=${encodeURIComponent(tenantId)}&current=${currentCount}&requested=1`,
        { headers: { "x-internal-service-token": process.env.INTERNAL_SERVICE_TOKEN ?? "" } },
      );
    } catch {
      throw new ServiceUnavailableException("Subscription limit service is unavailable");
    }
    if (!response.ok) {
      throw new ServiceUnavailableException("Could not verify tenant plan limits");
    }
    const decision = await response.json() as { allowed: boolean };
    if (!decision.allowed) {
      throw new ForbiddenException("Store limit reached or subscription is not entitled");
    }
    return this.repository.createStore(tenantId, name, this.slugify(name));
  }

  listStores(tenantId: string) {
    return this.repository.listStores(tenantId);
  }

  async getStore(tenantId: string, storeId: string) {
    const store = await this.repository.findStore(tenantId, storeId);
    if (!store) throw new NotFoundException("Store not found");
    return store;
  }

  async updateStoreBranding(
    tenantId: string,
    actorRoles: string[],
    storeId: string,
    input: { name?: string; logoUrl?: string; bannerUrl?: string; headline?: string | null; subtitle?: string | null },
  ) {
    this.requireRole(actorRoles, ["owner", "administrator", "manager"]);
    const store = await this.repository.findStore(tenantId, storeId);
    if (!store) throw new NotFoundException("Store not found");
    const currentSettings = typeof store.settings === "object" && store.settings
      ? store.settings as Record<string, unknown>
      : {};
    const settings = { ...currentSettings };
    if (input.logoUrl !== undefined) settings.logoUrl = input.logoUrl;
    if (input.bannerUrl !== undefined) settings.bannerUrl = input.bannerUrl;
    if (input.headline !== undefined) settings.headline = input.headline;
    if (input.subtitle !== undefined) settings.subtitle = input.subtitle;
    return this.repository.updateStoreSettings(tenantId, storeId, settings, input.name);
  }

  async updateStoreStatus(
    tenantId: string,
    actorRoles: string[],
    storeId: string,
    status: "draft" | "active",
  ) {
    this.requireRole(actorRoles, ["owner", "administrator", "manager"]);
    const store = await this.repository.findStore(tenantId, storeId);
    if (!store) throw new NotFoundException("Store not found");
    return this.repository.updateStoreStatus(tenantId, storeId, status);
  }

  async getStoreReference(tenantId: string, storeId: string) {
    const store = await this.repository.findStore(tenantId, storeId);
    if (!store) throw new NotFoundException("Store not found");
    return { tenantId, storeId: store.id };
  }

  async addDomain(tenantId: string, actorRoles: string[], storeId: string, domain: string) {
    this.requireRole(actorRoles, ["owner", "administrator", "manager"]);
    await this.getStore(tenantId, storeId);
    const normalized = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!/^(?=.{1,253}$)(?!-)[a-z0-9-]+(?:\.[a-z0-9-]+)*(?:\.[a-z]{2,})$/.test(normalized)) {
      throw new ConflictException("Domain is invalid");
    }
    const platformBaseDomain = process.env.PLATFORM_BASE_DOMAIN?.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    const platformSubdomain = platformBaseDomain && normalized.endsWith(`.${platformBaseDomain}`)
      ? normalized.slice(0, -(platformBaseDomain.length + 1))
      : null;
    if (platformSubdomain !== null) {
      const reservedSubdomains = new Set(["admin", "api", "media", "painel", "www"]);
      if (platformSubdomain.includes(".") || reservedSubdomains.has(platformSubdomain)) {
        throw new ConflictException("Platform subdomain is unavailable");
      }
    }
    return this.repository.addDomain(
      tenantId,
      storeId,
      normalized,
      normalized.endsWith(".plataforma.local") ||
        normalized.endsWith(".localhost") ||
        platformSubdomain !== null
        ? "subdomain"
        : "custom",
    );
  }

  async resolveDomain(domain: string) {
    const resolution = await this.repository.resolveDomain(domain);
    return resolution?.status === "active" && resolution.store_status === "active"
      ? resolution
      : null;
  }

  listDomains(tenantId: string, actorRoles: string[], storeId: string) {
    this.requireRole(actorRoles, ["owner", "administrator", "manager"]);
    return this.repository.listDomains(tenantId, storeId);
  }

  listPlatformTenants(platformRoles: string[], search: string, limit: number, offset: number) {
    this.requirePlatformRole(platformRoles, "superadmin");
    return this.repository.listPlatformTenants(search, limit, offset);
  }

  verifyInternalToken(token: string | undefined) {
    if (!token || token !== process.env.INTERNAL_SERVICE_TOKEN) {
      throw new UnauthorizedException("Invalid internal service token");
    }
  }

  requireRole(actualRoles: string[], allowed: string[]) {
    if (!actualRoles.some((role) => allowed.includes(role))) {
      throw new ForbiddenException("Insufficient tenant permissions");
    }
  }

  requirePlatformRole(actualRoles: string[], required: string) {
    if (!actualRoles.includes(required)) {
      throw new ForbiddenException("Insufficient platform permissions");
    }
  }

  private slugify(value: string) {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80);
  }
}
