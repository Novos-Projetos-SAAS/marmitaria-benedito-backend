# Benedito — MVP de Comandas

## Funcionalidades
- Abertura e consulta de comandas com número próprio.
- Lançamento de produto disponível (preço fixado pelo servidor) ou avulso (permissão específica).
- Estorno lógico e auditável dos itens.
- Fechamento com pagamento único e transação; comanda fechada é imutável.
- Autenticação por cookie, RBAC e cabeçalho Idempotency-Key em todas as operações de escrita.
- Não altera pedidos nem relatórios atuais.

## Instalação no ambiente local do Benedito
1. Faça backup do banco antes de atualizar.
2. Atualize o código para a branch feat/comandas-mvp (ou integre o PR).
3. Execute npm ci e npm test no backend.
4. Se estiver no banco local marmitaria_benedito_dev, sem DATABASE_URL e conforme o setup protegido, execute npm run setup:local.
5. Se usar DATABASE_URL (ex.: banco remoto de desenvolvimento), o setup:local é bloqueado intencionalmente. Após confirmar a string, o nome do banco e o backup, execute apenas npx knex migrate:latest no backend. A migration de comandas insere as novas permissões RBAC para instalações existentes.
6. Inicie backend e frontend com npm run dev em cada repositório.
7. Faça login no painel e abra /admin/comandas.
8. Não execute seed:run no banco existente: os seeds antigos podem apagar dados. Nunca execute reset de migrations.

## Rotas (todas autenticadas)
- GET /comandas?status=aberta|fechada — até 100 recentes
- GET /comandas/:id — detalhe e total
- POST /comandas — JSON nome_cliente, referencia (opcionais)
- POST /comandas/:id/itens/produto — JSON produto_id, quantidade
- POST /comandas/:id/itens/avulso — JSON descricao, quantidade, preco_unitario
- DELETE /comandas/:id/itens/:itemId — estorno
- POST /comandas/:id/fechar — JSON metodo_pagamento_id

As operações de escrita exigem cabeçalho Idempotency-Key único (16-128 caracteres, formato alfanumérico/underscore/hífen). Reutilizar a mesma chave somente ao repetir a mesma requisição após falha de rede. A interface usa UUID.

## Homologação
1. Abrir comanda, confirmar status e referência.
2. Lançar produtos, testar cálculo de quantidade x preço do banco.
3. Lançar consumo avulso com permissão e estornar um item.
4. Fechar com método ativo e verificar pagamento persistido.
5. Verificar que não é possível editar comanda fechada (HTTP 409).
6. Reenviar mesma requisição/chave e confirmar ausência de duplicação.
7. Tentar chave reutilizada em operação diferente (HTTP 409).
8. Usuário sem permissão recebe HTTP 403.
9. Conferir que pedidos e relatórios legados não sofreram alterações.

## Fora do escopo desta primeira etapa
Buffet por peso, prato do dia, pagamentos parciais, descontos, cancelamento, impressão e faturamento consolidado. O valor manual não calcula gramas. A consolidação financeira futura deverá considerar comanda_pagamentos sem contar o mesmo recebimento duas vezes.

Não houve execução contra o banco PostgreSQL do usuário nesta sessão.

## Network Error no navegador móvel

Requisições entre origens diferentes fazem preflight CORS. O Express deve aceitar Content-Type e Idempotency-Key (corrigido em src/app.js).
Se o frontend foi aberto no smartphone, localhost significa o próprio smartphone, não o computador que executa a API.
Para um teste em rede local, utilize o IP do computador e a mesma rede Wi-Fi; exemplos abaixo são placeholders:
- Frontend .env.local: NEXT_PUBLIC_API_URL=http://IP_DO_COMPUTADOR:3333
- Backend .env: ALLOWED_ORIGINS=http://IP_DO_COMPUTADOR:3000,http://localhost:3000
- Backend ligado na interface LAN, firewall liberando a porta 3333 apenas na rede privada.
- Reinicie backend e frontend após alterar .env; NEXT_PUBLIC_* é exposto ao browser no build.
- Confirme pelo smartphone que http://IP_DO_COMPUTADOR:3333/keep-alive responde; não use localhost no endereço da API do celular.
- Se o frontend estiver em HTTPS, a API também deve ser acessível em HTTPS; HTTP é bloqueado por mixed content.
- Em produção, configure TLS, domínio próprio e CORS restrito ao domínio do frontend; não use '*' nem exponha o backend local à internet.
- Login com cookie HttpOnly exige revisão de SameSite/Secure se frontend e backend estiverem em sites diferentes.

Em Android via IP da rede local (HTTP), crypto.randomUUID pode estar indisponível; o serviço frontend gera UUID v4 com crypto.getRandomValues como alternativa sem Math.random.


## Mesas e balcão (extensão incremental)

Migration: \`20261130000300_mesasevinculacao_comandas.js\`. Não edita migrations antigas. Cria \`mesas\`, adiciona \`comandas.mesa_id\` nullable e cria índice único parcial para impedir **mais de uma comanda aberta por mesa** (inclusive sob concorrência).

Rotas protegidas:
- GET \`/comandas/mesas\` (permissão \`comandas.listar\`): retorna mesas ativas e \`comanda_aberta_id\` quando ocupada.
- POST \`/comandas/mesas\` (permissão \`mesas.criar\`): \`{ "nome": "Mesa 01", "capacidade": 4, "descricao": "Janela" }\`, com \`Idempotency-Key\`.
- POST \`/comandas\`: recebe \`mesa_id\` opcional. Sem \`mesa_id\`, é atendimento **Balcão** (múltiplas comandas independentes). Com \`mesa_id\`, valida mesa ativa e impede segunda comanda aberta.

O status de ocupação é derivado da comanda aberta, não é persistido separadamente. Após pagamento e fechamento, a mesa fica livre imediatamente. Mesas não podem ser criadas com nomes duplicados sem diferenciação de maiúsculas/minúsculas.

Interface \`/admin/comandas\`: grid 50% Comandas / 50% Mesas em desktop, colunas empilhadas no celular. Botões “Abrir comanda” e “Adicionar mesa” abrem modais; detalhes, consumos e pagamento também abrem em modal, sem distorcer o grid principal. Inputs (42px), títulos (24px) e botões seguem o padrão do administrativo.

Checklist de regressão:
1. Cadastrar Mesa 01, verificar criação e impedimento de nome duplicado.
2. Abrir comanda na Mesa 01; estado ocupado e seleção de mesa desabilitada em nova comanda.
3. Tentar segunda comanda na Mesa 01: HTTP 409; permitir múltiplas comandas no Balcão.
4. Lançar consumos, fechar com pagamento único, confirmar mesa livre e nova ocupação permitida.
5. Conferir listagem de comandas antigas (mesa_id nulo) e ausência de alterações nos pedidos legados.
6. Verificar layout desktop, tablet e Android; navegação por teclado e fechamento dos modais.
7. Em banco existente com credenciais por URL, aplicar apenas migrations pendentes após backup. Não executar seeds legados destrutivos.
