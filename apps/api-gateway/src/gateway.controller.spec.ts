import { describe, expect, it } from "vitest";
import { GatewayController, shouldForwardHeader } from "./gateway.controller";
import { RequestContextService } from "./request-context.service";

describe("GatewayController", () => {
  it("returns service routes from the root endpoint", () => {
    const controller = new GatewayController(new RequestContextService());

    expect(controller.index()).toEqual({
      service: "loja-virtual-api",
      status: "ok",
      endpoints: {
        health: "/health",
        identity: "/api/v1/identity",
        tenant: "/api/v1/tenant",
        subscription: "/api/v1/subscription",
        catalog: "/api/v1/catalog",
        orders: "/api/v1/orders",
      },
    });

  });

  it("does not forward client-supplied identity or internal service headers", () => {
    expect(shouldForwardHeader("x-authenticated-tenant-id")).toBe(false);
    expect(shouldForwardHeader("x-authenticated-roles")).toBe(false);
    expect(shouldForwardHeader("x-internal-service-token")).toBe(false);
    expect(shouldForwardHeader("connection")).toBe(false);
    expect(shouldForwardHeader("transfer-encoding")).toBe(false);
    expect(shouldForwardHeader("x-request-id")).toBe(false);
    expect(shouldForwardHeader("content-type")).toBe(true);
    expect(shouldForwardHeader("idempotency-key")).toBe(true);
  });
});
