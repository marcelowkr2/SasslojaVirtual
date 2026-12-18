import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { CatalogObjectStorage } from "./catalog-object-storage";
import {
  CategoryInput,
  CategoryPatch,
  CatalogRepository,
  ProductInput,
  ProductPatch,
  ProductRecord,
  ProductStatus,
  ProductVariantInput,
  ProductVariantPatch,
} from "./catalog.repository";

type LimitDecision = { allowed: boolean };

@Injectable()
export class CatalogService {
  constructor(
    private readonly repository: CatalogRepository,
    @Inject(CatalogObjectStorage)
    private readonly objectStorage: Pick<CatalogObjectStorage, "publicUrl" | "upload" | "delete">,
  ) {}

  health() {
    return { status: "ok", service: "catalog" };
  }

  async publicListProducts(
    tenantId: string,
    storeId: string,
    limit: number,
    offset: number,
    search?: string,
  ) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    return this.repository.publicListProducts(tenantId, storeId, limit, offset, search);
  }

  async publicListCategories(tenantId: string, storeId: string) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    return this.repository.listCategories(tenantId, storeId);
  }

  async publicQuoteProducts(tenantId: string, storeId: string, productIds: string[]) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    const items = await this.repository.findOrderProducts(tenantId, storeId, productIds);
    return { items };
  }

  async createProduct(
    tenantId: string,
    roles: string[],
    storeId: string,
    input: Omit<ProductInput, "slug">,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    await this.verifyProductLimit(tenantId);
    await this.verifyCategory(tenantId, storeId, input.categoryId);
    try {
      return await this.repository.createProduct(tenantId, storeId, {
        ...input,
        slug: slugify(input.name),
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictException("Product name or SKU already exists in this store");
      throw error;
    }
  }

  async listProducts(
    tenantId: string,
    storeId: string,
    limit: number,
    offset: number,
    search?: string,
  ) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    return this.repository.listProducts(tenantId, storeId, limit, offset, search);
  }

  async getProduct(tenantId: string, storeId: string, productId: string) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    const product = await this.repository.findProduct(tenantId, storeId, productId);
    if (!product) throw new NotFoundException("Product not found");
    return product;
  }

  async updateProduct(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    patch: ProductPatch,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    const current = await this.repository.findProduct(tenantId, storeId, productId);
    if (!current) throw new NotFoundException("Product not found");
    if (patch.categoryId !== undefined) {
      await this.verifyCategory(tenantId, storeId, patch.categoryId);
    }
    if (patch.stockQuantity !== undefined && current.variants_count > 0) {
      throw new ConflictException("Update stock through the product variants");
    }
    this.validatePrice(
      patch.priceCents ?? current.price_cents,
      "compareAtPriceCents" in patch
        ? patch.compareAtPriceCents ?? null
        : current.compare_at_price_cents,
    );
    const update: ProductPatch = {
      ...patch,
      ...(patch.name ? { slug: slugify(patch.name) } : {}),
    };
    try {
      const product = await this.repository.updateProduct(tenantId, storeId, productId, update);
      if (!product) throw new NotFoundException("Product not found");
      return product;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) throw new ConflictException("Product name or SKU already exists in this store");
      throw error;
    }
  }

  async listCategories(tenantId: string, storeId: string) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    return this.repository.listCategories(tenantId, storeId);
  }

  async createCategory(
    tenantId: string,
    roles: string[],
    storeId: string,
    input: CategoryInput,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    try {
      return await this.repository.createCategory(tenantId, storeId, {
        ...input,
        slug: slugify(input.name),
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictException("Category name already exists in this store");
      throw error;
    }
  }

  async updateCategory(
    tenantId: string,
    roles: string[],
    storeId: string,
    categoryId: string,
    patch: CategoryPatch,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    if (!(await this.repository.findCategory(tenantId, storeId, categoryId))) {
      throw new NotFoundException("Category not found");
    }
    try {
      const update = {
        ...patch,
        ...(patch.name ? { slug: slugify(patch.name) } : {}),
      };
      const category = await this.repository.updateCategory(
        tenantId,
        storeId,
        categoryId,
        update,
      );
      if (!category) throw new NotFoundException("Category not found");
      return category;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) throw new ConflictException("Category name already exists in this store");
      throw error;
    }
  }

  async deleteCategory(
    tenantId: string,
    roles: string[],
    storeId: string,
    categoryId: string,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    if (!(await this.repository.deleteCategory(tenantId, storeId, categoryId))) {
      throw new NotFoundException("Category not found");
    }
    return { id: categoryId, deleted: true };
  }

  async listVariants(tenantId: string, storeId: string, productId: string) {
    this.requireTenant(tenantId);
    await this.verifyStore(tenantId, storeId);
    await this.requireProduct(tenantId, storeId, productId);
    return this.repository.listVariants(tenantId, storeId, productId);
  }

  async createVariant(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    input: ProductVariantInput,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    const product = await this.requireProduct(tenantId, storeId, productId);
    if (product.variants_count === 0 && product.stock_quantity > 0) {
      throw new ConflictException("Set product stock to zero before adding variants");
    }
    try {
      return await this.repository.createVariant(tenantId, storeId, productId, input);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictException("Variant name or SKU already exists");
      throw error;
    }
  }

  async updateVariant(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    variantId: string,
    patch: ProductVariantPatch,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    await this.requireProduct(tenantId, storeId, productId);
    if (!(await this.repository.listVariants(tenantId, storeId, productId))
      .some((variant) => variant.id === variantId)) {
      throw new NotFoundException("Variant not found");
    }
    try {
      const variant = await this.repository.updateVariant(
        tenantId,
        storeId,
        productId,
        variantId,
        patch,
      );
      if (!variant) throw new NotFoundException("Variant not found");
      return variant;
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw error;
      if (isUniqueViolation(error)) throw new ConflictException("Variant name or SKU already exists");
      throw error;
    }
  }

  async deleteVariant(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    variantId: string,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    await this.requireProduct(tenantId, storeId, productId);
    if (!(await this.repository.deleteVariant(tenantId, storeId, productId, variantId))) {
      throw new NotFoundException("Variant not found");
    }
    return { id: variantId, deleted: true };
  }

  async uploadProductImage(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    body: Buffer,
    contentType: string,
    altText?: string,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    const product = await this.requireProduct(tenantId, storeId, productId);
    if (product.images.length >= 5) throw new ConflictException("A product can have up to 5 images");
    const safeContentType = validateImage(body, contentType);
    const objectKey = `${tenantId}/${storeId}/${productId}/${randomUUID()}`;
    const publicUrl = this.objectStorage.publicUrl(objectKey);
    await this.objectStorage.upload(objectKey, body, safeContentType);
    try {
      return await this.repository.createImage(tenantId, storeId, productId, {
        objectKey,
        publicUrl,
        altText: altText?.trim() || null,
      });
    } catch (error: unknown) {
      await this.objectStorage.delete(objectKey);
      throw error;
    }
  }

  async deleteProductImage(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
    imageId: string,
  ) {
    this.requireTenant(tenantId);
    this.requireManagerRole(roles);
    await this.verifyStore(tenantId, storeId);
    await this.requireProduct(tenantId, storeId, productId);
    const image = await this.repository.findImage(tenantId, storeId, productId, imageId);
    if (!image) throw new NotFoundException("Product image not found");
    await this.objectStorage.delete(image.object_key);
    if (!(await this.repository.deleteImage(tenantId, storeId, productId, imageId))) {
      throw new NotFoundException("Product image not found");
    }
    return { id: imageId, deleted: true };
  }

  async archiveProduct(
    tenantId: string,
    roles: string[],
    storeId: string,
    productId: string,
  ) {
    return this.updateProduct(tenantId, roles, storeId, productId, {
      status: "archived" satisfies ProductStatus,
    });
  }

  private async verifyStore(tenantId: string, storeId: string) {
    const baseUrl = process.env.TENANT_SERVICE_URL;
    if (!baseUrl) throw new ServiceUnavailableException("Tenant service is not configured");
    let response: Response;
    try {
      response = await fetch(
        `${baseUrl}/internal/tenants/${encodeURIComponent(tenantId)}/stores/${encodeURIComponent(storeId)}`,
        { headers: { "x-internal-service-token": process.env.INTERNAL_SERVICE_TOKEN ?? "" } },
      );
    } catch {
      throw new ServiceUnavailableException("Tenant service is unavailable");
    }
    if (response.status === 404) throw new NotFoundException("Store not found");
    if (!response.ok) throw new ServiceUnavailableException("Could not verify store ownership");
  }

  private async verifyCategory(
    tenantId: string,
    storeId: string,
    categoryId: string | null | undefined,
  ) {
    if (categoryId && !(await this.repository.findCategory(tenantId, storeId, categoryId))) {
      throw new NotFoundException("Category not found in this store");
    }
  }

  private async requireProduct(tenantId: string, storeId: string, productId: string) {
    const product = await this.repository.findProduct(tenantId, storeId, productId);
    if (!product) throw new NotFoundException("Product not found");
    return product;
  }

  private async verifyProductLimit(tenantId: string) {
    const baseUrl = process.env.SUBSCRIPTION_SERVICE_URL;
    if (!baseUrl) throw new ServiceUnavailableException("Subscription limit service is not configured");
    const current = await this.repository.countProducts(tenantId);
    let response: Response;
    try {
      response = await fetch(
        `${baseUrl}/internal/limits/products?tenantId=${encodeURIComponent(tenantId)}&current=${current}&requested=1`,
        { headers: { "x-internal-service-token": process.env.INTERNAL_SERVICE_TOKEN ?? "" } },
      );
    } catch {
      throw new ServiceUnavailableException("Subscription limit service is unavailable");
    }
    if (!response.ok) throw new ServiceUnavailableException("Could not verify product limit");
    const decision = await response.json() as LimitDecision;
    if (!decision.allowed) throw new ForbiddenException("Product limit reached or subscription is not entitled");
  }

  private validatePrice(priceCents: number, compareAtPriceCents: number | null) {
    if (compareAtPriceCents !== null && compareAtPriceCents <= priceCents) {
      throw new BadRequestException("Compare-at price must be greater than the product price");
    }
  }

  private requireTenant(tenantId: string) {
    if (!tenantId) throw new UnauthorizedException("Authenticated tenant is required");
  }

  private requireManagerRole(roles: string[]) {
    if (!roles.some((role) => ["owner", "administrator", "manager"].includes(role))) {
      throw new ForbiddenException("Insufficient tenant permissions");
    }
  }
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100) || "product";
}

function isUniqueViolation(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

function validateImage(body: Buffer, contentType: string) {
  if (!body.length) throw new BadRequestException("Image file is empty");
  if (body.length > 5 * 1024 * 1024) {
    throw new PayloadTooLargeException("Images must be 5 MB or smaller");
  }
  const isPng = body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  const isWebp = body.toString("ascii", 0, 4) === "RIFF" &&
    body.toString("ascii", 8, 12) === "WEBP";
  const detected = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;
  if (!detected || detected !== contentType.toLowerCase()) {
    throw new BadRequestException("Only valid PNG, JPEG, and WebP images are supported");
  }
  return detected;
}

export type { ProductRecord };
