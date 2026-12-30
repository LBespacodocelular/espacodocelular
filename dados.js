// Leitura, validação e gravação dos dados do relatório no Firestore.
// Formato descrito em INSTRUCOES.md. Os dados NUNCA ficam no repositório.
import {
  doc, getDocFromServer, getDocsFromServer, collection, setDoc, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

// O relatório é guardado em pedaços de texto JSON para nunca passar o limite de 1 MB por documento.
//   relatorio/atual            -> { versao, partes, resumo, atualizadoEm, atualizadoPor }
//   relatorio/atual/partes/p0  -> { json: "...pedaço..." }
const TAM_PARTE = 300000; // caracteres por pedaço (folga para acentos)
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_NUM = /^-?\d+(\.\d+)?$/;
const RE_INT = /^\d+$/;
const STATUS_RECEBER = ['Em aberto', 'Recebido'];

// Onde cada área guarda os dados no Firestore (o Financeiro continua no caminho original).
//   microvix: gravado pelo coletor automático (contas pagas e a receber do Microvix)
//   complemento: CSV de outros sistemas (uCase etc.), somado ao do Microvix
const CAMINHO = { financeiro: ['relatorio', 'atual'], faturamento: ['faturamento', 'atual'], microvix: ['relatorio', 'microvix'], complemento: ['relatorio', 'complemento'], contaazul: ['relatorio', 'contaazul'] };
const base = (area) => { const c = CAMINHO[area]; if (!c) throw new Error('Área desconhecida: ' + area); return c; };

// Campos de cada lista e o tipo de cada um: texto, data (AAAA-MM-DD), num (1234.56) ou int (inteiro >= 1).
const ESQUEMA = {
  faturas: { nome: 'Fatura', campos: { portal: 'texto', empresa: 'texto', centro_custo: 'texto', categoria: 'texto', data_baixa: 'data', valor: 'num', qtd: 'int' } },
  receber: { nome: 'Recebível', campos: { empresa: 'texto', pagador: 'texto', vencimento: 'data', status: 'status', valor: 'num', taxa_cartao: 'num', qtd: 'int' } },
  saldos: { nome: 'Saldo', campos: { conta: 'texto', saldo: 'num', data: 'data' } }
};

export async function lerRelatorio(db, area = 'financeiro') {
  const [col, id] = base(area);
  const meta = await getDocFromServer(doc(db, col, id));
  if (!meta.exists()) return null;
  const m = meta.data();
  const partes = await Promise.all(
    Array.from({ length: m.partes }, (_, i) => getDocFromServer(doc(db, col, id, 'partes', 'p' + i)))
  );
  const texto = partes.map((p) => (p.exists() ? p.data().json : '')).join('');
  const dados = JSON.parse(texto);
  return { dados, meta: m };
}

// Só os dados de controle (data da atualização, resumo), sem baixar o relatório inteiro.
export async function lerMeta(db, area = 'financeiro') {
  const [col, id] = base(area);
  const meta = await getDocFromServer(doc(db, col, id));
  return meta.exists() ? meta.data() : null;
}

// Confere o formato e devolve { ok, erros, avisos, dados (normalizados), resumo }.
export function validarDados(entrada) {
  const erros = [], avisos = [];
  let d = entrada;
  if (typeof d === 'string') {
    try { d = JSON.parse(d); } catch (e) { return { ok: false, erros: ['O arquivo não é um JSON válido: ' + e.message], avisos }; }
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, erros: ['O JSON precisa ser um objeto com "faturas", "receber" e "saldos".'], avisos };
  Object.keys(ESQUEMA).forEach((k) => { if (!Array.isArray(d[k])) erros.push(`"${k}" precisa existir e ser uma lista (pode ser vazia).`); });
  const extrasTopo = Object.keys(d).filter((k) => !ESQUEMA[k]);
  if (extrasTopo.length) avisos.push('Listas ignoradas: ' + extrasTopo.join(', ') + '.');
  if (erros.length) return { ok: false, erros, avisos };

  const lim = (arr) => arr.length > 15 ? arr.slice(0, 15).concat('… e mais ' + (arr.length - 15) + ' problema(s).') : arr;
  const dados = {};
  Object.entries(ESQUEMA).forEach(([lista, esq]) => {
    const pe = [];
    dados[lista] = d[lista].map((linha, i) => {
      const n = `${esq.nome} ${i + 1}`, o = {};
      Object.entries(esq.campos).forEach(([c, tipo]) => {
        const v = linha == null ? undefined : linha[c];
        if (v === undefined || v === null || String(v).trim() === '') { pe.push(`${n}: campo "${c}" vazio.`); o[c] = ''; return; }
        const s = String(v).trim(); o[c] = s;
        if (tipo === 'data' && !RE_DATA.test(s)) pe.push(`${n}: ${c} "${s}" fora do formato AAAA-MM-DD.`);
        if (tipo === 'num' && !RE_NUM.test(s)) pe.push(`${n}: ${c} "${s}" fora do formato (ponto decimal, sem R$ e sem milhar: 1234.56).`);
        if (tipo === 'int' && (!RE_INT.test(s) || Number(s) < 1)) pe.push(`${n}: ${c} "${s}" precisa ser um número inteiro a partir de 1.`);
        if (tipo === 'status' && !STATUS_RECEBER.includes(s)) pe.push(`${n}: status "${s}" inválido (use exatamente "Em aberto" ou "Recebido").`);
      });
      const extras = Object.keys(linha || {}).filter((k) => !esq.campos[k]);
      if (extras.length && i === 0) avisos.push(`Campos ignorados em ${lista}: ${extras.join(', ')}.`);
      return o;
    });
    erros.push(...lim(pe));
    if (!dados[lista].length) avisos.push(`A lista "${lista}" está vazia: a parte correspondente do relatório ficará sem dados.`);
  });

  const neg = (lista, campo) => dados[lista].filter((x) => Number(x[campo]) < 0).length;
  if (neg('faturas', 'valor')) avisos.push(neg('faturas', 'valor') + ' fatura(s) com valor negativo.');
  if (neg('receber', 'valor') || neg('receber', 'taxa_cartao')) avisos.push('Há recebíveis com valor ou taxa negativos.');
  const dupF = dados.faturas.length - new Set(dados.faturas.map((f) => [f.portal, f.empresa, f.centro_custo, f.categoria, f.data_baixa].join('|'))).size;
  if (dupF) avisos.push(dupF + ' linha(s) de faturas repetem portal + empresa + centro de custo + categoria + data de baixa (deveriam vir somadas numa linha só).');
  const dupR = dados.receber.length - new Set(dados.receber.map((r) => [r.empresa, r.pagador, r.vencimento, r.status].join('|'))).size;
  if (dupR) avisos.push(dupR + ' linha(s) de receber repetem empresa + pagador + vencimento + status (deveriam vir somadas numa linha só).');
  const datasSaldo = new Set(dados.saldos.map((s) => s.data));
  if (datasSaldo.size > 1) avisos.push('Os saldos têm datas diferentes: ' + Array.from(datasSaldo).sort().join(', ') + '.');

  const r2 = (v) => Math.round(v * 100) / 100;
  const soma = (rows, c) => rows.reduce((s, x) => s + (Number(x[c]) || 0), 0);
  const ord = (arr) => arr.filter((x) => RE_DATA.test(x)).sort();
  const baixas = ord(dados.faturas.map((f) => f.data_baixa));
  const venc = ord(dados.receber.map((r) => r.vencimento));
  const aberto = dados.receber.filter((r) => r.status === 'Em aberto');
  const saldoTotal = soma(dados.saldos, 'saldo');
  const aRecLiq = soma(aberto, 'valor') - soma(aberto, 'taxa_cartao');
  const resumo = {
    pago_total: r2(soma(dados.faturas, 'valor')),
    pago_faturas: soma(dados.faturas, 'qtd'),
    portais: Array.from(new Set(dados.faturas.map((f) => f.portal))).sort(),
    baixa_ini: baixas[0] || '',
    baixa_fim: baixas[baixas.length - 1] || '',
    receber_bruto: r2(soma(dados.receber, 'valor')),
    receber_titulos: soma(dados.receber, 'qtd'),
    receber_aberto_liq: r2(aRecLiq),
    venc_ini: venc[0] || '',
    venc_fim: venc[venc.length - 1] || '',
    contas: dados.saldos.length,
    saldo_total: r2(saldoTotal),
    saldo_data: ord(dados.saldos.map((s) => s.data)).pop() || '',
    saldo_projetado: r2(saldoTotal + aRecLiq)
  };
  return { ok: !erros.length, erros, avisos, dados, resumo };
}

// Grava de uma vez só (lote atômico): ninguém vê o relatório pela metade.
export async function gravarRelatorio(db, dados, resumo, email, area = 'financeiro') {
  const [col, id] = base(area);
  const metaAnt = await getDocFromServer(doc(db, col, id));
  const partesAnt = metaAnt.exists() ? (metaAnt.data().partes || 0) : 0;
  const texto = JSON.stringify(dados);
  const pedacos = [];
  for (let i = 0; i < texto.length; i += TAM_PARTE) pedacos.push(texto.slice(i, i + TAM_PARTE));
  const lote = writeBatch(db);
  pedacos.forEach((p, i) => lote.set(doc(db, col, id, 'partes', 'p' + i), { json: p }));
  for (let i = pedacos.length; i < partesAnt; i++) lote.delete(doc(db, col, id, 'partes', 'p' + i));
  lote.set(doc(db, col, id), {
    versao: Date.now(),
    partes: pedacos.length,
    resumo,
    atualizadoEm: serverTimestamp(),
    atualizadoPor: email || ''
  });
  await lote.commit();
  return pedacos.length;
}

// ---------- Histórico de saldos bancários: um documento por mês, com os saldos de cada dia ----------
//   relatorio/saldos/meses/{AAAA-MM} -> { json: '{"dias":{"AAAA-MM-DD":[{"conta":"Itajaí","saldo":"123.45"}]}}', atualizadoEm, atualizadoPor }
export async function lerSaldosHistorico(db) {
  const s = await getDocsFromServer(collection(db, 'relatorio', 'saldos', 'meses'));
  const dias = {};
  s.forEach((d) => { try { Object.assign(dias, JSON.parse(d.data().json || '{}').dias || {}); } catch (e) { /* mês com problema: ignora */ } });
  return dias;
}
// Grava (ou troca) os saldos de um dia. Outros dias do mês ficam como estão.
export async function gravarSaldosDia(db, data, contas, email) {
  if (!RE_DATA.test(data)) throw new Error('Data dos saldos inválida: ' + data);
  const ref = doc(db, 'relatorio', 'saldos', 'meses', data.slice(0, 7));
  const atual = await getDocFromServer(ref);
  let o = { dias: {} };
  if (atual.exists()) { try { o = JSON.parse(atual.data().json || '{}'); o.dias = o.dias || {}; } catch (e) { o = { dias: {} }; } }
  o.dias[data] = contas.map((c) => ({ conta: String(c.conta), saldo: String(c.saldo) }));
  await setDoc(ref, { json: JSON.stringify(o), atualizadoEm: serverTimestamp(), atualizadoPor: email || '' });
}
