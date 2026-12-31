# INSTRUÇÕES – Relatório diário de caixa

Este arquivo é a referência para **qualquer atualização** do site. Quem for atualizar (pessoa ou Claude) deve seguir este formato à risca para não quebrar o relatório. O prompt pronto para gerar o arquivo de dados está em `PROMPT-GERAR-DADOS.md`.

## Regra nº 1: dados financeiros nunca vão para o GitHub

- Os dados ficam **somente no Firestore** (projeto Firebase `espacodocelular`), protegidos por login e por aprovação.
- **Não** coloque arquivos de dados (`.json`, planilhas, CSVs) nem valores dentro deste repositório ou do `index.html`. O repositório é público.
- O arquivo de dados é montado fora do repositório e publicado pela página **Atualizar dados** do site (`atualizar.html`), por um usuário com perfil de editor da área.

## Arquivos do repositório

| Arquivo | Função |
|---|---|
| `index.html` / `app.js` | Login, cadastro, aguardando aprovação, criação de senha e tela de boas-vindas com um cartão por área do perfil. |
| `financeiro.html` / `financeiro.js` | Relatório diário de caixa (fluxo diário, contas a receber, saldos, contas a pagar). Não contém dados. |
| `faturamento.html` | Área de Faturamento (em construção). |
| `atualizar.html` / `atualizar.js` | Envio de dados, só para editores e só nas áreas do perfil. |
| `curva-telefonia.html` / `curva-telefonia.js` / `curva-telefonia-painel.js` | Relatório "Curva de produto – Telefonia" (2022 a 2026: resumo por ano, lojas × anos, comparação de dois anos por loja, curva ABC, fabricantes, faixas de preço, ranking de modelos). Lê o Firestore `faturamento/historico_telefonia` (campo `json`). Quem edita o Faturamento publica o arquivo `dados-curva-telefonia-AAAA-MM-DD.json` no rodapé da própria página. Aberto pelo cartão em Faturamento > Relatórios detalhados. Usa d3 pela CDN jsdelivr. |
| `admin.html` / `admin.js` | Aprovar/recusar/bloquear cadastros, criar usuários e definir perfis (só o administrador). |
| `sessao.js` | Confere login, aprovação e perfil em todas as páginas internas e monta a barra do topo. |
| `perfis.js` | Lista de perfis e áreas (a mesma lista está em `firestore.rules`). |
| `dados.js` | Validação do formato e leitura/gravação no Firestore, por área. |
| `firebase-config.js` | Configuração do Firebase, e-mail do administrador e endereço do aviso de cadastro (`AVISO_CADASTRO_URL`). |
| `acesso.html` | Página própria para criar/redefinir senha e verificar e-mail. Hoje fica em reserva: o Firebase não libera mudar o link dos e-mails neste projeto, então o link abre a página padrão do Firebase (em português) e volta ao site. |
| `auth.css` | Visual das telas de login, barra do topo e páginas simples. |
| `logo.png` / `favicon.png` | Logo da empresa. |
| `firestore.rules` | Cópia das regras de segurança publicadas no console do Firebase. Se alterar aqui, publique no console também. |
| `PROMPT-GERAR-DADOS.md` | Prompt para gerar o arquivo de dados do Financeiro a partir do Microvix. |

Firebase carregado pela CDN oficial (`https://www.gstatic.com/firebasejs/13.5.0/...`) em `<script type="module">`; não há npm nem build.

## Formato do arquivo de dados (JSON)

Um objeto com **exatamente três listas**: `faturas`, `receber` e `saldos`. Todos os valores vão como texto. Números com ponto decimal, sem `R$` e sem separador de milhar (`1234.56`). Datas no formato `AAAA-MM-DD`.

```json
{
  "faturas": [
    { "portal": "Espaço do Celular", "empresa": "Itajaí SC", "centro_custo": "Loja - Itajai (SC)", "categoria": "Tarifa Bancária", "data_baixa": "2026-12-01", "valor": "7.5", "qtd": "1" }
  ],
  "receber": [
    { "empresa": "Navegantes", "pagador": "Acreditacred", "vencimento": "2026-12-14", "status": "Em aberto", "valor": "6365", "taxa_cartao": "0", "qtd": "6" }
  ],
  "saldos": [
    { "conta": "Itajaí", "saldo": "74882.04", "data": "2026-12-14" }
  ]
}
```

### `faturas`: contas a pagar já pagas, **somadas** por dia

Uma linha por combinação de portal + empresa + centro de custo + categoria + data de baixa.

| Campo | Regra |
|---|---|
| `portal` | `Espaço do Celular` (portal 25227, lojas) ou `Conect / Franqueadora` (portal 25197), escrito sempre igual |
| `empresa` | Campo **Empresa** (onde a fatura foi lançada), **não** "Empresa Baixa"; sem código numérico entre parênteses |
| `centro_custo` | Sem código numérico entre parênteses; "Rateado" fica como está |
| `categoria` | Categoria financeira sem código entre parênteses; "Sistema / Software de TI" vira "Sistema / Softwares e TI" |
| `data_baixa` | Data da baixa (pagamento), `AAAA-MM-DD` |
| `valor` | Soma do valor pago das faturas da linha |
| `qtd` | Quantidade de faturas somadas na linha (inteiro ≥ 1) |

### `receber`: contas a receber, **somadas** por dia

Uma linha por combinação de empresa + pagador + vencimento + status. Só o portal 25227 (lojas).

| Campo | Regra |
|---|---|
| `empresa` | Empresa (loja) do título, sem código entre parênteses |
| `pagador` | Adquirente ou financeira que paga (ex.: `Getnet`, `Stone`, `Aiva`). Clientes pessoa física juntos como `Colaborador` (o site também mostra o antigo "Clientes diretos" como "Colaborador"). Nunca nome de cliente |
| `vencimento` | `AAAA-MM-DD` |
| `status` | Exatamente `Em aberto` ou `Recebido` (título já baixado) |
| `valor` | Soma do valor bruto dos títulos |
| `taxa_cartao` | Soma da taxa de cartão descontada (`0` quando não há) |
| `qtd` | Quantidade de títulos somados (inteiro ≥ 1) |

### `saldos`: saldo Santander por conta (informado manualmente)

| Campo | Regra |
|---|---|
| `conta` | Nome da conta, sempre igual entre os dias (ex.: `Itajaí`, `Conect Imp e Exp`) |
| `saldo` | Saldo da conta |
| `data` | Data do saldo, `AAAA-MM-DD` (a mesma para todas as contas) |

### O que o site calcula sozinho

- **Saldo projetado** = soma dos saldos + soma de (`valor` − `taxa_cartao`) dos recebíveis `Em aberto`. Não desconta contas a pagar futuras.
- Períodos mostrados no texto, gráficos, tabela dia a dia e rodapé saem das datas dos próprios dados.
- Cada publicação **substitui** todo o conjunto.

## Como atualizar os dados

1. Gere o JSON com o prompt de `PROMPT-GERAR-DADOS.md`.
2. Entre no site com um perfil de editor → **Atualizar dados** → aba **Financeiro**.
3. Escolha o arquivo → confira os totais da **Conferência** com os totais que o gerador informou → **Publicar no site**.
4. Quem abrir ou recarregar o relatório vê os dados novos na hora.

A página recusa o arquivo se algum campo estiver vazio, fora do formato, com status diferente de `Em aberto`/`Recebido` ou com `qtd` inválido, e diz a linha com problema. Linhas repetidas (que deveriam estar somadas) e saldos com datas diferentes geram aviso.

Como fica guardado no Firestore (feito automaticamente por `dados.js`):
- `relatorio/atual` → `{ versao, partes, resumo, atualizadoEm, atualizadoPor }`
- `relatorio/atual/partes/p0..pN` → `{ json: "<pedaço do JSON>" }` (dividido para nunca passar 1 MB por documento; gravado num lote único).

## Usuários, perfis e acesso

| Perfil | Vê | Atualiza |
|---|---|---|
| `leitor_financeiro` (Leitor Financeiro) | Financeiro | — |
| `leitor_comercial` (Leitor Comercial) | Faturamento | — |
| `leitor_geral` (Leitor Geral) | Financeiro e Faturamento | — |
| `editor_financeiro` (Editor Financeiro) | Financeiro | Financeiro |
| `editor_comercial` (Editor Comercial) | Faturamento | Faturamento |
| `editor_geral` (Editor Geral) | Tudo | Tudo |

- O perfil fica em `usuarios/{uid}.perfil` e só o administrador altera. Cadastros sem perfil (anteriores a esta versão) contam como `leitor_financeiro`.
- Dados por área no Firestore: Financeiro em `relatorio/atual`, Faturamento em `faturamento/atual` (mesmo esquema de partes). As regras liberam leitura e gravação conforme o perfil.
- Para mudar perfis ou áreas, altere juntos `perfis.js` e `firestore.rules` (e publique as regras).

- **Autocadastro**: a pessoa informa só nome e e-mail em "Solicitar acesso". A conta nasce `pendente` com uma senha provisória aleatória que ninguém vê. O administrador recebe um e-mail de aviso (Google Apps Script "Aviso de cadastro - Painel Espaço do Celular", na conta luisobalestrin87@gmail.com) e o site mostra um contador de pendentes.
- **Ao aprovar** (ou quando o admin cria o usuário), o site envia o e-mail "crie sua senha" do Firebase. A pessoa cria a senha uma única vez pelo link e já entra. Em Administração há o botão "Reenviar e-mail de senha".
- Modelos de e-mail do Firebase: idioma português (Brasil). Texto, remetente e link próprios estão bloqueados pelo Firebase neste projeto (`email/modelo-senha.html` fica pronto para quando liberarem).
- Situações em `usuarios/{uid}.status`: `pendente`, `aprovado`, `recusado`, `bloqueado`. Só `aprovado` lê os dados (garantido pelas regras do Firestore).
- O administrador é `informatica@espacodocelular.com.br` com e-mail **verificado** (em `firebase-config.js` e `firestore.rules`).

