# Arquitetura

## Visao geral

O sistema usa um monorepo com microsservicos NestJS e frontends Next.js. Usuarios externos acessam somente o API Gateway. O gateway autentica JWT, extrai o tenant autorizado do token e encaminha os headers internos autenticados.

```text
Administrador/Storefront
          |
      API Gateway
          |
  REST por rota /api/v1/{service}
          |
 Identity | Tenant | Subscription | Catalog | Inventory | Order | ...
          |
 PostgreSQL por schema, Redis/BullMQ e eventos Outbox
```

## Isolamento multiempresa

- O `tenantId` vem do JWT validado pelo gateway, nunca do header enviado pelo cliente.
- APIs internas recebem `x-authenticated-tenant-id`, `x-authenticated-user-id` e `x-authenticated-roles`.
- Entidades comerciais possuem `tenant_id` e `store_id` quando aplicavel.
- Consultas devem filtrar tenant no repositorio e configurar o contexto RLS.
- Superadministradores usam uma policy e escopo separados de usuarios comuns.
- O dominio publico sera resolvido pelo Tenant/Store service e validado contra o tenant antes do acesso.

## Comunicacao

- REST para consultas e comandos sincronizados.
- Redis/BullMQ para jobs e retries.
- Eventos publicados por Outbox, consumidos por filas.
- `EventEnvelope` padrao inclui id, tipo, data, tenant, agregado e correlation id.
- Operacoes financeiras usam chave de idempotencia.
- Sagas sao usadas em checkout, pagamento e reserva de estoque com compensacoes.

## Implantacao

Docker Compose atende desenvolvimento. Cada servico tera Dockerfile proprio e podera ser implantado horizontalmente atravez de um orquestrador sem dependencia de um unico provedor.
