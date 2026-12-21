# Status — Plano margem SQL (docs/plano-margem-sql.md)

Última atualização: 2026-12-19

## Progresso

- [x] **F0 — Baseline**: suíte atual verde (39 arquivos, 375 testes em
  2026-12-19) antes de qualquer mudança. Casos existentes de
  `tests/unit/order-margin.test.js` e `order-margins-*.test.js` são a
  referência de comportamento.
- [x] **F1 — Centavos nos lançamentos diários** (migration 021): `amount_cents`/`refund_cents` em `sales`/`returns`, backfill + escrita dupla (REAL preservado), leitura preferindo centavos. Teste: `tests/unit/daily-cents-migration.test.js`.
- [x] **F2 — Colunas materiais em Pedidos e margens** (migration 022): colunas resolvidas em `om_orders`, preenchidas na importação e ao salvar custos (com os overrides já salvos na reimportação); backfill direto do payload na migration + `scripts/backfill-om-margem.cjs` para os resolvidos. Teste: `tests/unit/om-materialized-view.test.js`.
- [x] **F3 — View `v_order_margin`** (migration 023): soma inteira sobre as colunas materiais; elegibilidade/pendência na própria view. `om_order_charges` fica fora da soma (trilha da planilha, já refletida na tarifa resolvida — somar duplicaria).
- [x] **F4 — Leitura pela view** (rotas de order-margins): `OM_MARGIN_SOURCE=calc|view|compare` em `order-margins.service.js`; padrão `calc` (comportamento atual preservado). Teste: `tests/api/om-margin-view.test.js` (mesmos números do calc: 3700/37%).
- [ ] **F5 — Rodar em paralelo** (flag `OM_MARGIN_SOURCE`) — infra pronta (`compare` loga divergências uma vez por pedido); falta o período de uso real.
- [ ] **F6 — Corte** (remover cálculo de leitura)
- [ ] **F7 — Backup completo** `om_*`/`ra_*` (opcional, P0)

## Próxima ação

**F5 — Paralelo em produção** (dono): rodar o Kanri com
`OM_MARGIN_SOURCE=compare` por ~2 semanas e acompanhar os logs
`[om-margin-divergence]`; divergência encontrada se corrige na escrita
(F2), nunca na view. Antes disso, rodar o backfill uma vez
(`node scripts/backfill-om-margem.cjs`) para as bases antigas ganharem
as colunas materiais. Sem divergências por 2 semanas → **F6** (trocar o
padrão para `view` e remover o calc de leitura).

Em paralelo, **F7** (backup completo `om_*`/`ra_*`) é independente e é o
maior risco atual de perda de dados — pode ser feita antes do F6.

## Feito nas F1–F4 (arquivos)

- Migrations: `021_daily_cents.js`, `022_om_materialized.js`,
  `023_order_margin_view.js`.
- Escrita diária com centavos: `state.service.js`,
  `state.patch.service.js`; leitura preferindo centavos:
  `state.read.service.js`.
- Escrita OM materializada + leitura por flag:
  `order-margins.service.js`; script `scripts/backfill-om-margem.cjs`.
- Testes novos: `tests/unit/daily-cents-migration.test.js`,
  `tests/unit/om-materialized-view.test.js`,
  `tests/api/om-margin-view.test.js` (381 testes no total, verdes).

## Notas

- Decisão de arquitetura: resolver na escrita, ler pelo SQL (ver plano).
- Migrations são aditivas; rollback = ignorar colunas/view novas.
