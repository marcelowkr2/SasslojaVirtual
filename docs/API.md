# API

Todas as APIs externas passam pelo gateway em `/api/v1/{service}/...`.

Exemplo:

- `GET /api/v1/tenant/health`
- `POST /api/v1/identity/sessions`
- `GET /api/v1/subscription/plans`
- `POST /api/v1/subscription/subscriptions/trial`
- `POST /api/v1/subscription/subscriptions`
- `GET /api/v1/subscription/subscriptions/current`
- `GET /api/v1/subscription/subscriptions/current/invoices`
- `POST /api/v1/subscription/subscriptions/current/cancel`

## Headers de entrada

- `Authorization: Bearer <jwt>`
- `X-Request-Id`: opcional; o gateway gera um id quando ausente

O `X-Tenant-Id` enviado pelo cliente e rejeitado. O tenant autorizado vem somente do JWT.

Subscription routes autenticadas obtêm tenant e roles dos headers internos definidos pelo gateway. A criação e edição de planos exige `x-internal-service-token` e não está disponível para usuários finais.

## Headers internos

- `x-authenticated-user-id`
- `x-authenticated-tenant-id`
- `x-authenticated-roles`
- `x-request-id`

## Erros

Respostas de erro usam `code`, `message`, `requestId` e `details` opcional.
