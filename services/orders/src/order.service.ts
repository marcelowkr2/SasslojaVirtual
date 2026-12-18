import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { CreateOrderInput, OrderLineInput, OrderRepository } from "./order.repository";

type CheckoutInput = {
  storeDomain?: string;
  tenantId?: string;
  storeId?: string;
  customer: CreateOrderInput["customer"];
  deliveryAddress: Omit<CreateOrderInput["deliveryAddress"], "complement"> & { complement?: string | null };
  items: Array<{ productId: string; quantity: number }>;
};

type CatalogProduct = {
  id: string;
  name: string;
  sku: string | null;
  price_cents: number;
  stock_quantity: number;
  variants_count: number;
  currency: string;
};

@Injectable()
export class OrderService {
  constructor(private readonly repository: OrderRepository) {}

  health() {
    return { status: "ok", service: "orders" };
  }

  async createPublicOrder(input: CheckoutInput, idempotencyKey: string) {
    const store = await this.resolveStore(input);
    const canonicalItems = [...input.items].sort((a, b) => a.productId.localeCompare(b.productId));
    const deliveryAddress = {
      ...input.deliveryAddress,
      complement: input.deliveryAddress.complement ?? null,
    };
    const requestHash = createHash("sha256").update(JSON.stringify({
      tenantId: store.tenantId,
      storeId: store.storeId,
      customer: input.customer,
      deliveryAddress,
      items: canonicalItems,
    })).digest("hex");

    const existing = await this.repository.findByIdempotencyKey(store.tenantId, store.storeId, idempotencyKey);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new ConflictException("Idempotency key was already used for a different order");
      }
      return existing.order;
    }

    const catalogUrl = process.env.CATALOG_SERVICE_URL;
    if (!catalogUrl) throw new ServiceUnavailableException("Catalog service is not configured");
    let response: Response;
    try {
      response = await fetch(
        `${catalogUrl}/public/tenants/${store.tenantId}/stores/${store.storeId}/products/quote`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ productIds: canonicalItems.map((item) => item.productId) }),
        },
      );
    } catch {
      throw new ServiceUnavailableException("Catalog service is unavailable");
    }
    if (response.status === 404) throw new NotFoundException("Store or product not found");
    if (!response.ok) throw new ServiceUnavailableException("Could not validate cart products");
    const quote = await response.json() as { items: CatalogProduct[] };
    const productMap = new Map(quote.items.map((product) => [product.id, product]));
    if (productMap.size !== canonicalItems.length) {
      throw new BadRequestException("One or more products are unavailable");
    }

    const orderItems: OrderLineInput[] = canonicalItems.map((item) => {
      const product = productMap.get(item.productId);
      if (!product) throw new BadRequestException("One or more products are unavailable");
      if (product.variants_count > 0) {
        throw new BadRequestException(`"${product.name}" has variations that are not supported at checkout yet`);
      }
      if (item.quantity > product.stock_quantity) {
        throw new BadRequestException(`Insufficient stock for "${product.name}"`);
      }
      return {
        productId: product.id,
        name: product.name,
        sku: product.sku,
        quantity: item.quantity,
        unitPriceCents: product.price_cents,
      };
    });
    const subtotalCents = orderItems.reduce(
      (subtotal, item) => subtotal + item.unitPriceCents * item.quantity,
      0,
    );
    const result = await this.repository.createOrder({
      tenantId: store.tenantId,
      storeId: store.storeId,
      idempotencyKey,
      requestHash,
      customer: input.customer,
      deliveryAddress,
      items: orderItems,
      subtotalCents,
    });
    if (result.requestHash !== requestHash) {
      throw new ConflictException("Idempotency key was already used for a different order");
    }
    return result.order;
  }

  async listStoreOrders(tenantId: string, roles: string[], storeId: string, limit: number, offset: number) {
    this.requireTenant(tenantId);
    this.requireStoreManager(roles);
    await this.verifyStoreAccess(tenantId, storeId);
    return this.repository.listOrders(tenantId, storeId, limit, offset);
  }

  private async resolveStore(input: CheckoutInput) {
    const tenantId = input.tenantId;
    const storeId = input.storeId;
    const isLocalDomain = input.storeDomain === "localhost" || input.storeDomain === "127.0.0.1";
    if (tenantId && storeId && isLocalDomain && process.env.ALLOW_LOCAL_CHECKOUT === "true") {
      await this.verifyStoreAccess(tenantId, storeId);
      return { tenantId, storeId };
    }
    if (tenantId || storeId || !input.storeDomain) {
      throw new BadRequestException("A valid store domain is required");
    }

    const tenantUrl = process.env.TENANT_SERVICE_URL;
    if (!tenantUrl) throw new ServiceUnavailableException("Tenant service is not configured");
    let response: Response;
    try {
      response = await fetch(`${tenantUrl}/public/domains/${encodeURIComponent(input.storeDomain)}`);
    } catch {
      throw new ServiceUnavailableException("Tenant service is unavailable");
    }
    if (response.status === 404 || response.status === 204) {
      throw new NotFoundException("Store domain is not active");
    }
    if (!response.ok) throw new ServiceUnavailableException("Could not resolve the store domain");
    const body = await response.text();
    if (!body.trim() || body.trim() === "null") {
      throw new NotFoundException("Store domain is not active");
    }
    let resolution: {
      tenant_id?: string;
      store_id?: string;
      status?: string;
    } | null;
    try {
      resolution = JSON.parse(body) as typeof resolution;
    } catch {
      throw new ServiceUnavailableException("Tenant service returned invalid domain data");
    }
    if (!resolution?.tenant_id || !resolution.store_id || resolution.status !== "active") {
      throw new NotFoundException("Store domain is not active");
    }
    return { tenantId: resolution.tenant_id, storeId: resolution.store_id };
  }

  private async verifyStoreAccess(tenantId: string, storeId: string) {
    const tenantUrl = process.env.TENANT_SERVICE_URL;
    const token = process.env.INTERNAL_SERVICE_TOKEN;
    if (!tenantUrl || !token) throw new ServiceUnavailableException("Tenant service is not configured");
    let response: Response;
    try {
      response = await fetch(`${tenantUrl}/internal/tenants/${tenantId}/stores/${storeId}`, {
        headers: { "x-internal-service-token": token },
      });
    } catch {
      throw new ServiceUnavailableException("Tenant service is unavailable");
    }
    if (response.status === 404) throw new NotFoundException("Store not found");
    if (!response.ok) throw new ServiceUnavailableException("Could not verify store access");
  }

  private requireTenant(tenantId: string) {
    if (!tenantId) throw new ForbiddenException("Tenant context is required");
  }

  private requireStoreManager(roles: string[]) {
    if (!roles.some((role) => ["owner", "administrator", "manager", "seller"].includes(role))) {
      throw new ForbiddenException("Insufficient tenant permissions");
    }
  }
}
