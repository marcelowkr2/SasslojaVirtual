import { afterEach, describe, expect, it, vi } from "vitest";
import { IdentityRepository } from "./identity.repository";
import { IdentityService } from "./identity.service";

describe("IdentityService", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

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

  it("rejects a superadmin bootstrap token that does not match the configured secret", async () => {
    vi.stubEnv("SUPERADMIN_BOOTSTRAP_TOKEN", "a".repeat(40));
    const repository = new IdentityRepository();
    const addAdmin = vi.spyOn(repository, "addFirstPlatformAdmin");
    const service = new IdentityService(repository);

    await expect(service.bootstrapFirstSuperadmin("user-id", "b".repeat(40)))
      .rejects.toThrow("Invalid superadmin bootstrap token");
    expect(addAdmin).not.toHaveBeenCalled();
  });

  it("does not allow bootstrap when no secret is configured", async () => {
    vi.stubEnv("SUPERADMIN_BOOTSTRAP_TOKEN", "");
    const repository = new IdentityRepository();
    const addAdmin = vi.spyOn(repository, "addFirstPlatformAdmin");
    const service = new IdentityService(repository);

    await expect(service.bootstrapFirstSuperadmin("user-id", "b".repeat(40)))
      .rejects.toThrow("Superadmin bootstrap is not configured");
    expect(addAdmin).not.toHaveBeenCalled();
  });

  it("grants the initial superadmin role once to an active account", async () => {
    vi.stubEnv("SUPERADMIN_BOOTSTRAP_TOKEN", "bootstrap-secret".padEnd(40, "x"));
    const repository = new IdentityRepository();
    vi.spyOn(repository, "findUserById").mockResolvedValue({
      id: "user-id",
      status: "active",
    });
    vi.spyOn(repository, "addFirstPlatformAdmin").mockResolvedValue(true);
    const service = new IdentityService(repository);

    await expect(
      service.bootstrapFirstSuperadmin("user-id", "bootstrap-secret".padEnd(40, "x")),
    ).resolves.toEqual({ userId: "user-id", platformRoles: ["superadmin"] });
  });

  it("rejects bootstrap when an initial superadmin already exists", async () => {
    vi.stubEnv("SUPERADMIN_BOOTSTRAP_TOKEN", "bootstrap-secret".padEnd(40, "x"));
    const repository = new IdentityRepository();
    vi.spyOn(repository, "findUserById").mockResolvedValue({
      id: "user-id",
      status: "active",
    });
    vi.spyOn(repository, "addFirstPlatformAdmin").mockResolvedValue(false);
    const service = new IdentityService(repository);

    await expect(
      service.bootstrapFirstSuperadmin("user-id", "bootstrap-secret".padEnd(40, "x")),
    ).rejects.toThrow("The initial superadmin has already been configured");
  });
});
