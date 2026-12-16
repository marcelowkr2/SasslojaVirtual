# Banco de dados

PostgreSQL 16 e utilizado como fonte central de dados. Os microsservicos usam schemas logicos separados e nenhuma tabela sera compartilhada ou alterada diretamente por outro servico.

## Schemas iniciais

`identity`, `tenant`, `subscription`, `store`, `catalog`, `inventory`, `customer`, `commerce`, `payment`, `shipping`, `operation`, `analytics`, `media` e `search`.

## Regras

- Chaves primarias UUID.
- Entidades tenant-scoped usam `tenant_id` NOT NULL.
- Entidades de loja usam `store_id` e uma constraint que preserve a associacao com o tenant.
- Indices incluem tenant antes de filtros de consulta frequentes.
- Soft delete quando necessario para auditoria e LGPD.
- Migracoes por servico e reversiveis.
- RLS usa `app.current_tenant_id`; o valor e definido a partir do contexto autenticado no backend.
