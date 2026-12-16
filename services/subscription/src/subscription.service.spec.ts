import { describe, expect, it } from "vitest";
import { evaluateLimit } from "./subscription.service";

describe("evaluateLimit", () => {
  it("allows requests within the remaining plan quota", () => {
    expect(evaluateLimit(5, 3, 2, true)).toEqual({
      allowed: true,
      limit: 5,
      current: 3,
      requested: 2,
      remaining: 2,
    });
  });

  it("denies usage beyond the configured quota or without entitlement", () => {
    expect(evaluateLimit(5, 4, 2, true).allowed).toBe(false);
    expect(evaluateLimit(5, 0, 1, false).allowed).toBe(false);
    expect(evaluateLimit(undefined, 0, 1, true).allowed).toBe(false);
  });

  it("treats -1 as an unlimited resource quota", () => {
    expect(evaluateLimit(-1, 100000, 500, true)).toMatchObject({
      allowed: true,
      limit: -1,
      remaining: null,
    });
  });
});
