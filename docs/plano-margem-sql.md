# Plano: margem certa no Kanri (fonte única de cálculo)

Objetivo: a margem por pedido deixar de ser recalculada no cliente/serviço
a cada leitura e passar a existir **uma vez**, de forma auditável, como no
dash_seller/newdash (`v_pedido_margem`) — sem trocar a stack do Kanri
(Node vanilla + libSQL + Electron continuam).

## Diagnóstico (estado atual)

- `om_orders` e `om_order_costs` guardam o pedido/custos como **JSON em
  `payload`** (migrations 017/019); `date_created` e `platform_key` são as
  únicas colunas consultáveis.
- O cálculo vive em `src/services/order-margin.calc.js`: precedência
  manual → planilha/billing → perfil da plataforma → catálogo
  (`choose()`), estimativas de perfil (`profileEstimates`), charges e
  créditos. Roda a cada listagem; cada tela que monta total pode divergir.
- Lançamentos diários (`sales.amount`, `returns.amount`) são **REAL
  (float)** na migration 001 — a margem por pedido já é centavos, o diário não.
- Consequências já sentidas: nenhuma tentativa anterior de margem
  "fechou" (float + regra duplicada + imposto embutido na tarifa ML
  somado duas vezes em alguns caminhos).

## Decisão de arquitetura

**Resolver na escrita, ler pelo SQL.** A lógica de precedência
(perfil/catálogo/planilha) continua em JS, mas roda **uma vez** ao
importar/salvar o custo e persiste o resultado em colunas inteiras.
A leitura (lista, totais, relatório) usa uma **view** com aritmética pura
sobre essas colunas. Motivo: expressar perfil+catálogo em
`json_extract` na view seria ilegível e frágil; materializar na escrita
mantém o JS onde ele é bom (regras) e o SQL onde ele é bom (soma única).

## Fases

### F0 — Baseline (congelar o comportamento atual)
- Levantar os casos de `tests/unit/order-margin.test.js` e
  `order-margins-*.test.js` como suíte dourada; registrar os totais atuais
  de uma base real (backup de produção) por plataforma/mês.
- Critério de aceite: suíte verde sem alteração; números gravados para
  comparação nas fases seguintes.

### F1 — Centavos nos lançamentos diários
- Migration `021_daily_cents`: `sales.amount_cents`,
  `returns.amount_cents` (INTEGER), backfill `round(amount*100)`.
- Escrita dupla em `state.patch.service.js`/`state.service.js`
  (grava REAL e centavos); leitura prefere centavos com fallback.
- API continua falando em reais na borda (converte centavos→reais só na
  serialização), então o frontend não muda nesta fase.
- Aceite: nenhum total diário muda além de ±0,01 de arredondamento;
  testes de `state`/`sales.calc` verdes.

### F2 — Colunas materiais em Pedidos e margens
- Migration `022_om_materialized`: em `om_orders`, colunas
  `gross_cents`, `seller_discount_cents`, `fee_cents`, `shipping_cents`,
  `tax_cents`, `product_refund_cents` (todas nullable = desconhecido);
  em `om_order_costs`, `product_cost_cents`, `packaging_cents`,
  `other_cents`, `ads_cents`, `affiliate_cents` (overrides manuais).
- `order-margins.service.js`: ao importar/atualizar, roda o `choose()`
  atual **uma vez** e persiste as colunas (payload continua gravado para
  compatibilidade e para a Fase 5 poder recalcular).
- Backfill: script sobre os payloads existentes recomputando com o
  `order-margin.calc.js` atual e preenchendo as colunas; linhas sem
  campo no payload antigo ficam `NULL` (= pendente, nunca zero inventado).
- Aceite: para toda a base de teste, colunas == resultado atual do calc;
  reimportar o mesmo arquivo não muda as colunas (idempotência).

