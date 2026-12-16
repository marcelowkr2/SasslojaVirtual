import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";

export type BillingCycle = "monthly" | "annual";

export type PlanRecord = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  monthly_price_cents: number;
  annual_price_cents: number;
  trial_days: number;
  limits: Record<string, number>;
  features: Record<string, boolean>;
  active: boolean;
};

@Injectable()
export class SubscriptionRepository implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS subscription.plans (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        slug text UNIQUE NOT NULL,
        name text NOT NULL,
        description text,
        monthly_price_cents integer NOT NULL CHECK (monthly_price_cents >= 0),
        annual_price_cents integer NOT NULL CHECK (annual_price_cents >= 0),
        trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
        limits jsonb NOT NULL DEFAULT '{}'::jsonb,
        features jsonb NOT NULL DEFAULT '{}'::jsonb,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS subscription.subscriptions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        plan_id uuid NOT NULL REFERENCES subscription.plans(id),
        billing_cycle text NOT NULL CHECK (billing_cycle IN ('monthly','annual')),
        status text NOT NULL CHECK (status IN ('trialing','pending_payment','active','past_due','canceled','suspended')),
        current_period_start timestamptz NOT NULL,
        current_period_end timestamptz NOT NULL,
        trial_started_at timestamptz,
        trial_ends_at timestamptz,
        cancel_at_period_end boolean NOT NULL DEFAULT false,
        canceled_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS subscription_one_current_per_tenant
        ON subscription.subscriptions(tenant_id)
        WHERE status IN ('trialing','pending_payment','active','past_due','suspended');
      CREATE INDEX IF NOT EXISTS subscription_by_tenant_created
        ON subscription.subscriptions(tenant_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS subscription.invoices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        subscription_id uuid NOT NULL REFERENCES subscription.subscriptions(id),
        amount_cents integer NOT NULL CHECK (amount_cents >= 0),
        currency text NOT NULL DEFAULT 'BRL',
        status text NOT NULL CHECK (status IN ('draft','pending','paid','void','past_due')),
        period_start timestamptz NOT NULL,
        period_end timestamptz NOT NULL,
        due_at timestamptz,
        paid_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS invoices_by_tenant_created
        ON subscription.invoices(tenant_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS subscription.billing_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        subscription_id uuid REFERENCES subscription.subscriptions(id),
        event_type text NOT NULL,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        idempotency_key text UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO subscription.plans
        (slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features)
      VALUES
        ('trial','Teste grátis','Plano para avaliação da plataforma',0,0,14,
         '{"stores":1,"products":100,"users":3,"monthly_orders":100,"media_bytes":536870912}'::jsonb,
         '{"custom_domain":false,"advanced_analytics":false}'::jsonb),
        ('starter','Inicial','Para começar a vender online',4900,49000,0,
         '{"stores":1,"products":1000,"users":5,"monthly_orders":1000,"media_bytes":5368709120}'::jsonb,
         '{"custom_domain":true,"advanced_analytics":false}'::jsonb),
        ('professional','Profissional','Para operações em crescimento',14900,149000,0,
         '{"stores":5,"products":10000,"users":20,"monthly_orders":10000,"media_bytes":53687091200}'::jsonb,
         '{"custom_domain":true,"advanced_analytics":true}'::jsonb),
        ('enterprise','Empresarial','Limites flexíveis para operações maiores',49900,499000,0,
         '{"stores":-1,"products":-1,"users":-1,"monthly_orders":-1,"media_bytes":-1}'::jsonb,
         '{"custom_domain":true,"advanced_analytics":true}'::jsonb)
      ON CONFLICT (slug) DO NOTHING;
    `);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async listPlans(includeInactive = false) {
    const result = await this.pool.query(
      `SELECT id,slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features,active
       FROM subscription.plans
       WHERE ($1::boolean OR active=true)
       ORDER BY monthly_price_cents, name`,
      [includeInactive],
    );
    return result.rows as PlanRecord[];
  }

  async createPlan(input: {
    slug: string;
    name: string;
    description?: string;
    monthlyPriceCents: number;
    annualPriceCents: number;
    trialDays: number;
    limits: Record<string, number>;
    features: Record<string, boolean>;
  }) {
    const result = await this.pool.query(
      `INSERT INTO subscription.plans
        (slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)
       RETURNING id,slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features,active`,
      [
        input.slug,
        input.name,
        input.description ?? null,
        input.monthlyPriceCents,
        input.annualPriceCents,
        input.trialDays,
        JSON.stringify(input.limits),
        JSON.stringify(input.features),
      ],
    );
    return result.rows[0] as PlanRecord;
  }

  async updatePlan(
    slug: string,
    patch: Partial<{
      name: string;
      description: string | null;
      monthlyPriceCents: number;
      annualPriceCents: number;
      trialDays: number;
      limits: Record<string, number>;
      features: Record<string, boolean>;
      active: boolean;
    }>,
  ) {
    const fields: Record<string, { column: string; json?: boolean }> = {
      name: { column: "name" },
      description: { column: "description" },
      monthlyPriceCents: { column: "monthly_price_cents" },
      annualPriceCents: { column: "annual_price_cents" },
      trialDays: { column: "trial_days" },
      limits: { column: "limits", json: true },
      features: { column: "features", json: true },
      active: { column: "active" },
    };
    const sets: string[] = [];
    const values: unknown[] = [slug];
    for (const [key, value] of Object.entries(patch)) {
      const field = fields[key];
      if (!field) continue;
      values.push(field.json ? JSON.stringify(value) : value);
      sets.push(
        `${field.column}=$${values.length}${field.json ? "::jsonb" : ""}`,
      );
    }
    if (!sets.length) {
      return this.findPlanBySlug(slug);
    }
    sets.push("updated_at=now()");
    const result = await this.pool.query(
      `UPDATE subscription.plans SET ${sets.join(",")}
       WHERE slug=$1
       RETURNING id,slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features,active`,
      values,
    );
    return (result.rows[0] as PlanRecord | undefined) ?? null;
  }

  private async findPlanBySlug(slug: string) {
    const result = await this.pool.query(
      `SELECT id,slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features,active
       FROM subscription.plans WHERE slug=$1`,
      [slug],
    );
    return (result.rows[0] as PlanRecord | undefined) ?? null;
  }

  async findPlan(slug: string) {
    const result = await this.pool.query(
      `SELECT id,slug,name,description,monthly_price_cents,annual_price_cents,trial_days,limits,features,active
       FROM subscription.plans WHERE slug=$1 AND active=true`,
      [slug],
    );
    return (result.rows[0] as PlanRecord | undefined) ?? null;
  }

  async hasUsedTrial(tenantId: string) {
    const result = await this.pool.query(
      "SELECT EXISTS(SELECT 1 FROM subscription.subscriptions WHERE tenant_id=$1 AND trial_started_at IS NOT NULL) AS used",
      [tenantId],
    );
    return result.rows[0].used as boolean;
  }

  async createSubscription(input: {
    tenantId: string;
    plan: PlanRecord;
    cycle: BillingCycle;
    start: Date;
    end: Date;
    status: "trialing" | "pending_payment" | "active";
    trialEndsAt?: Date;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE subscription.subscriptions
         SET status='canceled',canceled_at=now(),updated_at=now()
         WHERE tenant_id=$1 AND (
           (status='trialing' AND trial_ends_at<=now()) OR
           (status='active' AND current_period_end<=now()) OR
           (status='pending_payment' AND EXISTS (
             SELECT 1 FROM subscription.invoices i
             WHERE i.subscription_id=subscription.subscriptions.id
               AND i.status IN ('pending','past_due') AND i.due_at<=now()
           ))
         )`,
        [input.tenantId],
      );
      const current = await client.query(
        `SELECT id FROM subscription.subscriptions
         WHERE tenant_id=$1 AND status IN ('trialing','pending_payment','active','past_due','suspended')
         FOR UPDATE`,
        [input.tenantId],
      );
      if (current.rowCount) {
        const error = new Error("Tenant already has a current subscription");
        Object.assign(error, { code: "SUBSCRIPTION_EXISTS" });
        throw error;
      }

      const created = await client.query(
        `INSERT INTO subscription.subscriptions
          (tenant_id,plan_id,billing_cycle,status,current_period_start,current_period_end,trial_started_at,trial_ends_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING id,tenant_id,plan_id,billing_cycle,status,current_period_start,current_period_end,
           trial_started_at,trial_ends_at,cancel_at_period_end,canceled_at,created_at`,
        [
          input.tenantId,
          input.plan.id,
          input.cycle,
          input.status,
          input.start,
          input.end,
          input.status === "trialing" ? input.start : null,
          input.trialEndsAt ?? null,
        ],
      );
      const subscription = created.rows[0];
      let invoice = null;
      const amountCents =
        input.cycle === "monthly"
          ? input.plan.monthly_price_cents
          : input.plan.annual_price_cents;
      if (input.status === "pending_payment" && amountCents > 0) {
        const invoiceResult = await client.query(
          `INSERT INTO subscription.invoices
            (tenant_id,subscription_id,amount_cents,status,period_start,period_end,due_at)
           VALUES ($1,$2,$3,'pending',$4,$5,$6)
           RETURNING id,amount_cents,currency,status,period_start,period_end,due_at,created_at`,
          [
            input.tenantId,
            subscription.id,
            amountCents,
            input.start,
            input.end,
            new Date(Date.now() + 24 * 60 * 60 * 1000),
          ],
        );
        invoice = invoiceResult.rows[0];
      }
      await client.query(
        `INSERT INTO subscription.billing_events(tenant_id,subscription_id,event_type,payload)
         VALUES ($1,$2,$3,$4::jsonb)`,
        [
          input.tenantId,
          subscription.id,
          "subscription.created",
          JSON.stringify({ planSlug: input.plan.slug, status: input.status }),
        ],
      );
      await client.query("COMMIT");
      return { subscription, invoice };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findCurrentSubscription(tenantId: string) {
    await this.pool.query(
      `UPDATE subscription.subscriptions
       SET status='canceled',canceled_at=COALESCE(canceled_at,now()),updated_at=now()
       WHERE tenant_id=$1 AND status='active' AND current_period_end<=now()
          AND (cancel_at_period_end=true OR current_period_end<=now())`,
      [tenantId],
    );
    const result = await this.pool.query(
      `SELECT s.id,s.tenant_id,s.billing_cycle,s.status,s.current_period_start,s.current_period_end,
         s.trial_started_at,s.trial_ends_at,s.cancel_at_period_end,s.canceled_at,
         p.id AS plan_id,p.slug AS plan_slug,p.name AS plan_name,
         p.monthly_price_cents,p.annual_price_cents,p.limits,p.features
       FROM subscription.subscriptions s
       JOIN subscription.plans p ON p.id=s.plan_id
       WHERE s.tenant_id=$1 AND s.status IN ('trialing','pending_payment','active','past_due','suspended')
       ORDER BY s.created_at DESC LIMIT 1`,
      [tenantId],
    );
    return result.rows[0] ?? null;
  }

  async listInvoices(tenantId: string) {
    const result = await this.pool.query(
      `SELECT id,subscription_id,amount_cents,currency,status,period_start,period_end,due_at,paid_at,created_at
       FROM subscription.invoices WHERE tenant_id=$1 ORDER BY created_at DESC`,
      [tenantId],
    );
    return result.rows;
  }

  async cancelCurrentSubscription(tenantId: string, immediately: boolean) {
    const result = await this.pool.query(
      `UPDATE subscription.subscriptions
       SET status=CASE WHEN $2 THEN 'canceled' ELSE status END,
           cancel_at_period_end=NOT $2,
           canceled_at=CASE WHEN $2 THEN now() ELSE canceled_at END,
           updated_at=now()
       WHERE tenant_id=$1 AND status IN ('trialing','pending_payment','active','past_due')
       RETURNING id,status,cancel_at_period_end,canceled_at,current_period_end`,
      [tenantId, immediately],
    );
    return result.rows[0] ?? null;
  }
}