## Ao alterar o código

- Mantenha os nomes dos campos acima: os cálculos do relatório (`dash.calc(...)` no `index.html`) dependem deles. Se o relatório ganhar campos novos, atualize juntos `index.html`, `dados.js` (lista `ESQUEMA`), este arquivo e o `PROMPT-GERAR-DADOS.md`.
- Ao mudar `app.js`, `admin.js`, `dados.js`, `firebase-config.js` ou `auth.css`, aumente o `?v=N` nas importações/links para os navegadores não usarem a versão antiga em cache.

## Atualização de 17/12/2026

- **Cabeçalho fixo**: `sessao.js` mede a barra do topo e a faixa de filtros marcada com `data-fixo` e publica `--barra-h` e `--topo-h`. Filtros usam `top: var(--barra-h)`; caixas de tabela usam `max-height: calc(100vh - var(--topo-h) - 24px)` com `th` em `position: sticky` (Metas, Faturamento e Financeiro).
- **Regra de venda**: tipo de transação vazio, A ou V (V = "Venda" na especificação da Linx, decisão de 17/12). Tablet conta como Acessórios em Metas.
- **Descontos**: desconto por vendedor e alerta ordenados pelo % concedido.
- **Exceções de alerta** (promoções com desconto manual): Firestore `faturamento/excecoes_alerta` (`json` = `{ itens: [{ id, cod, produto, ini, fim, lojas, motivo, limPct, por, em }] }`), histórico em `faturamento/excecoes_alerta/historico`. Cadastro em Faturamento > Alerta de descontos, só Editor Comercial/Geral. `limPct` vazio = nunca alerta; número = só alerta acima desse %. O coletor deve pular esses itens ao montar `_alertas`; `sessao.js` filtra de novo quando o item traz o código do produto.
- **Metas**: projeção em % e R$, média diária, falta por dia e comparação com o mesmo período do mês anterior e do mesmo mês do ano anterior (`metas/{mês}/realizado` dos meses de comparação; sem dados aparece "sem dados" até o coletor carregar o histórico).
- **Senhas** (`senha.js`): mínimo 8 caracteres com minúscula, maiúscula, número e caractere especial (mesma regra na Política de senha do Firebase Authentication, modo "Exigir", sem forçar troca no login); validade de 45 dias contada da última troca (`passwordUpdatedAt` do Firebase); não repete as últimas 5 (resumos PBKDF2 em `usuarios/{uid}/seguranca/senha`, só o próprio usuário lê/grava). Senha vencida ou repetida leva à tela de troca em `index.html`; as páginas internas voltam para lá (`sessao.js`). Link "Trocar senha" na barra (`./#trocar-senha`). Regra do Firestore para `usuarios/{uid}/seguranca/{docId}` em `firestore.rules`.

## Estoque (17/12/2026)

- Página `estoque.html` / `estoque.js`, área `estoque` em `perfis.js` (somente leitura, `soLeitura: true`): Leitor/Editor Comercial e Geral. Os dados ficam em `faturamento/microvix/dias`, então valem as regras de `faturamento` (não precisa mudar `firestore.rules`).
- Abas: **Giro e cobertura** (Top 10/50/100/Todos/Parados pela quantidade vendida; média por dia = vendidos ÷ dias do período inteiro desde 01/12/2026, só dias fechados; cobertura = estoque ÷ média), **D1 e CF** ("D1" ou "CF" em qualquer parte da descrição, como palavra) e **Balanço** (divergências por descrição do balanço, por loja e item a item). Filtros: loja, setor, linha, busca; CSV em cada tabela.
- Coletor (Apps Script):
  - `etapaEstoque_` (madrugada, a partir das 23h, loja por loja): `LinxProdutosDetalhes` → `_estoque_{empresa}` = `{ dia, emp, p: [[cod, qtd, custo, venda]] }` e `_estoque` = `{ dia, lojas }`. À mão: `estoqueAgora()` (~5 min, 28 lojas).
  - `linhaMov_` guarda a observação do documento em `[20]` só nos ajustes (tipo J).
  - `gravarDia_` chama `estDia_` → `_est_{dia}` = `{ q: {emp: {cod: qtd vendida}}, a: [[emp, doc, série, E/S, cod, qtd, custo, tabela, descrição, hora]] }`. Ajuste de balanço = tipo J, operação E (sobra) ou S (falta), sem "ajuste automático da rotina de transferência".
  - `_estmes_{AAAA-MM}` soma os dias fechados do mês (`estoqueMes_`), refeito no fim do `historico` para os meses marcados em `EST_SUJO`.
  - `estoquePrepararHistorico()` (rodado em 17/12): montou dezembro e pôs 448 loja-dias na `FILA_HIST` para trazer a descrição dos balanços já lançados.
- **Balanços**: o movimento do balanço só traz "Balanço do item" (tipo J). A descrição vem do Painel de Balanços pela API: `estoqueBalancos_()` lê `LinxBalancos` (descrição, empresa, data, status) e `LinxBalancosArquivos` (produtos contados) e grava `_estbal = { b: [[id, empresa, descrição, data_lancamento, depósito]], p: { id: [cod] } }` (só finalizados). Roda quando o coletor vê ajustes e ao fim da foto do estoque. A página liga cada lote (loja + dia + hora) ao balanço finalizado da loja com mais produtos em comum. Ajustes tipo J com texto próprio = "Ajuste manual".
- **Agrupamento das descrições** (`estoque.js > motivo/unirParecidos`): tira datas, números, nomes de loja e plural, troca sinônimos (zerando → Zeragem, divergencias → Divergência...), categoria pela palavra-chave de maior prioridade (`CATS`) e junta motivos com 80% das raízes em comum.
- Lojas no uCase (Tijucas, São João Batista) ainda não entram.

## Permissões por usuário (17/12/2026)

- Em Administração > Todos os usuários > **Permissões**: para cada tela, Nenhum / Ver / Editar; em Metas, "Todas as lojas" ou só as marcadas. Os perfis antigos viraram **modelos** (aplicar e ajustar).
- Cadastro: `usuarios/{uid}.acesso = { financeiro, faturamento, metas, estoque }` com `'ver'` ou `'editar'` (ausente = sem acesso), `todasLojas` (bool) e `lojas` (códigos, quando `todasLojas == false`). `perfil` guarda o modelo que bate ou `personalizado`.
- Cadastros antigos sem `acesso` continuam valendo pelo perfil (conversão igual em `perfis.js > acessoDe` e em `firestore.rules > veAntigo/editaAntigo`).
- Editar: Financeiro = enviar arquivos; Faturamento = exceções de alerta, CSV de outros sistemas e curva de Telefonia; Metas = metas das lojas e dos vendedores (lojas restritas: só vendedores das lojas marcadas); Estoque = só leitura.
- Quem vê Estoque sem ver Faturamento lê só `_est*`, `_produtos` e `_lojas` (regra própria em `faturamento/microvix/dias/{id}`).

## Atualização de 17/12/2026 (tarde)

- **Excel em todos os relatórios** (`excel.js`, carregado pela `sessao.js` em todas as páginas menos Início, Atualizar e Administração): toda `<table>` ganha o botão "⤓ Excel" no título (`<caption class="excel-cap">`), que gera .xlsx com números, R$, % e datas reconhecidos, cabeçalhos mesclados e cores de fundo. `data-excel="nao"` tira a tabela (quando a página exporta por conta própria); `data-excel-nome` define o nome. `window.excel.baixar(nome, abas)` exporta dados. Biblioteca `xlsx-js-style` pela CDN jsdelivr, baixada só no clique.
- **Faturamento**: botão "Excel: dados do período" (itens vendidos com forma de pagamento, pagamentos e vales, respeitando período, loja e setores).
- **Alerta de descontos**: coluna "Forma de pagamento" (planos de cada venda, `D.pagto[empresa|identificador]`) e auditoria **por usuário** em `usuarios/{uid}/seguranca/alertas` (`v: { "AAAA-MM-DD|identificador|ordem": 1 }`, 40 dias). Marcar não tira o aviso de mais ninguém; dá para marcar venda a venda ou todas. O antigo `localStorage.alertasVistos` (compartilhado pelo navegador) é apagado.
- Coletor: `planosDosAlertas_` lê, a cada coleta, os pagamentos das lojas com venda em alerta ainda sem pagamento gravado (antes só às 13h, 18h e 22h).
- **Metas > Dia a dia**: loja × dia com meta do dia (meta do mês ÷ dias de venda da loja), realizado e %, verde quando bate, vermelho quando não; total do mês no fim.
- **Alerta de descontos (17/12, fim da tarde)**: colunas Produto (com nota), Data, Loja, Vendedor, Pagamento, Vendido (com tabela), Desconto (% e R$), Custo, Margem (% e R$), Inovare junto (mesma venda = mesmo cliente, loja e dia) e Auditoria; clique no título classifica. **Trocas ficam fora** (aparelho até R$ 1 ou cliente que devolveu aparelho na mesma loja e dia), no site e no coletor (`gerarAlertas_`), listadas à parte.
- **Estoque > Estoque × venda por loja** (modelo da "planilha de compra e estoque"): produtos agrupados por marca (setor Telefonia de saída), estoque ideal por loja, depósito (ADM), estoque e venda de cada loja no período (7/15/30 dias ou mês, com hoje, de `_est_{dia}`), total da rede, cobertura, ranking na marca e geral, Repor lojas (falta até o ideal) e Comprar (repor − depósito), custo e venda; participação por marca. Cores: vermelho = sem estoque com venda/ideal, amarelo = abaixo do ideal, verde = vendeu. Estoque ideal fica em `estoque/ideal` (`json = { i: { cod: qtd } }`), editado por quem tem "editar" em Estoque (regra `match /estoque/{doc=**}`).


