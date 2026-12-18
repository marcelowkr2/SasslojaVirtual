import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CatalogRepository,
  ProductInput,
  ProductRecord,
} from "./catalog.repository";
import { CatalogService } from "./catalog.service";

class FakeCatalogRepository extends CatalogRepository {
  createdProduct: ProductRecord | undefined;

  override async countProducts() {
    return 0;
  }

  override async createProduct(tenantId: string, storeId: string, input: ProductInput) {
    this.createdProduct = {
      id: "product-id",
      tenant_id: tenantId,
      store_id: storeId,
      category_id: input.categoryId ?? null,
      name: input.name,
      slug: input.slug,
      description: input.description ?? null,
      sku: input.sku ?? null,
      price_cents: input.priceCents,
      compare_at_price_cents: input.compareAtPriceCents ?? null,
      stock_quantity: input.stockQuantity ?? 0,
      variants_count: 0,
      images: [],
      currency: "BRL",
      status: input.status ?? "draft",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };
    return this.createdProduct;
  }

  override async findProduct() {
    return this.createdProduct ?? null;
  }

  override async findOrderProducts() {
    return this.createdProduct ? [this.createdProduct] : [];
  }

  override async findCategory() {
    return null;
  }
}

class FakeObjectStorage {
  readonly upload = vi.fn(async () => "");
  readonly delete = vi.fn(async () => {});

  publicUrl(key: string) {
    return `http://storage/${key}`;
  }
}

describe("CatalogService", () => {
  beforeEach(() => {
    vi.stubEnv("INTERNAL_SERVICE_TOKEN", "internal-token");
    vi.stubEnv("TENANT_SERVICE_URL", "http://tenant:3002");
    vi.stubEnv("SUBSCRIPTION_SERVICE_URL", "http://subscription:3003");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("rejects product writes for roles without catalog management permission", async () => {
    const repository = new FakeCatalogRepository();
    const service = new CatalogService(repository, new FakeObjectStorage());

    await expect(
      service.createProduct("tenant-id", ["seller"], "store-id", {
        name: "Café especial",
        priceCents: 2500,
      }),
    ).rejects.toThrow("Insufficient tenant permissions");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks product creation when the subscription limit is reached", async () => {
    const repository = new FakeCatalogRepository();
    const service = new CatalogService(repository, new FakeObjectStorage());
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ allowed: false }), { status: 200 }));

    await expect(
      service.createProduct("tenant-id", ["owner"], "store-id", {
        name: "Café especial",
        priceCents: 2500,
      }),
    ).rejects.toThrow("Product limit reached or subscription is not entitled");
    expect(repository.createdProduct).toBeUndefined();
  });

  it("validates the store and quota before creating a tenant-scoped product", async () => {
    const repository = new FakeCatalogRepository();
    const service = new CatalogService(repository, new FakeObjectStorage());
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ allowed: true }), { status: 200 }));

    const product = await service.createProduct("tenant-id", ["owner"], "store-id", {
      name: "Café especial",
      priceCents: 2500,
    });

    expect(product.slug).toBe("cafe-especial");
    expect(product.tenant_id).toBe("tenant-id");
    expect(product.store_id).toBe("store-id");
  });

  it("quotes only active products after verifying store ownership", async () => {
    const repository = new FakeCatalogRepository();
    repository.createdProduct = {
      id: "product-id",
      tenant_id: "tenant-id",
      store_id: "store-id",
      category_id: null,
      name: "Café especial",
      slug: "cafe-especial",
      description: null,
      sku: null,
      price_cents: 2500,
      compare_at_price_cents: null,
      stock_quantity: 3,
      variants_count: 0,
      images: [],
      currency: "BRL",
      status: "active",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };
    const service = new CatalogService(repository, new FakeObjectStorage());
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(service.publicQuoteProducts("tenant-id", "store-id", ["product-id"]))
      .resolves.toMatchObject({ items: [{ id: "product-id", status: "active", price_cents: 2500 }] });
  });

  it("rejects a category that is not owned by the selected store", async () => {
    const repository = new FakeCatalogRepository();
    const service = new CatalogService(repository, new FakeObjectStorage());
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ allowed: true }), { status: 200 }));

    await expect(
      service.createProduct("tenant-id", ["owner"], "store-id", {
        name: "Café especial",
        priceCents: 2500,
        categoryId: "foreign-category",
      }),
    ).rejects.toThrow("Category not found in this store");
    expect(repository.createdProduct).toBeUndefined();
  });

  it("rejects image content whose signature does not match an allowed image type", async () => {
    const repository = new FakeCatalogRepository();
    repository.createdProduct = {
      id: "product-id",
      tenant_id: "tenant-id",
      store_id: "store-id",
      category_id: null,
      name: "Café especial",
      slug: "cafe-especial",
      description: null,
      sku: null,
      price_cents: 2500,
      compare_at_price_cents: null,
      stock_quantity: 0,
      variants_count: 0,
      images: [],
      currency: "BRL",
      status: "draft",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };
    const storage = new FakeObjectStorage();
    const service = new CatalogService(repository, storage);
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(
      service.uploadProductImage(
        "tenant-id",
        ["owner"],
        "store-id",
        "product-id",
        Buffer.from("not an image"),
        "image/png",
      ),
    ).rejects.toThrow("Only valid PNG, JPEG, and WebP images are supported");
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("requires simple-product stock to be zero before adding variants", async () => {
    const repository = new FakeCatalogRepository();
    repository.createdProduct = {
      id: "product-id",
      tenant_id: "tenant-id",
      store_id: "store-id",
      category_id: null,
      name: "Café especial",
      slug: "cafe-especial",
      description: null,
      sku: null,
      price_cents: 2500,
      compare_at_price_cents: null,
      stock_quantity: 3,
      variants_count: 0,
      images: [],
      currency: "BRL",
      status: "draft",
      created_at: new Date("2026-01-01T00:00:00.000Z"),
      updated_at: new Date("2026-01-01T00:00:00.000Z"),
    };
    const service = new CatalogService(repository, new FakeObjectStorage());
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(
      service.createVariant("tenant-id", ["owner"], "store-id", "product-id", {
        name: "250 g",
        stockQuantity: 2,
      }),
    ).rejects.toThrow("Set product stock to zero before adding variants");
  });
});
