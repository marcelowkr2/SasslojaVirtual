# Loja Virtual SaaS

Plataforma SaaS multiloja baseada em TypeScript, NestJS, Next.js, PostgreSQL e Redis.

## Estado atual

Esta entrega inclui as Fases 1, 2 e a base funcional da Fase 3: API Gateway, PostgreSQL, Redis, Docker Compose, Identity Service, Tenant Service e Subscription Service.

## Requisitos

- Node.js 22 ou superior
- npm 10 ou superior
- Docker Engine 24 ou superior
- Docker Compose 2

## Inicio local

```powershell
Copy-Item .env.example .env
npm install
npm run docker:up
```

O gateway fica disponivel em `http://localhost:3000/health`.

## Comandos

```powershell
npm run build
npm test
npm run typecheck
npm run docker:down
```

## Estrutura

- `apps/api-gateway`: ponto de entrada externo
- `apps/admin`: painel SaaS e superadministrador
- `apps/storefront`: loja publica
- `services/*`: microsservicos independentes
- `packages/contracts`: schemas e tipos compartilhados
- `infra/postgres`: inicializacao de bancos e schemas
- `docs`: arquitetura e operacao

## Planos e assinaturas

- `GET /api/v1/subscription/plans`: lista planos ativos e seus limites
- `POST /api/v1/subscription/subscriptions/trial`: inicia o trial da empresa autenticada
- `POST /api/v1/subscription/subscriptions`: solicita uma assinatura por plano/ciclo
- `GET /api/v1/subscription/subscriptions/current`: consulta assinatura da empresa
- `GET /api/v1/subscription/subscriptions/current/invoices`: lista faturas da empresa
- `POST /api/v1/subscription/subscriptions/current/cancel`: cancela ou agenda cancelamento

Planos pagos geram faturas pendentes; nenhuma cobrança é realizada até a integração de um provedor real.
