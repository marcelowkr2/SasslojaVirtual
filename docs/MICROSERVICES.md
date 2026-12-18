# Microsservicos

| Servico | Responsabilidade |
|---|---|
| Identity | Usuarios, sessoes, credenciais e autorizacao |
| Tenant | Empresas, membros, lojas e dominios |
| Subscription | Planos, assinaturas e faturas SaaS |
| Store | Configuracao visual e operacional das lojas |
| Catalog | Produtos, variacoes, categorias, marcas e atributos |
| Inventory | Estoque, movimentos, reservas e alertas |
| Customer | Clientes e enderecos |
| Cart | Carrinhos, cupons e calculo comercial |
| Order | Pedidos, status, cancelamentos e devolucoes |
| Payment | Adapters de gateways, transacoes e webhooks |
| Shipping | Frete, transportadoras e rastreamento |
| Notification | Email, WhatsApp e notificacoes internas |
| Analytics | Indicadores e relatórios |
| Media | Upload, armazenamento e transformacao |
| Search | Indexacao e pesquisa |

## Status inicial da Fase 5

- Catalog Service implementado com cadastro, listagem paginada, busca, edição, ativação e arquivamento de produtos; categorias por loja; variações com atributos e estoque; e imagens em armazenamento S3-compatible.
- Toda consulta e alteração inclui o tenant validado pelo Gateway; o Catalog Service confirma a loja no Tenant Service por uma rota interna autenticada.
- O limite de produtos soma os itens não arquivados de todas as lojas e é consultado no Subscription Service antes da criação.
- Upload de imagens é autenticado no Gateway e os objetos têm leitura pública controlada pela política do bucket; RustFS é o storage S3-compatible local do Compose.
- Orders Service implementado para checkout de visitante, validação de preço/estoque pelo Catalog Service, gravação idempotente e listagem de pedidos isolada por tenant e loja.
- Pagamento, cálculo de frete, reserva de estoque, checkout de produtos com variações, movimentos/auditoria, marcas, atributos avançados e transformação de mídia permanecem para etapas posteriores.

## Status das fases 2 e 3

- Identity Service implementado com cadastro, login, sessoes, recuperacao de senha, bcrypt e JWT.
- Tenant Service implementado com tenants, memberships, lojas e dominios.
- Subscription Service implementado com planos configuraveis, trials, assinaturas, faturas pendentes e verificacao de limites.
- O gateway encaminha `/api/v1/identity/...`, `/api/v1/tenant/...`, `/api/v1/subscription/...`, `/api/v1/catalog/...` e `/api/v1/orders/...`.
- Login resolve memberships por chamada interna autenticada ao Tenant Service.
- O tenant do JWT e validado pelo gateway; headers externos de tenant sao rejeitados.
- A entrega real de e-mail de recuperacao depende do Notification Service da Fase 7.
- O Tenant Service consulta o Subscription Service antes de criar lojas; outros recursos devem usar o mesmo serviço central de limites.
- Faturas de planos pagos permanecem pendentes: cobrança, renovação e confirmação aguardam a integração de pagamento e webhooks reais.

Cada servico possui banco/schema proprio, migrations, OpenAPI e contratos de evento. Servicos nao acessam tabelas de outros dominios diretamente.
