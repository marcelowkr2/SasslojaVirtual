import { describe, expect, it } from "vitest";
import { RequestContextService } from "./request-context.service";

describe("RequestContextService", () => {
  it("does not accept tenant context supplied by the client", () => {
    const service = new RequestContextService();
    expect(() =>
      service.resolve(undefined, "11111111-1111-1111-1111-111111111111", "request-1"),
    ).toThrow("Tenant context must come from authentication");
  });

  it("rejects missing authentication configuration", () => {
    delete process.env.JWT_SECRET;
    const service = new RequestContextService();
    expect(() => service.resolve("Bearer anything", undefined, "request-1")).toThrow(
      "Authentication is not configured",
    );
  });
});
