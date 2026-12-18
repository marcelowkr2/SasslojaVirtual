# API

Todas as APIs externas passam pelo gateway em `/api/v1/{service}/...`.

O painel administrativo Next.js está disponível em `http://localhost:3004` no ambiente Docker Compose e consome as rotas abaixo. Cadastros podem enviar `companyName` para criar o tenant inicial.

Exemplo:

- `GET /api/v1/tenant/health`
- `POST /api/v1/identity/sessions`
- `POST /api/v1/identity/auth/superadmin/bootstrap`
- `GET /api/v1/tenant/platform/tenants?search=nome&limit=25&offset=0` (superadmin)
- `GET /api/v1/subscription/plans`
- `POST /api/v1/subscription/subscriptions/trial`
- `POST /api/v1/subscription/subscriptions`
- `GET /api/v1/subscription/subscriptions/current`
- `GET /api/v1/subscription/subscriptions/current/invoices`
- `POST /api/v1/subscription/subscriptions/current/cancel`
- `GET /api/v1/catalog/stores/{storeId}/products`
- `POST /api/v1/catalog/stores/{storeId}/products`
- `GET /api/v1/catalog/stores/{storeId}/products/{productId}`
- `PATCH /api/v1/catalog/stores/{storeId}/products/{productId}`
- `PATCH /api/v1/catalog/stores/{storeId}/products/{productId}/archive`
- `GET|POST /api/v1/catalog/stores/{storeId}/categories`
- `PATCH|DELETE /api/v1/catalog/stores/{storeId}/categories/{categoryId}`
- `GET|POST /api/v1/catalog/stores/{storeId}/products/{productId}/variants`
- `PATCH|DELETE /api/v1/catalog/stores/{storeId}/products/{productId}/variants/{variantId}`
- `POST /api/v1/catalog/stores/{storeId}/products/{productId}/images`
- `DELETE /api/v1/catalog/stores/{storeId}/products/{productId}/images/{imageId}`
- `GET /api/v1/catalog/public/tenants/{tenantId}/stores/{storeId}/products`
- `GET /api/v1/catalog/public/tenants/{tenantId}/stores/{storeId}/categories`
- `POST /api/v1/catalog/public/tenants/{tenantId}/stores/{storeId}/products/quote`
- `POST /api/v1/orders/public/checkout`
- `GET /api/v1/orders/stores/{storeId}?limit=25&offset=0` (tenant user)
- `GET|POST /api/v1/tenant/tenants/{tenantId}/stores/{storeId}/domains`
- `GET /api/v1/tenant/public/domains/{domain}`

## Headers de entrada

- `Authorization: Bearer <jwt>`
- `X-Request-Id`: opcional; o gateway gera um id quando ausente
- `Idempotency-Key`: obrigatório para `POST /api/v1/orders/public/checkout`

O `X-Tenant-Id` enviado pelo cliente e rejeitado. O tenant autorizado vem somente do JWT.

Subscription routes autenticadas obtêm tenant e roles dos headers internos definidos pelo gateway. A criação e edição de planos exige `x-internal-service-token` e não está disponível para usuários finais.

O bootstrap do superadministrador exige uma conta autenticada e um token de uso único configurado no `identity-service`. O painel oferece o formulário de bootstrap; após a promoção, saia e entre novamente para obter o claim `platformRoles` no JWT. Nunca envie o token de bootstrap em URL ou header de cliente. O diretório global de empresas é autorizado pelo papel `superadmin` e retorna dados resumidos da empresa, responsável, lojas e assinatura.

Rotas do catálogo exigem autenticação por JWT. O tenant é extraído do token pelo gateway; `storeId` é validado com o Tenant Service. Criar, editar, ativar e arquivar produtos requer perfil `owner`, `administrator` ou `manager`. O limite total de produtos da empresa é verificado no Subscription Service.

Produtos aceitam `name`, `priceCents`, `description`, `sku`, `compareAtPriceCents`, `categoryId`, `stockQuantity` e `status`. Novos produtos são rascunhos por padrão; preços são informados em centavos. A listagem retorna `{ items, total, limit, offset }`, omite produtos arquivados e aceita `search` por nome ou SKU.

Categorias são isoladas por loja; excluir uma categoria remove apenas a associação dos produtos. Variações aceitam nome, SKU, preço opcional, estoque e atributos string/string. Produtos sem variações controlam `stockQuantity` no próprio produto; depois de adicionar variações, o estoque é gerenciado por variação.

O upload de imagem envia o arquivo binário diretamente ao endpoint de imagem com `Content-Type: image/png`, `image/jpeg` ou `image/webp`; arquivos maiores que 5 MB e imagens com assinatura incompatível são rejeitados. Cada produto aceita até cinco imagens. Os objetos ficam no bucket RustFS configurado, com upload autenticado e leitura pública para exibição.

## Checkout e pedidos

O checkout público aceita dados do cliente, endereço de entrega e até 20 produtos ativos sem variações. O servidor resolve a loja pelo domínio, consulta preços e estoque atuais no catálogo e ignora valores enviados pelo navegador. A chave `Idempotency-Key` é obrigatória para evitar pedidos duplicados em tentativas repetidas. O pedido fica com status `pending_payment`, sem iniciar cobrança; frete não é calculado e o estoque não é reservado. Produtos com variações são rejeitados nesta primeira versão. A listagem administrativa é limitada à loja do tenant autenticado e disponível aos papéis owner, administrator, manager e seller.

## Headers internos

- `x-authenticated-user-id`
- `x-authenticated-tenant-id`
- `x-authenticated-roles`
- `x-request-id`

## Erros

Respostas de erro usam `code`, `message`, `requestId` e `details` opcional.
