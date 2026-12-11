# Castro Pires — homologação da base original

Estado: configuração e proteção de inicialização implementadas; banco, migrations, seeds e aplicação ainda não executados em ambiente real. Não iniciar buffet/comandas até comprovar a base.

## Ambiente local

- Node.js 22 recomendado; PostgreSQL local na porta 5432.
- Criar no pgAdmin um banco **vazio**, UTF8, chamado **marmitaria_castro_pires_dev**, com proprietário da role local escolhida. Não reutilizar banco da marmitaria original. Preferir role própria; postgres apenas para desenvolvimento.
- Backend http://localhost:3333; frontend http://localhost:3000. Rotas originais sem /api/v1.
- Copiar .env.example para .env. Preencher DB_USER, DB_PASSWORD, JWT_SECRET, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD. Gerar segredo próprio: node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))". Nunca registrar valores ou versionar .env. Senha administrativa com pelo menos 12 caracteres e até 72 bytes.
- Não definir DATABASE_URL no setup local: o knexfile legado força SSL na conexão por URL.
- QZ_PRIVATE_KEY é opcional para testes sem impressão. Use novo par chave/certificado para impressão real; a chave original e workflow de backup não foram copiados.

## Inicialização (PowerShell)

```powershell
Copy-Item .env.example .env
# Preencha .env antes dos próximos comandos.
npm ci
npm test
npm run setup:local
npm run dev
```

Se .env já existir, não sobrescreva. Execute setup somente no banco vazio Castro Pires. O script valida ambiente/nome do banco e ausência de dados comerciais sem histórico, aplica migrations e executa seeds em uma transação com lock e checksum normalizado LF. A tabela seeds_executadas registra versões; reexecução pula as já aplicadas. Os seeds legados destrutivos 01, 02, 04 e 05 e o seed do admin 09 exigem o contexto de bootstrap. Não use npx knex seed:run diretamente. O seed 09 exige credenciais próprias, sem fallback fixo; somente esta cópia nova foi alterada. Não edite versões já aplicadas.

## Validação obrigatória

1. Executar npm run setup:local novamente e verificar que não há novos seeds. Conferir histórico knex_migrations e seeds_executadas. O teste unitário npm test cobre apenas as proteções de configuração, checksum e histórico, não o PostgreSQL.
2. Validar API em http://localhost:3333/keep-alive (conferir rota no código) e Swagger em /api-docs. Verificar banco ativo, CORS e sessão HttpOnly.
3. Iniciar frontend com .env.local próprio e testar login, permissões, cardápio, montagem de marmitas, produtos, pedidos de retirada/delivery e balcão, relatórios e Socket.IO com dados fictícios.
4. Confirmar ausência de pedidos duplicados em falha de rede. Não executar cobranças, impressões ou notificações externas reais. Validar QZ separadamente com nova configuração.
5. Registrar resultados concretos (unitários, integração, navegador) e regressões. Não confundir inspeção de código com homologação.

As dependências e o sistema original ainda não foram executados nesta sessão; é necessário ambiente local com PostgreSQL, acesso ao registry e navegador. Não vincular deploys ou backups existentes.
