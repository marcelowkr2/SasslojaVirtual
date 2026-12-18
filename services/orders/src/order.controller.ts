import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import { OrderService } from "./order.service";

const CheckoutSchema = z.object({
  storeDomain: z.string().trim().min(1).max(253).optional(),
  tenantId: z.uuid().optional(),
  storeId: z.uuid().optional(),
  customer: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.email().trim().max(254),
    phone: z.string().trim().regex(/^[0-9+() .-]{8,24}$/),
  }).strict(),
  deliveryAddress: z.object({
    postalCode: z.string().trim().regex(/^\d{5}-?\d{3}$/),
    street: z.string().trim().min(2).max(160),
    number: z.string().trim().min(1).max(20),
    complement: z.string().trim().max(100).nullable().optional(),
    neighborhood: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()),
  }).strict(),
  items: z.array(z.object({
    productId: z.uuid(),
    quantity: z.number().int().min(1).max(99),
  }).strict()).min(1).max(20).refine(
    (items) => new Set(items.map((item) => item.productId)).size === items.length,
    "Product IDs must be unique",
  ),
}).strict();
const OrderListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict();

@Controller()
export class OrderController {
  constructor(private readonly service: OrderService) {}

  @Get("/health")
  health() {
    return this.service.health();
  }

  @Post("/public/checkout")
  createPublicOrder(
    @Body() body: unknown,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new BadRequestException("A valid Idempotency-Key header is required");
    }
    return this.service.createPublicOrder(CheckoutSchema.parse(body), idempotencyKey);
  }

  @Get("/stores/:storeId")
  listStoreOrders(
    @Param("storeId", new ParseUUIDPipe()) storeId: string,
    @Headers("x-authenticated-tenant-id") tenantId: string,
    @Headers("x-authenticated-roles") rolesHeader: string,
    @Query() query: Record<string, string>,
  ) {
    const input = OrderListQuerySchema.parse(query);
    return this.service.listStoreOrders(
      tenantId,
      rolesHeader ? rolesHeader.split(",").filter(Boolean) : [],
      storeId,
      input.limit,
      input.offset,
    );
  }
}
