import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool, PoolClient } from "pg";

const ORDER_FIELDS = `id,tenant_id,store_id,customer_name,customer_email,customer_phone,
  delivery_address,subtotal_cents,shipping_cents,total_cents,status,payment_status,shipping_status,created_at`;

export type OrderLineInput = {
  productId: string;
  name: string;
  sku: string | null;
  quantity: number;
  unitPriceCents: number;
};

export type CreateOrderInput = {
  tenantId: string;
  storeId: string;
  idempotencyKey: string;
  requestHash: string;
  customer: { name: string; email: string; phone: string };
  deliveryAddress: {
    postalCode: string;
    street: string;
    number: string;
    complement: string | null;
    neighborhood: string;
    city: string;
    state: string;
  };
  items: OrderLineInput[];
  subtotalCents: number;
};

@Injectable()
export class OrderRepository implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({ connectionString: process.env.DATABASE_URL });

  async onModuleInit() {
    await this.pool.query(`
      CREATE SCHEMA IF NOT EXISTS commerce;
      CREATE TABLE IF NOT EXISTS commerce.orders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL,
        store_id uuid NOT NULL,
        customer_name text NOT NULL,
        customer_email text NOT NULL,
        customer_phone text NOT NULL,
        delivery_address jsonb NOT NULL,
        subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
        shipping_cents bigint NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
        total_cents bigint NOT NULL CHECK (total_cents >= 0),
        status text NOT NULL DEFAULT 'pending_payment'
          CHECK (status IN ('pending_payment','paid','cancelled','fulfilled')),
        payment_status text NOT NULL DEFAULT 'not_started'
          CHECK (payment_status IN ('not_started','pending','paid','failed','refunded')),
        shipping_status text NOT NULL DEFAULT 'not_calculated'
          CHECK (shipping_status IN ('not_calculated','pending','shipped','delivered')),
        idempotency_key text NOT NULL,
        request_hash text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (tenant_id, store_id, idempotency_key)
      );
      CREATE TABLE IF NOT EXISTS commerce.order_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES commerce.orders(id) ON DELETE CASCADE,
        product_id uuid NOT NULL,
        product_name text NOT NULL,
        sku text,
        quantity integer NOT NULL CHECK (quantity > 0),
        unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
        line_total_cents bigint NOT NULL CHECK (line_total_cents >= 0)
      );
      CREATE INDEX IF NOT EXISTS orders_store_created_idx
        ON commerce.orders(tenant_id, store_id, created_at DESC, id DESC);
    `);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async findByIdempotencyKey(tenantId: string, storeId: string, key: string) {
    const result = await this.pool.query(
      `SELECT id,request_hash FROM commerce.orders
       WHERE tenant_id=$1 AND store_id=$2 AND idempotency_key=$3`,
      [tenantId, storeId, key],
    );
    if (!result.rows[0]) return null;
    return {
      order: await this.getOrder(tenantId, storeId, result.rows[0].id as string),
      requestHash: result.rows[0].request_hash as string,
    };
  }

  async createOrder(input: CreateOrderInput) {
    const client = await this.pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      const inserted = await client.query(
        `INSERT INTO commerce.orders
          (tenant_id,store_id,customer_name,customer_email,customer_phone,delivery_address,
           subtotal_cents,shipping_cents,total_cents,idempotency_key,request_hash)
         VALUES($1,$2,$3,$4,$5,$6,$7,0,$7,$8,$9)
         ON CONFLICT (tenant_id,store_id,idempotency_key) DO NOTHING
         RETURNING id`,
        [
          input.tenantId,
          input.storeId,
          input.customer.name,
          input.customer.email,
          input.customer.phone,
          input.deliveryAddress,
          input.subtotalCents,
          input.idempotencyKey,
          input.requestHash,
        ],
      );

      if (!inserted.rows[0]) {
        const existing = await client.query(
          `SELECT id,request_hash FROM commerce.orders
           WHERE tenant_id=$1 AND store_id=$2 AND idempotency_key=$3`,
          [input.tenantId, input.storeId, input.idempotencyKey],
        );
        if (!existing.rows[0]) throw new Error("Idempotent order conflict could not be resolved");
        await client.query("COMMIT");
        transactionOpen = false;
        return {
          order: await this.getOrder(input.tenantId, input.storeId, existing.rows[0].id),
          replayed: true,
          requestHash: existing.rows[0].request_hash as string,
        };
      }

      const orderId = inserted.rows[0].id as string;
      for (const item of input.items) {
        await client.query(
          `INSERT INTO commerce.order_items
            (order_id,product_id,product_name,sku,quantity,unit_price_cents,line_total_cents)
           VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [
            orderId,
            item.productId,
            item.name,
            item.sku,
            item.quantity,
            item.unitPriceCents,
            item.unitPriceCents * item.quantity,
          ],
        );
      }
      await client.query("COMMIT");
      transactionOpen = false;
      return {
        order: await this.getOrder(input.tenantId, input.storeId, orderId),
        replayed: false,
        requestHash: input.requestHash,
      };
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listOrders(tenantId: string, storeId: string, limit: number, offset: number) {
    const [result, count] = await Promise.all([
      this.pool.query(
        `SELECT ${ORDER_FIELDS} FROM commerce.orders
         WHERE tenant_id=$1 AND store_id=$2
         ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4`,
        [tenantId, storeId, limit, offset],
      ),
      this.pool.query(
        "SELECT count(*)::integer AS total FROM commerce.orders WHERE tenant_id=$1 AND store_id=$2",
        [tenantId, storeId],
      ),
    ]);
    const orders = result.rows;
    if (!orders.length) return { items: [], total: count.rows[0].total as number, limit, offset };
    const ids = orders.map((order) => order.id);
    const itemRows = await this.pool.query(
      `SELECT * FROM commerce.order_items WHERE order_id=ANY($1::uuid[]) ORDER BY id`,
      [ids],
    );
    return {
      items: orders.map((order) => ({
        ...order,
        items: itemRows.rows.filter((item) => item.order_id === order.id),
      })),
      total: count.rows[0].total as number,
      limit,
      offset,
    };
  }

  async getOrder(tenantId: string, storeId: string, orderId: string) {
    const client = await this.pool.connect();
    try {
      return await this.getOrderWithClient(client, tenantId, storeId, orderId);
    } finally {
      client.release();
    }
  }

  private async getOrderWithClient(client: PoolClient, tenantId: string, storeId: string, orderId: string) {
    const order = await client.query(
      `SELECT ${ORDER_FIELDS} FROM commerce.orders
       WHERE tenant_id=$1 AND store_id=$2 AND id=$3`,
      [tenantId, storeId, orderId],
    );
    if (!order.rows[0]) return null;
    const items = await client.query(
      `SELECT id,order_id,product_id,product_name,sku,quantity,unit_price_cents,line_total_cents
       FROM commerce.order_items WHERE order_id=$1 ORDER BY id`,
      [orderId],
    );
    return { ...order.rows[0], items: items.rows };
  }
}
