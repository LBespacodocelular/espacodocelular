# Prompt: gerar o arquivo de dados do Relatório diário de caixa

Copie tudo o que está abaixo da linha e cole no Claude (ou outra IA), junto com os relatórios do Microvix e os saldos do Santander.

---

Preciso que você gere o arquivo de dados do **Relatório diário de caixa** da Espaço do Celular. O arquivo será importado num site que **recusa qualquer formato diferente do descrito aqui**. Siga as regras exatamente, sem inventar campos, sem mudar nomes e sem arredondar valores.

## O que eu vou te passar

1. **Contas a pagar** do Microvix: faturas **pagas**, dos dois portais (25227 – lojas e 25197 – franqueadora), todas as empresas, filtradas pela **data de baixa** do dia 1º do mês até ontem.
2. **Contas a receber** do Microvix: só o portal 25227 (lojas), todas as empresas, **vencimento de hoje até o último dia do mês**, incluindo os títulos já baixados.
3. **Saldos do Santander** por conta, com a data do saldo.

Se faltar alguma dessas três partes, me pergunte antes de gerar. Não invente nem estime valores.

## Formato de saída

Um único arquivo **JSON** (UTF-8), chamado `dados-caixa-AAAA-MM-DD.json` (com a data de hoje), contendo **um objeto com exatamente três listas**: `faturas`, `receber` e `saldos`.

Regras gerais, que valem para todos os campos:
- **Todos os valores como texto** (entre aspas).
- Números com **ponto decimal**, sem `R$`, sem separador de milhar e sem arredondar: `1234.56`, `7.5`, `6365`.
- Datas no formato **`AAAA-MM-DD`**: `2026-12-14`.
- Nenhum campo vazio. Nenhum campo além dos listados.
- Retire os **códigos numéricos entre parênteses** dos nomes. Exemplo: "Aluguéis e Condomínios (2.01.03)" vira "Aluguéis e Condomínios".
- Não inclua nomes de clientes nem de fornecedores.

### 1. `faturas`: contas a pagar já pagas, somadas

Some as faturas que tenham **o mesmo portal + empresa + centro de custo + categoria + data de baixa** numa linha só.

| Campo | O que colocar |
|---|---|
| `portal` | `Espaço do Celular` para o portal 25227 ou `Conect / Franqueadora` para o portal 25197, escritos exatamente assim |
| `empresa` | O campo **Empresa** (onde a fatura foi lançada), **nunca** "Empresa Baixa" |
| `centro_custo` | Centro de custo. "Rateado" fica como está |
| `categoria` | Categoria financeira. "Sistema / Software de TI" deve ser escrito "Sistema / Softwares e TI" |
| `data_baixa` | Data da baixa (pagamento) |
| `valor` | Soma do valor pago das faturas agrupadas |
| `qtd` | Quantas faturas foram somadas (número inteiro, mínimo 1) |

### 2. `receber`: contas a receber, somadas

Some os títulos que tenham **a mesma empresa + pagador + vencimento + status** numa linha só.

| Campo | O que colocar |
|---|---|
| `empresa` | Empresa (loja) do título |
| `pagador` | A adquirente ou financeira que paga o título (ex.: Getnet, Stone, Aiva, Acreditacred). Títulos de **clientes pessoa física** entram todos como `Clientes diretos` |
| `vencimento` | Data de vencimento |
| `status` | Exatamente `Em aberto` (ainda não recebido) ou `Recebido` (já baixado). Nenhum outro texto |
| `valor` | Soma do valor **bruto** dos títulos |
| `taxa_cartao` | Soma da taxa de cartão descontada. Use `0` quando não houver |
| `qtd` | Quantos títulos foram somados (número inteiro, mínimo 1) |

### 3. `saldos`: saldo do Santander por conta

Uma linha por conta, todas com a **mesma data**.

| Campo | O que colocar |
|---|---|
| `conta` | Nome da conta, **sempre igual ao da lista abaixo** |
| `saldo` | Saldo da conta |
| `data` | Data do saldo |

## Nomes de referência (use sempre a mesma grafia)

- **Portais:** `Espaço do Celular`, `Conect / Franqueadora`.
- **Pagadores já usados:** Acreditacred, Aiva, Banri Compras, Clientes diretos, Credismart, Crefaz, Dimo, Getnet, Linx Pay, Parcelex, PayJoy, Renov, Santander, Stone. Se aparecer um novo, use o nome comercial curto e me avise.
- **Contas do Santander (31):** Itajaí, Blumenau 01, Blumenau 02, Blumenau 03, Brusque, Cachoeirinha, Camboriu, Canoas, Caxias, Colombo, Conect Imp e Exp, Conect Serv, Criciuma, Curitiba, Esteio, Floripa 01, Floripa Shopp, Franchising, Gravatai, Jaragua, Joinville 01, Joinville 02, Joinville AVT, Navegantes, Novo Hamburgo, Palhoça, Porto Alegre, Quality, São José, São Leopoldo, Tubarão. Se faltar alguma conta ou aparecer uma nova, me avise.
- **Empresas:** use o nome como aparece no Microvix, sem o código. Exemplos: "Itajaí SC", "Joinville 1", "Blumenau Centro", "Conect Importadora", "Franqueadora", "ADM - Deposito".

## Exemplo do formato (só a estrutura; os valores são ilustrativos)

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

## Antes de me entregar, confira

1. O JSON abre sem erro e tem só as chaves `faturas`, `receber` e `saldos`.
2. Nenhuma linha repetida: cada combinação agrupada aparece uma vez só.
3. Todo `status` é `Em aberto` ou `Recebido`, e todo `qtd` é um inteiro a partir de 1.
4. Nenhum valor tem vírgula, `R$` ou ponto de milhar. Nenhuma data está em formato diferente de `AAAA-MM-DD`.
5. Os totais batem com os relatórios de origem.

## Entrega

Me entregue **o arquivo `.json` para download** (não cole o conteúdo no chat). Junto com ele, escreva este resumo, para eu comparar com a tela de conferência do site:

- **Contas a pagar:** total pago, número de faturas (soma de `qtd`) e período das baixas (primeira e última data).
- **Contas a receber:** total bruto, número de títulos (soma de `qtd`), total em aberto líquido (soma de `valor` − `taxa_cartao` dos títulos "Em aberto") e período dos vencimentos.
- **Saldos:** número de contas, saldo total e data.
- **Saldo projetado:** saldo total + em aberto líquido.
- Qualquer ajuste que você precisou fazer (nome novo, conta faltando, título sem pagador etc.).
