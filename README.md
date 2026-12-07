# Kanri

Painel de gestão de vendas para marketplaces, com lançamentos por plataforma, pedidos, devoluções, metas, projeções, análises e ferramentas de precificação. A mesma aplicação funciona no navegador e em uma janela desktop com Electron.

O nome do pacote permanece `dashboard-vendas`, atualmente na versão `5.0.0`.

[Aplicação web](https://dashboard-ldb7.onrender.com) · [Reportar problema](https://github.com/oemersonsa/dashboard/issues)

## Funcionalidades

### Hub e navegação

- Tela inicial com resumo do mês, vendas, pedidos, devoluções, progresso da meta e dias lançados.
- Menu lateral com áreas de vendas, análises, gestão e ferramentas.
- Seleção de mês e ano, criação e exclusão de períodos e persistência da aba selecionada.
- Atalhos para registrar vendas e importar planilhas no hub; URLs por área, com suporte ao botão Voltar do navegador.
- Interface responsiva, navegação por teclado, indicadores de carregamento e mensagens de resultado.
- Identidade visual com fundo azul escuro, cartões de indicadores e ações em ciano; menu compartilhado entre painel, início e conta.
- Tema escuro por padrão, com opções claro e automático em Minha conta → Aparência. A escolha fica salva no navegador.

### Conta e autenticação

- Cadastro e login por usuário e senha, com senha mínima de 12 caracteres.
- Senhas armazenadas com hash `scrypt` e salt; usuários e sessões persistidos no banco.
- Sessões com validade de um ano e token guardado no navegador para manter o acesso.
- Perfil com nome de exibição e foto em PNG, JPEG ou WebP, redimensionada pela interface.
- Troca de senha com verificação da senha atual e invalidação das sessões anteriores.
- Botão de mostrar/ocultar a senha no login e ao definir uma nova senha, para conferir a digitação.
- Código de recuperação de uso único, gerado em Minha conta → Segurança. A recuperação redefine a senha, emite um novo código e encerra as sessões antigas.
- Script local `npm run reset-password -- <usuario>` para redefinir a senha quando o código de recuperação não foi configurado.
- Dados de negócio separados por usuário e rota de compatibilidade para migração de acesso local.

### Plataformas

- Cadastro e edição de nome, sigla e cor, com sugestão de paleta.
- Ícones para marketplaces conhecidos, como Mercado Livre, Shopee, Shein, Magalu, Nuvem Shop, TikTok, Kwai e Amazon.
- Arquivamento e reativação de plataformas, preservando o histórico.
- Plataformas personalizadas para outros canais de venda.

### Vendas, pedidos e devoluções

- Lançamento diário de valores e quantidade de pedidos por plataforma.
- Prévia do total antes de registrar, escolha explícita entre adicionar e substituir os campos preenchidos, e opção de desfazer a última alteração. Campos vazios preservam os valores existentes.
- Entradas monetárias brasileiras, incluindo `1.234,56`, com validação; edição da tabela com Enter para confirmar e Escape para cancelar.
- Rascunhos de lançamentos mantidos por usuário durante a sessão do navegador.
- Registro de devoluções por plataforma no período selecionado.
- Visão geral com vendas brutas, vendas após devoluções, pedidos, ticket médio, participação das plataformas e acompanhamento da meta.
- Tendência na visão geral por mês selecionado ou 30 dias corridos, com agrupamento diário, semanal, quinzenal ou mensal.
- Análise de vendas unificada, única tela de evolução: período (mês escolhido na lista, últimos 7, 30, 90, 180 ou 365 dias, ou intervalo personalizado), agrupamento diário, semanal, mensal ou automático, gráfico por plataforma com linha de comparação, KPIs, participação, desempenho por plataforma e detalhamento por período. Exportação em CSV.
- Comparação com o período anterior equivalente ou com um mês específico e edição dos dias do mês no mesmo fluxo, pelo botão **Editar dias**.
- As antigas telas de vendas diárias, semanas, plataformas, comparativo e tendência foram consolidadas na análise; rotas e links antigos redirecionam para ela.

**Vendas após devoluções** correspondem às vendas descontadas das devoluções. Esse indicador não desconta todos os custos, impostos e tarifas do negócio e não representa lucro.

### Análises e tendências

- Uma única tela de análise por plataforma ou consolidada, no mês selecionado, nos últimos 30, 90, 180 ou 365 dias, ou em intervalo personalizado.
- Indicadores de vendas, devoluções, pedidos, ticket médio, média diária e variação contra o intervalo anterior ou contra um mês escolhido.
- Gráfico por plataforma, participação, tabela de desempenho e detalhamento agrupado por dia, semana ou mês.
- Meses em andamento usam do dia 1 até hoje; a comparação com o mês anterior usa o mesmo número de dias já transcorridos, limitado ao tamanho do mês.
- Devoluções diárias respeitam o intervalo; devoluções mensais sem data são estimadas proporcionalmente às vendas do período.
- O botão **Editar dias** abre a tabela editável do mês sem sair da análise.

### Análise de devoluções

Em **Análises → Devoluções**, importe e cruze arquivos da mesma loja sem modificar os lançamentos, metas ou projeções do dashboard.

1. Cadastre a plataforma, abra **Importar relatórios** e identifique a loja. Use a mesma identificação nas próximas importações; maiúsculas e acentos são normalizados na chave da loja.
2. Para Shopee, selecione os relatórios de **pedidos**, **cancelados**, **devoluções/reembolsos detalhados** e **estatísticas da loja** (abas Pedido Feito / Produto Pago). É possível importar em lotes separados e incluir pedidos de meses anteriores para resolver cruzamentos. O relatório Minha Renda e credenciais de desenvolvedor não são necessários.
3. Confira a prévia e confirme. Os identificadores são atualizados, não somados novamente; registros ausentes no novo arquivo permanecem na base. Use os relatórios mais recentes. Se outra sessão alterar a base após a prévia, prepare uma nova conferência.
4. Escolha intervalo (até 367 dias), plataforma, loja e data de conclusão ou da venda. O padrão é a conclusão: a última data entre recebimento e reembolso. A comparação comercial segue a criação/pagamento do pedido, independentemente desse seletor.
5. Consulte produtos/SKU, motivos, evolução diária e detalhes de cada ocorrência, com arquivo, aba e linha de origem. A busca altera os rankings; o filtro de situação altera somente a lista de conferência. A conferência comercial não usa busca nem situação.

- **Critério principal:** status final reconhecido, solução de retorno e reembolso, reembolso datado, rastreamento concluído com data de entrega e nenhuma contestação indicada. Aprovação da solicitação ou valor preenchido, isoladamente, não comprovam uma devolução física finalizada.
- **Categorias separadas:** devolução física finalizada, apenas reembolso, retornada/pendente de validação, em andamento, solicitação cancelada/rejeitada e conferir/contestação. Não reconhecidos ficam para conferência, nunca presumidos como finalizados.
- Casos, pedidos únicos e unidades são distintos. O reembolso total de um caso com vários itens é contado uma vez; valores diferentes entre itens ficam pendentes, sem rateio presumido. A exportação CSV informa o valor do caso apenas na primeira linha.
- Produtos agrupam por SKU principal (ou nome quando ausente); a visão alternativa agrupa por SKU de variação. Lojas e plataformas não têm seus SKUs misturados. Motivos **oficiais** ficam separados das categorias **sugeridas** por regras nas observações; as sugestões exigem conferência humana e não afirmam defeito ou responsabilidade.
- A tabela comercial preserva quantidades, vendas e cancelamentos do relatório e seus comparativos com o detalhe. Cobertura incompleta é sinalizada. Subtotal de produtos, métrica comercial e reembolso informado são conceitos diferentes: divergências não são ajustadas artificialmente nem consideradas conciliação financeira.
- Outras plataformas usam o **modelo CSV padrão** baixado na página (reais, uma linha por item, IDs como texto, datas `AAAA-MM-DD` ou `DD/MM/AAAA`). O painel de vendas da Shopee (abas Pedido Feito / Produto Pago) é reconhecido automaticamente. Mercado Livre também pode usar a API, conforme abaixo.
- Arquivos são lidos em Web Worker no navegador: até 20 por lote, 10 MB por arquivo e 30 MB no total; o envio dos campos extraídos é limitado a 4 MB por lote, e a base tem limite de 15.000 registros por loja. Colunas de compradores, documentos e endereços não são enviadas. Detalhes pessoais detectados nas observações são omitidos; esse filtro é heurístico, não uma garantia de anonimização de qualquer texto livre. Evite inserir dados pessoais no modelo.
- Use **Exportar base JSON** para preservar/reimportar a base inteira da loja selecionada; **Exportar ocorrências CSV** exporta o filtro. A base da análise **não está incluída no backup JSON dos lançamentos**. A exclusão da base afeta apenas a loja selecionada e preserva o dashboard.

A migration **014** cria `ra_scopes`, `ra_records` e `ra_imports`, isolados por usuário, chave estável da plataforma e loja. Ela roda ao iniciar o servidor ou com `npm run db:migrate`; o build configurado da Vercel também executa migrations. Saves e reimportações dos backups de negócio não apagam esses dados. As rotas autenticadas usam `/api/return-analysis` (consulta, prévia, confirmação, exportação e exclusão). Esta análise não aplica a janela de fechamento até o dia 9 às ocorrências nem transfere lançamentos entre meses automaticamente.

#### Mercado Livre pela API

1. Em **Conexões**, autorize a conta com acesso a pedidos e pós-venda. Na análise, abra **Sincronizar Mercado Livre**, selecione a conta conectada, a plataforma de destino e um intervalo de até **93 dias**.
2. Clique em **Consultar e preparar prévia**. A busca percorre blocos de até 31 dias, com páginas de 50 pedidos/reclamações. Consulta pedidos por criação e reclamações por **criação e última atualização**; isso permite descobrir reclamações antigas movimentadas no intervalo. Casos já importados são reconsultados e pedidos antigos vinculados são buscados por ID.
3. Confira os novos registros, atualizações, classificações e pendências; só então clique em **Confirmar na análise de devoluções**. Não há atualização automática nem alteração dos lançamentos de vendas, margens ou sincronizações existentes. Repetir a consulta atualiza IDs sem duplicar; reclamações distintas referentes à mesma devolução/pedido são consolidadas.
4. É possível **pausar/continuar**, recarregar e retomar o checkpoint por até uma hora. Em caso de limite de requisições, aguarde um minuto e continue. Consultas incompletas não têm prévia aplicável. Reconexão da conta invalida o checkpoint; descarte e reinicie. Alterações da base depois da prévia exigem outra conferência. Para mudar o período de uma consulta em andamento, descarte-a primeiro.

**Prova de conclusão:** reclamações encerradas, devolução com status `delivered`, data de encerramento, dinheiro com status `refunded`, quantidade e anúncio/variação associados, recebimento final datado e ausência de revisão/contestação pendente. O campo `refund_at=shipped` indica o momento previsto para reembolsar, não comprova recebimento. Uma primeira perna entregue no warehouse, com outra perna pendente para o vendedor, não é considerada finalizada; restock no Mercado Livre exige revisão final compatível. `low_cost` com reembolso confirmado e sem envio físico fica em **Apenas reembolso**. Status desconhecidos, quantidades ambíguas ou evidências indisponíveis ficam fora do ranking finalizado.

O encerramento da devolução **não é uma data de crédito/reembolso financeiro**. O valor de reembolso total dos pagamentos do pedido pode incluir frete ou outros casos: aparece separadamente no detalhe e na conferência operacional, sem rateio ou atribuição automática ao caso. Por isso, o valor de cada devolução da API pode aparecer como pendente (`—`). A API não substitui as estatísticas comerciais da Shopee nem promete igualdade com o painel do Mercado Livre. Motivos são mantidos pelo código e descrição oficiais; não são consultadas mensagens de compradores.

A migration **015** adiciona `ra_ml_runs` e `ra_ml_stage` para checkpoints sem tokens, compradores ou endereços. A loja tem chave estável `ml-<sellerId>`, independentemente do apelido. Desconectar elimina os checkpoints daquela conta, mas preserva a análise já confirmada e seu backup JSON. Limites: 9.950 resultados por busca/bloco, até 2.000 reclamações em um checkpoint, 15.000 registros na base de cada loja. Casos fora da cobertura inicial precisam de intervalo ampliado; dados confirmados são snapshots e devem ser atualizados manualmente.

Referências dos contratos: [reclamações](https://developers.mercadolivre.com.br/pt_br/gerenciar-reclamacoes), [devoluções e revisões](https://developers.mercadolivre.com.br/pt_br/gerenciar-devolucoes) e [envios](https://developers.mercadolivre.com.br/pt_br/gerenciamento-de-envios). Os testes usam respostas sintéticas; permissões e respostas reais dependem da conta e da aplicação autorizada.

### Metas e projeções

- Meta mensal configurável, acompanhada no hub, na visão geral e na área de projeção.
- Progresso, alertas de risco, projeção de fechamento e média diária necessária para atingir a meta.
- Projeções de vendas e pedidos por plataforma combinam o ritmo atual com até seis meses anteriores cadastrados, com peso maior para os recentes (decaimento de 0,75 por mês disponível). O peso do ritmo atual cresce conforme o corte dos lançamentos avança no mês. Dias corridos até o último registro, inclusive dias zerados, evitam inflar a média em intervalos sem vendas. Após a virada, vendas e pedidos permanecem nos valores registrados.
- Mercado Livre e Shopee, incluindo lojas adicionais identificadas pelo nome ou chave, têm fechamento das devoluções no **dia 9 do mês seguinte, inclusive**; outras plataformas fecham no último dia do mês. A partir do dia 10, a projeção desses canais usa somente as devoluções registradas. Essa janela é uma regra deste relatório, não uma garantia sobre os critérios oficiais dos marketplaces.
- Devoluções projetadas somam o valor já registrado a uma reserva: `vendas projetadas × taxa histórica final × fração restante da janela`. A taxa pondera os valores de vendas/devoluções dos meses cujo prazo já terminou, separadamente por plataforma. Reembolsos diários importados e ajustes mensais entram uma única vez. Sem histórico, extrapola-se o ritmo registrado até o fechamento; sem dados, não se inventa uma taxa.
- A tela separa devoluções registradas, reserva restante, parcela estimada para os dias 1–9 e resultado previsto após devoluções. Metas e alertas usam a mesma projeção. O histórico necessário é carregado sob demanda, sem exigir a abertura manual de cada mês.
- **Aproximação:** não há datas de recebimento nem snapshots da evolução das devoluções. A reserva assume distribuição uniforme na janela, não aprende o atraso real e depende de históricos completos e valores atuais atualizados. Devoluções de outubro recebidas até 9 de novembro precisam estar registradas em outubro; a projeção não move nem altera lançamentos de novembro automaticamente.
- Gráfico acumulado de vendas após devoluções, comparado com a meta e a projeção até o fechamento. Após a virada, a curva projetada só desconta a reserva de devoluções, sem criar vendas para o mês anterior. Ajustes manuais mensais são distribuídos proporcionalmente às vendas na visualização; reembolsos diários preservam a data do lançamento, que não representa necessariamente o recebimento da devolução.

### Calculadora de preço

- Simulação por margem percentual ou lucro desejado em reais.
- Custos de produto, embalagem, extras e subsídio de frete; impostos e reserva para devoluções.
- Perfis de tarifas por plataforma, incluindo comissão, transação, taxa fixa e frete adicional.
- Cadastro de produtos com nome, SKU e custo, para reutilizar nas simulações.
- Comparação de preço ideal e preço informado manualmente.

Os perfis iniciais de tarifas são estimativas editáveis. Ajuste os valores às condições da sua conta antes de usar os resultados.

### Calculadora de ROAS

- Simulação por pedido considerando preço, custo, comissão, tarifa fixa, impostos, outros custos e margem desejada.
- Contribuição antes de anúncios, verba máxima por pedido, ROAS mínimo e ROAS de equilíbrio.
- Aproveitamento das tarifas da plataforma selecionada, com opção de informar taxas manualmente.
- Tratamento de faixas de preço e indicação de margem inviável.

### Importação de planilhas

- Leitura de arquivos `.csv`, `.xlsx` e `.xls`, com seleção de aba, período de destino e mapeamento de colunas.
- Leitura e consolidação da planilha em Web Worker, com indicação de progresso e cancelamento ao fechar a janela. Datas textuais do CSV são preservadas sem conversão automática para o formato americano.
- Prévia dos dados e conflitos antes de confirmar a importação.
- Opção de ignorar ou substituir valores já existentes por plataforma e data.
- Reconhecimento de exportações da Shein, do Mercado Livre, da TikTok, da Nuvemshop, da Magalu e do painel de vendas da Shopee; nessas planilhas o Kanri identifica sozinho as colunas de vendas, pedidos, devoluções e cancelamentos e monta a prévia, sem mapeamento manual.
- Shein: cálculo bruto por preço × quantidade, contagem de pedidos por número e identificação de devoluções/cancelamentos pelo status.
- Mercado Livre: receita por produtos ou preço × unidades quando necessário; conciliação de resumos de pacotes com os itens do mesmo horário; reembolsos a partir da coluna de cancelamentos e reembolsos.
- TikTok: vendas por `SKU Subtotal After Discount`, pedidos únicos por `Order ID` (itens do mesmo pedido são consolidados) e devoluções/cancelamentos por `Order Refund Amount`. Datas no formato americano são convertidas e valores ausentes não são estimados.
- Nuvemshop: exportação CSV com uma linha por item. Vendas brutas = Subtotal dos produtos menos o `Desconto` do pedido, sem frete; pedidos únicos por `Número do Pedido` (itens do mesmo pedido são consolidados); devoluções/cancelamentos por `Estorno`, incluindo a data de estorno e o status do pedido. Valores ausentes não são estimados.
- Magalu: usar o **relatório de pacotes** (uma linha por pacote), não o relatório de pedidos. Vendas brutas = valor total dos produtos do pacote menos o desconto, sem frete; pedidos únicos por `Número do pedido` (pacotes do mesmo pedido são consolidados); cancelamentos/devoluções pelo status e valor dos produtos dos pacotes correspondentes. O relatório de pedidos mistura frete ao valor bruto e não separa o desconto, por isso é recusado no fluxo de vendas.
- Shopee: painel de vendas com vendas de `Vendas (BRL)`, pedidos de `Pedidos`, cancelamentos de `Vendas Canceladas` e devoluções/reembolsos de `Vendas Devolvidas / Reembolsadas`. A linha de resumo mensal é ignorada. A aba **Produto Pago** (somente pedidos pagos, sem os cancelados antes do pagamento) é a preferida quando o arquivo traz as duas; **Pedido Feito** fica como alternativa e inclui pedidos cancelados antes do pagamento. Importe apenas uma das abas por mês para não duplicar os valores.

O fluxo de planilhas usa arquivos fornecidos pelo usuário. Para exportações reconhecidas, a plataforma correspondente deve estar cadastrada e ativa; confira a prévia e as regras exibidas antes de aplicar. A conexão pela API do Mercado Livre está disponível separadamente em Minha conta.

### API do Mercado Livre

- Minha conta → Mercado Livre: conexão por OAuth Authorization Code com PKCE S256, estado de uso único e cookie HttpOnly para vincular o retorno ao navegador.
- Tokens criptografados com AES-256-GCM no banco, separados por usuário. Access tokens e refresh tokens não são enviados ao frontend nem incluídos nos backups de negócio.
- Renovação de tokens com bloqueio compartilhado no banco para evitar o uso simultâneo do mesmo refresh token entre instâncias.
- Sincronização manual de pedidos/vendas e de reclamações/devoluções, em consultas separadas por data de criação. Intervalos de até 31 dias, em UTC−03:00; páginas de 50 registros e até 9.950 resultados por consulta. Reduza o intervalo para volumes maiores.
- Atualização pelo identificador do recurso: repetir a sincronização atualiza o registro existente. A atualização diária opcional revisa os últimos 31 dias. Para acompanhar mudanças em pedidos mais antigos, sincronize novamente seu intervalo de criação. Não há processamento de notificações/webhooks.
- Lista paginada com status, itens, SKU, valor dos produtos e reembolsos informados pelos pagamentos. Os totais consolidados somam somente BRL; valores individuais preservam a moeda do pedido. O total de produtos pagos considera apenas o status `paid` atual, sem descontar tarifas, custos ou impostos. Reembolsos podem incluir frete e não representam o valor exato de produtos devolvidos.
- Reclamações mostram referência e motivo; devoluções associadas permitem consultar status e rastreamento pelo endpoint v2 de pós-venda. Reclamações não são tratadas automaticamente como reembolsos.
- Após sincronizar todos os pedidos do intervalo, escolha a plataforma de destino e confira a prévia para atualizar o dashboard. Vendas brutas e quantidades incluem pedidos `paid` e `cancelled` em BRL, pelo dia de criação no horário de Brasília. A busca solicita explicitamente ambos os status. Pedidos originais desmembrados (`cancel_detail.code=pack_splitted`) são excluídos para não duplicar as vendas dos pedidos substitutos.
- O dashboard mostra **Devoluções e cancelamentos** juntos: um pedido cancelado entra no bruto e é descontado integralmente pelo valor dos produtos, uma única vez. Para pedidos ainda `paid`, o reembolso informado nos pagamentos é limitado ao valor dos produtos; como pode incluir frete, recebe aviso de estimativa na prévia e na descrição da atualização diária. Uma reclamação ou pedido de devolução aberto, sem reembolso financeiro, não gera desconto por si só. Não há promessa de igualdade com métricas comerciais que usem descontos promocionais ou critérios de período diferentes.
- A confirmação substitui vendas, quantidades e descontos diários da plataforma escolhida no intervalo. O bruto não é reduzido antes da importação: `saldo = bruto − devoluções/cancelamentos da API − ajustes manuais mensais`. Outras plataformas e datas são preservadas. Os descontos da API são salvos em `sales.refund_amount`, expostos como `refunds_<plataforma>` em cada dia e incluídos no backup, na normalização e nos salvamentos completos/parciais. Isso evita acumular novamente o desconto em sincronizações repetidas e permite corrigir só o intervalo consultado.
- A aba Devoluções permite **ajustes manuais adicionais** e exibe o total diário importado separadamente. Não preencha manualmente um reembolso já importado: os ajustes mensais continuam sendo somados aos descontos da API. Em comparações parciais, os valores da API usam as datas reais das vendas; apenas os ajustes manuais mensais são distribuídos proporcionalmente.
- Apenas sincronizações completas podem ser aplicadas. Se os pedidos, a plataforma ou os lançamentos mudarem após a prévia, a gravação é rejeitada e uma nova prévia deve ser preparada. A atualização ocorre numa transação e altera a versão do estado para proteger outras sessões. Esta integração não executa cancelamentos, reembolsos ou revisões de devoluções no marketplace.

Para ativar a conexão:

1. Cadastre uma aplicação no [portal de desenvolvedores do Mercado Livre](https://developers.mercadolivre.com.br/), habilite PKCE e conceda os acessos de leitura a pedidos e pós-venda, com acesso offline para renovação.
2. Defina `ML_CLIENT_ID`, `ML_CLIENT_SECRET`, `ML_REDIRECT_URI` e `ML_TOKEN_ENCRYPTION_KEY` no ambiente do servidor (veja `.env.example`). A chave deve conter 32 bytes em base64; gere uma vez com `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` e preserve-a entre deploys. Alterar a chave exige reconectar as contas.
3. Cadastre exatamente a mesma redirect URI no portal: `https://seu-dominio.com/api/integrations/mercado-livre/callback`. `APP_ORIGIN` deve apontar para essa mesma origem. Use um domínio HTTPS estável para conectar contas reais; o backend também aceita HTTP em localhost para testes, sujeito às regras do portal. O fluxo começa e termina no mesmo navegador e origem. No Electron, use o modo web no domínio configurado para autorizar a conta.
4. Execute as migrations (`npm run db:migrate`; no servidor web também rodam ao iniciar), reinicie o servidor e abra Minha conta → Mercado Livre → Conectar.
   O botão permanece visível e desabilitado enquanto houver pendências. A tela informa as variáveis ausentes ou inválidas e as divergências entre a origem do app, o retorno OAuth e o endereço aberto no navegador, sem exibir segredos.
5. Selecione o intervalo e o tipo de consulta e clique em Sincronizar. Páginas concluídas permanecem salvas se uma consulta falhar. Se houver limite de requisições, aguarde um minuto e use Continuar sincronização na mesma tela; após recarregar a página, inicie novamente (os registros não duplicam).
6. Para atualizar os totais, selecione **Pedidos e vendas** e a **Plataforma de destino no dashboard**. Ao concluir a sincronização, a prévia aparece automaticamente se uma plataforma estiver selecionada. Também é possível usar **Prévia para o dashboard** para consultar o intervalo já sincronizado. Confira as substituições e clique em **Confirmar substituição no dashboard**; o app abre o mês correspondente com os novos totais. Apenas conectar a conta não importa vendas. Após a migration 012, sincronize os intervalos antigos novamente: snapshots anteriores não garantem a inclusão dos cancelados e não podem ser aplicados com a nova regra.

Desconectar remove credenciais, autorizações pendentes, configuração diária e histórico da API, preservando vendas já aplicadas ao dashboard. Para revogar a autorização no provedor, remova também a aplicação na conta do Mercado Livre. Dados de compradores e endereços não são persistidos nessa integração. A validação automatizada usa respostas simuladas: a autorização real exige credenciais e uma conta de vendedor.

#### Atualização diária automática

1. Na Vercel, configure `CRON_SECRET` em **Production** com um segredo aleatório de pelo menos 16 caracteres. Gere, por exemplo, com `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Não reutilize o Client Secret do Mercado Livre. Faça um novo deploy.
2. Em **Minha conta → Mercado Livre**, selecione a plataforma de destino e clique em **Ativar atualização diária**. A ativação inicia uma consulta imediatamente. Depois, a rotina da Vercel funciona mesmo com o navegador fechado.
3. O cron de produção chama `GET /api/cron/mercado-livre` diariamente às 09:00 UTC (6h de Brasília). No plano Hobby, a execução pode acontecer entre 6h e 6h59. Confira o agendamento habilitado em **Settings → Cron Jobs** na Vercel. A presença da variável no app confirma a configuração do segredo, mas não verifica o estado do agendador na Vercel.

O cron exige o `Authorization: Bearer` enviado automaticamente pela Vercel com o valor de `CRON_SECRET`; sessões do Kanri não autorizam essa rota. O segredo não é exposto na interface nem nos resultados do cron. Outros ambientes precisam de um agendador externo chamando a mesma rota; abrir o app localmente não agenda tarefas.

Cada execução consulta pedidos criados nos últimos 31 dias (incluindo hoje, pelo horário de Brasília) e substitui vendas brutas, quantidades e descontos diários da plataforma salva. Pedidos pagos e cancelados em reais entram no bruto; cancelamentos e reembolsos são descontados separadamente pela mesma regra da prévia manual. Os valores não são somados novamente. Outras plataformas, datas fora do intervalo, ajustes mensais manuais e custos dos pedidos são preservados. Não há consulta automática dos detalhes de faturamento/frete. Depois do deploy da migration 012, use **Atualizar vendas agora** para antecipar a correção do período; meses anteriores ao intervalo diário precisam de sincronização manual.

Uma trava no banco impede dois trabalhadores automáticos para o mesmo usuário; a aplicação dos totais e o registro de sucesso ocorrem na mesma transação. Se o destino for arquivado, a conta mudar ou a rotina for pausada/desconectada durante a consulta, os totais não são aplicados. A rotina não retoma a autorização de uma loja diferente automaticamente.

Paginação e falhas são salvas por usuário. O dashboard só muda depois da consulta completa. Ao se aproximar do limite de duração da função, a execução deixa páginas pendentes para a próxima chamada; use **Atualizar vendas agora** para antecipar a continuação. Em alto volume ou com muitas contas, a conclusão pode exigir mais de uma chamada. Erros de credenciais exigem reconexão; falhas transitórias são tentadas na próxima execução diária. A Vercel não repete automaticamente um cron que falhou. A interface mostra a última conclusão e a falha mais recente. Pausar preserva as vendas já importadas. Esta configuração não faz parte do backup JSON do dashboard.

Referências: [autenticação e autorização](https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao), [pedidos](https://developers.mercadolivre.com.br/pt_br/mercadolideres-lojas-oficiais/pedidos-e-opinioes), [reclamações](https://developers.mercadolivre.com.br/pt_br/atributos/gerenciar-reclamacoes) e [devoluções](https://developers.mercadolivre.com.br/pt_br/relatorios-de-faturamento/gerenciar-devolucoes).

### Pedidos e margens

Em **Análises → Pedidos e margens**, consulte o resultado de cada pedido do Mercado Livre por data de criação, em intervalos de até 31 dias. A página usa os pedidos sincronizados e também oferece **Sincronizar pedidos**. Essa consulta não altera os lançamentos de vendas do dashboard; para isso, use a prévia da integração em Minha conta.

- Lista com pedido, produtos/SKU, venda de produtos, tarifa, frete, custo de produto, resultado e margem. Filtros por identificação/produto/SKU, status, custos pendentes, resultado positivo ou prejuízo. Os indicadores consideram todo o filtro, não apenas a página visível; acima de 10.000 pedidos, reduza o intervalo.
- **Analisar → Consultar taxas e frete** consulta o pedido atualizado, o custo de envio do vendedor e as cobranças de faturamento. A tarifa de `order_items.sale_fee` é multiplicada pela quantidade; `payments.marketplace_fee` é apenas alternativa quando a tarifa por item está ausente. Quando disponível, `sale_fee.net` do faturamento substitui a tarifa operacional, sem somá-las.
- O frete usa a parcela final do vendedor em `/shipments/{id}/costs`, sem cobrar dele o valor pago pelo comprador. A associação de pedidos é conferida em `/shipments/{id}/items`. Em envios compartilhados, o custo é rateado pelo valor dos produtos, com ajuste de centavos para preservar o total do envio; o resultado recebe indicação de estimativa. Se algum pedido relacionado não estiver sincronizado, o frete fica pendente ou pode ser informado manualmente.
- O relatório `/billing/integration/group/ML/order/details` é consultado individualmente por pedido, com cache de 24 horas e sem consultas paralelas massivas. Cobranças e créditos ficam disponíveis para conferência. Somente cobranças adicionais selecionadas explicitamente entram no resultado; tarifa de venda (`CV`) e frete (`CXD`) já contemplados não podem ser incluídos novamente. Linhas compartilhadas, moeda diferente de BRL, associação não confirmada ou relatório parcial não são incluídas automaticamente. Cobranças compartilhadas exigem rateio manual em outros custos.
- Produto e embalagem aproveitam o custo **atual** do cadastro da calculadora quando cada item tem um SKU com correspondência única. Quantidades são consideradas. SKU vazio, duplicado ou sem produto correspondente exige custo manual; é possível fixar o total do pedido manualmente para não acompanhar futuras mudanças no cadastro.
- Custos de produto, embalagem, impostos, outros custos, ajustes de taxa/frete e reembolso dos produtos são informados em reais, como **totais do pedido**, separados dos dados da API. Zero deve ser informado explicitamente quando não houver custo e não existir uma origem conhecida. A parcela dos reembolsos referente a produtos precisa ser confirmada quando a API indicar reembolso, pois o valor informado pelos pagamentos pode incluir frete.
- O cálculo exige custos conhecidos e a confirmação de conferência. Dados ausentes aparecem como pendentes, e faturamento indisponível ou rateio de frete produz indicação de estimativa. Pedidos cancelados, ainda não pagos ou em moeda diferente de BRL não entram no consolidado. Resultado negativo é preservado; a margem consolidada usa resultado total dividido pela receita total dos pedidos calculados.

`Resultado = venda de produtos − reembolso dos produtos − tarifa − frete do vendedor − produto − embalagem − impostos − outros custos − cobranças adicionais selecionadas + créditos selecionados`.

`Margem (%) = resultado ÷ venda de produtos × 100`. Despesas fixas, publicidade e custos fora da API só entram se forem incluídos pelo usuário nos custos do pedido; o resultado não representa lucro contábil completo. Os dados financeiros são uma consulta salva e devem ser atualizados quando necessário; isso não altera cobranças, pedidos ou pagamentos no Mercado Livre.

Os ajustes e observações são salvos por usuário, vendedor e pedido, com proteção contra sobrescrita entre abas. Desconectar remove credenciais e consultas da API, preservando os custos manuais para uma futura conexão da mesma conta. Esses custos e consultas não fazem parte do backup JSON de lançamentos do dashboard. As permissões da aplicação devem permitir consultar pedidos, envios e faturamento; indisponibilidade de faturamento mantém a tarifa operacional e permite informar os custos manualmente. Depois do deploy, execute a migration 010 (automática no início do servidor e no build configurado da Vercel). Pedidos antigos podem precisar de nova sincronização ou consulta individual para obter as tarifas.

Referências: [campos de pedidos](https://developers.mercadolivre.com.br/pt_br/imovel-consulta-de-usuarios/gerenciamento-de-vendas), [custos de envio](https://developers.mercadolivre.com.br/en_us/shipment-handling), [faturamento por pedido](https://developers.mercadolivre.com.br/pt_ar/provisoes) e [boas práticas de faturamento](https://developers.mercadolivre.com.br/pt_br/boas-praticas-para-o-consumo-das-apis-de-relatorios-de-faturamento).

### Relatórios e backups

- Relatório do mês com vendas, pedidos, devoluções, valores após devoluções e detalhamento por plataforma.
- Comparativo numérico e visual com o período anterior.
- Exportação em PNG, CSV e Excel (`.xlsx`).
- Exportação de backup JSON e importação por mesclagem ou substituição, com validação e prévia.
- Backups de negócio sem credenciais de sessão; a importação preserva o acesso atual.

### Salvamento e recuperação

- Salvamento do estado no servidor, com indicador de andamento e último salvamento.
- Cópia local das alterações pendentes por usuário e recuperação após falhas ou recarregamento.
- Controle de versão do estado para detectar conflitos entre abas e evitar sobrescrita silenciosa.
- Salvamento incremental: vendas alteradas por data e plataforma, devoluções por período, metas e configurações de preço. A navegação é guardada localmente por usuário e não dispara gravações de negócio.
- Consulta inicial limitada aos períodos necessários. Análises históricas e backups carregam o restante sob demanda, preservando a exportação completa.
- Validação de dados de negócio e proteção contra substituição acidental por um estado sem plataformas.

## Tecnologias e arquitetura

| Camada | Tecnologias |
|--------|-------------|
| Backend | Node.js 22.5+, CommonJS, servidor HTTP nativo, `crypto` |
| Banco | `@libsql/client`, Turso/libSQL (ou arquivo local em dev), migrations |
| Frontend | HTML, CSS e JavaScript com ES Modules, sem bundler |
| Gráficos | Chart.js 4 |
| Exportação de imagem | html2canvas |
| Planilhas | SheetJS/XLSX |
| Desktop | Electron 33 |
| Testes | Vitest, cobertura V8 e Playwright |
| Automação | GitHub Actions em Windows e Linux |
| Deploy | Vercel, Render e Railway |

```text
Navegador                         Electron
    |                                 |
    | HTTP                            | servidor HTTP interno
    +----------------+----------------+
                     |
            src/server + src/routes
                     |
               src/services
                     |
             src/db (libSQL)
                     |
           Turso ou arquivo local

public/ contém a interface compartilhada entre os dois modos.
```

- `src/server.js` inicia o modo web.
- `src/main/electron-main.js` inicia o servidor em `127.0.0.1` e abre a janela Kanri; a porta padrão é `37171` quando `PORT` não está definida.
- As migrations em `src/db/migrations/` são executadas antes de o servidor começar a receber requisições.
- Ambos os modos usam o banco configurado em `TURSO_DATABASE_URL`. Sem essa variável (fora de produção), o modo web usa automaticamente um banco libSQL local em `.data/dashboard-vendas.sqlite` e o desktop usa o diretório de dados do usuário. Com Turso remoto, os dois modos precisam de conexão para carregar e salvar dados.
- Os testes usam bancos libSQL locais isolados; não dependem das credenciais do banco de produção.
- Chart.js e html2canvas são copiados de `node_modules` para `public/vendor/` pelo `postinstall`. O leitor XLSX também está em `public/vendor/`.
- Chart.js, html2canvas e XLSX são carregados conforme a funcionalidade utilizada; exportações Excel usam o arquivo local de XLSX.
- Apenas o painel ativo é renderizado; gráficos existentes são atualizados e os totais são reutilizados durante cada renderização.
- `npm run build` consolida o CSS em arquivo com hash e gera a saída completa em `dist/` (HTML de produção, estáticos e versões Brotli/gzip). Com `NODE_ENV=production`, o servidor usa `dist/`; os demais recursos mantêm revalidação por ETag. O build também roda no `postinstall`.

## Como rodar

### Pré-requisitos

- Node.js **22.5 ou superior** e npm.
- (Opcional) Banco Turso e token de acesso para produção ou para sincronizar dados entre máquinas.
- Ambiente gráfico para executar o Electron.

### Instalação

```bash
git clone https://github.com/oemersonsa/dashboard.git
cd dashboard
npm ci
```

`npm ci` usa as versões do `package-lock.json` e prepara os arquivos locais de Chart.js e html2canvas. Para atualizar dependências durante o desenvolvimento, use `npm install`.

### Configuração

Para desenvolver localmente **não é necessário configurar nada**: sem `.env` e sem `NODE_ENV=production`, o backend cria e usa `.data/dashboard-vendas.sqlite` (libSQL local). O `.env` só é necessário para apontar para um banco Turso remoto (produção ou sincronização entre dispositivos).

Para usar Turso, copie `.env.example` para `.env` na raiz do projeto. No PowerShell:

```powershell
Copy-Item .env.example .env
```

Preencha a URL e o token do seu banco:

```env
PORT=3000
HOST=0.0.0.0
APP_ORIGIN=http://localhost:3000
TURSO_DATABASE_URL=libsql://seu-banco.turso.io
TURSO_AUTH_TOKEN=seu-token
```

Se já tiver a CLI do Turso configurada, consulte a URL e gere um token com:

```bash
turso db show <nome-do-banco> --url
turso db tokens create <nome-do-banco>
```

| Variável | Uso |
|----------|-----|
| `PORT` | Porta HTTP; padrão `3000` no modo web |
| `HOST` | Endereço de escuta; padrão `0.0.0.0` no modo web e fixado em `127.0.0.1` pelo desktop |
| `APP_ORIGIN` | Origem usada na construção das URLs; padrão `http://localhost:<PORT>` no modo web |
| `TURSO_DATABASE_URL` | URL do banco. Obrigatória em produção; se ausente em desenvolvimento, usa o arquivo local `.data/dashboard-vendas.sqlite` |
| `TURSO_AUTH_TOKEN` | Token de acesso ao banco remoto; dispensado pelos bancos locais de teste |

O backend aceita URLs locais `file:` via libSQL, como as usadas nos testes. O nome da variável permanece `TURSO_DATABASE_URL`. A variável `TURSO_SYNC_URL` é lida pela configuração, mas não é usada para configurar sincronização de réplicas no cliente atual.
### Execução

```bash
# Web: http://localhost:3000 (banco local automático se não houver .env)
npm run dev

# Alternativa para o modo web
npm run start:web

# Desktop
npm start

# Alternativa explícita para o desktop
npm run start:electron
```

Após editar os arquivos da interface, execute `npm run build` antes de iniciar com `NODE_ENV=production`. Em produção o servidor serve `dist/`; no desenvolvimento ele usa os fontes de `public/` diretamente e ignora versões comprimidas que ficaram mais antigas que o arquivo original.

Esqueceu a senha e não tem um código de recuperação? Com o app parado, execute `npm run reset-password -- <usuario>` e informe a nova senha (mínimo de 12 caracteres). O comando usa o mesmo banco configurado em `.env`/`TURSO_DATABASE_URL`, precisa que o banco esteja acessível e encerra as sessões antigas do usuário.

Se aparecer uma mensagem de porta em uso (`EADDRINUSE`), confira se o Kanri já está aberto em `http://localhost:3000`. Para reiniciá-lo, use Ctrl+C no terminal do servidor anterior e execute `npm run dev` novamente. O modo web fecha a conexão com o banco antes de encerrar, inclusive quando a inicialização falha.

O Electron usa a porta já definida no ambiente ou seu padrão `37171`, ajustando a origem para o servidor interno. Não há script `dev:watch` nem empacotamento de instalador desktop no `package.json` atual.

No primeiro acesso, crie um usuário, cadastre as plataformas e comece os lançamentos ou importe um backup/planilha.

## Deploy na Vercel

1. Envie este código ao repositório Git e importe-o em **Add New → Project** na Vercel.
2. Use a raiz do repositório como **Root Directory** e **Other** como framework. O `vercel.json` já define instalação, build, saída estática e rotas da função Node.js. Selecione **Node.js 22.x** nas configurações do projeto.
3. Em **Environment Variables**, cadastre `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` com os valores do banco remoto. Para manter os dados atuais, use o mesmo banco da aplicação existente. Não envie o arquivo `.env` ao repositório.
4. `APP_ORIGIN` é opcional: sem ela, o backend usa a URL automática do deploy. Para um domínio próprio, informe sua origem HTTPS, por exemplo `https://kanri.exemplo.com`. `PORT` e `HOST` não precisam ser configurados na Vercel.
5. Faça o deploy e confira `/health`, `/health/database`, cadastro/login e salvamento de um lançamento.

A instalação usa `npm ci --omit=dev`, dispensando o Electron e as ferramentas de teste no deploy. `npm run build:vercel` gera a interface otimizada em `dist/`, servida pela CDN. `/api/*` e os healthchecks usam a função `api/index.js`, que reaproveita o roteador existente sem abrir uma porta HTTP.

O build executa `npm run db:migrate` antes da publicação. Falhas na conexão ou nas migrations interrompem o deploy. Configure as credenciais também no ambiente de build. Use um banco separado para **Preview**, pois esses deploys também executam migrations e permitem alterar dados. Evite deploys simultâneos contra um banco com migrations pendentes.

O banco deve ser remoto: arquivos SQLite locais não persistem entre instâncias da Vercel. O limite de corpo da Vercel Functions é **4,5 MB**, inferior aos 10 MB aceitos pelo servidor local; backups/importações enviados à API devem ficar abaixo desse limite. O rate limit atual fica na memória de cada instância e não é um limite global compartilhado.

Para validar a geração da interface localmente, execute `npm run build:vercel`. Esse comando não conecta ao banco. `npm run db:migrate` altera o banco indicado pelas variáveis de ambiente; execute-o apenas para o banco que deseja atualizar.

## Testes

```bash
npm test                   # Unitários e API
npm run test:watch         # Vitest em modo interativo
npm run test:unit          # Somente unitários
npm run test:api           # Somente API
npm run test:coverage      # Vitest com cobertura V8
npx playwright install chromium
npm run test:e2e           # Interface no Chromium
npm run test:e2e:ui        # Interface interativa do Playwright
npm run test:e2e:headed    # Navegador visível
npm run test:all           # Cobertura e E2E em sequência
```

Para listar os cenários E2E sem executá-los:

```bash
npx playwright test --list
```

As suítes verificam cálculos, validação, importação, exportação, autenticação, perfil, persistência, isolamento entre usuários, recuperação de alterações, conflitos e fluxos da interface. A quantidade e o resultado dos testes devem ser consultados na execução atual.

Os testes de API usam banco em memória. O Playwright inicia um servidor próprio na porta `37171` e cria um banco em `.data-e2e/`. Deixe essa porta livre ao executar os E2E.

Os limites de cobertura são 80% de linhas e instruções, 75% de funções e 65% de ramificações. Aplicam-se aos módulos de cálculos, sincronização e validação de backup selecionados em `vitest.config.js`, e não ao aplicativo inteiro.

O workflow `.github/workflows/tests.yml` executa cobertura e E2E em Windows e Linux a cada push ou pull request, disponibilizando `coverage/` e `test-results/` como artefatos por sete dias.

Mais detalhes em [tests/README.md](tests/README.md).

## API

As requisições com corpo usam JSON. Para acessar dados do usuário, envie o token retornado no cadastro ou login:

```http
Authorization: Bearer <sessionToken>
Content-Type: application/json
```

### Saúde e autenticação

| Método | Rota | Uso |
|--------|------|-----|
| `GET` | `/health` | Saúde do servidor HTTP |
| `GET` | `/health/database` | Consulta ao banco; retorna `503` se indisponível |
| `POST` | `/api/auth/register` | Cadastro com `username` e `password`; retorna `sessionToken` |
| `POST` | `/api/auth/login` | Login com `username` e `password`; retorna `sessionToken` |
| `POST` | `/api/auth/migrate-local` | Compatibilidade de migração de usuário local, com usuário e senha |
| `POST` | `/api/auth/recover` | Redefine a senha com `username`, `recoveryCode` e `newPassword`; retorna um novo código |
| `GET` | `/api/auth/session` | Valida o token e retorna o usuário; exige sessão válida |
| `POST` | `/api/auth/logout` | Remove a sessão identificada pelo token enviado |

### Rotas protegidas

| Método | Rota | Uso |
|--------|------|-----|
| `GET` | `/api/auth/profile` | Consulta nome, foto e se o código de recuperação está configurado |
| `PATCH` | `/api/auth/profile` | Atualiza `displayName` e `avatarData` |
| `POST` | `/api/auth/change-password` | Altera senha com `username`, `currentPassword` e `newPassword` |
| `POST` | `/api/auth/recovery-code` | Gera/rotaciona o código de recuperação; exige a senha atual |
| `GET` | `/api/state` | Retorna o estado de negócio em `{ state }` |
| `POST` | `/api/state` | Substitui o estado validado; aceita `expectedUpdatedAt` para verificar a versão |
| `PATCH` | `/api/state` | Aplica apenas as alterações informadas em `changes`; exige `expectedUpdatedAt` e retorna `{ ok, updatedAt }` |
| `GET` | `/api/integrations/mercado-livre` | Status e operações da integração do Mercado Livre |
| `GET` | `/api/return-analysis` | Consulta, prévia, importação e exportação da análise de devoluções |
| `GET` | `/api/cron/mercado-livre` | Stub de cron autenticado; a sincronização é manual (`disabled: true`) |

As plataformas, vendas, devoluções, metas e configurações são persistidas exclusivamente por `/api/state` (`POST` para substituição completa, `PATCH` para alterações incrementais). As antigas rotas `/api/platforms`, `/api/sales`, `/api/returns`, `/api/settings`, `/api/month/:month` e `/api/dashboard/:month` foram removidas.

As chaves atuais de período combinam ano e nome do mês, por exemplo `2026-Outubro`. O estado de negócio reúne `platforms`, `db`, `goals`, `currentMonth`, `currentScreen`, `activeTab`, `pricing` e `updatedAt`.

A substituição do estado verifica `expectedUpdatedAt` quando enviado e retorna `409` com `state_conflict` se outra gravação alterou a versão. As rotas `/api/` possuem limite de 30 requisições por minuto por IP, com exceção dos endereços de loopback locais; o corpo das requisições é limitado a 10 MiB. Erros são retornados em JSON com o campo `error`.

`GET /api/state?initial=1&month=2026-Outubro` retorna os períodos necessários para a tela inicial, a lista `periods` e os `loadedPeriods`. `GET /api/state?periods=2026-Janeiro,2026-Fevereiro&version=...` busca períodos específicos e rejeita uma versão desatualizada. Sem parâmetros, a resposta continua contendo o histórico completo para compatibilidade.

O PATCH aceita `platforms` (cadastro completo), `pricing`, `goals` (mapa de período para meta ou `null`) e `months`. Cada mês contém `days` (estado dos dias alterados), `deletedDays` e `returns` (apenas plataformas alteradas); um mês com valor `null` é excluído. As gravações permanecem numa única transação, com validação e controle de versão. A migration 007 preserva também períodos vazios e dias explicitamente zerados.

## Deploy

### Render

O arquivo `render.yaml` declara um serviço web Node com:

- Build: `npm install`.
- Inicialização: `node src/server.js`.
- Healthcheck: `/health`.
- `NODE_ENV=production` e `HOST=0.0.0.0`.
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN` fornecidos no ambiente do serviço.
- Deploy automático habilitado no blueprint.

Configure a URL e o token do banco no serviço e ajuste `APP_ORIGIN` para a URL pública quando necessário. O servidor executa as migrations ao iniciar. A branch e a integração que acionam o deploy dependem das configurações do serviço no Render.

### Railway

O arquivo `railway.json` define healthcheck em `/health`, timeout de 30 segundos e reinício em caso de falha. Para executar o app, configure o comando `npm run start:web` e as variáveis do banco no serviço. O script padrão `npm start` inicia o Electron.

Os limites e preços dos provedores devem ser consultados nos próprios serviços; não são definidos pelo projeto.

## Estrutura do projeto

```text
dashboard/
├── .github/workflows/tests.yml   # CI em Windows e Linux
├── public/
│   ├── index.html               # Telas, painéis e modais
│   ├── assets/                  # Identidade Kanri e ícones de marketplaces
│   ├── vendor/                  # Bibliotecas do navegador e suas licenças
│   ├── styles/                  # Tokens, componentes e layouts
│   └── scripts/
│       ├── main.js              # Inicialização e navegação
│       ├── core/                # Estado, API, sincronização e formatação
│       ├── ui/                  # Gráficos, temas, ícones, modais e indicadores
│       └── features/
│           ├── account/         # Perfil e senha
│           ├── auth/            # Cadastro e login
│           ├── backup/          # Exportação, importação e validação de JSON
│           ├── calculator/      # Precificação e ROAS
│           ├── goals/           # Cálculos de metas
│           ├── hub/             # Tela inicial
│           ├── platforms/       # Cadastro de plataformas
│           ├── projection/      # Projeção mensal
│           ├── reports/         # Relatório e exportações
│           ├── returns/         # Devoluções
│           └── sales/           # Vendas, análise unificada e importadores
├── src/
│   ├── config/                  # Ambiente e caminhos
│   ├── db/
│   │   ├── index.js             # Cliente libSQL e execução de migrations
│   │   ├── migrations/          # Esquema, sessões, metas, perfil e preferências
│   │   └── repositories/        # Acesso aos dados
│   ├── main/electron-main.js    # Inicialização desktop
│   ├── middleware/              # Autenticação, CORS, JSON e rate limit
│   ├── routes/                  # Endpoints HTTP
│   ├── server/                  # Servidor, roteamento e arquivos estáticos
│   ├── services/                # Autenticação, sessões, estado e validação
│   ├── utils/                   # Datas, erros e logs
│   └── server.js                # Inicialização web
├── scripts/vendor.cjs           # Preparo de Chart.js e html2canvas
├── tests/
│   ├── unit/                    # Cálculos, importação, estado e validações
│   ├── api/                     # Autenticação e recursos HTTP
│   ├── e2e/                     # Fluxos de interface
│   └── setup/                   # Banco isolado para testes de API
├── .env.example
├── package.json
├── package-lock.json
├── playwright.config.js
├── vitest.config.js
├── render.yaml
├── railway.json
└── README.md
```

## Contribuição

1. Crie uma branch para a alteração.
2. Mantenha os módulos organizados por domínio e atualize a documentação quando mudar funcionalidades, comandos ou API.
3. Execute os testes relevantes; para alterações que afetem o fluxo completo, execute `npm run test:all`.
4. Abra um pull request descrevendo o comportamento alterado e a validação realizada.

## Licença

O `package.json` declara licença MIT. Este checkout não contém um arquivo `LICENSE` com o texto da licença. As bibliotecas distribuídas em `public/vendor/` incluem seus respectivos arquivos de licença.
