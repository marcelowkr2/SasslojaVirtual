import {
  All,
  Controller,
  Get,
  Headers,
  HttpException,
  Logger,
  PayloadTooLargeException,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { RequestContextService } from "./request-context.service";

const ROUTES: Record<string, string> = {
  identity: process.env.IDENTITY_SERVICE_URL ?? "http://identity-service:3001",
  tenant: process.env.TENANT_SERVICE_URL ?? "http://tenant-service:3002",
  subscription: process.env.SUBSCRIPTION_SERVICE_URL ?? "http://subscription-service:3003",
  catalog: process.env.CATALOG_SERVICE_URL ?? "http://catalog-service:3004",
  orders: process.env.ORDERS_SERVICE_URL ?? "http://orders-service:3005",
};
const FORWARDED_CLIENT_HEADERS = new Set([
  "accept",
  "accept-language",
  "content-type",
  "idempotency-key",
  "x-correlation-id",
]);
const MAX_PROXY_BODY_BYTES = 5 * 1024 * 1024;

@Controller()
export class GatewayController {
  private readonly logger = new Logger(GatewayController.name);

  constructor(private readonly requestContext: RequestContextService) {}

  @Get("/")
  index() {
    return {
      service: "loja-virtual-api",
      status: "ok",
      endpoints: {
        health: "/health",
        identity: "/api/v1/identity",
        tenant: "/api/v1/tenant",
        subscription: "/api/v1/subscription",
        catalog: "/api/v1/catalog",
        orders: "/api/v1/orders",
      },
    };
  }

  @Get("/health")
  health() {
    return { status: "ok", service: "api-gateway", timestamp: new Date().toISOString() };
  }

  @All("/api/v1/:service/*")
  async proxy(
    @Req() request: Request,
    @Res() response: Response,
    @Headers("authorization") authorization?: string,
    @Headers("x-tenant-id") forwardedTenantId?: string,
  ) {
    const requestId = request.headers["x-request-id"]?.toString() ?? randomUUID();
    const context = this.requestContext.resolve(
      authorization,
      forwardedTenantId,
      requestId,
    );
    const service = Array.isArray(request.params.service)
      ? request.params.service[0]
      : request.params.service;
    const target = ROUTES[service];
    if (!target) {
      throw new HttpException(
        { code: "SERVICE_NOT_FOUND", message: "Unknown service route" },
        404,
      );
    }

    const suffix = request.originalUrl
      .replace(/^\/api\/v1\/[^/]+/, "")
      .replace(/^\?/, "");
    const url = `${target}${suffix}`;
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value === "string" && shouldForwardHeader(name)) {
        headers[name] = value;
      }
    }
    headers["x-request-id"] = requestId;
    if (context) {
      headers["x-authenticated-user-id"] = context.userId;
      headers["x-authenticated-tenant-id"] = context.tenantId;
      headers["x-authenticated-roles"] = context.roles.join(",");
      if (context.platformRoles.length) {
        headers["x-authenticated-platform-roles"] = context.platformRoles.join(",");
      }
    }

    let upstream: globalThis.Response;
    try {
      const body = ["GET", "HEAD"].includes(request.method)
        ? undefined
        : new Uint8Array(await readRequestBody(request));
      upstream = await fetch(url, {
        method: request.method,
        headers,
        body,
        redirect: "manual",
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `Proxy request to ${service} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        { code: "SERVICE_UNAVAILABLE", message: "The requested service is unavailable", requestId },
        503,
      );
    }

    response.status(upstream.status);
    response.setHeader("x-request-id", requestId);
    upstream.headers.forEach((value, name) => {
      if (!["transfer-encoding", "connection"].includes(name)) {
        response.setHeader(name, value);
      }
    });
    response.send(Buffer.from(await upstream.arrayBuffer()));
  }
}

export function shouldForwardHeader(name: string) {
  const normalized = name.toLowerCase();
  return FORWARDED_CLIENT_HEADERS.has(normalized);
}

async function readRequestBody(request: Request): Promise<Buffer> {
  if (Buffer.isBuffer(request.body)) return enforceBodyLimit(request.body);
  if (typeof request.body === "string") return enforceBodyLimit(Buffer.from(request.body));
  if (request.body !== undefined) {
    const contentType = request.headers["content-type"] ?? "";
    if (contentType.includes("application/x-www-form-urlencoded")) {
      return enforceBodyLimit(Buffer.from(new URLSearchParams(request.body).toString()));
    }
    if (contentType.includes("application/json") || contentType.includes("+json")) {
      return enforceBodyLimit(Buffer.from(JSON.stringify(request.body)));
    }
    throw new HttpException(
      { code: "UNSUPPORTED_BODY", message: "Unsupported request body content type" },
      415,
    );
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_PROXY_BODY_BYTES) {
      throw new PayloadTooLargeException("Request body exceeds the 5 MB limit");
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

function enforceBodyLimit(body: Buffer) {
  if (body.length > MAX_PROXY_BODY_BYTES) {
    throw new PayloadTooLargeException("Request body exceeds the 5 MB limit");
  }
  return body;
}
