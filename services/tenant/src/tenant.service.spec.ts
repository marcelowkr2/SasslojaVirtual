import { describe, expect, it } from "vitest";
import { TenantRepository, type PlatformTenantSummary } from "./tenant.repository";
import { TenantService } from "./tenant.service";

class StoreLookupRepository extends TenantRepository {
  override async findStore(tenantId: string, storeId: string) {
    return tenantId === "tenant-id" && storeId === "store-id" ? { id: storeId } : null;
  }

  override async addDomain(_tenantId: string, _storeId: string, domain: string, type: string) {
    return { domain, type, status: type === "subdomain" ? "active" : "pending" };
  }

  override async resolveDomain(domain: string) {
    return {
      domain,
      status: domain.startsWith("pending.") ? "pending" : "active",
      store_status: domain.startsWith("draft.") ? "draft" : "active",
    };
  }

  override async updateStoreStatus(tenantId: string, storeId: string, status: "draft" | "active") {
    return tenantId === "tenant-id" && storeId === "store-id"
      ? { id: storeId, tenant_id: tenantId, status }
      : null;
  }

  override async listPlatformTenants(search: string, limit: number, offset: number) {
    const item: PlatformTenantSummary = {
      id: "tenant-id",
      name: "Example",
      slug: "example",
      status: "trial",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      owner_name: "Example Owner",
      owner_email: "owner@example.com",
      stores_count: 1,
      plan_name: "Trial",
      subscription_status: "trialing",
      current_period_end: new Date("2026-01-15T00:00:00.000Z"),
    };
    return { items: [item], total: search ? 1 : 3, limit, offset };
  }
}

describe("TenantService", () => {
  it("rejects an invalid internal service token", () => {
    process.env.INTERNAL_SERVICE_TOKEN = "valid-internal-token";
    const service = new TenantService(new TenantRepository());
    expect(() => service.verifyInternalToken("wrong-token")).toThrow("Invalid internal service token");
  });

  it("rejects permissions outside the allowed tenant roles", () => {
    const service = new TenantService(new TenantRepository());
    expect(() =>
      service.requireRole(["seller"], ["owner", "administrator"]),
    ).toThrow("Insufficient tenant permissions");
  });

  it("only returns a store reference scoped to the requested tenant", async () => {
    const service = new TenantService(new StoreLookupRepository());

    await expect(service.getStoreReference("tenant-id", "store-id"))
      .resolves.toEqual({ tenantId: "tenant-id", storeId: "store-id" });
    await expect(service.getStoreReference("another-tenant", "store-id"))
      .rejects.toThrow("Store not found");
  });

  it("activates configured platform subdomains and rejects reserved hosts", async () => {
    const previousBaseDomain = process.env.PLATFORM_BASE_DOMAIN;
    process.env.PLATFORM_BASE_DOMAIN = "vitrinepro.cloud";
    try {
      const service = new TenantService(new StoreLookupRepository());
      await expect(service.addDomain("tenant-id", ["owner"], "store-id", "loja10.vitrinepro.cloud"))
        .resolves.toMatchObject({ type: "subdomain", status: "active" });
      await expect(service.addDomain("tenant-id", ["owner"], "store-id", "api.vitrinepro.cloud"))
        .rejects.toThrow("Platform subdomain is unavailable");
    } finally {
      if (previousBaseDomain === undefined) delete process.env.PLATFORM_BASE_DOMAIN;
      else process.env.PLATFORM_BASE_DOMAIN = previousBaseDomain;
    }
  });

  it("does not resolve pending domains publicly", async () => {
    const service = new TenantService(new StoreLookupRepository());

    await expect(service.resolveDomain("pending.example.com")).resolves.toBeNull();
    await expect(service.resolveDomain("draft.example.com")).resolves.toBeNull();
    await expect(service.resolveDomain("active.example.com")).resolves.toMatchObject({ status: "active" });
  });

  it("allows tenant managers to activate a store", async () => {
    const service = new TenantService(new StoreLookupRepository());

    await expect(service.updateStoreStatus("tenant-id", ["manager"], "store-id", "active"))
      .resolves.toMatchObject({ status: "active" });
  });

  it("restricts the platform tenant directory to superadmins", async () => {
    const service = new TenantService(new StoreLookupRepository());

    expect(() => service.listPlatformTenants(["owner"], "", 25, 0))
      .toThrow("Insufficient platform permissions");
    await expect(service.listPlatformTenants(["superadmin"], "example", 10, 20))
      .resolves.toEqual({
        items: [{
          id: "tenant-id",
          name: "Example",
          slug: "example",
          status: "trial",
          created_at: new Date("2026-01-01T00:00:00.000Z"),
          owner_name: "Example Owner",
          owner_email: "owner@example.com",
          stores_count: 1,
          plan_name: "Trial",
          subscription_status: "trialing",
          current_period_end: new Date("2026-01-15T00:00:00.000Z"),
        }],
        total: 1,
        limit: 10,
        offset: 20,
      });
  });
});
