import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateOrderInput, OrderRepository } from "./order.repository";
import { OrderService } from "./order.service";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const STORE_ID = "22222222-2222-4222-8222-222222222222";
const PRODUCT_ID = "33333333-3333-4333-8333-333333333333";

class FakeOrderRepository extends OrderRepository {
  existing: { order: Record<string, unknown>; requestHash: string } | null = null;
  createdInput: CreateOrderInput | undefined;

  override async findByIdempotencyKey() {
    return this.existing;
  }

  override async createOrder(input: CreateOrderInput) {
    this.createdInput = input;
    return {
      order: { id: "order-id", status: "pending_payment" },
      replayed: false,
      requestHash: input.requestHash,
    };
  }
}

const checkoutInput = {
  storeDomain: "loja.exemplo.com",
  customer: { name: "Cliente Teste", email: "cliente@example.com", phone: "+55 11 99999-9999" },
  deliveryAddress: {
    postalCode: "01001-000",
    street: "Rua Teste",
    number: "10",
    complement: null,
    neighborhood: "Centro",
    city: "São Paulo",
    state: "SP",
  },
  items: [{ productId: PRODUCT_ID, quantity: 2 }],
};

function stubResolvedStoreAndQuote(stockQuantity = 5, variantsCount = 0) {
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(JSON.stringify({
      tenant_id: TENANT_ID,
      store_id: STORE_ID,
      status: "active",
    }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({
      items: [{
        id: PRODUCT_ID,
        name: "Café especial",
        sku: "CAFE-01",
        price_cents: 2500,
        stock_quantity: stockQuantity,
        variants_count: variantsCount,
        currency: "BRL",
      }],
    }), { status: 200 }));
}

describe("OrderService", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TENANT_SERVICE_URL", "http://tenant:3002");
    vi.stubEnv("CATALOG_SERVICE_URL", "http://catalog:3004");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses catalog prices and persists a pending order", async () => {
    const repository = new FakeOrderRepository();
    const service = new OrderService(repository);
    stubResolvedStoreAndQuote();

    await expect(service.createPublicOrder(checkoutInput, "request-key-123"))
      .resolves.toMatchObject({ id: "order-id", status: "pending_payment" });

    expect(repository.createdInput).toMatchObject({
      tenantId: TENANT_ID,
      storeId: STORE_ID,
      subtotalCents: 5000,
      items: [{ productId: PRODUCT_ID, quantity: 2, unitPriceCents: 2500 }],
    });
  });

  it("rejects orders that exceed available stock or use unsupported variants", async () => {
    const repository = new FakeOrderRepository();
    const service = new OrderService(repository);
    stubResolvedStoreAndQuote(1);
    await expect(service.createPublicOrder(checkoutInput, "request-key-123"))
      .rejects.toThrow('Insufficient stock for "Café especial"');
    expect(repository.createdInput).toBeUndefined();

    const variantRepository = new FakeOrderRepository();
    const variantService = new OrderService(variantRepository);
    stubResolvedStoreAndQuote(5, 1);
    await expect(variantService.createPublicOrder(checkoutInput, "request-key-456"))
      .rejects.toThrow("not supported at checkout yet");
    expect(variantRepository.createdInput).toBeUndefined();
  });

  it("returns an existing idempotent order without requoting or duplicating it", async () => {
    const repository = new FakeOrderRepository();
    const service = new OrderService(repository);
    stubResolvedStoreAndQuote();
    const created = await service.createPublicOrder(checkoutInput, "request-key-123");
    repository.existing = {
      order: { id: "order-id", status: "pending_payment" },
      requestHash: repository.createdInput?.requestHash ?? "",
    };
    vi.mocked(fetch).mockClear().mockResolvedValueOnce(new Response(JSON.stringify({
      tenant_id: TENANT_ID,
      store_id: STORE_ID,
      status: "active",
    }), { status: 200 }));

    await expect(service.createPublicOrder(checkoutInput, "request-key-123"))
      .resolves.toEqual(repository.existing.order);
    expect(created).toMatchObject({ id: "order-id" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("treats an empty tenant domain response as an inactive store", async () => {
    const service = new OrderService(new FakeOrderRepository());
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(service.createPublicOrder(checkoutInput, "request-key-789"))
      .rejects.toThrow("Store domain is not active");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