### F3 — View `v_order_margin`
- Migration `023_order_margin_view`: view sobre
  `om_orders LEFT JOIN om_order_costs` + soma de `om_order_charges` por
  pedido, com a fórmula (tudo inteiro):
  `resultado = gross - seller_discount - fee - shipping - product -
  packaging - tax - ads - affiliate - other - product_refund
  - charges(sum) + credits(sum)`;
  `margem_pct` só quando elegível (status pago + BRL, mesma regra atual);
  coluna `pendente` quando algum custo exigido é `NULL`, pedido
  selecionado sem charge, ou `returnState = in_progress` (campos do
  payload via `json_extract` apenas para status/currency/returnState).
- Imposto embutido na tarifa ML continua **não somado** (a coluna
  `tax_cents` já nasce 0 nesses casos, definido na escrita — F2).
- Aceite: os 4 exemplos numéricos de `margem_exemplos.sql` do newdash,
  adaptados aos campos do Kanri, batem ao centavo na view.

### F4 — Leitura pela view
- `order-margins.service.js`: listagem, totais e detalhe passam a ler da
  view (aliases mantêm `resultCents`, `marginPercent`, `pending` etc. —
  contrato com o frontend inalterado).
- `order-margin.calc.js` fica restrito ao caminho de **escrita**
  (importação/resolução); nenhum caminho de leitura o chama.
- Aceite: respostas da API idênticas às da F0 (a menos dos casos que a
  F0 provou estarem errados, documentados um a um); cobertura ≥ limites
  atuais do `vitest.config.js`.

### F5 — Rodar em paralelo (1 mês de uso real)
- Flag `OM_MARGIN_SOURCE=view|calc` (env): endpoint interno compara os
  dois resultados por pedido e loga divergências (sem trocar a resposta).
- Conferência por amostragem contra a planilha da plataforma
  (mesma prática do plano de produção do dash_seller).
- Aceite: zero divergência por 2 semanas ou divergências todas
  explicadas e corrigidas na escrita (F2), nunca com ajuste na view.

### F6 — Corte e limpeza
- Remover o caminho `calc` de leitura e a flag; a view vira a única fonte.
- `summary`/README: seção "Pedidos e margens" passa a descrever a view;
  registrar que payloads antigos sem campos materiais ficam pendentes até
  reimportação.
- Rollback até aqui: flag (F5) ou reverter F4 por commit; migrations são
  aditivas (nenhum DROP de coluna), então o downgrade é projector a
  "ignorar colunas/view", sem perda de dados.

### F7 (opcional, P0 separado) — Backup completo
- Incluir `om_orders`, `om_order_costs`, `om_order_charges` e `ra_*` no
  backup JSON (hoje ficam fora). Independente da margem; pode ir antes
  ou depois, mas é o maior risco de perda de dados atual do Kanri.

## Riscos e cuidados

- **Payloads antigos heterogêneos:** campos ausentes viram `NULL` →
  pendente (semântica já existente), nunca zero.
- **Turso × arquivo local:** mesma SQL nas duas; testar a view nos dois
  (testes usam banco em memória via `tests/setup/test-db.js`).
- **Performance:** hoje cada listagem parseia JSON de todos os pedidos;
  com colunas + índices existentes (`idx_om_orders_platform_date`), a
  leitura vira agregação SQL — ganho esperado, medir com 15k pedidos.
- **Não reescrever o que está bom:** importadores, prévia/conflito,
  projeção e RA permanecem intocados; qualquer mudança neles é outro plano.

## Resumo de esforço

| Fase | Esforço | Risco |
|---|---|---|
| F0 baseline | S | baixo |
| F1 centavos diários | M | médio (escrita dupla) |
| F2 colunas materiais + backfill | M | médio (regra da escrita) |
| F3 view | M | baixo |
| F4 leitura pela view | M | médio (contrato da API) |
| F5 paralelo | calendário (1 mês) | baixo |
| F6 corte | S | baixo |
| F7 backup completo (opcional) | S/M | baixo |
