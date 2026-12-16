import { describe, expect, it } from "vitest";
import { TenantRepository } from "./tenant.repository";
import { TenantService } from "./tenant.service";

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
});
