# Seguranca

- JWT assinado com segredo externo e issuer/audience validados.
- Senhas devem usar Argon2id ou bcrypt com custo configurado.
- RBAC por membership da empresa e papel por loja.
- Tenant nunca aceito de header ou body como fonte de contexto.
- Helmet, CORS restrito, validation pipe e rate limiting no gateway.
- Credenciais externas criptografadas no backend e nunca retornadas ao frontend.
- Webhooks validam assinatura e sao idempotentes.
- Logs estruturados nao podem conter senhas, tokens ou dados completos de cartoes.
- Auditoria grava acesso administrativo e alteracoes sensiveis.
