import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RequestContextService } from "./request-context.service";

describe("RequestContextService", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not accept tenant context supplied by the client", () => {
    const service = new RequestContextService();
    expect(() =>
      service.resolve(undefined, "11111111-1111-1111-1111-111111111111", "request-1"),
    ).toThrow("Tenant context must come from authentication");
  });

  it("rejects missing authentication configuration", () => {
    vi.stubEnv("JWT_SECRET", "");
    const service = new RequestContextService();
    expect(() => service.resolve("Bearer anything", undefined, "request-1")).toThrow(
      "Authentication is not configured",
    );
  });

  it("extracts global roles only from the signed JWT", () => {
    vi.stubEnv("JWT_SECRET", "test-jwt-secret");
    vi.stubEnv("JWT_ISSUER", "loja-virtual");
    vi.stubEnv("JWT_AUDIENCE", "loja-virtual-api");
    const token = jwt.sign(
      {
        tenantId: "11111111-1111-4111-8111-111111111111",
        roles: ["owner"],
        platformRoles: ["superadmin"],
      },
      process.env.JWT_SECRET,
      {
        subject: "22222222-2222-4222-8222-222222222222",
        issuer: process.env.JWT_ISSUER,
        audience: process.env.JWT_AUDIENCE,
        expiresIn: "1h",
      },
    );

    const context = new RequestContextService().resolve(
      `Bearer ${token}`,
      undefined,
      "request-2",
    );

    expect(context?.platformRoles).toEqual(["superadmin"]);
  });
});
