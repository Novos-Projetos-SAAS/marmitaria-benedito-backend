# Castro Pires — Marmitaria e Lanchonete

Use banco e credenciais exclusivos. Para [homologação local](docs/HOMOLOGACAO_LOCAL.md), o banco é `marmitaria_castro_pires_dev`. O primeiro provisionamento termina com a loja fechada e os tamanhos de exemplo inativos. Revise preços e disponibilidade no painel antes de abrir a loja. Execuções posteriores preservam essas escolhas.

O cadastro público só exibe os contatos quando o nome fantasia contém “Castro Pires”. Confira também o telefone com DDD, o endereço e as origens permitidas. A configuração da empresa no painel continua acessível aos usuários autorizados.

## Deploy na Render (Neon)

Configure `NODE_ENV=production`, `DATABASE_URL` do banco exclusivo da Castro Pires, `JWT_SECRET` (pelo menos 32 bytes) e `ALLOWED_ORIGINS` com a origem do frontend. Para um banco novo, configure também `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (12 caracteres ou mais, até 72 bytes) e opcionalmente `SEED_ADMIN_NAME`.

- Build: `npm ci`
- Pre-deploy (quando disponível): `npm run db:deploy`
- Sem pre-deploy: Build `npm ci && npm run db:deploy`
- Start: `npm start`

O script aplica migrations e seeds pendentes com checksum e transação. As seeds de bootstrap só rodam em banco sem dados nas tabelas protegidas; não são reexecutadas após inicialização. Se um banco legado já possui dados, mas não possui histórico de seeds, o modo completo é bloqueado. Após confirmar que esse banco já foi provisionado, use `DB_DEPLOY_MODE=migrations-only` para aplicar somente migrations sem executar seeds legadas. Não use esse modo para banco novo. A adoção de histórico legado exige procedimento separado, sem inventar checksums.

Consulte `npm run db:migrate:status` e `npm run db:seed:status`. Os comandos de deploy são exclusivos de produção; o desenvolvimento local continua usando `npm run setup:local`. Não execute `knex seed:run` diretamente. O banco Neon deve estar acessível ao serviço Render. Não exponha credenciais nos logs.
