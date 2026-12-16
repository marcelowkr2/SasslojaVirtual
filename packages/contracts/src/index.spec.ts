import { describe, expect, it } from "vitest";
import { ErrorResponseSchema, TenantContextSchema } from "./index";

describe("shared contracts", () => {
  it("accepts a valid tenant context", () => {
    expect(
      TenantContextSchema.parse({
        tenantId: "11111111-1111-4111-8111-111111111111",
        userId: "22222222-2222-4222-8222-222222222222",
        roles: ["owner"],
      }),
    ).toMatchObject({
      tenantId: "11111111-1111-4111-8111-111111111111",
      roles: ["owner"],
    });
  });

  it("formats standardized errors", () => {
    expect(
      ErrorResponseSchema.parse({
        code: "NOT_FOUND",
        message: "Resource not found",
      }),
    ).toEqual({
      code: "NOT_FOUND",
      message: "Resource not found",
    });
  });
});