## Financeiro › aba Caixa (18/12)
- Caminho do dinheiro: gaveta da loja → sangria "Transferência EDC" → suprimento de caixa → conta transitória (malote) → CAIXA ADM, na conferência de caixa.
- Fontes: LinxFechamentoCaixa (dinheiro contado e conferência) e LinxSangriaSuprimentos (retiradas com motivo), desde 01/07/2026; saídas do CAIXA ADM = faturas pagas com a conta 199.
- Coletor: `caixaColetar` (de hora em hora; `caixaAgendar` cria o agendamento) grava `relatorio/microvix/dias/caixa_{portal}_{empresa}` e o resumo `caixa_resumo`.
- CAIXA LOJA = dinheiro dos fechamentos − despesas pagas na gaveta − transferências EDC. Em trânsito = EDC feitas depois do último fechamento conferido da loja (a sangria nem sempre cai no dia do fechamento). CAIXA ADM = EDC conferidas − faturas da conta 199.
- Saídas do ADM de jul–nov: recarga de madrugada (`caixaPagasConta_`, 0h–6h) grava a conta nas faturas pagas já gravadas sem ela.
- A aba usa o mesmo seletor de período do Financeiro: movimento dentro do período; saldos e trânsito na posição do último dia do período. "Despesas pagas pela loja" = sangrias da gaveta que não são transferência EDC.
- Saldo inicial em 30/06/2026: pendente (antes era usado o uCase). É informado na própria aba e fica em `relatorio/caixa_config`, com o saldo do Microvix para comparar.
- O LinxLancContabil (que daria o saldo direto) responde "Erro interno" da Linx; código de referência 771b5b44d7dbebb93fba63c863c260bf.

## Faturamento › PayJoy: NF-e × venda interna (18/12)
- Cada venda PayJoy tem duas notas: NF-e modelo 55 em nome da PayJoy (cliente 1000025, PAYJOY TECNOLOGIA E SERVICOS FINANCEIROS), com o nome do cliente nas informações complementares da DANFE, e a venda interna em nome do cliente.
- Coletor: `payjoyColetar` (de hora em hora, relê os últimos 4 dias) e `payjoyHistorico` (carga desde 01/12). Fontes: planos "PAYJOY - <loja>" do dia, LinxMovimento (cliente de cada venda), LinxXMLDocumentos (infCpl da DANFE) e LinxClientesFornec (nome do cliente). Grava `faturamento/payjoy/meses/{AAAA-MM}`.
- O nome do cliente da observação é obtido tirando do infCpl o texto padrão (garantia, vendedor, token, tributos, "como chegou").
- Par: mesmo cliente (2 nomes em comum), mesma loja, até 3 dias. NF-e sem nome: par provável pelo mesmo valor financiado no mesmo dia.
- Situações: as duas notas · NF-e sem nome do cliente · falta a venda interna · falta a NF-e da PayJoy.

## Datas livres (18/12)
- Estoque › Balanço: período com Hoje, Ontem, 7 dias, cada mês, Todo o período ou "Escolher datas…" (de/até).
- Estoque › Estoque × venda: além de 7/15/30 dias e mês atual, "Escolher datas…" (até 92 dias, a partir de 01/12/2026).
- Faturamento (todos os relatórios, inclusive PayJoy) e Financeiro (inclusive Caixa) já tinham "Escolher período…". Metas continua por mês, porque as metas são mensais.

## PayJoy: alerta, auditoria e Excel (18/12)
- `payjoy-cruzar.js` tem a regra do par e o texto do erro; é usado pelo relatório e pelo aviso do topo.
- Nova situação: "Venda interna em nome da PayJoy" (nota que não é NF-e 55 lançada no cliente PayJoy).
- Aviso no topo (como o de descontos), para quem vê o Faturamento: vendas PayJoy com erro nos últimos 7 dias (até ontem) que o usuário ainda não auditou. Auditoria por usuário em usuarios/{uid}/seguranca/alertas (chave "dia|pj|loja|identificador").
- Relatório: abre em "Todos os erros"; coluna Erro; marcar auditado por linha ou "Marcar visíveis"; botão Excel próprio com exatamente as linhas visíveis (período, loja e filtro) e o erro descrito.
- Filtro de situações (18/12): os botões de situação somam — dá para marcar vários (ex.: NFC-e + Falta a NF-e); clicar de novo tira; "Limpar situações" volta ao recorte geral. "Erros não auditados", "Todos os erros" e "Tudo" escolhem um recorte e limpam as situações. O Excel segue a seleção.
- sessao.js passou para v13 (todas as páginas atualizadas).

## PayJoy: regras das notas (18/12)
- Certo: NF-e modelo 55, natureza venda de mercadoria, em nome da PayJoy (cliente no infCpl) + venda interna D1 em nome do cliente (a natureza da D1 pode variar; no Microvix sai como venda de mercadoria).
- Erros: emitida em NFC-e (modelo 65; no Microvix modelo_nf 35); NF-e no nome do cliente; venda interna no nome da PayJoy; natureza da NF-e diferente de venda de mercadoria; falta a NF-e; falta a venda interna; NF-e sem nome do cliente.
- O aviso do topo mostra NFC-e, nome e natureza errados na hora (coleta de hora em hora); nota faltando, a partir do dia seguinte.

- PayJoy: o processo das duas notas começou em 12/12/2026; vendas anteriores não são conferidas (INICIO em payjoy-cruzar.js e PJ_DESDE no coletor). A NF-e que cita "Documento origem 612 D1" fecha o par pela D1 citada.

## PayJoy: auditado = corrigido, para todos (18/12)
- A auditoria da PayJoy deixou de ser por usuário. Fica em `faturamento/payjoy/auditoria/{AAAA-MM}` = `{ v: { chave: { q: e-mail, em: data } } }` (mês = início da chave).
- Venda auditada conta como "Com as duas notas" (selo "OK · auditado"), sai do aviso do topo de todos e mostra na coluna Erro quem auditou, quando e qual era o erro. Desmarcar (com confirmação) volta o erro para todos.
- Filtros: "Erros não auditados" (padrão), "Tudo", situações combináveis e "Corrigidas (auditadas)". Excel: Situação "OK · auditado (era: …)" e coluna "Auditado (corrigido)" com quem e quando.
- Marcações antigas, que eram só do usuário, são levadas para o compartilhado na primeira vez que ele abre o site.
- Regra do Firestore nova (publicar no console): `match /faturamento/payjoy/auditoria/{mes}` — leitura e gravação para quem vê o Faturamento, só o campo `v`.
- A auditoria dos descontos continua por usuário.

## Excel: sempre o recorte da tela (18/12)
- Todo Excel do site ganha a aba "Filtros": página, relatório/aba, recorte, período, loja, limites e seleções marcadas (setores, situações, top N) e a hora em que foi gerado. Formulários (ex.: cadastro de exceção) não entram.
- Faturamento, botão do topo: no Painel continua "Excel: dados do período" (itens, pagamentos e vales). Dentro de um relatório vira "Excel: este relatório" e baixa exatamente o relatório da tela (ou usa a exportação própria dele, como na PayJoy), não mais as vendas do período inteiro.
- Conferido em 18/12 em Faturamento, Financeiro, Estoque e Metas: linhas no Excel = linhas na tela em todas as tabelas.

## PayJoy: D1 com operação N e NF-e com texto do sistema (18/12)
- Camboriú 12/12: a venda interna 1255/D1 saiu com operação "N" e natureza "S - VENDA INTERNA ( PAYJOY )". O coletor só lia operação "S"; agora lê também série D com operação N e natureza de venda interna/PayJoy (Apps Script, pjLoja_). Recarga feita desde 12/12.
- NF-e cuja informação complementar só tem texto do sistema (ex.: "Faturas geradas 65625(001)") conta como sem nome: o par é feito pelo valor e a situação fica "NF-e sem nome do cliente" (payjoy-cruzar.js).
- Decisão do usuário (18/12): NF-e sem nome do cliente mas com venda interna achada pelo mesmo valor conta como OK ("Com as duas notas"), com observação na linha; a situação "NF-e sem nome do cliente" deixou de existir. Sem par continua erro ("NF-e sem nome e sem venda interna").
- Janela NF-e × venda interna ampliada de 3 para 7 dias (18/12, a pedido): payjoy-cruzar.js JANELA = 7; aviso do topo lê 14 dias; coletor lê vizinhos ±7 dias e, de hora em hora, as lojas com PayJoy nos últimos 7 dias. Recarga feita desde 12/12.
- NFC-e da PayJoy (erro) agora é ligada à venda interna do mesmo cliente ou valor (mesma loja, até 7 dias), para a mesma venda não aparecer duas vezes (NFC-e + "Falta a NF-e"). Ex.: loja 27, NFC-e 30/4 (14/12) × 220/D1 Ana Paula Guimarães, R$ 1.400 / financiado R$ 1.120.

## Financeiro › Devoluções com faturas a cancelar (18/12)
- Nota de devolução (operação DS) não cancela as faturas a receber da nota de origem. Coletor `devolucoesColetar` (de hora em hora, 8h–22h, ontem e hoje; carga `devolucoesHistorico` desde 01/12) grava `relatorio/devolucoes/meses/{AAAA-MM}`.
- Origem: 1) observação da devolução ("NFC-e: 253/4"); 2) chave da nota referenciada no XML (`<refNFe>`); 3) sem referência: venda anterior do mesmo cliente, mesmo produto e valor, mesma loja, até 45 dias (marcada "provável"). Faturas: `LinxFaturas` pelo identificador da venda de origem.
- Aba Financeiro › Devoluções (devolucoes.js): período próprio (padrão Ontem), Pendentes/Todas, faturas por devolução (número, parcela, vencimento, valor, situação), campo para copiar as faturas em aberto, Excel com uma fatura por linha, checkbox "Faturas excluídas" compartilhado (`relatorio/devolucoes/baixas/{mes}`; regra nova no Firestore).
- Aviso do topo (azul) para quem vê o Financeiro: devoluções de ontem com fatura em aberto ou origem não achada, ainda não marcadas.

