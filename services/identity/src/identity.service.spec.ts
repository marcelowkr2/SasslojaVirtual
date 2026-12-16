import { describe, expect, it } from "vitest";
import { IdentityRepository } from "./identity.repository";
import { IdentityService } from "./identity.service";

describe("IdentityService", () => {
  it("returns a generic password recovery response", async () => {
    process.env.TENANT_SERVICE_URL = "";
    const repository = new IdentityRepository();
    repository.findUserByEmail = async () => null;
    const service = new IdentityService(repository);
    await expect(
      service.requestPasswordReset("unknown@example.com"),
    ).resolves.toEqual({
      message: "If the account exists, password reset instructions will be sent",
    });
  });
});
