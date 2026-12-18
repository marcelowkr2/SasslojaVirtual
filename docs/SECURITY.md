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
- O primeiro superadministrador e inicializado somente com `SUPERADMIN_BOOTSTRAP_TOKEN`, por uma rota autenticada e de uso único. O token não deve ser enviado em query string nem mantido configurado após o bootstrap.
- Papéis globais são incluídos no JWT assinado e propagados pelo Gateway em header interno; headers equivalentes enviados pelo cliente nunca são aceitos.
- Uploads de imagem passam pela autenticação e autorização do catálogo, aceitam somente PNG/JPEG/WebP validado por assinatura e têm limite de 5 MB; credenciais S3 ficam apenas nos serviços.
- O bucket de imagens permite leitura pública dos objetos, não listagem nem upload anônimo; não use esse bucket para arquivos privados.