## Custo médio e Excel do alerta de descontos (18/12)
- Coletor do faturamento grava o custo pelo `custo_medio_epoca` do LinxMovimento (sem ele, preço de custo); estoque usa `custo_medio` do LinxProdutosDetalhes quando houver. Recarga de dezembro feita em 18/12.
- Alerta de descontos: Excel próprio com uma informação por coluna (tabela, vendido, desconto R$ e %, custo médio, margem R$ e %, Inovare, exceção, auditado); exceções e trocas em abas separadas.

## Markup por loja (21/12)
- Faturamento › Descontos e margem › "Markup por loja": vendido, custo médio, markup = (vendido − custo) ÷ custo, markup de tabela = (tabela − custo) ÷ custo, % desconto e margem; só itens com custo; segue período, loja e setores; ordenável; Excel pelo botão da tabela.

## Cupons de desconto (21/12)
- Cupom informado no pagamento (Venda Fácil › Cupom) entra no Microvix como desconto do item, com o valor do cupom (conferido em 21/12: cupom R$ 100 = desconto R$ 100).
- Coletor `cuponsColetar` (de hora em hora, 7h–23h): `LinxCupomDescontoVendas` (venda × cupom × valor) e `LinxCupomDesconto` (código e descrição) em `faturamento/microvix/dias/_cupons`.
- Site: o valor do cupom sai do desconto de cada item da venda (na proporção do desconto) e fica em `l.cupom`. Desconto, % de desconto, alerta e aviso do topo não contam cupom. Aparece separado: KPI "Cupons de desconto", coluna "Cupom (R$)" no desconto por vendedor e no markup por loja, "+ cupom" na linha do alerta e colunas "Cupom de desconto (R$)" e "Código do cupom" no Excel do alerta.
- 21/12: item com custo R$ 0,01 no Microvix (custo médio zerado) = sem custo: o coletor usa o preço de custo quando o custo médio é ≤ R$ 0,05, e o site tira da margem/markup o que continuar sem custo. Devoluções: cliente sempre pelo cadastro do cliente da devolução; o nome da fatura (banco/financeira) aparece como "pagador".
- Relatório Faturamento › Cupons de desconto (21/12): uma linha por venda com cupom (dia, loja, vendedor, nota, cliente, cupom e descrição, produtos, valor original, vendido, valor do cupom, desconto além do cupom) e "Cupom × cliente": confere se algum nome do cliente (3+ letras) aparece no código ou na descrição do cupom. Filtro "Só os que não conferem" e Excel próprio. O coletor guarda dia e cliente de cada venda com cupom em `_cupons` (v: [id, valor, dia, cod_cliente, nome]).
- Lojas por usuário em todas as telas (21/12): em Administração › Permissões, "Lojas que a pessoa vê" vale para Financeiro, Faturamento, Metas e Estoque (antes só Metas). Com lojas restritas: Faturamento (painel, relatórios, PayJoy, cupons, Excel) e Estoque só com as lojas marcadas; Financeiro mostra só Caixa (sem CAIXA ADM) e Devoluções dessas lojas — Visão geral, A receber, A pagar e Saldos nem são carregados; os avisos de PayJoy e Devoluções também. É filtro de tela (sessao.js: LOJAS/lojaOk, window.lojasDoUsuario): os documentos do dia juntam todas as lojas, então a regra do Firebase não separa por loja; só Metas tem bloqueio no Firebase.
- Metas (21/12): (1) Calendário de venda da loja conta a partir da primeira venda dela e só nos dias que têm dado em alguma loja (o buraco do histórico, 13 a 30/11, contava como "não vendeu" e tirava segunda e domingo de várias lojas) — loja sem dados no mês anterior (Colombo) ficava sem nenhum dia de venda, e a projeção virava o próprio realizado. (2) Comparação x mês ant./x ano ant. usa só os dias que existem nos dois lados (o histórico de novembro ainda está entrando: até 12/11), o período aparece no cartão e no tooltip. (3) Abas novas "Mês a mês" (13 meses, variação contra o mês anterior; mês em andamento compara os mesmos dias; mês com carga incompleta = parcial, sem comparação) e "Ano a ano" (mesmo mês e acumulado jan→mês em até 3 anos, * = incompleto). Grupo: Total/Aparelhos/Acessórios/Serviços. Anos antes do Microvix dependem da carga do uCase.
- Regionais (21/12): cadastro em Administração › Regionais (config/regionais = { r: { id: { nome, lojas } } }; regra do Firebase: aprovados leem, só o admin grava). Filtro de loja de Faturamento (e PayJoy/Cupons/relatórios), Metas (Lojas, Vendedores, Dia a dia, Mês a mês, Ano a ano), Estoque, Caixa e Devoluções ganhou o grupo "Regionais" (valor reg:<id>), mantendo loja por loja. Permissão: em Permissões › "Só as regionais e lojas marcadas" marca regionais e/ou lojas avulsas; grava regionais, lojasAvulsas e lojas (= união, campo usado pelas telas e pelas regras). Ao salvar/excluir uma regional, o admin atualiza o campo lojas de quem tem aquela regional.
- Custo (21/12): o coletor passou a usar o PREÇO DE CUSTO do produto (preco_custo do LinxMovimento) e só sem ele o custo médio da época. É o mesmo custo do relatório "Faturamento por Item" do Microvix que a diretoria usa (conferido nota a nota em Porto Alegre, Telefonia, 1 a 21/12: 183 itens, venda R$ 287.188 e custo R$ 159.024,62 = markup 80,59%). custoRecarregar rodado de novo às 11h04 de 21/12 para regravar todos os dias.
- Metas › "Escolher período…" (21/12): datas livres; realizado entre as datas por grupo e meta proporcional (meta do mês × dias do período dentro do mês ÷ dias do mês); vendedores quando uma loja está escolhida.
- Faturamento › Vendas canceladas (21/12): notas de venda canceladas por loja, com produtos, valor, vendedor, usuário do Microvix que lançou (campo usuario do LinxMovimento; a API não tem "quem cancelou") e "cancelada em" (dt_update). O coletor grava nos itens cancelados [21] usuário e [22] dt_update. Nomes: o coletor grava o cadastro LinxUsuarios em _usuarios (de hora em hora, com cuponsColetar); nomes dados no relatório (faturamento/usuarios_microvix) têm prioridade. "Quem cancelou" depende do método LinxLogs, que a Linx não libera ao público.
- Log de cancelamentos (21/12): em Vendas canceladas, "Importar log de cancelamentos" lê o .txt "Listagem dos Logs" do Microvix, pega cada "Cancelamento do Documento - NOTA/SÉRIE" com Usuário e Identificador (o mesmo identificador da venda no LinxMovimento) e grava em faturamento/canc_log/meses/{AAAA-MM} (mês do cancelamento). A tela mostra Cancelada por / Cancelada em / Motivo; conta por loja e usuário. Conferido com Itajaí 16/12: 4 cancelamentos (2743/D1 e 2742/D1 por Janny, vendas de 15/12 lançadas pelo login Gerente; 185/77 por Caixa Itajaí) + 1 cancelamento só pela tela de notas, sem número (21h13, caixa1). Vendas internas PayJoy (D1, operação N) canceladas também entram no relatório.
- Troca de documento (21/12): nota cancelada que tem venda ativa na mesma loja e dia, com os mesmos produtos e valores, até 15 min depois, aparece como "trocada por X" e não conta por usuário (rotina do sistema: NFC-e que falha e vira D1, D1 que vira NF-e). Ex.: Itajaí 17/12 21h13, NFC-e 195/77 R$ 2.000 → 2795/D1; 16/12 16h24, 185/77 → 2769/D1. Já 2742/D1 e 2743/D1 (vendas de 15/12, canceladas pela Janny em 16/12) não têm nota substituta: cancelamento de verdade.
- Canceladas por emissão fiscal (21/12): escondidas por padrão (botão "Mostrar as N canceladas por emissão fiscal"). Critério: troca achada nas vendas (mesmos produtos e valores, até 15 min) ou motivo do log "cancelada automaticamente no ERP" (D1 excluída ao emitir NF-e/NFC-e). Log de dezembro importado em 21/12: 291 cancelamentos, 159 com esse motivo, 132 "Operação realizada com sucesso" (Venda Fácil).
- uCase, fase 1 (21/12): coletor ucColetar (de hora em hora, ontem e hoje) grava as vendas das lojas Quero Celular SJB (uc33) e Tijucas (uc34) nos documentos do dia, com códigos 'uc…' (venda, produto, vendedor); cadastros em _ucase {p, v, l}. Status ABERTA = venda sem NFC-e (conta); cancelada/nfce_cancelada = cancelada. Setor: memória em GB na descrição (ou IMEI) = Telefonia, fora tablet/relógio etc.; Inovare/seguro/garantia estendida = Inovare; resto = Acessórios. Sem custo (o uCase não manda) → ficam de fora de margem/markup. Devoluções do uCase ainda não entram. Carga desde 11/12 feita (ucCarregarDezembro); Metas recalculado (metasAtualizar_ junta _ucase). Site: faturamento.js e admin.js juntam _ucase aos cadastros.

