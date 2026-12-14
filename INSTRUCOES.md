# INSTRUÇÕES – Relatório de faturas pagas (diretoria)

Este arquivo é a referência para **qualquer atualização** do site. Quem for atualizar (pessoa ou Claude) deve seguir este formato à risca para não quebrar o relatório.

## Regra nº 1: dados financeiros nunca vão para o GitHub

- Os dados ficam **somente no Firestore** (projeto Firebase `espacodocelular`), protegidos por login e por aprovação.
- **Não** coloque `dados.json`, planilhas, CSVs ou valores dentro deste repositório nem dentro do `index.html`. Mesmo com o repositório privado, o site publicado e os arquivos dele são públicos.
- O arquivo de dados é montado fora do repositório e publicado pela página **Administração** do site (`admin.html`), logado como `informatica@espacodocelular.com.br`.

## Arquivos do repositório

| Arquivo | Função |
|---|---|
| `index.html` | Relatório (gráficos, filtros, tabela) + telas de login, cadastro, aguardando aprovação e criação de senha. Não contém dados. |
| `app.js` | Login e regras de acesso no navegador; busca os dados no Firestore e entrega ao relatório. |
| `admin.html` / `admin.js` | Aprovar/recusar/bloquear cadastros, criar usuários com senha temporária e publicar dados novos. |
| `dados.js` | Validação do formato e leitura/gravação no Firestore. |
| `firebase-config.js` | Configuração do Firebase e e-mail do administrador. |
| `auth.css` | Visual das telas de login. |
| `firestore.rules` | Cópia das regras de segurança publicadas no console do Firebase. Se alterar aqui, publique no console também. |

Firebase carregado pela CDN oficial (`https://www.gstatic.com/firebasejs/13.5.0/...`) em `<script type="module">`; não há npm nem build.

## Formato do arquivo de dados (JSON)

Um objeto com duas listas: `faturas` e `saldos`.

```json
{
  "faturas": [
    {
      "id": "1",
      "portal": "Espaço do Celular",
      "categoria": "Tarifa Bancária",
      "empresa": "Itajaí SC",
      "centro_custo": "Loja - Navegantes (SC)",
      "valor": "2.8",
      "vencimento": "2026-12-07",
      "data_baixa": "2026-12-07"
    }
  ],
  "saldos": [
    { "conta": "Itajaí", "saldo": "74882.04", "data": "2026-12-14" }
  ]
}
```

### `faturas`: uma linha por fatura com status **Pago**

| Campo | Tipo | Formato / regra | Origem na planilha "Faturas a Pagar" |
|---|---|---|---|
| `id` | texto | Número da linha/fatura, único dentro do portal | sequencial |
| `portal` | texto | Hoje: `Espaço do Celular` ou `Conect / Franqueadora` (escrever sempre igual) | portal de origem da planilha |
| `categoria` | texto | Nome da categoria financeira **sem o código numérico entre parênteses** | Categoria financeira |
| `empresa` | texto | Campo **Empresa** (onde a fatura foi lançada), **não** "Empresa Baixa" | Empresa |
| `centro_custo` | texto | Sem o código numérico entre parênteses; "Rateado" fica como está | Centro de custo |
| `valor` | texto numérico | Ponto decimal, sem `R$`, sem separador de milhar: `1234.56` | Valor pago |
| `vencimento` | data | `AAAA-MM-DD` | Vencimento |
| `data_baixa` | data | `AAAA-MM-DD` | Data da baixa |

### `saldos`: uma linha por conta Santander

| Campo | Tipo | Formato |
|---|---|---|
| `conta` | texto | Nome da conta/loja (ex.: `Itajaí`, `Conect Imp e Exp`) |
| `saldo` | texto numérico | Ponto decimal, sem `R$`: `74882.04` |
| `data` | data | `AAAA-MM-DD`, data do saldo informado |

Regras gerais:
- Números e datas podem vir como texto ou número, mas **sempre** no padrão acima (nada de `1.234,56` ou `07/12/2026`). A página Administração recusa o arquivo e diz a linha com problema.
- Campos extras são ignorados; campos faltando ou vazios bloqueiam a publicação.
- Cada publicação **substitui** todo o conjunto (não soma ao anterior). Para acumular períodos, envie todas as faturas do período desejado.
- O rodapé do site (período, data dos saldos, data da atualização) é calculado automaticamente a partir dos dados.

## Como atualizar os dados

1. Monte o JSON no formato acima a partir das planilhas (o Claude pode fazer isso: peça "siga o INSTRUCOES.md do repositório").
2. Entre no site como administrador → **Administração** → *Atualizar os dados do relatório*.
3. Escolha o arquivo (ou cole o JSON) → **Conferir** → confira total, quantidade e período → **Publicar no site**.
4. Quem abrir ou recarregar o relatório vê os dados novos na hora (a leitura é sempre direto do servidor, sem cache).

Como fica guardado no Firestore (feito automaticamente por `dados.js`):
- `relatorio/atual` → `{ versao, partes, resumo, atualizadoEm, atualizadoPor }`
- `relatorio/atual/partes/p0..pN` → `{ json: "<pedaço do JSON>" }` (dividido para nunca passar 1 MB por documento; gravado num lote único, sem estado intermediário).

## Usuários e acesso

- **Autocadastro**: a pessoa cria a conta em "Criar conta" e fica `pendente` até o admin aprovar.
- **Criado pelo admin**: nasce `aprovado` com senha temporária e `trocarSenha: true`; no 1º login o site exige criar uma senha própria.
- Situações em `usuarios/{uid}.status`: `pendente`, `aprovado`, `recusado`, `bloqueado`. Só `aprovado` lê os dados (garantido pelas regras do Firestore, não só pela tela).
- O administrador é o e-mail `informatica@espacodocelular.com.br` com e-mail **verificado** (definido em `firebase-config.js` e em `firestore.rules`). Para trocar o admin, altere os dois e publique as regras.

## Ao alterar o código

- Mantenha os nomes dos campos acima: os cálculos do relatório (`dash.calc(...)` no `index.html`) dependem deles.
- Ao mudar `app.js`, `admin.js`, `dados.js`, `firebase-config.js` ou `auth.css`, aumente o `?v=N` nas importações/links correspondentes para os navegadores não usarem a versão antiga em cache.
