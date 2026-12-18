import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";

export type ProductStatus = "draft" | "active" | "archived";

export type CategoryRecord = {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  description: string | null;
  created_at: Date;
  updated_at: Date;
};

export type ProductImageRecord = {
  id: string;
  product_id: string;
  object_key: string;
  public_url: string;
  alt_text: string | null;
  position: number;
  created_at: Date;
};

export type ProductVariantRecord = {
  id: string;
  product_id: string;
  name: string;
  sku: string | null;
  price_cents: number | null;
  stock_quantity: number;
  attributes: Record<string, string>;
  created_at: Date;
  updated_at: Date;
};

export type ProductRecord = {
  id: string;
  tenant_id: string;
  store_id: string;
  category_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  sku: string | null;
  price_cents: number;
  compare_at_price_cents: number | null;
  stock_quantity: number;
  variants_count: number;
  images: Array<Omit<ProductImageRecord, "object_key">>;
  currency: string;
  status: ProductStatus;
  created_at: Date;
  updated_at: Date;
};

export type ProductInput = {
  name: string;
  slug: string;
  description?: string | null;
  sku?: string | null;
  priceCents: number;
  compareAtPriceCents?: number | null;
  categoryId?: string | null;
  stockQuantity?: number;
  status?: Exclude<ProductStatus, "archived">;
};

export type ProductPatch = Partial<Omit<ProductInput, "slug" | "status">> & {
  slug?: string;
  description?: string | null;
  sku?: string | null;
  categoryId?: string | null;
  stockQuantity?: number;
  status?: ProductStatus;
};

export type CategoryInput = {
  name: string;
  description?: string | null;
};

export type CategoryPatch = Partial<CategoryInput>;

export type ProductVariantInput = {
  name: string;
  sku?: string | null;
  priceCents?: number | null;
  stockQuantity: number;
  attributes?: Record<string, string>;
};

export type ProductVariantPatch = Partial<ProductVariantInput>;

const PRODUCT_SELECT = `
  p.id,p.tenant_id,p.store_id,p.category_id,p.name,p.slug,p.description,p.sku,
  p.price_cents,p.compare_at_price_cents,p.currency,p.status,p.created_at,p.updated_at,
  CASE WHEN EXISTS (
    SELECT 1 FROM catalog.product_variants v
    WHERE v.tenant_id=p.tenant_id AND v.store_id=p.store_id AND v.product_id=p.id
  ) THEN (
    SELECT COALESCE(sum(v.stock_quantity),0)::integer FROM catalog.product_variants v
    WHERE v.tenant_id=p.tenant_id AND v.store_id=p.store_id AND v.product_id=p.id
  ) ELSE p.stock_quantity END AS stock_quantity,
  (SELECT count(*)::integer FROM catalog.product_variants v
   WHERE v.tenant_id=p.tenant_id AND v.store_id=p.store_id AND v.product_id=p.id) AS variants_count,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id',i.id,'public_url',i.public_url,'alt_text',i.alt_text,
      'position',i.position,'created_at',i.created_at
    ) ORDER BY i.position,i.created_at)
    FROM catalog.product_images i
    WHERE i.tenant_id=p.tenant_id AND i.store_id=p.store_id AND i.product_id=p.id
  ),'[]'::jsonb) AS images`;