## 22/12/2026 — Dia a dia por loja (Faturamento) e markup com devoluções
- Novo relatório em Faturamento > Relatórios detalhados: **Dia a dia por loja** (`#diaadia`). Linhas = lojas, colunas = dias do período (Qtd e Valor R$ líquido), total do período e total geral. Segue período, loja/regional e setores do topo; o quadro "Período / Lojas / Setores" mostra os filtros ativos. Exporta para Excel pelo botão do topo.
- Markup: confirmado o método 3 (devolução tira valor **e** custo). Texto de ajuda do "Markup por loja" atualizado.
- Coletor (Apps Script, 22/12): `alteracoesColetar` a cada 6 h pega vendas de dias anteriores alteradas no Microvix (cancelamento, exclusão, conversão D1 → NFC-e) pelo timestamp; `releituraIniciar/releituraPasso` relê dezembro loja-dia por loja-dia (de madrugada) trocando os itens da loja no dia.

## 22/12/2026 — Alerta conta corrente CAIXA LOJA (Financeiro)
- Regra: por loja e por dia, entradas (dinheiro dos fechamentos + suprimento) − saídas (despesas na gaveta + transferência EDC + suprimento) acima de R$ 1,00 = alerta. Mesmo saldo do dia de Tesouraria › Relatórios › Conta corrente, conta 25 – CAIXA LOJA, agrupado por data de lançamento (conferido: Itajaí 19/12 = 2.130,50 − 2.129,45 = 1,05).
- Aba Caixa (caixa.js): novo quadro "Conta corrente CAIXA LOJA" com os dias/lojas com diferença no período escolhido (sem o dia de hoje), filtro de loja/regional e lojas liberadas.
- Aviso no topo (sessao.js, quem vê o Financeiro): lojas com diferença ONTEM, com link para financeiro.html#caixa.
- Fonte: relatorio/microvix/dias/caixa_resumo (coletor caixaColetar). Versões em cascata (sessao.js v28).

## 22/12/2026 (tarde) — Tratamento do alerta de caixa e custo/estoque do uCase pela API
- Aba Caixa: cada alerta da conta corrente CAIXA LOJA tem os botões **Auditado** ou **Vale gerado** (um ou outro, com "desfazer"). A marcação vale para todos os usuários e tira o alerta do aviso do topo. Grava em `relatorio/caixa_auditoria/meses/{AAAA-MM}` = { v: { "dia|portal|empresa": { s: 'aud'|'vale', q: e-mail, em } } }.
- **Regra nova no Firestore** (publicar): bloco `match /relatorio/caixa_auditoria/meses/{mes}` (leitura e gravação para quem vê o Financeiro; só o campo "v"), logo antes de "Faturamento (e dados do coletor)".
- Coletor: `ucEstoqueColetar` (todo dia às 6h) lê `/estoque?loja_id=X&saldo=positivo` (paginado) de todas as lojas do uCase: custo e grupo vão para `_ucase_custos`; posição de estoque em `_ucase_estoque`.

## 22/12/2026 — PayJoy: vendas para pagamento (Netplace)
- Faturamento › Relatórios detalhados › **PayJoy: vendas para pagamento (Netplace)** (`#netplace`, em payjoy.js): uma linha por venda PayJoy (mesmo cruzamento da conferência; NF-e PayJoy + D1 do cliente contam uma vez), com dia, hora do lançamento, loja, cliente, celular, valor, financiado, vendedor, produto, notas e situação das notas. Filtros: período/loja do topo e Todas / Só com notas certas / Só com divergência. Excel.
- Coletor PayJoy (`pjLoja_`): grava também `h` (hora do lançamento) e `tel` (cel_cliente → fone_cliente → fone_2 do cadastro do cliente). Histórico relido de madrugada (`payjoyRefazer`; `payjoyHistorico` pelo acionador só roda 23h–7h).
- `firestore.rules` = cópia fiel do que está publicado no console (conferida em 22/12) + correções: bloco Devoluções fora do PayJoy e bloco Regionais (que não está publicado).

## v39 (22/12/2026) – PayJoy Netplace em página própria
- Nova permissão "PayJoy Netplace" (perfis.js AREAS.netplace, só leitura) e página netplace.html/netplace.js: só as vendas PayJoy (dia, hora, loja, cliente, celular, valor, financiado, vendedor, produto, NF-e e venda interna). Sem conferência, sem situação das notas, sem erros.
- O cruzamento da conferência (payjoy-cruzar.js) continua por trás: NF-e PayJoy + venda interna = 1 linha. Canceladas não entram.
- Quem vê o Faturamento também abre a página (exigir('ver:netplace|faturamento')); o link no Faturamento aponta para netplace.html. A vista #netplace saiu do Faturamento.
- Vendedor: _vendedores tem chave "empresa|código"; corrigido em payjoy.js (conferência) e na página nova.
- Regras Firestore: bloco "PayJoy Netplace" logo após a Auditoria PayJoy (leitura de faturamento/payjoy/meses e de _lojas/_vendedores/_produtos).

## v41 (22/12/2026) – Perguntar aos gerentes o motivo do desconto (WhatsApp)
- Faturamento > Alerta de descontos ganha o quadro "Perguntar aos gerentes" (gerentes-descontos.js): por loja, os itens acima do limite que VOCÊ ainda não auditou, no dia escolhido (padrão: ontem). "Abrir no WhatsApp" abre wa.me com a mensagem pronta; quem envia é o usuário. "Cadastro de gerentes": nome + WhatsApp por loja (faturamento/descontos_gerentes, só quem edita o Faturamento salva).
- Ao abrir o WhatsApp o site grava faturamento/descontos_gerentes/envios/{dia_loja} (token aleatório; o mesmo link continua valendo e vendas novas do dia entram).
- Resposta: app da web separado "Painel Espaço do Celular - Motivo dos descontos" (Apps Script, conta luisobalestrin87@gmail.com, código em apps-script/motivo-descontos.gs), executa como o dono, acesso "qualquer pessoa". Link ?t=dia_loja_token, vale 15 dias; grava faturamento/descontos_gerentes/motivos/{dia_loja}. Projeto separado do coletor de propósito (app da web expõe as funções públicas do projeto).
- Regra Firestore nova: envios (ve faturamento, só json/em), logo depois do bloco PayJoy Netplace.

