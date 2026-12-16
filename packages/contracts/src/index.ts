import { z } from "zod";

export const TenantContextSchema = z.object({
  tenantId: z.string().uuid(),
  storeId: z.string().uuid().optional(),
  userId: z.string().uuid(),
  roles: z.array(z.string()).default([]),
});

export type TenantContext = z.infer<typeof TenantContextSchema>;

export const ErrorResponseSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string().optional(),
  details: z.unknown().optional(),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const EventEnvelopeSchema = z.object({
  id: z.string().uuid(),
  type: z.string().min(1),
  occurredAt: z.string().datetime(),
  tenantId: z.string().uuid(),
  aggregateId: z.string(),
  correlationId: z.string().uuid(),
  payload: z.unknown(),
});

export type EventEnvelope<T = unknown> = Omit<
  z.infer<typeof EventEnvelopeSchema>,
  "payload"
> & { payload: T };
