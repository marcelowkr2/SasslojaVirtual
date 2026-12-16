import { Body, Controller, Delete, Get, Headers, Param, Post, UnauthorizedException } from "@nestjs/common";
import { z } from "zod";
import { TenantService } from "./tenant.service";

const InternalTenantSchema = z.object({ name: z.string().min(2).max(160) });
const MemberSchema = z.object({
  userId: z.uuid(),
  roles: z.array(z.enum(["owner", "administrator", "manager", "seller", "stockkeeper", "support"])).min(1),
});
const StoreSchema = z.object({ name: z.string().min(2).max(160) });
const DomainSchema = z.object({ domain: z.string().min(3).max(253) });

@Controller()
export class TenantController {
  constructor(private readonly service: TenantService) {}

  @Get("/health")
  health() {
    return { status: "ok", service: "tenant" };
  }

  @Get("/internal/memberships/:userId")
  memberships(
    @Param("userId") userId: string,
    @Headers("x-internal-service-token") token: string,
  ) {
    this.service.verifyInternalToken(token);
    return this.service.membershipsForUser(userId).then((memberships) => ({ memberships }));
  }

  @Post("/internal/tenants")
  createInternalTenant(
    @Body() body: unknown,
    @Headers("x-internal-service-token") token: string,
    @Headers("x-authenticated-user-id") ownerUserId: string,
  ) {
    this.service.verifyInternalToken(token);
    if (!ownerUserId) throw new UnauthorizedException("Owner user is required");
    return this.service.createInternalTenant(ownerUserId, InternalTenantSchema.parse(body).name);
  }

  @Get("/tenants/:tenantId")
  getTenant(
    @Param("tenantId") tenantId: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
  ) {
    if (tenantId !== authenticatedTenantId) throw new UnauthorizedException("Tenant mismatch");
    return this.service.getTenant(tenantId);
  }

  @Post("/tenants/:tenantId/members")
  addMember(
    @Param("tenantId") tenantId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-user-id") actorUserId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    const input = MemberSchema.parse(body);
    return this.service.addMember(
      tenantId,
      this.roles(rolesHeader),
      actorUserId,
      input.userId,
      input.roles,
    ).then(() => ({ tenantId, userId: input.userId, roles: input.roles, status: "active" }));
  }

  @Delete("/tenants/:tenantId/members/:userId")
  removeMember(
    @Param("tenantId") tenantId: string,
    @Param("userId") memberUserId: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-user-id") actorUserId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.removeMember(
      tenantId,
      this.roles(rolesHeader),
      actorUserId,
      memberUserId,
    ).then(() => ({ tenantId, userId: memberUserId, status: "removed" }));
  }

  @Post("/tenants/:tenantId/stores")
  createStore(
    @Param("tenantId") tenantId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.createStore(tenantId, this.roles(rolesHeader), StoreSchema.parse(body).name);
  }

  @Get("/tenants/:tenantId/stores")
  listStores(
    @Param("tenantId") tenantId: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.listStores(tenantId);
  }

  @Get("/tenants/:tenantId/stores/:storeId")
  getStore(
    @Param("tenantId") tenantId: string,
    @Param("storeId") storeId: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.getStore(tenantId, storeId);
  }

  @Post("/tenants/:tenantId/stores/:storeId/domains")
  addDomain(
    @Param("tenantId") tenantId: string,
    @Param("storeId") storeId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.addDomain(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      DomainSchema.parse(body).domain,
    );
  }

  @Get("/public/domains/:domain")
  resolveDomain(@Param("domain") domain: string) {
    return this.service.resolveDomain(domain);
  }

  private ensureTenant(requested: string, authenticated: string) {
    if (!authenticated || requested !== authenticated) {
      throw new UnauthorizedException("Tenant mismatch");
    }
  }

  private roles(header: string) {
    return header ? header.split(",").map((role) => role.trim()).filter(Boolean) : [];
  }
}
