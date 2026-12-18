import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./api";

describe("apiRequest", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends authenticated JSON requests through the configured gateway", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(apiRequest("tenant/health", { method: "GET" }, "jwt-token"))
      .resolves.toEqual({ status: "ok" });

    const [, options] = vi.mocked(fetch).mock.calls[0];
    expect(new Headers(options?.headers).get("authorization")).toBe("Bearer jwt-token");
  });

  it("preserves API errors and their HTTP status", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ message: ["Tenant not found"] }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(apiRequest("tenant/tenants/missing"))
      .rejects.toMatchObject({ message: "Tenant not found", status: 404 });
  });
});