## v46 (22/12/2026) – Fluxo de caixa (etapa 1)
- Financeiro > Fluxo de caixa (fluxo.js, aba #fluxo): visões Dia a dia (padrão), Por semana e Por mês; período padrão "este mês e o próximo"; filtro de empresa.
- Lê direto os documentos do coletor em relatorio/microvix/dias: pagas_{mês} (saídas pagas, pela baixa), receber_{mês}_{1|2} (entradas pelo vencimento, líquidas de taxa: R = recebida, A = prevista; vencidas em aberto ficam fora e viram aviso) e _cad (nomes).
- Saldo ancorado no último saldo bancário informado (window.__RAW.saldosDias), levado para frente e para trás pelo resultado do dia; coluna com o saldo informado e a diferença.
- Etapa 2 (coletor, 22/12): finLinha_ grava contas a pagar em aberto em apagar_{mês do vencimento} (mesma chave P|, o _idxp move para pagas_ na baixa). Carga das antigas: finAPagarIniciar (544 consultas, emissão desde 01/09/2026) + finAPagarPasso a cada 30 min, só 23h–5h e só depois da releitura de dezembro; desliga sozinho. Dinheiro das lojas e uCase fora.

## v48 (23/12/2026) – Conciliação bancária
- Financeiro > Conciliação (conciliacao.js, aba #conciliacao): extrato importado no Conciliador Bancário do Microvix × faturas. Por conta (Santander ag. 1242, lista da diretoria em CONTAS), linhas conciliadas/pendentes, sugestão de títulos para os créditos pendentes, recebíveis vencidos sem conciliação. Só acompanha: a conciliação é feita no Linx.
- Coletor: extColetar (LinxExtratoBancarioLancamentos + LinxExtratoBancarioConciliacoes por timestamp, 5.000 linhas/chamada) grava extrato_{mês}_{1|2} (desde EXT_DESDE = 01/12/2026) e extconc_{id/20000}. Conciliações só depois de o extrato alcançar o fim (EXT_L_OK). extCarregarAgora roda à mão; extAgendar liga de hora em hora (só nos horários do Financeiro e de madrugada).

## v51 (28/12/2026) – Quality, horas fechadas e padrão "Mês atual"
- **Faturamento**: a visão inicial passou a ser **Mês atual**. Sem vendas no período, os painéis aparecem zerados (com o aviso em cima) em vez de sumirem.
- **Quality (assistência técnica, empresa 24)** – `quality.js`: cartão no Painel (OS faturadas e valor no período; em aberto agora) e relatório `#quality` (OS em aberto, OS faturadas, RMA, vendas para clientes, lista de OS e vendas de serviço sem OS). Lê `faturamento/microvix/dias/_quality`. Regras: o Microvix não marca a OS como faturada nem guarda valor; **OS faturada** = OS ligada a uma venda de serviço da Quality do mesmo cliente e mesmo serviço (a OS mais antiga ainda sem venda, aberta até 3 dias depois da venda); valor = valor da venda. **RMA** = serviço a até R$ 1,00. **Em aberto** = não cancelada e sem venda; valor **estimado** pelo preço médio do serviço (fora RMA). Só aparece para quem vê a loja 24 e com "Todas as lojas" ou a Quality no filtro.
- **Coletor**: `qualityColetar` (OS e produtos da OS pelo timestamp; vendas de serviço de ontem e hoje) e `qualityCarregarTudo` (desde 01/09/2026; leva ~6 min, perto do limite). Primeira carga em 28/12: 490 OS, 377 itens de serviço, 371 ligados a uma OS.
- **Horas fechadas**: as coletas de hora em hora rodam na hora cheia, uma atrás da outra: coletar hh:00, cupons :01, devoluções :02, uCase :03, PayJoy :04, caixa :06, financeiro :08, Quality :10. Cada execução (`hc_<função>`) agenda a próxima com `.at()`; `historico` (30 min) recria o que faltar (`hcGarantir_`). Para religar: `ligarHorasCheias`. Não rode mais os antigos `...Agendar` (criam acionador de hora em hora de novo).

## v52 (28/12/2026) – Retroativos
- **Extrato bancário desde 01/09/2026**: coletor `EXT_DESDE = '2026-09-01'`; `extRetroIniciar` zerou o timestamp e relê tudo só de madrugada (23h–6h, propriedade `EXT_RETRO`); volta ao normal ao alcançar o fim. Site: `conciliacao.js` `DESDE = '2026-09-01'`.
- **Dez/2025 pelo uCase** (antes do Microvix): `ucHistIniciar` / `ucHistPasso` gravam as vendas do uCase nos documentos do dia com o código da loja no Microvix (casada pelo nome; `UC_PARES` para exceções: uCase 14 JV Aventureiro = 5). Série `UH`; só entra loja/dia sem venda do Microvix. Dez/2025: 14 lojas. Blumenau do uCase (20) sem par até a diretoria dizer se é a 23 (Shopping) ou a 28 (Centro); por ora aparece como loja própria `uc20`. Para refazer: ajustar `UC_PARES`, `ucHistIniciar` e `ucHistPasso`.
- **13 a 17/11/2026**: faltavam; colocados direto na fila do `historico` (`preencherFaltasNovembro`).

## v53 (28/12/2026) – Regionais
- Regionais cadastradas em `config/regionais` (mesmo cadastro de Administração > Regionais): **Silverio** (14 São Leopoldo, 20 Caxias, 26 Esteio, 15 Novo Hamburgo, 19 Gravataí, 18 Canoas, 16 Cachoeirinha, 17 Porto Alegre), **Gustavo** (uc34 Tijucas, uc33 São João Batista, 22 Estação/Curitiba, 27 Colombo, 10 Florianópolis = Floripa 1, 11 Floripa Shopping = Floripa 2, 21 São José, 9 Palhoça, 13 Tubarão, 12 Criciúma), **Fábio** (24 Quality, 28 Blumenau Centro, 23 Blumenau Shopping, 7 Brusque), **Gabriel** (3 Joinville 1, 4 Joinville 2, 5 Aventureiro, 6 Jaraguá, 25 Camboriú). Itajaí (1) e Navegantes (2) sem regional. Aparecem no filtro de loja ("Regionais") do Faturamento, Estoque, PayJoy e demais telas que já usavam `window.regionais`.
- `quality.js` v2: o cartão e o relatório da Quality aparecem também com a regional que contém a loja 24 (Fábio).
- uCase dez/2025: Blumenau do uCase (20) = 28 Blumenau Centro (`UC_PARES`).

## v54 (28/12/2026) – Central de notificações
- `notificacoes.js` (carregado pela `sessao.js` em `montarBarra`): sininho na barra do topo com contador. Lista todos os avisos (descontos, PayJoy, devoluções, caixa) com os mesmos links e botões, e o aviso de **senha** quando faltam 10 dias ou menos para vencer (só no sininho).
- Cada aviso grande do topo ganhou um **×**: tira do topo só para aquele usuário e só na sessão (`sessionStorage` `notifFechadas`, some ao fechar o navegador ou sair). Não audita nada; o aviso continua no sininho, com "Mostrar no topo de novo".
- Aviso novo: monte o elemento como os outros (`id="aviso-..."`, `role="status"`, texto num `<span>`, links/botões dentro) e ponha título/cor em `TITULO`/`COR` de `notificacoes.js`.
- `sessao.js` mudou sem trocar o `?v=30` (o GitHub Pages guarda em cache por 10 minutos; trocar o número exigiria trocar em todos os 16 arquivos que importam).

## v55 (28/12/2026) – Contatos dos gerentes
- Cadastro de gerentes (faturamento/descontos_gerentes) preenchido com a planilha "Contatos dos gerentes" (27 lojas; nome = "Gerente <loja>"). Quero Celular SJB/Tijucas sem contato.
- `gerentes-descontos.js` v4: quando o nome cadastrado começa com "Gerente", a mensagem abre com "Olá! Tudo bem?" (sem "Olá, Gerente!").

## v56 (28/12/2026) – Avisos só no sininho
- Os avisos (descontos, PayJoy, devoluções, caixa) não aparecem mais como faixa no topo: `notificacoes.js` v2 esconde os elementos `aviso-*` e o sininho lista todos (com os botões e links). Saiu o "×" e o "Mostrar no topo de novo".

## v57 (28/12/2026) – Conferência de documentos (estrutura)
- **Financeiro › Documentos** (`#conferencia`, `conferencia-docs.js`): os PDFs escaneados das lojas lidos por OCR × Microvix, por loja e dia. Para cada arquivo: nota e série, cliente, CPF (mascarado), valor do documento × valor da nota no Microvix, formas de pagamento (documento e Microvix), IMEI, contratos (compra a prazo, CCB, PayJoy) e comprovantes de maquininha; o texto lido fica em "Texto lido (OCR)". Alertas: nota não achada, valor diferente, consumidor final/sem CPF, nome ou CPF diferente no contrato, aparelho sem IMEI, venda com financeira sem contrato, valor financiado diferente. Por loja/dia: **vendas a prazo do Microvix sem documento lido** e o **fechamento de caixa** (total, cartão, PIX, dinheiro, sangria, conferido) × formas de pagamento das vendas do dia. Botão **Conferido** por arquivo, vale para todos (`relatorio/conferencia_marcas/meses/{AAAA-MM}` = { v: { "dia_empresa|arquivo": { q, em } } }). Fora para usuários com lojas restritas.
- Dados: `relatorio/conferencia/dias/{AAAA-MM-DD}_{empresa}`, gravados pelo Apps Script **"Painel Espaço do Celular - Conferência"** (conta financeiro2@): OCR pelo Google Drive (grátis; `OCR_MOTOR = vision` usa o Cloud Vision com `VISION_API_KEY`, pago), leitura dos campos em `lerDocumento_`, loja pela pasta (`PASTAS_LOJA`) ou pelo cabeçalho do comprovante. Lê a pasta LOJAS do OneDrive pelo Microsoft Graph (`MS_CLIENT_ID`/`MS_CLIENT_SECRET` nas propriedades do script, depois `msLinkAutorizacao` → `msConferirAcesso` → `conferenciaAgendar`, a cada 30 min). Aguardando o TI criar o app no Azure. Testes: `testarConferencia` (3 PDFs de exemplo).
- **Regras novas no Firestore** (publicar), logo antes de "// Estoque: só os documentos de estoque": `match /relatorio/conferencia_marcas/meses/{mes}` (leitura e gravação para quem vê o Financeiro; só "v") e `match /faturamento/microvix/dias/{id}` (leitura para quem vê o Financeiro só dos dias `AAAA-MM-DD` e `_produtos`).
- `financeiro.js` v42 (carrega `conferencia-docs.js?v=1`), `financeiro.html` (aba, cartão do relatório, estilos `cd-*`).

## v58 (28/12/2026) – Página Conferência (fora do Financeiro) e Importar PDFs
- **Página nova `conferencia.html`** (`conferencia.js`), com permissão própria **Conferência** (Administração › usuário; um nível só: ver os documentos, enviar PDFs e marcar "Conferido"). Abas **Documentos** (`conferencia-docs.js` v2, o mesmo relatório da v57) e **Importar PDFs** (`importar-docs.js`). Lojas restritas do usuário valem (só vê e envia das suas lojas). Saiu do Financeiro (`financeiro.js` v43).
- `perfis.js` v12: área `conferencia` (`soLeitura`, com texto de ajuda próprio no Admin). `admin.js` v32, `app.js` v33 (cartão na tela inicial), `atualizar.js` v34, `sessao.js` (import do perfis v12, sem trocar o ?v=30).
- **Importar PDFs**: escolher arquivos ou uma pasta inteira (LOJAS ou a pasta de uma loja; o caminho LOJAS › loja › mês › dia dá a loja e o dia; para arquivos soltos, escolher loja/dia ou deixar o script ler do comprovante; filtro "só os dias de… até…"). Cada arquivo vai para `relatorio/conferencia_fila/arquivos/{sha256}` (o mesmo arquivo não entra duas vezes) e o conteúdo em base64 em `.../partes/{n}` (700 KB cada; arquivo até 15 MB). Lista dos últimos 200 envios com a situação (na fila / lido / erro).
- Script **Conferência**: `conferenciaFila` (acionador a cada 10 min, ligado em 28/12 com `conferenciaFilaAgendar`) lê a fila, faz o OCR, grava em `relatorio/conferencia/dias`, marca o envio como `feito` (ou `erro` depois de 3 tentativas / sem loja ou dia) e apaga as partes. Ritmo: ~40 arquivos por rodada; a conta Google comum tem 90 min/dia de acionadores (~700 arquivos/dia com o OCR grátis do Drive).
- **Regras do Firestore**: o bloco da conferência passou a usar `ve('conferencia')` e ganhou leitura de `relatorio/conferencia/dias`, da fila e de `relatorio/microvix/dias` (`_cad` e `caixa_25227_*`). Substituir os dois blocos da v57 pelo bloco "===== Conferência de documentos" (antes de "// Estoque: só os documentos de estoque").

## v59 (28/12/2026) – Correção da importação de PDFs
- Script Conferência: as partes do arquivo agora são lidas uma a uma (a listagem do Firestore só devolvia 2 partes grandes por vez → "faltam partes") e cada parte é decodificada separada (cada base64 termina com "="; juntar o texto dava "Não foi possível decodificar a sequência"). Nova função `conferenciaFilaRefazerErros` recoloca na fila os envios com erro (as partes ficam guardadas).
- `importar-docs.js` v2: partes de 699 KB (múltiplo de 3, base64 sem "=" no meio).
- Ritmo medido em 28/12 com contratos de 5 a 10 páginas: ~30 s por arquivo pelo OCR grátis do Drive (~9 arquivos por rodada de 4,5 min).

## v60 (28/12/2026) – Regras de divergência da conferência
- **Nomes** (`mesmoNome` em `conferencia-docs.js` v3): maiúsculas/minúsculas e acentos não contam; até 3 letras de diferença no nome todo valem; nome composto vale quando o nome mais curto está contido no mais longo, na ordem e com o mesmo primeiro nome ("Luis Otavio Balestrin" × "Luis Balestrin").
- **Financiamento por cliente**: o contrato da financeira pode juntar duas ou mais vendas. Por cliente (CPF ou nome) e por financeira (Aiva, Acreditacred, PayJoy...), compara o total dos contratos com o total dessa financeira em todas as vendas do cliente na loja e dia (pelo código do cliente das notas lidas). Quadro "Financiamento por cliente" em cada loja/dia. "Falta o contrato" passou a ser por cliente e financeira (o contrato pode estar em outro PDF do mesmo cliente). Valor do contrato: compra a prazo (Aiva/PayJoy) ou, na CCB sem compra a prazo (Acreditacred), o "Valor do Empréstimo"; se o OCR não achar o valor, aparece "confira à mão".
- **NF-e** (DANFE, ex.: nota da venda para a PayJoy): o script agora lê número, série e valor total; a nota deixa de aparecer como "sem documento" e o valor da PayJoy no Microvix é conferido com o total da NF-e.
- Script Conferência: `conferenciaReler` (com trava) relê os campos a partir do texto já guardado, sem OCR de novo — rodar depois de melhorar a leitura.

## v61 (28/12/2026) – Conferência › Documentos por loja e dia (como nas pastas)
- `conferencia-docs.js` v4: a lista agora é uma linha por **loja** (dias, arquivos, divergências, vendas sem documento, conferidos); ao abrir a loja aparecem os **dias** (mais recentes primeiro, com o dia da semana); ao abrir o dia, o fechamento de caixa, o quadro de financiamento por cliente e os arquivos. Com uma loja só no filtro, ela já abre. Estilos `cd-loja`/`cd-dias` em `conferencia.html`.

## v62 (28/12/2026) – Conferência: todos os dias, janela de 3 dias e "Auditar"
- `conferencia-docs.js` v5: período padrão **Todos os dias** (desde 01/09/2026; antes cortava tudo antes de 01/12, por isso só aparecia Criciúma e sumiam os arquivos de Blumenau de 30/11 e o de Brusque de 06/11).
- **Janela de 3 dias** (`JANELA`): a nota do PDF é procurada no Microvix no dia e até 3 dias antes/depois (aviso "Nota lançada no Microvix em dd/mm"); a venda a prazo do Microvix só aparece "sem documento" se nenhum PDF da loja tiver a nota no dia ou até 3 dias antes/depois.
- **Auditar**: cada venda a prazo sem documento tem o botão Auditar (com desfazer); auditadas saem da contagem e ficam listadas como "auditada por …". Grava em `relatorio/conferencia_marcas/meses/{AAAA-MM}` com a chave `dia_empresa|sd:nota/série`.
- Script Conferência: arquivo sem loja/dia (ex.: PDF do clube Inovare, sem comprovante de venda) herda a loja e o dia de outro arquivo do mesmo envio (mesma pessoa, mesma pasta, até 15 min); "sem loja ou dia" tenta de novo até 3 vezes antes de dar erro.

## v63 (28/12/2026) – Vendas por vendedor: filtro de forma de pagamento
- Faturamento › **Vendas por vendedor** ganhou o filtro **Forma de pagamento** (Todas, Todas as financeiras, Aiva, Acreditacred, PayJoy, Renov, Cartão, Pix, Dinheiro). Com uma forma escolhida entram só as vendas pagas (no todo ou em parte) com ela — ex.: quantos aparelhos cada vendedor vendeu na Aiva — e aparece a coluna "Pago em …" com o valor nessa forma. Usa as formas de pagamento de cada venda (`planos` do dia, grupo como no cartão Formas de pagamento). Vendas de outros sistemas (CSV) ficam fora quando o filtro está ligado. `faturamento-painel.js` v41 (a caixa é ligada por dentro do script: o painel roda dentro de uma função e não aceita onchange no HTML).

## v64 (28/12/2026) – Conferência: cancelamentos, estornos e notas fora do faturamento
- `conferencia-docs.js` v6: nota do PDF **cancelada** no Microvix (até 7 dias antes ou depois, `JANELA_CANC`) = ok ("Venda cancelada no Microvix (documento sem venda: ok)"); venda **devolvida/estornada** (devolução do mesmo cliente e produto em até 7 dias) = ok, sai da conta do financiamento do cliente e da lista "sem documento". Nota que existe mas **não soma no faturamento** (ex.: NF-e da PayJoy, que não conta junto com a venda D1 do cliente) passa a ser achada. "Aparelho sem IMEI" agora só pelo grupo do produto no Microvix (acessório "para celular" não conta como aparelho).

## v65 (28/12/2026) – Conferência: janela de 7 dias para tudo
- `conferencia-docs.js` v7: `JANELA = 7` — a nota do PDF é procurada no Microvix e a venda a prazo procura o PDF em até 7 dias antes ou depois (antes 3), igual ao cancelamento/estorno (`JANELA_CANC = 7`).
- `conferencia.html` passou a carregar `conferencia.js?v=8`: o `?v=1` fazia o navegador reaproveitar o `conferencia.js` antigo (que importava a versão antiga do relatório). **Sempre que mudar `conferencia.js`, trocar também o `?v=` em `conferencia.html`.**

## v66 (28/12/2026) – Faturamento e Metas
- **Faturamento** (`faturamento-painel.js` v42): "Aparelhos vendidos" e "Inovare por aparelho" (topo do Painel e tabela Vendas por vendedor) contam sempre todos os setores. Antes, com o filtro de setor em Inovare (sem Telefonia), apareciam 0 aparelhos e "–" no Inovare por aparelho.
- **Metas** (`metas.js` v29):
  - **Projeção por indicador**: coluna "Proj. %" em Aparelhos, Acessórios e Serviços (lojas, vendedores e total) e, no cartão "Projeção do mês", Ap/Ac/Sv além do total. Mesma conta da projeção geral (realizado até ontem + média/dia × dias de venda restantes), por indicador.
  - **Editar metas das lojas** respeita o filtro do topo: com uma loja (ou regional) escolhida edita só ela(s); com "Todas as lojas" edita todas.
  - **Loja congelada** à esquerda nas tabelas (`metas.html`: primeira coluna `position: sticky`).

## v67 (29/12/2026) – PayJoy: mês em 4 documentos, vale de NFC-e, cancelamentos
- **Causa do relatório incompleto**: o documento `faturamento/payjoy/meses/2026-12` passou de 1 MB (limite do Firestore) e, desde 27/12, a coleta de hora em hora não conseguia gravar (nada de 28 e 29/12 entrava, nem as correções feitas no Microvix).
- **Coletor**: o mês agora fica em 4 documentos — `{AAAA-MM}` (dias 1–8), `-2` (9–16), `-3` (17–24), `-4` (25 em diante); `pjDocId_(dia)` escolhe a parte e `pjLerMes_(m)` junta. O campo `cfop` deixou de ser gravado (o site não usava). Dezembro já foi dividido (`pjDividirMes`).
- **Site** (`payjoy.js` v22, `netplace.js` v4, `sessao.js` v31): leem as 4 partes e juntam. Como `sessao.js` mudou de versão, todos os arquivos que a importam foram para `?v=31` e tiveram o próprio `?v=` aumentado nos HTML.
- **Regras** (`payjoy-cruzar.js` v11):
  - Venda do cliente em **NFC-e** com a NF-e da PayJoy: situação nova **"OK · cliente em NFC-e (gerar vale)"** (laranja), não entra no aviso do topo. NFC-e de cliente no plano PayJoy sem NF-e da PayJoy continua como erro.
  - Comparação de valores tolera até R$ 0,05 (ex.: 1.700,01 × 1.700,00).
  - NF-e que cita a D1 de origem ("Documento origem 2874 D1") e essa D1 está **no nome da PayJoy**: vira uma linha só, "Venda interna no nome da PayJoy", com a observação de que a NF-e está certa (antes saía também "Falta a venda interna").
  - D1 citada como origem **cancelada ou devolvida** (ex.: D1 no nome da PayJoy cancelada e refeita no nome do cliente com outro número): a NF-e casa pelo valor com a D1 refeita, contando a janela também da data da D1 cancelada; sem par, a mensagem diz que a D1 citada está cancelada.
  - O texto padrão de garantia da Quality ("A garantia do produto é mediante a apresentação da Nota Fiscal") não conta mais como nome de cliente; NF-e só com ele é tratada como sem nome (par pelo valor).
- **Nota reemitida** (29/12): NF-e que substitui uma nota PayJoy devolvida ou cancelada (mesma loja, mesmo valor, emitida antes) usa também a data da nota substituída para a janela de 7 dias, e casa com a D1 original mesmo se a correção saiu depois de 7 dias. Por isso o site lê 21 dias para trás (payjoy.js, sessao.js, netplace.js).
- **Devoluções emitidas pela PayJoy** (operação DS, cliente PayJoy): o coletor grava como `dvl` e liga direto à nota PayJoy de origem (citada na devolução; senão NFC-e/D1 errada mais recente, mesmo valor, emitida antes da devolução), sem esperar o relatório de devoluções.
- **Devoluções**: nota PayJoy devolvida por inteiro (NF-e de devolução, ≥ 90% do valor; ligação pelo relatório de devoluções) passa a contar como cancelada (`pjMarcarDevolvidas_`, a cada coleta). Devolução parcial (troca de item) não desfaz a venda.
- **Cancelamentos**: o coletor marca `canc` nas vendas PayJoy canceladas depois (itens cancelados/excluídos dos dias do faturamento, últimos 8 dias, a cada coleta; dezembro inteiro já remarcado).

## v68 (30/12/2026) – Conta Azul no Financeiro (lojas Quero Celular), etapa 1: só leitura
- **Coletor** (`ContaAzul.gs`, no mesmo projeto do Apps Script do Microvix): `caColetar` lê contas a pagar e a receber de SJB (33) e Tijucas (34), uma autorização por empresa, e grava `relatorio/contaazul` (mesmo esquema de partes) e `relatorio/contaazul/dias/fluxo_{AAAA-MM}`. Se uma loja falhar, nada é gravado. Nome de cliente nunca é gravado.
- **Credenciais**: só nas Propriedades do script (`CA_CLIENT_ID`, `CA_CLIENT_SECRET`, `CA_TOKEN_33`, `CA_TOKEN_34`).
- **Site**: `financeiro.js` soma a Conta Azul a A pagar e A receber (portal "Quero Celular"); `fluxo.js` soma ao Fluxo de caixa. Regras do Firestore: sem mudança (`relatorio/{doc=**}`).
- **Limites**: título pago em mais de um dia conta uma vez, no último dia; saldo bancário (Prime) ainda não entra.

## v68 (30/12/2026) – Notificações, cliente nos usados e vales, filtro do Financeiro
- **Notificações** (`notificacoes.js` v4): botão **×** para fechar o painel do sininho (além de Esc e clique fora).
- **Usados e vale troca** (`faturamento-painel.js` v43, `faturamento.js` v40, `faturamento.html`):
  - Tabela "Usados vendidos" com colunas **Dia** e **Cliente**.
  - Nova tabela "Vales do período, com o cliente" (dia, loja, vale, situação, motivo, cliente, vendedor, valor), respeitando o filtro de motivo. O Excel da aba "Vales troca" ganhou a coluna Cliente.
  - Coletor: o nome do cliente fica só em `faturamento/microvix/dias/_cliusados` = { v: { "empresa|identificador": [cod_cliente, nome] } }, apenas para vendas com produto USADO/SWAP e notas ligadas a vale troca (`linhaMov_` anota o código, `gravarDia_` chama `cliUsadosGravar_`). Dezembro carregado por `cliUsadosHistorico` (rodar até "concluída").
- **Financeiro** (`financeiro.html`, `caixa.js`): barra de filtros com fundo sólido de ponta a ponta (não deixa mais o conteúdo aparecer por baixo) e rótulos ao lado dos campos (barra mais baixa). Na aba Caixa, o filtro **Loja** foi para a barra do topo, ao lado do Período.
- `sessao.js` mudou (versão do notificacoes.js): todos os arquivos que a importam foram para `?v=32` e tiveram o próprio `?v=` aumentado.

## v69 (30/12/2026) – Notificações individuais, cupons conferidos, filtro do Financeiro solto
- **Notificações** (`notificacoes.js` v5): **×** em cada aviso do sininho. Tira só aquele aviso do sininho (e da contagem) para o usuário, neste navegador (localStorage `notif-ocultas`), **sem auditar nada**. Ele volta sozinho quando o texto do aviso muda (nova notificação acumulada, outro dia, outra contagem).
- **Cupons de desconto** (`faturamento-painel.js` v44):
  - Botão **Conferido** nas vendas que não conferem ou que são para conferir à mão (PayJoy, sem cliente, cupom fora do cadastro). Vale para todos; mostra quem conferiu e quando, com "desfazer". Gravado na auditoria compartilhada (`faturamento/payjoy/auditoria/{AAAA-MM}`, chave `dia|cupom|loja|identificador`, sem mudar as regras do Firestore). O filtro virou "Só os pendentes"; a coluna "Conferido por" entrou no Excel.
  - **Nome parecido** conta como confere (erro de digitação, ex.: SHIRLEY × DHIRLEY): até 1 letra diferente em nomes de 4 a 6 letras, até 2 a partir de 7.
- **Financeiro** (`financeiro.html`): a barra de filtros não fica mais presa no topo ao rolar; fica no alto da página.
- `sessao.js` mudou (versão do notificacoes.js): importadores em `?v=33` e versões dos HTML aumentadas. 

## v70 (31/12/2026) – Financeiro › Importar PDFs (contas a pagar por PDF)
- Aba nova **Importar PDFs** no Financeiro (`contas-pagar.js` v1), só para quem **edita** o Financeiro. Acesso pelo primeiro cartão de **Relatórios detalhados** ("Importar PDFs de contas a pagar", `financeiro.html#cap`); a barra de abas fica escondida. Visual nos temas claro e escuro, com as cores do painel (`--ec-bar`, `--color-ok`, `--color-warn`).
- Fluxo: **1 Anexar** (arrastar vários PDFs: boleto, DANFE, os dois juntos, recibo) → **2 Conferir** (tabela por empresa; clique abre o PDF ao lado dos campos para corrigir) → **3 Enviar**.
- Leitura no navegador: pdf.js (cdnjs) e, se o PDF for escaneado, OCR com tesseract.js (jsdelivr). O PDF **não é guardado**.
  - DANFE: CNPJ do emitente, série e número pela chave de acesso; emissão, valor total e duplicatas. Boleto: valor e vencimento pela linha digitável (fator novo desde 22/02/2025). Recibo: valor e data, marcado para conferir.
  - Empresa pelo CNPJ do destinatário. Boleto + DANFE do mesmo fornecedor juntam quando o valor da parcela bate (±0,05).
- Destino:
  - **Lojas do Microvix** → planilha `faturas-microvix-lojas-AAAA-MM-DD.xlsx` (aba "Faturas"), uma linha por parcela, nas 18 colunas do modelo do financeiro: Empresa = código, Fornecedor = CNPJ, Histórico/Conta Fluxo/Centro de custo/Categoria = **só o código**, Código Microvix e Fatura origem em branco, Forma de Pagamento em texto (maiúsculas sem acento).
  - **Quero Celular SJB (33) e Tijucas (34)** → pedido em `relatorio/cap/fila/{id}`; o coletor `capProcessar` (ContasPagar.gs, de 10 em 10 min, 7h–21h) cria a conta a pagar na Conta Azul (`POST /v1/financeiro/contas-a-pagar`, `referencia_externa` = `CAP-{id}`, fornecedor achado pelo CNPJ ou cadastrado). A API da Conta Azul não aceita anexo.
- Sugestões: histórico, centro de custo, categoria, forma e observação da última fatura a pagar do fornecedor no Microvix (`relatorio/cap/dados/indice`) ou do que o financeiro escolheu aqui (`relatorio/cap/dados/aprendido`); conta fluxo = a mais usada pela empresa. Na Conta Azul: o que foi escolhido antes para o fornecedor; centro de custo da loja.
- Duplicidade: avisa se o documento já está no Microvix (índice) ou já foi enviado daqui (`relatorio/cap/lancamentos`). Lista "Enviados daqui" mostra Na fila / Criado na Conta Azul / Erro / Planilha gerada / Importado no Microvix.
- Coletor (`ContasPagar.gs`, novo arquivo no projeto do Apps Script): `capVer_` (chamado em `finLinha_` para toda fatura a pagar), `capAplicar_` (no fim do `finColetar`; busca o CNPJ dos fornecedores novos), `capHistoricoIniciar`/`capHistoricoPasso` (carga das faturas emitidas desde 01/12, quinzena a quinzena; cada leva leva ~4,5 min, então só 3 levas por noite, 0h/2h/4h, e desliga sozinho ao terminar; `capHistoricoParar` desliga antes; 31/12: 1ª leva feita, 48 fornecedores, faltam 60 consultas), `capDiario` (6h20: nomes das contas de fluxo do plano de contas e cadastros da Conta Azul), `capProcessar`, `capAgendar`.
- Firestore: tudo fica em `relatorio/cap/...`, já coberto pela regra de `relatorio` (lê quem vê, grava quem edita o Financeiro). Não precisa mudar as regras.

## v72 (31/12/2026) – Selos de aviso no menu e nos cartões; vouchers na meta
- **Selos** (`sessao.js`): o "⚠ N" do menu virou um número em vermelho, igual ao do sininho. No menu, **Faturamento** soma descontos + PayJoy e **Financeiro** soma devoluções + caixa. Os cartões dos relatórios com `data-selo` mostram o próprio número ao lado do título: Alerta de descontos (`descontos`), PayJoy: NF-e × venda interna (`payjoy`), Caixa loja (`caixa`), Devoluções (`devolucoes`). É o mesmo número do sininho: auditou em qualquer lugar, some de todos (eventos `auditoria-alertas`, `auditoria-payjoy`, `devolucoes-baixas`, `caixa-auditoria`). `window.selosAvisos.pintar()` repinta.
- `sessao.js` mudou: importadores em `?v=35` e versões em cascata (HTML e JS).
- **Metas** (só coletor, 31/12): cupom com "VOUCHER" no código ou na descrição é forma de pagamento para o comercial: o valor **volta para o realizado** do vendedor (`metasVoucher_`, `metasDia_` com `_cupons`), repartido entre os itens da venda na proporção do desconto. Outros cupons continuam reduzindo. Dezembro recalculado: 72 vouchers, R$ 5.810. Conferência: `metasVouchers()`.
