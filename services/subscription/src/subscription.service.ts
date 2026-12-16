import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  BillingCycle,
  PlanRecord,
  SubscriptionRepository,
} from "./subscription.repository";

export type LimitDecision = {
  allowed: boolean;
  limit: number;
  current: number;
  requested: number;
  remaining: number | null;
};

export function evaluateLimit(
  limit: number | undefined,
  current: number,
  requested: number,
  entitled: boolean,
): LimitDecision {
  if (!entitled || limit === undefined) {
    return { allowed: false, limit: limit ?? 0, current, requested, remaining: 0 };
  }
  if (limit === -1) {
    return { allowed: true, limit, current, requested, remaining: null };
  }
  const remaining = Math.max(0, limit - current);
  return {
    allowed: requested <= remaining,
    limit,
    current,
    requested,
    remaining,
  };
}

@Injectable()
export class SubscriptionService {
  constructor(private readonly repository: SubscriptionRepository) {}

  listPlans() {
    return this.repository.listPlans();
  }

  async createPlan(input: Parameters<SubscriptionRepository["createPlan"]>[0]) {
    try {
      return await this.repository.createPlan(input);
    } catch (error: unknown) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        throw new ConflictException("Plan slug already exists");
      }
      throw error;
    }
  }

  async updatePlan(
    slug: string,
    patch: Parameters<SubscriptionRepository["updatePlan"]>[1],
  ) {
    try {
      const plan = await this.repository.updatePlan(slug, patch);
      if (!plan) throw new NotFoundException("Plan not found");
      return plan;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw error;
      if (typeof error === "object" && error && "code" in error && error.code === "23514") {
        throw new BadRequestException("Plan values violate pricing or trial constraints");
      }
      throw error;
    }
  }

  async startTrial(tenantId: string, roles: string[]) {
    this.requireTenantRole(tenantId, roles);
    return this.startSubscription(tenantId, "trial", "monthly");
  }

  async subscribe(tenantId: string, roles: string[], planSlug: string, cycle: BillingCycle) {
    this.requireTenantRole(tenantId, roles);
    return this.startSubscription(tenantId, planSlug, cycle);
  }

  async getCurrent(tenantId: string) {
    if (!tenantId) throw new UnauthorizedException("Authenticated tenant is required");
    const subscription = await this.repository.findCurrentSubscription(tenantId);
    if (!subscription) throw new NotFoundException("No current subscription");
    return subscription;
  }

  listInvoices(tenantId: string) {
    if (!tenantId) throw new UnauthorizedException("Authenticated tenant is required");
    return this.repository.listInvoices(tenantId);
  }

  async cancel(tenantId: string, roles: string[]) {
    this.requireTenantRole(tenantId, roles);
    const current = await this.getCurrent(tenantId);
    const immediately = ["trialing", "pending_payment"].includes(current.status);
    const canceled = await this.repository.cancelCurrentSubscription(tenantId, immediately);
    if (!canceled) throw new NotFoundException("No current subscription");
    return canceled;
  }

  async checkLimit(
    tenantId: string,
    feature: string,
    current: number,
    requested: number,
  ): Promise<LimitDecision> {
    const subscription = await this.repository.findCurrentSubscription(tenantId);
    if (!subscription) {
      return evaluateLimit(undefined, current, requested, false);
    }

    const now = Date.now();
    const periodCurrent = new Date(subscription.current_period_start).getTime() <= now &&
      new Date(subscription.current_period_end).getTime() > now;
    const trialCurrent =
      subscription.status !== "trialing" ||
      (subscription.trial_ends_at && new Date(subscription.trial_ends_at).getTime() > now);
    const entitled =
      ["active", "trialing"].includes(subscription.status) &&
      periodCurrent &&
      Boolean(trialCurrent);
    const limits = subscription.limits as Record<string, number>;
    return evaluateLimit(limits[feature], current, requested, entitled);
  }

  verifyInternalToken(token: string | undefined) {
    if (!token || token !== process.env.INTERNAL_SERVICE_TOKEN) {
      throw new UnauthorizedException("Invalid internal service token");
    }
  }

  private async startSubscription(tenantId: string, planSlug: string, cycle: BillingCycle) {
    const plan = await this.repository.findPlan(planSlug);
    if (!plan) throw new NotFoundException("Plan not found");
    if (plan.trial_days > 0 && (await this.repository.hasUsedTrial(tenantId))) {
      throw new BadRequestException("This tenant has already used its trial");
    }

    const start = new Date();
    const trialing = plan.trial_days > 0;
    const end = trialing
      ? new Date(start.getTime() + plan.trial_days * 24 * 60 * 60 * 1000)
      : addBillingPeriod(start, cycle);
    const amount =
      cycle === "monthly" ? plan.monthly_price_cents : plan.annual_price_cents;
    const status = trialing ? "trialing" : amount === 0 ? "active" : "pending_payment";
    try {
      const created = await this.repository.createSubscription({
        tenantId,
        plan,
        cycle,
        start,
        end,
        status,
        trialEndsAt: trialing ? end : undefined,
      });
      return {
        ...created,
        paymentRequired: status === "pending_payment",
        message:
          status === "pending_payment"
            ? "Subscription is pending payment. No payment has been charged."
            : status === "trialing"
              ? "Trial started."
              : "Subscription activated.",
      };
    } catch (error: unknown) {
      if (typeof error === "object" && error && "code" in error && error.code === "SUBSCRIPTION_EXISTS") {
        throw new ConflictException("Tenant already has a current subscription");
      }
      if (typeof error === "object" && error && "code" in error && error.code === "23505") {
        throw new ConflictException("Tenant already has a current subscription");
      }
      throw error;
    }
  }

  private requireTenantRole(tenantId: string, roles: string[]) {
    if (!tenantId) throw new UnauthorizedException("Authenticated tenant is required");
    if (!roles.some((role) => ["owner", "administrator"].includes(role))) {
      throw new ForbiddenException("Owner or administrator role is required");
    }
  }
}

function addBillingPeriod(start: Date, cycle: BillingCycle) {
  const months = cycle === "annual" ? 12 : 1;
  const targetMonth = start.getUTCMonth() + months;
  const result = new Date(start);
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  result.setUTCHours(
    start.getUTCHours(),
    start.getUTCMinutes(),
    start.getUTCSeconds(),
    start.getUTCMilliseconds(),
  );
  return result;
}

export function planSummary(plan: PlanRecord) {
  return {
    id: plan.id,
    slug: plan.slug,
    name: plan.name,
    description: plan.description,
    monthlyPriceCents: plan.monthly_price_cents,
    annualPriceCents: plan.annual_price_cents,
    trialDays: plan.trial_days,
    limits: plan.limits,
    features: plan.features,
  };
}
