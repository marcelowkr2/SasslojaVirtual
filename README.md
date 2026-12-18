# Loja Virtual SaaS

Plataforma SaaS multiloja baseada em TypeScript, NestJS, Next.js, PostgreSQL e Redis.

## Estado atual

Esta entrega inclui as Fases 1, 2 e a base funcional da Fase 3, o painel administrativo e o catálogo de produtos com categorias, variações, estoque e imagens: API Gateway, PostgreSQL, Redis, RustFS, Docker Compose, Identity Service, Tenant Service, Subscription Service, Catalog Service e app Next.js.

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

O gateway fica disponivel em `http://localhost:3000/health`, o painel administrativo em `http://localhost:3004`, a loja pública em `http://localhost:3005` e o console RustFS em `http://localhost:9001`.

Cada loja pode ser vinculada a um subdomínio ou domínio próprio no painel. A vitrine resolve o tenant e a loja pelo hostname público; `tenantId` e `storeId` na URL são mantidos somente como fallback local.

Subdomínios locais seguem o formato `<slug>.localhost` e são encaminhados pelo Caddy em `http://localhost:8085`. Ao criar uma loja pelo painel, o sistema vincula automaticamente esse subdomínio. Em produção, a publicação deve usar o proxy de borda (Caddy, Traefik ou Load Balancer) com DNS e certificado TLS configurados.

Configure `S3_ACCESS_KEY`, `S3_SECRET_KEY` e `S3_PUBLIC_URL` em `.env` antes de usar imagens fora do ambiente local. O Catalog Service cria o bucket configurado em `S3_BUCKET`; imagens aprovadas para o catálogo têm leitura pública e o upload continua autenticado pela API.

## Publicação de exemplo na VPS Hostinger

O arquivo `docker-compose.hostinger.yml` integra os serviços ao Traefik/Dokploy já existente na VPS, sem publicar portas de banco, Redis ou armazenamento e sem iniciar um segundo proxy. A configuração inicial atende `painel.vitrinepro.cloud`, `api.vitrinepro.cloud`, `media.vitrinepro.cloud` e a loja de exemplo `loja10.vitrinepro.cloud`.

No DNS da Hostinger, crie registros A para `painel`, `api`, `media` e `loja10`, todos apontando para `200.141.25.71`. Não altere o registro raiz `@`. Aguarde a propagação e a liberação das portas 80/443 antes de iniciar os serviços para que o Traefik emita os certificados HTTPS.

No servidor, copie `.env.hostinger.example` para `.env.hostinger`, preencha os segredos com valores aleatórios (por exemplo, `openssl rand -hex 32`) e execute:

```sh
docker compose --env-file .env.hostinger -p loja-virtual -f docker-compose.yml -f docker-compose.hostinger.yml config -q
docker compose --parallel 1 --env-file .env.hostinger -p loja-virtual -f docker-compose.yml -f docker-compose.hostinger.yml up -d --build
```

O painel registra automaticamente `<slug>.${PLATFORM_BASE_DOMAIN}` quando uma loja é criada. Na configuração Hostinger atual, DNS e Traefik publicam somente o host definido por `STORE_DOMAIN`; para outras lojas, configure o registro DNS e a rota correspondente no Traefik. Roteamento realmente automático para qualquer nova loja ainda requer wildcard DNS e TLS wildcard. O checkout cria pedidos pendentes e os exibe no painel da loja, mas não inicia pagamento nem calcula frete; produtos com variações ainda não são aceitos no checkout.

## Comandos

```powershell
npm run build
npm test
npm run typecheck
npm run docker:down
```

## Estrutura

- `apps/api-gateway`: ponto de entrada externo
- `apps/admin`: painel SaaS inicial para lojas e assinaturas
- `apps/storefront`: loja pública responsiva baseada em dados ativos do catálogo
- `services/catalog`: catálogo multiloja, categorias, variações, estoque e imagens
- `services/orders`: checkout público, persistência de pedidos e consulta tenant-scoped
- `services/*`: demais microsservicos independentes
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

## Painel administrativo

O painel permite criar uma conta com empresa, entrar, consultar as lojas e a assinatura do tenant, criar lojas dentro do limite do plano e iniciar trial/solicitar um plano. Credenciais de sessão ficam em `sessionStorage` e o token expira após uma hora; entre novamente quando a sessão expirar.

Para executar apenas o frontend durante desenvolvimento:

```powershell
npm run dev -w apps/admin
```

O frontend usa `NEXT_PUBLIC_API_URL` (padrão `http://localhost:3000`). Se o painel for servido em outra origem, configure `CORS_ORIGINS` no gateway para incluir essa origem.

### Primeiro superadministrador

O cadastro público cria apenas o owner da empresa. Para inicializar o primeiro superadministrador, configure um `SUPERADMIN_BOOTSTRAP_TOKEN` aleatório com pelo menos 32 caracteres no ambiente do `identity-service`; crie e acesse a conta pelo painel e use o formulário "Ativar administração global". Após a promoção, saia e entre novamente para obter o claim `platformRoles` no JWT. Depois, remova o token do ambiente e recrie o serviço Identity. O banco bloqueia novos bootstraps após o primeiro uso.

O superadministrador acessa o mesmo painel em `/` e vê a seção "Empresas clientes", com busca, responsável, quantidade de lojas e plano/estado da assinatura. A rota `GET /api/v1/tenant/platform/tenants` exige o papel global `superadmin`; usuários comuns recebem 403.

## Catálogo de produtos

O painel permite cadastrar, editar, ativar/desativar, arquivar, pesquisar e paginar produtos por loja; organizar categorias; controlar estoque simples ou por variação; e enviar/remover imagens.

- `GET /api/v1/catalog/stores/{storeId}/products?limit=20&offset=0&search=termo`
- `POST /api/v1/catalog/stores/{storeId}/products`
- `GET /api/v1/catalog/stores/{storeId}/products/{productId}`
- `PATCH /api/v1/catalog/stores/{storeId}/products/{productId}`
- `PATCH /api/v1/catalog/stores/{storeId}/products/{productId}/archive`
- `GET|POST /api/v1/catalog/stores/{storeId}/categories`
- `PATCH|DELETE /api/v1/catalog/stores/{storeId}/categories/{categoryId}`
- `GET|POST /api/v1/catalog/stores/{storeId}/products/{productId}/variants`
- `PATCH|DELETE /api/v1/catalog/stores/{storeId}/products/{productId}/variants/{variantId}`
- `POST|DELETE /api/v1/catalog/stores/{storeId}/products/{productId}/images`

Produtos simples usam `stockQuantity`; produtos com variações controlam o saldo em cada variação. Imagens aceitam PNG, JPEG ou WebP de até 5 MB, são armazenadas no RustFS e têm limite de cinco por produto.

## Checkout e pedidos

A vitrine permite adicionar produtos simples ativos ao carrinho, coletar contato/endereço e enviar o pedido sem cobrança online. Preços e estoque são validados no servidor; pedidos ficam como `pending_payment`, frete permanece não calculado e o estoque não é reservado. O painel da loja mostra pedidos recentes, itens e dados de entrega. Produtos com variações devem ser finalizados em uma etapa futura.
