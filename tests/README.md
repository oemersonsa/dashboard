# Testes

## Execução

- `npm test`: testes unitários e de API.
- `npm run test:e2e`: fluxos de interface no Chromium do Playwright.
- `npm run test:unit`: somente cálculos e utilitários.

Os testes de API e de navegador usam bancos SQLite locais isolados, independentes do banco
configurado no `.env`. Cada arquivo de API roda em um processo isolado. O servidor
do Playwright usa a porta 37171 e um banco novo a cada execução.

## Cenários cobertos

- Cálculos de vendas, precificação, metas e tendências.
- Formatação, períodos e exportação de relatórios.
- Cadastro, login, sessão, logout, alteração de senha e perfil.
- Persistência de plataformas, vendas, devoluções, meses, configurações e metas.
- Navegação, lançamento de vendas, devoluções e criação de mês pela interface.
- Indicador contínuo de meta e seleção do período da tendência.
- Projeções com histórico por plataforma, carregamento de seis meses sob demanda, consistência entre meta/gráfico/resumo e fechamento das devoluções no dia 9 seguinte (inclusive), sem alterar lançamentos.
- Digitação de valores na calculadora e troca de plataforma no ROAS, incluindo
  resultado numérico e margem impossível.
- Relatório, exportação de backup, importação por mesclagem ou substituição e
  preservação da sessão durante a importação.
- Persistência do nome de exibição após recarregar a página.
- Recuperação de alterações após falhas, reenviando a cópia correta quando há
  uma nova edição durante uma requisição.
- Conflito de versões no servidor, sessão expirada e isolamento entre usuários.
- Rejeição de backups inválidos e ausência de sessão nos arquivos exportados.
- Análise de devoluções: conclusão conservadora, venda de mês anterior, somente reembolso, pendências, cancelamentos, contestação e motivos sugeridos versus oficiais.
- Importação cruzada Shopee e modelo padrão: múltiplos itens, total repetido, valores ambíguos, resumos comerciais sem dupla contagem, CSV com acentos e exclusão de campos pessoais.
- API de análise: prévia sem gravação, reimportação idempotente, atualização por ID, conflito de versão, isolamento de usuário/loja/plataforma, paginação, exportação/reimportação JSON e exclusão sem alterar lançamentos.
- Navegador: uploads XLS/XLSX/CSV em worker, confirmação, filtros, evidências de origem, recarga, exportações, HTML escapado, proteção contra fórmulas no CSV e navegação/layout mobile (320–768 px). Fixtures são sintéticas em `tests/fixtures/returns-analysis.js`; arquivos privados não integram a suíte.
- Mercado Livre na análise: contratos sintéticos de claims/returns/reviews/shipments, recebimento no vendedor versus warehouse/triagem, reembolso antecipado, quantidade parcial, low cost, reabertura e motivos oficiais; valor do pedido não atribuído automaticamente ao caso. Fixtures em `tests/fixtures/returns-analysis-ml.js`.
- Checkpoints da API: buscas por criação/atualização, pedidos antigos, paginação e blocos, 429/permissão negada, retomada, idempotência, consolidação de referências provisórias, isolamento de contas/usuários, lease/versão/expiração e desconexão durante resposta em voo. A sincronização não é exposta na interface de devoluções; os testes cobrem os contratos do serviço. São simulações, não autorização ou validação financeira contra conta real.
- Vendas (lucro/margem por pedido): leitura da exportação de vendas em worker com prévia e confirmação, formato real do ML (tarifa/frete negativos, tarifa com impostos, bônus, pacotes rateados), adapter de pedidos/renda da Shopee e rejeição explicada do relatório de estatísticas, custos históricos por vigência, associação manual, margem sobre a receita líquida, reimportação sem duplicar, histórico de importações, filtros por meta/ordenação e isolamento por usuário.
- Importação unificada do Mercado Livre pela tela inicial: a mesma exportação atualiza vendas diárias, pedidos/margens e cria ocorrências de devolução/cancelamento para conferência, sem presumir retorno físico.
- Atualização das faixas do ROAS e preservação de taxas manuais.

## Execução automática

O arquivo `.github/workflows/tests.yml` executa cobertura e interface em Windows e
Linux a cada push ou pull request. Os relatórios ficam disponíveis como artefatos.
Os limites mínimos abrangem os módulos de cálculos, sincronização e validação de
backup: 80% de linhas e instruções, 75% de funções e 65% de ramificações. Esse
percentual não representa cobertura de todas as telas e APIs do aplicativo.

`npm ci` também prepara as cópias locais de Chart.js e html2canvas, com versões
fixas e suas licenças. Gráficos e exportação de imagens não dependem de um CDN.

Esses cenários não equivalem a cobertura total do aplicativo. A suíte de interface
executa um navegador; variações de dispositivos, outros navegadores e falhas de
rede ainda exigem cenários específicos.
