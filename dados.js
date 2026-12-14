// Leitura, validação e gravação dos dados do relatório no Firestore.
// Formato descrito em INSTRUCOES.md. Os dados NUNCA ficam no repositório.
import {
  doc, getDocFromServer, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

// O relatório é guardado em pedaços de texto JSON para nunca passar o limite de 1 MB por documento.
//   relatorio/atual            -> { versao, partes, resumo, atualizadoEm, atualizadoPor }
//   relatorio/atual/partes/p0  -> { json: "...pedaço..." }
const TAM_PARTE = 300000; // caracteres por pedaço (folga para acentos)
const CAMPOS_FATURA = ['id', 'portal', 'categoria', 'empresa', 'centro_custo', 'valor', 'vencimento', 'data_baixa'];
const CAMPOS_SALDO = ['conta', 'saldo', 'data'];
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_NUM = /^-?\d+(\.\d+)?$/;

export async function lerRelatorio(db) {
  const meta = await getDocFromServer(doc(db, 'relatorio', 'atual'));
  if (!meta.exists()) return null;
  const m = meta.data();
  const partes = await Promise.all(
    Array.from({ length: m.partes }, (_, i) => getDocFromServer(doc(db, 'relatorio', 'atual', 'partes', 'p' + i)))
  );
  const texto = partes.map((p) => (p.exists() ? p.data().json : '')).join('');
  const dados = JSON.parse(texto);
  return { dados, meta: m };
}

// Confere o formato e devolve { ok, erros, avisos, dados (normalizados), resumo }.
export function validarDados(entrada) {
  const erros = [], avisos = [];
  let d = entrada;
  if (typeof d === 'string') {
    try { d = JSON.parse(d); } catch (e) { return { ok: false, erros: ['O arquivo não é um JSON válido: ' + e.message], avisos }; }
  }
  if (!d || typeof d !== 'object') return { ok: false, erros: ['O JSON precisa ser um objeto com "faturas" e "saldos".'], avisos };
  if (!Array.isArray(d.faturas) || !d.faturas.length) erros.push('"faturas" precisa ser uma lista com pelo menos uma fatura.');
  if (!Array.isArray(d.saldos)) erros.push('"saldos" precisa ser uma lista (pode ser vazia).');
  if (erros.length) return { ok: false, erros, avisos };

  const lim = (arr) => arr.length > 15 ? arr.slice(0, 15).concat('… e mais ' + (arr.length - 15) + ' problema(s).') : arr;
  const fe = [];
  const faturas = d.faturas.map((f, i) => {
    const n = i + 1, o = {};
    CAMPOS_FATURA.forEach((c) => {
      const v = f == null ? undefined : f[c];
      if (v === undefined || v === null || String(v).trim() === '') { fe.push(`Fatura ${n}: campo "${c}" vazio.`); o[c] = ''; return; }
      o[c] = String(v).trim();
    });
    if (o.valor && !RE_NUM.test(o.valor)) fe.push(`Fatura ${n}: valor "${o.valor}" fora do formato (use ponto decimal, sem R$ e sem milhar: 1234.56).`);
    ['vencimento', 'data_baixa'].forEach((c) => { if (o[c] && !RE_DATA.test(o[c])) fe.push(`Fatura ${n}: ${c} "${o[c]}" fora do formato AAAA-MM-DD.`); });
    const extras = Object.keys(f || {}).filter((k) => !CAMPOS_FATURA.includes(k));
    if (extras.length && i === 0) avisos.push('Campos ignorados nas faturas: ' + extras.join(', ') + '.');
    return o;
  });
  const se = [];
  const saldos = d.saldos.map((s, i) => {
    const n = i + 1, o = {};
    CAMPOS_SALDO.forEach((c) => {
      const v = s == null ? undefined : s[c];
      if (v === undefined || v === null || String(v).trim() === '') { se.push(`Saldo ${n}: campo "${c}" vazio.`); o[c] = ''; return; }
      o[c] = String(v).trim();
    });
    if (o.saldo && !RE_NUM.test(o.saldo)) se.push(`Saldo ${n}: saldo "${o.saldo}" fora do formato (use ponto decimal: 1234.56).`);
    if (o.data && !RE_DATA.test(o.data)) se.push(`Saldo ${n}: data "${o.data}" fora do formato AAAA-MM-DD.`);
    return o;
  });
  erros.push(...lim(fe), ...lim(se));
  const ids = new Set(); let dup = 0;
  faturas.forEach((f) => { const k = f.portal + '|' + f.id; if (ids.has(k)) dup++; ids.add(k); });
  if (dup) avisos.push(dup + ' fatura(s) com id repetido dentro do mesmo portal. Confira se não há linhas duplicadas.');
  if (!saldos.length) avisos.push('Nenhum saldo informado: o bloco do Santander ficará vazio.');

  const datas = faturas.map((f) => f.data_baixa).filter((x) => RE_DATA.test(x)).sort();
  const resumo = {
    faturas: faturas.length,
    total: Math.round(faturas.reduce((s, f) => s + (Number(f.valor) || 0), 0) * 100) / 100,
    portais: Array.from(new Set(faturas.map((f) => f.portal))).sort(),
    baixa_ini: datas[0] || '',
    baixa_fim: datas[datas.length - 1] || '',
    contas: saldos.length,
    saldo_total: Math.round(saldos.reduce((s, x) => s + (Number(x.saldo) || 0), 0) * 100) / 100,
    saldo_data: saldos.map((s) => s.data).filter((x) => RE_DATA.test(x)).sort().pop() || ''
  };
  return { ok: !erros.length, erros, avisos, dados: { faturas, saldos }, resumo };
}

// Grava de uma vez só (lote atômico): ninguém vê o relatório pela metade.
export async function gravarRelatorio(db, dados, resumo, email) {
  const metaAnt = await getDocFromServer(doc(db, 'relatorio', 'atual'));
  const partesAnt = metaAnt.exists() ? (metaAnt.data().partes || 0) : 0;
  const texto = JSON.stringify(dados);
  const pedacos = [];
  for (let i = 0; i < texto.length; i += TAM_PARTE) pedacos.push(texto.slice(i, i + TAM_PARTE));
  const lote = writeBatch(db);
  pedacos.forEach((p, i) => lote.set(doc(db, 'relatorio', 'atual', 'partes', 'p' + i), { json: p }));
  for (let i = pedacos.length; i < partesAnt; i++) lote.delete(doc(db, 'relatorio', 'atual', 'partes', 'p' + i));
  lote.set(doc(db, 'relatorio', 'atual'), {
    versao: Date.now(),
    partes: pedacos.length,
    resumo,
    atualizadoEm: serverTimestamp(),
    atualizadoPor: email || ''
  });
  await lote.commit();
  return pedacos.length;
}
