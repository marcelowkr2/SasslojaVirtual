# Integracoes

Pagamentos, frete e armazenamento serao implementados como adaptadores com interface comum. Cada adaptador recebe credenciais por ambiente ou por configuracao criptografada da empresa.

Integracoes reais nao sao simuladas na fase atual. Dependencias externas exigem credenciais e webhooks validos.

A Fase 3 gera faturas internas pendentes para planos pagos, sem registrar pagamento como recebido. Renovação automática, reprocessamento e confirmação de faturas aguardam gateway e webhooks reais.

## Adaptadores planejados

- Pagamentos: Mercado Pago, PagBank, Pagar.me e Stripe
- Frete: Correios, Melhor Envio e transportadoras
- Midia: S3 compativel ou Cloudinary
