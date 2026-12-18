import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { CatalogService } from "./catalog.service";

const CategoryFields = {
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).nullable().optional(),
};

const CreateCategorySchema = z.object(CategoryFields).strict();
const PatchCategorySchema = z.object(CategoryFields).strict().partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one category field must be provided",
);

const ProductFields = {
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).nullable().optional(),
  sku: z.string().trim().max(64).nullable().optional(),
  categoryId: z.uuid().nullable().optional(),
  priceCents: z.number().int().min(0).max(2_000_000_000),
  compareAtPriceCents: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  stockQuantity: z.number().int().min(0).max(2_000_000_000).optional(),
  status: z.enum(["draft", "active"]).optional(),
};

const CreateProductSchema = z.object(ProductFields).strict().refine(
  (value) => value.compareAtPriceCents == null || value.compareAtPriceCents > value.priceCents,
  "Compare-at price must be greater than the product price",
);

const PatchProductSchema = z.object({
  ...ProductFields,
  status: z.enum(["draft", "active", "archived"]).optional(),
}).strict().partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one product field must be provided",
);

const ProductQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  search: z.string().trim().max(100).optional(),
}).strict();
const ProductQuoteSchema = z.object({
  productIds: z.array(z.uuid()).min(1).max(20),
}).strict().refine(
  (value) => new Set(value.productIds).size === value.productIds.length,
  "Product IDs must be unique",
);

const VariantFields = {
  name: z.string().trim().min(1).max(100),
  sku: z.string().trim().max(64).nullable().optional(),
  priceCents: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
  stockQuantity: z.number().int().min(0).max(2_000_000_000),
  attributes: z.record(z.string(), z.string().trim().min(1).max(80)).optional(),
};

const CreateVariantSchema = z.object(VariantFields).strict();
const PatchVariantSchema = z.object(VariantFields).strict().partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one variant field must be provided",
);

@Controller()
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get("/health")
  health() {
    return this.service.health();
  }

  @Get("/public/tenants/:tenantId/stores/:storeId/products")
  publicListProducts(
    @Param("tenantId", new ParseUUIDPipe()) tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Query() query: Record<string, string>,
  ) {
    const input = ProductQuerySchema.parse(query);
    return this.service.publicListProducts(
      tenantId,
      storeId,
      input.limit,
      input.offset,
      input.search,
    );
  }

  @Get("/public/tenants/:tenantId/stores/:storeId/categories")
  publicListCategories(
    @Param("tenantId", new ParseUUIDPipe()) tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
  ) {
    return this.service.publicListCategories(tenantId, storeId);
  }

  @Post("/public/tenants/:tenantId/stores/:storeId/products/quote")
  publicQuoteProducts(
    @Param("tenantId", new ParseUUIDPipe()) tenantId: string,
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Body() body: unknown,
  ) {
    const input = ProductQuoteSchema.parse(body);
    return this.service.publicQuoteProducts(tenantId, storeId, input.productIds);
  }

  @Get("/stores/:storeId/categories")
  listCategories(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
  ) {
    return this.service.listCategories(tenantId, storeId);
  }

  @Post("/stores/:storeId/categories")
  createCategory(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.createCategory(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      CreateCategorySchema.parse(body),
    );
  }

  @Patch("/stores/:storeId/categories/:categoryId")
  updateCategory(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("categoryId", new ParseUUIDPipe()) categoryId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.updateCategory(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      categoryId,
      PatchCategorySchema.parse(body),
    );
  }

  @Delete("/stores/:storeId/categories/:categoryId")
  deleteCategory(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("categoryId", new ParseUUIDPipe()) categoryId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.deleteCategory(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      categoryId,
    );
  }

  @Post("/stores/:storeId/products")
  createProduct(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.createProduct(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      CreateProductSchema.parse(body),
    );
  }

  @Get("/stores/:storeId/products")
  listProducts(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Query() query: Record<string, string>,
    @Headers("x-authenticated-tenant-id") tenantId: string,
  ) {
    const input = ProductQuerySchema.parse(query);
    return this.service.listProducts(
      tenantId,
      storeId,
      input.limit,
      input.offset,
      input.search,
    );
  }

  @Get("/stores/:storeId/products/:productId")
  getProduct(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
  ) {
    return this.service.getProduct(tenantId, storeId, productId);
  }

  @Patch("/stores/:storeId/products/:productId")
  updateProduct(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.updateProduct(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      PatchProductSchema.parse(body),
    );
  }

  @Patch("/stores/:storeId/products/:productId/archive")
  archiveProduct(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.archiveProduct(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
    );
  }

  @Get("/stores/:storeId/products/:productId/variants")
  listVariants(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
  ) {
    return this.service.listVariants(tenantId, storeId, productId);
  }

  @Post("/stores/:storeId/products/:productId/variants")
  createVariant(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.createVariant(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      CreateVariantSchema.parse(body),
    );
  }

  @Patch("/stores/:storeId/products/:productId/variants/:variantId")
  updateVariant(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
    @Body() body: unknown,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.updateVariant(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      variantId,
      PatchVariantSchema.parse(body),
    );
  }

  @Delete("/stores/:storeId/products/:productId/variants/:variantId")
  deleteVariant(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Param("variantId", new ParseUUIDPipe()) variantId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.deleteVariant(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      variantId,
    );
  }

  @Post("/stores/:storeId/products/:productId/images")
  async uploadProductImage(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
    @Headers("content-type") contentType: string,
    @Query("altText") altText: string | undefined,
    @Req() request: Request,
  ) {
    const parsedAltText = z.string().trim().max(250).optional().parse(altText);
    return this.service.uploadProductImage(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      await readImageBody(request),
      contentType ?? "",
      parsedAltText,
    );
  }

  @Delete("/stores/:storeId/products/:productId/images/:imageId")
  deleteProductImage(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Param("productId", new ParseUUIDPipe()) productId: string,
    @Param("imageId", new ParseUUIDPipe()) imageId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
  ) {
    return this.service.deleteProductImage(
      tenantId,
      this.roles(rolesHeader),
      storeId,
      productId,
      imageId,
    );
  }

  private roles(header: string | undefined) {
    return header ? header.split(",").map((role) => role.trim()).filter(Boolean) : [];
  }
}

async function readImageBody(request: Request) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 5 * 1024 * 1024) {
      throw new PayloadTooLargeException("Images must be 5 MB or smaller");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}
