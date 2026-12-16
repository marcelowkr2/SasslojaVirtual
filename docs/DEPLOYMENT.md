# Implantacao

## Desenvolvimento

Docker Compose executa PostgreSQL, Redis e API Gateway.

```powershell
Copy-Item .env.example .env
npm run docker:up
```

## Producao

Cada servico deve ser construído como imagem Docker separada. Banco e Redis podem usar instancias gerenciadas ou clusters. Servicos read/write e frontends podem escalar horizontalmente por estado externo.

Antes da producao:

- configurar secrets em um secret manager
- habilitar TLS no gateway e balanceador
- configurar backups e retencao do PostgreSQL
- configurar Redis com persistencia ou instancia gerenciada
- executar migrations antes ou junto da nova versao
- configurar logs, metricas e tracing
