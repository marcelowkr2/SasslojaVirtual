import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";

export type PlatformTenantSummary = {
  id: string;
  name: string;
  slug: string;
  status: string;
  created_at: Date;
  owner_name: string | null;
  owner_email: string | null;
  stores_count: number;
  plan_name: string | null;
  subscription_status: string | null;
  current_period_end: Date | null;
};

@Injectable()
export class TenantRepository implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS tenant.tenants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        slug text UNIQUE NOT NULL,
        legal_name text,
        tax_id text,
        status text NOT NULL DEFAULT 'trial',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS tenant.tenant_members (
        tenant_id uuid NOT NULL REFERENCES tenant.tenants(id) ON DELETE CASCADE,
        user_id uuid NOT NULL,
        roles text[] NOT NULL DEFAULT ARRAY['owner'],
        status text NOT NULL DEFAULT 'active',
        invited_by uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS tenant.stores (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenant.tenants(id) ON DELETE CASCADE,
        name text NOT NULL,
        slug text NOT NULL,
        status text NOT NULL DEFAULT 'draft',
        settings jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id,slug)
      );
      CREATE TABLE IF NOT EXISTS tenant.store_domains (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL REFERENCES tenant.stores(id) ON DELETE CASCADE,
        domain text UNIQUE NOT NULL,
        type text NOT NULL DEFAULT 'subdomain',
        status text NOT NULL DEFAULT 'pending',
        verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE tenant.tenants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE tenant.tenant_members ENABLE ROW LEVEL SECURITY;
      ALTER TABLE tenant.stores ENABLE ROW LEVEL SECURITY;
      ALTER TABLE tenant.store_domains ENABLE ROW LEVEL SECURITY;
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='tenant_scope_tenants') THEN
          CREATE POLICY tenant_scope_tenants ON tenant.tenants USING (id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='tenant_scope_members') THEN
          CREATE POLICY tenant_scope_members ON tenant.tenant_members USING (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='tenant_scope_stores') THEN
          CREATE POLICY tenant_scope_stores ON tenant.stores USING (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='tenant_scope_domains') THEN
          CREATE POLICY tenant_scope_domains ON tenant.store_domains USING (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
      END $$;
    `);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async createTenant(name: string, slug: string, ownerUserId: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const tenant = await client.query(
        "INSERT INTO tenant.tenants(name,slug) VALUES($1,$2) RETURNING id,name,slug,status,created_at",
        [name, slug],
      );
      await client.query(
        "INSERT INTO tenant.tenant_members(tenant_id,user_id,roles,status) VALUES($1,$2,ARRAY['owner'],$3)",
        [tenant.rows[0].id, ownerUserId, "active"],
      );
      await client.query("COMMIT");
      return tenant.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findTenant(tenantId: string) {
    const result = await this.pool.query("SELECT * FROM tenant.tenants WHERE id=$1", [tenantId]);
    return result.rows[0] ?? null;
  }

  async membershipsForUser(userId: string) {
    const result = await this.pool.query(
      `SELECT tm.tenant_id, tm.roles, t.name AS tenant_name
       FROM tenant.tenant_members tm JOIN tenant.tenants t ON t.id=tm.tenant_id
       WHERE tm.user_id=$1 AND tm.status='active'`,
      [userId],
    );
    return result.rows;
  }

  async addMember(tenantId: string, userId: string, roles: string[], invitedBy: string) {
    await this.pool.query(
      `INSERT INTO tenant.tenant_members(tenant_id,user_id,roles,status,invited_by)
       VALUES($1,$2,$3,'active',$4)
       ON CONFLICT (tenant_id,user_id) DO UPDATE SET roles=EXCLUDED.roles,status='active',invited_by=EXCLUDED.invited_by`,
      [tenantId, userId, roles, invitedBy],
    );
  }

  async removeMember(tenantId: string, userId: string) {
    await this.pool.query(
      "UPDATE tenant.tenant_members SET status='removed' WHERE tenant_id=$1 AND user_id=$2",
      [tenantId, userId],
    );
  }

  async createStore(tenantId: string, name: string, slug: string) {
    const result = await this.pool.query(
      "INSERT INTO tenant.stores(tenant_id,name,slug) VALUES($1,$2,$3) RETURNING id,tenant_id,name,slug,status,settings,created_at",
      [tenantId, name, slug],
    );
    return result.rows[0];
  }

  async listStores(tenantId: string) {
    const result = await this.pool.query(
      "SELECT id,tenant_id,name,slug,status,settings,created_at FROM tenant.stores WHERE tenant_id=$1 ORDER BY created_at",
      [tenantId],
    );
    return result.rows;
  }

  async countStores(tenantId: string) {
    const result = await this.pool.query(
      "SELECT count(*)::integer AS count FROM tenant.stores WHERE tenant_id=$1",
      [tenantId],
    );
    return result.rows[0].count as number;
  }

  async findStore(tenantId: string, storeId: string) {
    const result = await this.pool.query(
      "SELECT id,tenant_id,name,slug,status,settings FROM tenant.stores WHERE tenant_id=$1 AND id=$2",
      [tenantId, storeId],
    );
    return result.rows[0] ?? null;
  }

  async updateStoreSettings(
    tenantId: string,
    storeId: string,
    settings: Record<string, unknown>,
    name?: string,
  ) {
    const result = await this.pool.query(
      `UPDATE tenant.stores
       SET name=COALESCE($4,name), settings=$3::jsonb, updated_at=now()
       WHERE tenant_id=$1 AND id=$2
       RETURNING id,tenant_id,name,slug,status,settings,created_at,updated_at`,
      [tenantId, storeId, JSON.stringify(settings), name ?? null],
    );
    return result.rows[0] ?? null;
  }

  async updateStoreStatus(tenantId: string, storeId: string, status: "draft" | "active") {
    const result = await this.pool.query(
      `UPDATE tenant.stores
       SET status=$3, updated_at=now()
       WHERE tenant_id=$1 AND id=$2
       RETURNING id,tenant_id,name,slug,status,settings,created_at,updated_at`,
      [tenantId, storeId, status],
    );
    return result.rows[0] ?? null;
  }

  async addDomain(tenantId: string, storeId: string, domain: string, type: string) {
    const result = await this.pool.query(
      "INSERT INTO tenant.store_domains(tenant_id,store_id,domain,type,status) VALUES($1,$2,lower($3),$4,$5) RETURNING id,tenant_id,store_id,domain,type,status",
      [tenantId, storeId, domain, type, type === "subdomain" ? "active" : "pending"],
    );
    return result.rows[0];
  }

  async resolveDomain(domain: string) {
    const result = await this.pool.query(
      `SELECT d.tenant_id,d.store_id,d.domain,d.status,t.slug AS tenant_slug,s.slug AS store_slug,s.status AS store_status
       FROM tenant.store_domains d
       JOIN tenant.tenants t ON t.id=d.tenant_id
       JOIN tenant.stores s ON s.id=d.store_id
       WHERE lower(d.domain)=lower($1)`,
      [domain],
    );
    return result.rows[0] ?? null;
  }

  async listDomains(tenantId: string, storeId: string) {
    const result = await this.pool.query(
      `SELECT id,tenant_id,store_id,domain,type,status,verified_at,created_at
       FROM tenant.store_domains
       WHERE tenant_id=$1 AND store_id=$2
       ORDER BY created_at DESC`,
      [tenantId, storeId],
    );
    return result.rows;
  }

  async listPlatformTenants(search: string, limit: number, offset: number) {
    const pattern = `%${search}%`;
    const [tenants, count] = await Promise.all([
      this.pool.query(
        `SELECT t.id,t.name,t.slug,t.status,t.created_at,
                owner.name AS owner_name,owner.email AS owner_email,
                store_summary.stores_count,
                subscription.plan_name,subscription.subscription_status,
                subscription.current_period_end
         FROM tenant.tenants t
         LEFT JOIN LATERAL (
           SELECT u.name,u.email
           FROM tenant.tenant_members tm
           JOIN identity.users u ON u.id=tm.user_id
           WHERE tm.tenant_id=t.id AND tm.status='active' AND u.status='active'
           ORDER BY CASE WHEN 'owner'=ANY(tm.roles) THEN 0 ELSE 1 END,tm.created_at
           LIMIT 1
         ) owner ON true
         LEFT JOIN LATERAL (
           SELECT count(*)::integer AS stores_count
           FROM tenant.stores s
           WHERE s.tenant_id=t.id
         ) store_summary ON true
         LEFT JOIN LATERAL (
           SELECT p.name AS plan_name,sub.status AS subscription_status,sub.current_period_end
           FROM subscription.subscriptions sub
           JOIN subscription.plans p ON p.id=sub.plan_id
           WHERE sub.tenant_id=t.id
           ORDER BY sub.created_at DESC
           LIMIT 1
         ) subscription ON true
         WHERE ($1='' OR t.name ILIKE $2 OR t.slug ILIKE $2)
         ORDER BY t.created_at DESC
         LIMIT $3 OFFSET $4`,
        [search, pattern, limit, offset],
      ),
      this.pool.query(
        `SELECT count(*)::integer AS total
         FROM tenant.tenants t
         WHERE ($1='' OR t.name ILIKE $2 OR t.slug ILIKE $2)`,
        [search, pattern],
      ),
    ]);

    return {
      items: tenants.rows as PlatformTenantSummary[],
      total: count.rows[0].total as number,
      limit,
      offset,
    };
  }
}
