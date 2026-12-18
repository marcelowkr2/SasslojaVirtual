import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseUUIDPipe, PayloadTooLargeException, Patch, Post, Query, Req, UnauthorizedException } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { TenantService } from "./tenant.service";
import { TenantObjectStorage } from "./tenant-object-storage";

const InternalTenantSchema = z.object({ name: z.string().min(2).max(160) });
const MemberSchema = z.object({
  userId: z.uuid(),
  roles: z.array(z.enum(["owner", "administrator", "manager", "seller", "stockkeeper", "support"])).min(1),
});
const StoreSchema = z.object({ name: z.string().min(2).max(160) });
const DomainSchema = z.object({ domain: z.string().min(3).max(253) });
const PlatformTenantQuerySchema = z.object({
  search: z.string().trim().max(100).default(""),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();
const BrandingSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  headline: z.string().trim().max(160).nullable().optional(),
  subtitle: z.string().trim().max(300).nullable().optional(),
}).strict();
const StoreStatusSchema = z.object({
  status: z.enum(["draft", "active"]),
}).strict();

@Controller()
export class TenantController {
  constructor(
    private readonly service: TenantService,
    private readonly objectStorage: TenantObjectStorage,
  ) {}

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

  @Get("/internal/tenants/:tenantId/stores/:storeId")
  getStoreReference(
    @Param("tenantId", new ParseUUIDPipe()) tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Headers("x-internal-service-token") token: string,
  ) {
    this.service.verifyInternalToken(token);
    return this.service.getStoreReference(tenantId, storeId);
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

  @Patch("/tenants/:tenantId/stores/:storeId/branding")
  updateStoreBranding(
    @Param("tenantId") tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.updateStoreBranding(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      BrandingSchema.parse(body),
    );
  }

  @Patch("/tenants/:tenantId/stores/:storeId/status")
  updateStoreStatus(
    @Param("tenantId") tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.updateStoreStatus(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      StoreStatusSchema.parse(body).status,
    );
  }

  @Post("/tenants/:tenantId/stores/:storeId/branding/:kind")
  async uploadStoreBranding(
    @Param("tenantId") tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("kind") kind: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
    @Headers("content-type") contentType: string,
    @Req() request: Request,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    if (!["logo", "banner"].includes(kind)) throw new BadRequestException("Invalid branding image type");
    this.service.requireRole(this.roles(rolesHeader), ["owner", "administrator", "manager"]);
    const body = await readBrandingImage(request);
    const detected = validateBrandingImage(body, contentType);
    const key = `${tenantId}/${storeId}/branding/${kind}-${Date.now()}`;
    const url = await this.objectStorage.upload(key, body, detected);
    const store = await this.service.updateStoreBranding(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      kind === "logo" ? { logoUrl: url } : { bannerUrl: url },
    );
    return store;
  }

  @Get("/public/tenants/:tenantId/stores/:storeId")
  publicGetStore(
    @Param("tenantId") tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
  ) {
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

  @Get("/tenants/:tenantId/stores/:storeId/domains")
  listDomains(
    @Param("tenantId") tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Headers("x-authenticated-tenant-id") authenticatedTenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    this.ensureTenant(tenantId, authenticatedTenantId);
    return this.service.listDomains(tenantId, this.roles(rolesHeader), storeId);
  }

  @Get("/public/domains/:domain")
  resolveDomain(@Param("domain") domain: string) {
    return this.service.resolveDomain(domain);
  }

  @Get("/platform/tenants")
  listPlatformTenants(
    @Query() query: Record<string, string>,
    @Headers("x-authenticated-platform-roles") platformRolesHeader: string,
  ) {
    const input = PlatformTenantQuerySchema.parse(query);
    return this.service.listPlatformTenants(
      this.roles(platformRolesHeader),
      input.search,
      input.limit,
      input.offset,
    );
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

async function readBrandingImage(request: Request) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 5 * 1024 * 1024) {
      throw new PayloadTooLargeException("Branding images must be 5 MB or smaller");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

function validateBrandingImage(body: Buffer, contentType: string) {
  if (!body.length) throw new BadRequestException("Branding image is empty");
  const normalizedType = contentType.toLowerCase().split(";")[0].trim();
  const isPng = body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  const isWebp = body.toString("ascii", 0, 4) === "RIFF" &&
    body.toString("ascii", 8, 12) === "WEBP";
  const detected = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;
  if (!detected || detected !== normalizedType) {
    throw new BadRequestException("Only PNG, JPEG, and WebP branding images are supported");
  }
  return detected;
}
