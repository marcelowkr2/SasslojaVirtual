import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Headers,
  Patch,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import { SubscriptionService } from "./subscription.service";

const PlanSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  monthlyPriceCents: z.number().int().min(0),
  annualPriceCents: z.number().int().min(0),
  trialDays: z.number().int().min(0).max(365),
  limits: z.record(z.string(), z.number().int().min(-1)),
  features: z.record(z.string(), z.boolean()),
});

const PlanPatchSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000),
  monthlyPriceCents: z.number().int().min(0),
  annualPriceCents: z.number().int().min(0),
  trialDays: z.number().int().min(0).max(365),
  limits: z.record(z.string(), z.number().int().min(-1)),
  features: z.record(z.string(), z.boolean()),
  active: z.boolean(),
}).partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one plan field must be provided",
);

const SubscribeSchema = z.object({
  planSlug: z.string().min(1).max(80),
  billingCycle: z.enum(["monthly", "annual"]),
});

@Controller()
export class SubscriptionController {
  constructor(private readonly service: SubscriptionService) {}

  @Get("/health")
  health() {
    return { status: "ok", service: "subscription" };
  }

  @Get("/plans")
  listPlans() {
    return this.service.listPlans();
  }

  @Post("/internal/plans")
  createPlan(
    @Body() body: unknown,
    @Headers("x-internal-service-token") token: string,
  ) {
    this.service.verifyInternalToken(token);
    return this.service.createPlan(PlanSchema.parse(body));
  }

  @Patch("/internal/plans/:slug")
  updatePlan(
    @Param("slug") slug: string,
    @Body() body: unknown,
    @Headers("x-internal-service-token") token: string,
  ) {
    this.service.verifyInternalToken(token);
    return this.service.updatePlan(slug, PlanPatchSchema.parse(body));
  }

  @Post("/subscriptions/trial")
  startTrial(
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.startTrial(tenantId, this.roles(rolesHeader));
  }

  @Post("/subscriptions")
  subscribe(
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    const input = SubscribeSchema.parse(body);
    return this.service.subscribe(
      tenantId,
      this.roles(rolesHeader),
      input.planSlug,
      input.billingCycle,
    );
  }

  @Get("/subscriptions/current")
  current(@Headers("x-authenticated-tenant-id") tenantId: string) {
    return this.service.getCurrent(tenantId);
  }

  @Get("/subscriptions/current/invoices")
  invoices(@Headers("x-authenticated-tenant-id") tenantId: string) {
    return this.service.listInvoices(tenantId);
  }

  @Post("/subscriptions/current/cancel")
  cancel(
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.cancel(tenantId, this.roles(rolesHeader));
  }

  @Get("/internal/limits/:feature")
  checkLimit(
    @Param("feature") feature: string,
    @Query("tenantId") tenantId: string,
    @Query("current") current: string,
    @Query("requested") requested: string,
    @Headers("x-internal-service-token") token: string,
  ) {
    this.service.verifyInternalToken(token);
    const currentCount = Number(current ?? 0);
    const requestedCount = Number(requested ?? 1);
    if (!Number.isSafeInteger(currentCount) || currentCount < 0 ||
        !Number.isSafeInteger(requestedCount) || requestedCount < 1) {
      throw new BadRequestException("current and requested must be valid counts");
    }
    return this.service.checkLimit(tenantId, feature, currentCount, requestedCount);
  }

  private roles(header: string) {
    return header ? header.split(",").map((role) => role.trim()).filter(Boolean) : [];
  }
}