@Injectable()
export class CatalogRepository implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS catalog.categories (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL,
        name text NOT NULL,
        slug text NOT NULL,
        description text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS catalog.products (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL,
        name text NOT NULL,
        slug text NOT NULL,
        description text,
        sku text,
        price_cents integer NOT NULL CHECK (price_cents >= 0),
        compare_at_price_cents integer CHECK (compare_at_price_cents >= 0),
        currency char(3) NOT NULL DEFAULT 'BRL',
        status text NOT NULL DEFAULT 'draft'
          CHECK (status IN ('draft','active','archived')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE catalog.products
        ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES catalog.categories(id) ON DELETE SET NULL;
      ALTER TABLE catalog.products
        ADD COLUMN IF NOT EXISTS stock_quantity integer NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0);
      CREATE TABLE IF NOT EXISTS catalog.product_variants (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL,
        product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE CASCADE,
        name text NOT NULL,
        sku text,
        price_cents integer CHECK (price_cents >= 0),
        stock_quantity integer NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS catalog.product_images (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL,
        product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE CASCADE,
        object_key text NOT NULL UNIQUE,
        public_url text NOT NULL,
        alt_text text,
        position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_categories_unique_slug
        ON catalog.categories(tenant_id,store_id,slug);
      CREATE INDEX IF NOT EXISTS catalog_categories_by_store
        ON catalog.categories(tenant_id,store_id,name);
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_products_unique_slug
        ON catalog.products(tenant_id,store_id,slug)
        WHERE status <> 'archived';
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_products_unique_sku
        ON catalog.products(tenant_id,store_id,lower(sku))
        WHERE sku IS NOT NULL AND status <> 'archived';
      CREATE INDEX IF NOT EXISTS catalog_products_by_store
        ON catalog.products(tenant_id,store_id,status,created_at DESC);
      CREATE INDEX IF NOT EXISTS catalog_products_by_category
        ON catalog.products(tenant_id,store_id,category_id);
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_variants_unique_sku
        ON catalog.product_variants(tenant_id,store_id,lower(sku))
        WHERE sku IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS catalog_variants_unique_name
        ON catalog.product_variants(product_id,lower(name));
      CREATE INDEX IF NOT EXISTS catalog_variants_by_product
        ON catalog.product_variants(tenant_id,store_id,product_id,created_at);
      CREATE INDEX IF NOT EXISTS catalog_images_by_product
        ON catalog.product_images(tenant_id,store_id,product_id,position,created_at);
      ALTER TABLE catalog.products ENABLE ROW LEVEL SECURITY;
      ALTER TABLE catalog.categories ENABLE ROW LEVEL SECURITY;
      ALTER TABLE catalog.product_variants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE catalog.product_images ENABLE ROW LEVEL SECURITY;
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname='catalog' AND tablename='products'
            AND policyname='catalog_products_tenant_scope'
        ) THEN
          CREATE POLICY catalog_products_tenant_scope ON catalog.products
            USING (tenant_id::text=current_setting('app.current_tenant_id',true))
            WITH CHECK (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname='catalog' AND tablename='categories'
            AND policyname='catalog_categories_tenant_scope'
        ) THEN
          CREATE POLICY catalog_categories_tenant_scope ON catalog.categories
            USING (tenant_id::text=current_setting('app.current_tenant_id',true))
            WITH CHECK (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname='catalog' AND tablename='product_variants'
            AND policyname='catalog_variants_tenant_scope'
        ) THEN
          CREATE POLICY catalog_variants_tenant_scope ON catalog.product_variants
            USING (tenant_id::text=current_setting('app.current_tenant_id',true))
            WITH CHECK (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_policies
          WHERE schemaname='catalog' AND tablename='product_images'
            AND policyname='catalog_images_tenant_scope'
        ) THEN
          CREATE POLICY catalog_images_tenant_scope ON catalog.product_images
            USING (tenant_id::text=current_setting('app.current_tenant_id',true))
            WITH CHECK (tenant_id::text=current_setting('app.current_tenant_id',true));
        END IF;
      END $$;
    `);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async countProducts(tenantId: string) {
    const result = await this.pool.query(
      `SELECT count(*)::integer AS count FROM catalog.products
       WHERE tenant_id=$1 AND status <> 'archived'`,
      [tenantId],
    );
    return result.rows[0].count as number;
  }

  async listCategories(tenantId: string, storeId: string) {
    const result = await this.pool.query(
      `SELECT id,tenant_id,store_id,name,slug,description,created_at,updated_at
       FROM catalog.categories WHERE tenant_id=$1 AND store_id=$2
       ORDER BY name,id`,
      [tenantId, storeId],
    );
    return result.rows as CategoryRecord[];
  }

  async createCategory(
    tenantId: string,
    storeId: string,
    input: CategoryInput & { slug: string },
  ) {
    const result = await this.pool.query(
      `INSERT INTO catalog.categories(tenant_id,store_id,name,slug,description)
       VALUES($1,$2,$3,$4,$5)
       RETURNING id,tenant_id,store_id,name,slug,description,created_at,updated_at`,
      [tenantId, storeId, input.name, input.slug, input.description ?? null],
    );
    return result.rows[0] as CategoryRecord;
  }

  async findCategory(tenantId: string, storeId: string, categoryId: string) {
    const result = await this.pool.query(
      `SELECT id,tenant_id,store_id,name,slug,description,created_at,updated_at
       FROM catalog.categories WHERE tenant_id=$1 AND store_id=$2 AND id=$3`,
      [tenantId, storeId, categoryId],
    );
    return (result.rows[0] as CategoryRecord | undefined) ?? null;
  }

  async updateCategory(
    tenantId: string,
    storeId: string,
    categoryId: string,
    patch: CategoryPatch & { slug?: string },
  ) {
    const columns: Record<string, string> = {
      name: "name",
      slug: "slug",
      description: "description",
    };
    const values: unknown[] = [tenantId, storeId, categoryId];
    const assignments: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const column = columns[key];
      if (!column) continue;
      values.push(value);
      assignments.push(`${column}=$${values.length}`);
    }
    if (!assignments.length) return this.findCategory(tenantId, storeId, categoryId);
    assignments.push("updated_at=now()");
    const result = await this.pool.query(
      `UPDATE catalog.categories SET ${assignments.join(",")}
       WHERE tenant_id=$1 AND store_id=$2 AND id=$3
       RETURNING id,tenant_id,store_id,name,slug,description,created_at,updated_at`,
      values,
    );
    return (result.rows[0] as CategoryRecord | undefined) ?? null;
  }

  async deleteCategory(tenantId: string, storeId: string, categoryId: string) {
    const result = await this.pool.query(
      `DELETE FROM catalog.categories
       WHERE tenant_id=$1 AND store_id=$2 AND id=$3 RETURNING id`,
      [tenantId, storeId, categoryId],
    );
    return result.rowCount === 1;
  }

  async createProduct(tenantId: string, storeId: string, input: ProductInput) {
    const result = await this.pool.query(
      `INSERT INTO catalog.products
        (tenant_id,store_id,category_id,name,slug,description,sku,price_cents,
         compare_at_price_cents,stock_quantity,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id,tenant_id,store_id,category_id,name,slug,description,sku,price_cents,
         compare_at_price_cents,stock_quantity,currency,status,created_at,updated_at`,
      [
        tenantId,
        storeId,
        input.categoryId ?? null,
        input.name,
        input.slug,
        input.description ?? null,
        input.sku ?? null,
        input.priceCents,
        input.compareAtPriceCents ?? null,
        input.stockQuantity ?? 0,
        input.status ?? "draft",
      ],
    );
    return { ...result.rows[0], variants_count: 0, images: [] } as ProductRecord;
  }

  async listProducts(
    tenantId: string,
    storeId: string,
    limit: number,
    offset: number,
    search?: string,
  ) {
    const values = [tenantId, storeId, search?.trim() || null];
    const filter = `p.tenant_id=$1 AND p.store_id=$2 AND p.status <> 'archived'
      AND ($3::text IS NULL OR p.name ILIKE '%' || $3 || '%' OR COALESCE(p.sku,'') ILIKE '%' || $3 || '%')`;
    const [count, rows] = await Promise.all([
      this.pool.query(`SELECT count(*)::integer AS total FROM catalog.products p WHERE ${filter}`, values),
      this.pool.query(
        `SELECT ${PRODUCT_SELECT}
         FROM catalog.products p WHERE ${filter}
         ORDER BY p.created_at DESC,p.id
         LIMIT $4 OFFSET $5`,
        [...values, limit, offset],
      ),
    ]);
    return {
      items: rows.rows as ProductRecord[],
      total: count.rows[0].total as number,
      limit,
      offset,
    };
  }

  async publicListProducts(
    tenantId: string,
    storeId: string,
    limit: number,
    offset: number,
    search?: string,
  ) {
    const values = [tenantId, storeId, search?.trim() || null];
    const filter = `p.tenant_id=$1 AND p.store_id=$2 AND p.status='active'
      AND ($3::text IS NULL OR p.name ILIKE '%' || $3 || '%' OR COALESCE(p.sku,'') ILIKE '%' || $3 || '%')`;
    const [count, rows] = await Promise.all([
      this.pool.query(`SELECT count(*)::integer AS total FROM catalog.products p WHERE ${filter}`, values),
      this.pool.query(
        `SELECT ${PRODUCT_SELECT}
         FROM catalog.products p WHERE ${filter}
         ORDER BY p.created_at DESC,p.id
         LIMIT $4 OFFSET $5`,
        [...values, limit, offset],
      ),
    ]);
    return {
      items: rows.rows as ProductRecord[],
      total: count.rows[0].total as number,
      limit,
      offset,
    };
  }

  async findOrderProducts(tenantId: string, storeId: string, productIds: string[]) {
    const result = await this.pool.query(
      `SELECT ${PRODUCT_SELECT}
       FROM catalog.products p
       WHERE p.tenant_id=$1 AND p.store_id=$2 AND p.id=ANY($3::uuid[])
         AND p.status='active'
       ORDER BY p.id`,
      [tenantId, storeId, productIds],
    );
    return result.rows as ProductRecord[];
  }

  async findProduct(tenantId: string, storeId: string, productId: string) {
    const result = await this.pool.query(
      `SELECT ${PRODUCT_SELECT} FROM catalog.products p
       WHERE p.tenant_id=$1 AND p.store_id=$2 AND p.id=$3 AND p.status <> 'archived'`,
      [tenantId, storeId, productId],
    );
    return (result.rows[0] as ProductRecord | undefined) ?? null;
  }

  async updateProduct(
    tenantId: string,
    storeId: string,
    productId: string,
    patch: ProductPatch,
  ) {
    const columns: Record<string, string> = {
      name: "name",
      slug: "slug",
      description: "description",
      sku: "sku",
      categoryId: "category_id",
      priceCents: "price_cents",
      compareAtPriceCents: "compare_at_price_cents",
      stockQuantity: "stock_quantity",
      status: "status",
    };
    const values: unknown[] = [tenantId, storeId, productId];
    const assignments: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const column = columns[key];
      if (!column) continue;
      values.push(value);
      assignments.push(`${column}=$${values.length}`);
    }
    if (!assignments.length) return this.findProduct(tenantId, storeId, productId);
    assignments.push("updated_at=now()");
    const result = await this.pool.query(
      `UPDATE catalog.products SET ${assignments.join(",")}
       WHERE tenant_id=$1 AND store_id=$2 AND id=$3 AND status <> 'archived'
       RETURNING id`,
      values,
    );
    if (!result.rowCount) return null;
    return this.findProduct(tenantId, storeId, productId);
  }

  async listVariants(tenantId: string, storeId: string, productId: string) {
    const result = await this.pool.query(
      `SELECT id,product_id,name,sku,price_cents,stock_quantity,attributes,created_at,updated_at
       FROM catalog.product_variants
       WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3
       ORDER BY created_at,id`,
      [tenantId, storeId, productId],
    );
    return result.rows as ProductVariantRecord[];
  }

  async createVariant(
    tenantId: string,
    storeId: string,
    productId: string,
    input: ProductVariantInput,
  ) {
    const result = await this.pool.query(
      `INSERT INTO catalog.product_variants
        (tenant_id,store_id,product_id,name,sku,price_cents,stock_quantity,attributes)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id,product_id,name,sku,price_cents,stock_quantity,attributes,created_at,updated_at`,
      [
        tenantId,
        storeId,
        productId,
        input.name,
        input.sku ?? null,
        input.priceCents ?? null,
        input.stockQuantity,
        JSON.stringify(input.attributes ?? {}),
      ],
    );
    return result.rows[0] as ProductVariantRecord;
  }

  async updateVariant(
    tenantId: string,
    storeId: string,
    productId: string,
    variantId: string,
    patch: ProductVariantPatch,
  ) {
    const columns: Record<string, string> = {
      name: "name",
      sku: "sku",
      priceCents: "price_cents",
      stockQuantity: "stock_quantity",
      attributes: "attributes",
    };
    const values: unknown[] = [tenantId, storeId, productId, variantId];
    const assignments: string[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const column = columns[key];
      if (!column) continue;
      values.push(key === "attributes" ? JSON.stringify(value) : value);
      assignments.push(`${column}=$${values.length}${key === "attributes" ? "::jsonb" : ""}`);
    }
    if (!assignments.length) {
      const variants = await this.listVariants(tenantId, storeId, productId);
      return variants.find((variant) => variant.id === variantId) ?? null;
    }
    assignments.push("updated_at=now()");
    const result = await this.pool.query(
      `UPDATE catalog.product_variants SET ${assignments.join(",")}
       WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3 AND id=$4
       RETURNING id,product_id,name,sku,price_cents,stock_quantity,attributes,created_at,updated_at`,
      values,
    );
    return (result.rows[0] as ProductVariantRecord | undefined) ?? null;
  }

  async deleteVariant(tenantId: string, storeId: string, productId: string, variantId: string) {
    const result = await this.pool.query(
      `DELETE FROM catalog.product_variants
       WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3 AND id=$4 RETURNING id`,
      [tenantId, storeId, productId, variantId],
    );
    return result.rowCount === 1;
  }

  async createImage(
    tenantId: string,
    storeId: string,
    productId: string,
    input: { objectKey: string; publicUrl: string; altText?: string | null },
  ) {
    const result = await this.pool.query(
      `INSERT INTO catalog.product_images
        (tenant_id,store_id,product_id,object_key,public_url,alt_text,position)
       VALUES($1,$2,$3,$4,$5,$6,
         (SELECT COALESCE(max(position)+1,0) FROM catalog.product_images
          WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3))
       RETURNING id,product_id,object_key,public_url,alt_text,position,created_at`,
      [tenantId, storeId, productId, input.objectKey, input.publicUrl, input.altText ?? null],
    );
    return result.rows[0] as ProductImageRecord;
  }

  async findImage(tenantId: string, storeId: string, productId: string, imageId: string) {
    const result = await this.pool.query(
      `SELECT id,product_id,object_key,public_url,alt_text,position,created_at
       FROM catalog.product_images
       WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3 AND id=$4`,
      [tenantId, storeId, productId, imageId],
    );
    return (result.rows[0] as ProductImageRecord | undefined) ?? null;
  }

  async deleteImage(tenantId: string, storeId: string, productId: string, imageId: string) {
    const result = await this.pool.query(
      `DELETE FROM catalog.product_images
       WHERE tenant_id=$1 AND store_id=$2 AND product_id=$3 AND id=$4 RETURNING id`,
      [tenantId, storeId, productId, imageId],
    );
    return result.rowCount === 1;
  }
}
