// Página Estoque: giro e cobertura, estoque D1 e CF, divergências de balanço.
// Dados gravados pelo coletor do Microvix em faturamento/microvix/dias:
//   _estoque (dia da foto e lojas), _estoque_{empresa} = { dia, p: [[cod, qtd, custo, venda]] }
//   _estmes_{AAAA-MM} = { dias, q: {emp: {cod: qtd vendida}}, a: [[dia, emp, doc, série, E/S, cod, qtd, custo, tabela, descrição, hora]] }
//   _est_{hoje} = { q, a } (ajustes de hoje, ainda fora do mês)
//   _produtos = { p: {cod: [nome, setor, marca, linha]} }, _lojas = { l: {emp: nome} }
import { exigir, db } from "./sessao.js?v=10";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const ses = await exigir('ver:estoque', 'estoque');
document.body.classList.add('mostra-pagina');

// ---------- utilidades ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl0 = (v) => Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : '—';
const brl2 = (v) => Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—';
const num0 = (v) => Number.isFinite(v) ? v.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : '—';
const num1 = (v) => Number.isFinite(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
const fmtD = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const HOJE = fmtD(new Date()), MES_ATUAL = HOJE.slice(0, 7), INICIO = '2026-12';
const br = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const somaMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };
const nomeMes = (mes) => new Date(mes + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000) + 1;
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sem = (s) => limpa(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const titulo = (s) => limpa(s).toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(Sc|Rs|Pr|Adm|Tcl|Lg)\b/g, (x) => x.toUpperCase()).replace(/(.)\b(Do|Da|De|Dos|Das|E)\b/g, (m, a, b) => a + b.toLowerCase());
const nomeLoja = (n) => titulo(String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '')).replace(/^Quality Assistencia e Acessorios$/i, 'Quality').replace(/^Adm - Deposito$/i, 'ADM - Depósito');
const SETOR_MS = { TELEFONIA: 'Telefonia', 'ACESSÓRIOS': 'Acessórios', ACESSORIOS: 'Acessórios', ASSISTENCIA: 'Assistência', 'ASSISTÊNCIA': 'Assistência', TABLET: 'Tablet', GERAL: 'Geral', INOVARE: 'Inovare' };
const SEM_ESTOQUE = new Set(['Assistência', 'Inovare']);     // serviços: só entram se houver estoque
const RX_D1 = /(^|[^A-Z0-9])D1([^A-Z0-9]|$)/, RX_CF = /(^|[^A-Z0-9])CF([^A-Z0-9]|$)/;

// ---------- leitura ----------
const ler = async (id) => {
  try { const s = await getDoc(doc(db, 'faturamento', 'microvix', 'dias', id)); return s.exists() ? JSON.parse(s.data().json || 'null') : null; }
  catch (e) { console.error(id, e); return null; }
};

const D = { P: {}, L: {}, EST: {}, VEND: {}, AJ: [], dias: [], fotoDia: '', meses: [] };

async function carregar() {
  const meses = []; for (let m = INICIO; m <= MES_ATUAL; m = somaMes(m, 1)) meses.push(m);
  const [prod, lojas, foto, hoje, ...mds] = await Promise.all([ler('_produtos'), ler('_lojas'), ler('_estoque'), ler('_est_' + HOJE), ...meses.map((m) => ler('_estmes_' + m))]);
  D.P = (prod && prod.p) || {};
  D.L = (lojas && lojas.l) || {};
  D.fotoDia = foto ? foto.dia : '';
  const fotos = foto ? await Promise.all((foto.lojas || []).map((e) => ler('_estoque_' + e))) : [];
  fotos.forEach((f) => {
    if (!f) return;
    const o = D.EST[f.emp] = {};
    f.p.forEach(([cod, q, c, v]) => { o[cod] = { q, c, v }; });
  });
  const dias = new Set();
  mds.forEach((md, i) => {
    if (!md) return;
    D.meses.push(meses[i]);
    (md.dias || []).forEach((d) => dias.add(d));
    Object.keys(md.q || {}).forEach((emp) => { const o = D.VEND[emp] = D.VEND[emp] || {}; Object.keys(md.q[emp]).forEach((c) => { o[c] = (o[c] || 0) + md.q[emp][c]; }); });
    (md.a || []).forEach((x) => D.AJ.push(x));
  });
  if (hoje) {
    if (!D.meses.includes(MES_ATUAL)) D.meses.push(MES_ATUAL);
    (hoje.a || []).forEach((x) => D.AJ.push([HOJE].concat(x)));
  }
  D.dias = [...dias].sort();
  D.AJ = D.AJ.map(([dia, emp, docN, serie, op, cod, qtd, custo, tab, descr, hora]) => ({ dia, emp: String(emp), doc: docN, serie, op, cod: String(cod), qtd, custo, tab, descr: limpa(descr) || '(sem descrição)', hora }));
}

// Cadastro do produto
function info(cod) {
  const p = D.P[cod];
  const nome = p ? limpa(p[0]) : 'Produto ' + cod;
  const setor = p && SETOR_MS[sem(p[1])] ? SETOR_MS[sem(p[1])] : (/INOVARE/i.test(nome) ? 'Inovare' : (p && limpa(p[1]) ? titulo(p[1]) : 'Assistência'));
  const lin = p ? limpa(p[3]).replace(/[\s-]+$/, '') : '';
  const linha = lin ? titulo(lin) : '—';
  const n = sem(nome);
  return { cod, nome, setor, linha, d1: RX_D1.test(n), cf: RX_CF.test(n) };
}
const INFO = {}; const inf = (cod) => INFO[cod] || (INFO[cod] = info(cod));
const lojaNome = (emp) => nomeLoja(D.L[emp]) || 'Loja ' + emp;

// ---------- estado e filtros ----------
const st = { v: 'giro', loja: 'todas', setor: '', linha: '', busca: '', top: 50, d1cf: 'todos', mes: 'todos', descr: '', abertos: new Set(), ord: {} };
const lojasSel = () => st.loja === 'todas' ? Object.keys(D.L).filter((e) => D.EST[e] || D.VEND[e]) : [st.loja];
function passa(i, extra) {
  if (st.setor && i.setor !== st.setor) return false;
  if (st.linha && i.linha !== st.linha) return false;
  if (st.busca) { const b = sem(st.busca); if (!sem(i.nome).includes(b) && !String(i.cod).includes(b) && !(extra && sem(extra).includes(b))) return false; }
  return true;
}

// Ordenação por coluna: clique no cabeçalho.
function ordenar(id, rows, padrao) {
  const o = st.ord[id] || padrao;
  if (!o) return rows;
  const s = o.d === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const x = a[o.k], y = b[o.k];
    if (typeof x === 'string' || typeof y === 'string') return s * String(x || '').localeCompare(String(y || ''), 'pt-BR');
    const fx = Number.isFinite(x) ? x : -Infinity, fy = Number.isFinite(y) ? y : -Infinity;
    return s * (fx - fy);
  });
}
function cabecalho(id, cols, padrao) {
  const o = st.ord[id] || padrao || {};
  return '<thead><tr>' + cols.map((c) => `<th class="${c.txt ? 'txt' : ''} ${o.k === c.k ? o.d : ''}" ${c.k ? `data-ord="${c.k}" data-tab="${id}"` : ''}>${c.t}</th>`).join('') + '</tr></thead>';
}
document.addEventListener('click', (e) => {
  const th = e.target.closest('th[data-ord]');
  if (!th) return;
  const id = th.dataset.tab, k = th.dataset.ord, o = st.ord[id];
  st.ord[id] = { k, d: o && o.k === k && o.d === 'desc' ? 'asc' : 'desc' };
  desenhar();
});

// CSV (separador ; e vírgula decimal, para abrir direto no Excel)
function baixarCSV(nome, cols, rows) {
  const val = (v) => typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const txt = [cols.map((c) => val(c.csv || c.t.replace(/<[^>]+>/g, ''))).join(';')].concat(rows.map((r) => cols.map((c) => val(c.x ? c.x(r) : r[c.k])).join(';'))).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + txt], { type: 'text/csv;charset=utf-8' }));
  a.download = nome + '-' + HOJE + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const kpis = (lista) => { $('kpis').innerHTML = lista.map(([r, v, d]) => `<div class="kpi"><div class="r">${r}</div><div class="v">${v}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`).join(''); };
function cobTxt(est, media) {
  if (!(est > 0)) return '<span class="ruim">sem estoque</span>';
  if (!(media > 0)) return '<span class="mu">sem venda</span>';
  const c = est / media;
  return `<span class="${c < 7 ? 'ruim' : c < 15 ? 'atencao' : ''}">${num0(c)} dias</span>`;
}

// ---------- 1) Giro e cobertura ----------
function linhasGiro() {
  const lojas = lojasSel(), nDias = D.dias.length ? diasEntre(D.dias[0], D.dias[D.dias.length - 1]) : 0;
  const m = {};
  const pega = (cod) => m[cod] || (m[cod] = { cod, vend: 0, est: 0, cq: 0, vq: 0, cAny: null, vAny: null, porLoja: {} });
  lojas.forEach((emp) => {
    const V = D.VEND[emp] || {}, E = D.EST[emp] || {};
    Object.keys(V).forEach((cod) => { const r = pega(cod); r.vend += V[cod]; (r.porLoja[emp] = r.porLoja[emp] || { vend: 0, est: 0 }).vend += V[cod]; });
    Object.keys(E).forEach((cod) => {
      const r = pega(cod), e = E[cod], pl = (r.porLoja[emp] = r.porLoja[emp] || { vend: 0, est: 0 });
      pl.est += e.q; pl.c = e.c; pl.v = e.v;
      r.est += e.q;
      if (e.q > 0) { r.cq += e.c * e.q; r.vq += e.v * e.q; }
      if (r.cAny == null) { r.cAny = e.c; r.vAny = e.v; }
    });
  });
  return { nDias, rows: Object.values(m).map((r) => {
    const i = inf(r.cod), q = Math.max(r.est, 0);
    const c = q > 0 ? r.cq / q : r.cAny, v = q > 0 ? r.vq / q : r.vAny;
    const media = nDias ? r.vend / nDias : NaN;
    return Object.assign(r, { nome: i.nome, setor: i.setor, linha: i.linha, media, c, v, cob: r.est > 0 && media > 0 ? r.est / media : (r.est > 0 ? Infinity : 0), custoT: q * (c || 0), vendaT: q * (v || 0), nDias });
  }).filter((r) => (r.vend > 0 || r.est > 0) && !(SEM_ESTOQUE.has(r.setor) && !(r.est > 0)) && passa(inf(r.cod))) };
}

const COLS_GIRO = [
  { k: 'pos', t: '#' }, { k: 'nome', t: 'Produto', txt: true }, { k: 'setor', t: 'Setor', txt: true }, { k: 'linha', t: 'Linha', txt: true },
  { k: 'vend', t: 'Vendidos', x: (r) => r.vend }, { k: 'media', t: 'Média/dia' }, { k: 'est', t: 'Estoque' }, { k: 'cob', t: 'Cobertura', csv: 'Cobertura (dias)', x: (r) => Number.isFinite(r.cob) ? Math.round(r.cob) : '' },
  { k: 'c', t: 'Custo un.' }, { k: 'v', t: 'Venda un.' }, { k: 'custoT', t: 'Estoque a custo' }, { k: 'vendaT', t: 'Estoque a venda' }
];

function giro() {
  const { nDias, rows } = linhasGiro();
  let lista = rows.filter((r) => r.vend > 0).sort((a, b) => b.vend - a.vend || b.est - a.est);
  lista.forEach((r, k) => { r.pos = k + 1; });
  if (st.top === 'parados') { lista = rows.filter((r) => !(r.vend > 0) && r.est > 0).sort((a, b) => b.custoT - a.custoT); lista.forEach((r, k) => { r.pos = k + 1; }); }
  else if (st.top !== 'todos') lista = lista.slice(0, st.top);
  lista = ordenar('giro', lista);
  const tot = rows.reduce((t, r) => { t.est += Math.max(r.est, 0); t.custo += r.custoT; t.venda += r.vendaT; t.vend += r.vend; return t; }, { est: 0, custo: 0, venda: 0, vend: 0 });
  const falta = lista.filter((r) => r.vend > 0 && !(r.est > 0)).length, curta = lista.filter((r) => r.vend > 0 && r.est > 0 && r.cob < 7).length;
  const parados = rows.filter((r) => !(r.vend > 0) && r.est > 0);
  kpis([
    ['Estoque', num0(tot.est) + ' un.', 'Produtos da seleção'],
    ['Estoque a custo', brl0(tot.custo), 'A venda: ' + brl0(tot.venda)],
    ['Vendidos no período', num0(tot.vend) + ' un.', nDias ? `${nDias} dias · ${num1(tot.vend / nDias)} un./dia` : ''],
    ['Acabam em menos de 7 dias', num0(curta), falta ? `${falta} já sem estoque na lista` : 'Na lista exibida'],
    ['Parados (sem venda)', num0(parados.length), brl0(parados.reduce((s, r) => s + r.custoT, 0)) + ' a custo']
  ]);
  const umaLoja = st.loja !== 'todas';
  const corpo = lista.map((r) => {
    const abre = !umaLoja && st.abertos.has('g' + r.cod);
    let h = `<tr class="${umaLoja ? '' : 'clic'}" data-abre="g${esc(r.cod)}">
      <td>${r.pos}</td><td class="txt nome" title="${esc(r.nome)} · cód. ${esc(r.cod)}">${umaLoja ? '' : (abre ? '▾ ' : '▸ ')}${esc(r.nome)}</td><td class="txt">${esc(r.setor)}</td><td class="txt">${esc(r.linha)}</td>
      <td>${num0(r.vend)}</td><td>${num1(r.media)}</td><td>${num0(r.est)}</td><td>${cobTxt(r.est, r.media)}</td>
      <td>${brl2(r.c)}</td><td>${brl2(r.v)}</td><td>${brl0(r.custoT)}</td><td>${brl0(r.vendaT)}</td></tr>`;
    if (abre) {
      Object.keys(r.porLoja).map((emp) => ({ emp, ...r.porLoja[emp] })).sort((a, b) => b.vend - a.vend || b.est - a.est).forEach((p) => {
        const md = nDias ? p.vend / nDias : NaN;
        h += `<tr class="sub"><td></td><td class="txt nome">${esc(lojaNome(p.emp))}</td><td></td><td></td><td>${num0(p.vend)}</td><td>${num1(md)}</td><td>${num0(p.est)}</td><td>${cobTxt(p.est, md)}</td><td>${brl2(p.c)}</td><td>${brl2(p.v)}</td><td>${brl0(Math.max(p.est, 0) * (p.c || 0))}</td><td>${brl0(Math.max(p.est, 0) * (p.v || 0))}</td></tr>`;
      });
    }
    return h;
  }).join('');
  const t = lista.reduce((s, r) => { s.vend += r.vend; s.est += Math.max(r.est, 0); s.c += r.custoT; s.v += r.vendaT; return s; }, { vend: 0, est: 0, c: 0, v: 0 });
  const tops = [[10, 'Top 10'], [50, 'Top 50'], [100, 'Top 100'], ['todos', 'Todos'], ['parados', 'Parados']];
  $('v-giro').innerHTML = `<div class="cartao">
    <div class="linha2"><div><h2>${st.top === 'parados' ? 'Estoque parado' : 'Mais vendidos'} ${umaLoja ? '· ' + esc(lojaNome(st.loja)) : '· todas as lojas'}</h2>
    <p class="ajuda">${st.top === 'parados' ? 'Produtos com estoque e nenhuma venda no período, do maior valor a custo para o menor.' : 'Ranking pela quantidade vendida no período inteiro. Cobertura = estoque ÷ média de venda por dia.'}${umaLoja ? '' : ' Clique num produto para ver cada loja.'}</p></div>
    <div class="top" id="tops">${tops.map(([k, n]) => `<button type="button" data-top="${k}" aria-pressed="${String(st.top) === String(k)}">${n}</button>`).join('')} <button type="button" class="btn-csv" id="csv-giro">Baixar CSV</button></div></div>
    ${lista.length ? `<div class="tabela"><table>${cabecalho('giro', COLS_GIRO)}<tbody>${corpo}</tbody>
    <tfoot><tr class="total"><td></td><td class="txt">Total (${num0(lista.length)} produtos)</td><td></td><td></td><td>${num0(t.vend)}</td><td>${nDias ? num1(t.vend / nDias) : '—'}</td><td>${num0(t.est)}</td><td></td><td></td><td></td><td>${brl0(t.c)}</td><td>${brl0(t.v)}</td></tr></tfoot></table></div>` : '<p class="vazio">Nenhum produto com esses filtros.</p>'}
  </div>`;
  $('tops').querySelectorAll('[data-top]').forEach((b) => { b.onclick = () => { st.top = /^\d+$/.test(b.dataset.top) ? Number(b.dataset.top) : b.dataset.top; desenhar(); }; });
  $('csv-giro').onclick = () => baixarCSV('estoque-giro', COLS_GIRO, lista);
  ligarAbre('v-giro');
  $('nota').textContent = `Período das vendas: ${br(D.dias[0])} a ${br(D.dias[D.dias.length - 1])} (dias fechados). Estoque: foto do Microvix de ${br(D.fotoDia)}. Custo e venda são os do cadastro da loja; em "todas as lojas", média ponderada pelo estoque. Lojas no uCase (Tijucas e São João Batista) ainda não entram.`;
}

function ligarAbre(id) {
  $(id).querySelectorAll('tr.clic[data-abre]').forEach((tr) => {
    tr.onclick = () => { const k = tr.dataset.abre; st.abertos.has(k) ? st.abertos.delete(k) : st.abertos.add(k); desenhar(); };
  });
}

// ---------- 2) D1 e CF ----------
const COLS_D1 = [
  { k: 'tipo', t: 'Tipo', txt: true }, { k: 'nome', t: 'Produto', txt: true }, { k: 'setor', t: 'Setor', txt: true }, { k: 'linha', t: 'Linha', txt: true },
  { k: 'est', t: 'Estoque' }, { k: 'c', t: 'Custo un.' }, { k: 'custoT', t: 'Custo total' }, { k: 'v', t: 'Venda un.' }, { k: 'vendaT', t: 'Venda total' },
  { k: 'vend', t: 'Vendidos no período' }, { k: 'cob', t: 'Cobertura', csv: 'Cobertura (dias)', x: (r) => Number.isFinite(r.cob) ? Math.round(r.cob) : '' }
];
function d1cf() {
  const { nDias, rows } = linhasGiro();
  const todos = rows.filter((r) => r.est > 0 && (inf(r.cod).d1 || inf(r.cod).cf)).map((r) => Object.assign(r, { tipo: inf(r.cod).d1 && inf(r.cod).cf ? 'D1 e CF' : inf(r.cod).d1 ? 'D1' : 'CF' }));
  const soma = (f) => todos.filter(f).reduce((s, r) => { s.q += r.est; s.c += r.custoT; s.v += r.vendaT; return s; }, { q: 0, c: 0, v: 0 });
  const a = soma((r) => inf(r.cod).d1), b = soma((r) => inf(r.cod).cf);
  kpis([
    ['D1 em estoque', num0(a.q) + ' un.', brl0(a.c) + ' a custo'],
    ['D1 a venda', brl0(a.v), ''],
    ['CF em estoque', num0(b.q) + ' un.', brl0(b.c) + ' a custo'],
    ['CF a venda', brl0(b.v), ''],
    ['Total D1 + CF a custo', brl0(soma(() => true).c), num0(todos.length) + ' produtos']
  ]);
  let lista = todos.filter((r) => st.d1cf === 'todos' || (st.d1cf === 'd1' ? inf(r.cod).d1 : inf(r.cod).cf));
  lista = ordenar('d1', lista, { k: 'custoT', d: 'desc' });
  // Por loja
  const pl = {};
  lista.forEach((r) => Object.keys(r.porLoja).forEach((emp) => {
    const p = r.porLoja[emp]; if (!(p.est > 0)) return;
    const o = pl[emp] = pl[emp] || { emp, nome: lojaNome(emp), d1q: 0, d1c: 0, d1v: 0, cfq: 0, cfc: 0, cfv: 0 };
    if (inf(r.cod).d1) { o.d1q += p.est; o.d1c += p.est * (p.c || 0); o.d1v += p.est * (p.v || 0); }
    if (inf(r.cod).cf) { o.cfq += p.est; o.cfc += p.est * (p.c || 0); o.cfv += p.est * (p.v || 0); }
  }));
  const COLS_PL = [{ k: 'nome', t: 'Loja', txt: true }, { k: 'd1q', t: 'D1 un.' }, { k: 'd1c', t: 'D1 a custo' }, { k: 'd1v', t: 'D1 a venda' }, { k: 'cfq', t: 'CF un.' }, { k: 'cfc', t: 'CF a custo' }, { k: 'cfv', t: 'CF a venda' }];
  const lojas = ordenar('d1loja', Object.values(pl), { k: 'd1c', d: 'desc' });
  const tl = lojas.reduce((s, o) => { COLS_PL.slice(1).forEach((c) => { s[c.k] = (s[c.k] || 0) + o[c.k]; }); return s; }, {});
  const umaLoja = st.loja !== 'todas';
  const selo = (r) => (inf(r.cod).d1 ? '<span class="selo d1">D1</span>' : '') + (inf(r.cod).cf ? '<span class="selo cf">CF</span>' : '');
  const corpo = lista.map((r) => {
    const abre = !umaLoja && st.abertos.has('d' + r.cod);
    let h = `<tr class="${umaLoja ? '' : 'clic'}" data-abre="d${esc(r.cod)}"><td class="txt">${selo(r)}</td><td class="txt nome" title="${esc(r.nome)} · cód. ${esc(r.cod)}">${umaLoja ? '' : (abre ? '▾ ' : '▸ ')}${esc(r.nome)}</td>
      <td class="txt">${esc(r.setor)}</td><td class="txt">${esc(r.linha)}</td><td>${num0(r.est)}</td><td>${brl2(r.c)}</td><td>${brl0(r.custoT)}</td><td>${brl2(r.v)}</td><td>${brl0(r.vendaT)}</td><td>${num0(r.vend)}</td><td>${cobTxt(r.est, r.media)}</td></tr>`;
    if (abre) Object.keys(r.porLoja).map((emp) => ({ emp, ...r.porLoja[emp] })).filter((p) => p.est > 0).sort((x, y) => y.est - x.est).forEach((p) => {
      const md = nDias ? p.vend / nDias : NaN;
      h += `<tr class="sub"><td></td><td class="txt nome">${esc(lojaNome(p.emp))}</td><td></td><td></td><td>${num0(p.est)}</td><td>${brl2(p.c)}</td><td>${brl0(p.est * (p.c || 0))}</td><td>${brl2(p.v)}</td><td>${brl0(p.est * (p.v || 0))}</td><td>${num0(p.vend)}</td><td>${cobTxt(p.est, md)}</td></tr>`;
    });
    return h;
  }).join('');
  const t = lista.reduce((s, r) => { s.q += r.est; s.c += r.custoT; s.v += r.vendaT; s.vend += r.vend; return s; }, { q: 0, c: 0, v: 0, vend: 0 });
  $('v-d1cf').innerHTML = `
  ${umaLoja ? '' : `<div class="cartao"><h2>Por loja</h2><p class="ajuda">Estoque com D1 ou CF na descrição do produto.</p>
    ${lojas.length ? `<div class="tabela curta"><table>${cabecalho('d1loja', COLS_PL, { k: 'd1c', d: 'desc' })}<tbody>${lojas.map((o) => `<tr><td class="txt">${esc(o.nome)}</td><td>${num0(o.d1q)}</td><td>${brl0(o.d1c)}</td><td>${brl0(o.d1v)}</td><td>${num0(o.cfq)}</td><td>${brl0(o.cfc)}</td><td>${brl0(o.cfv)}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt">Total</td><td>${num0(tl.d1q)}</td><td>${brl0(tl.d1c)}</td><td>${brl0(tl.d1v)}</td><td>${num0(tl.cfq)}</td><td>${brl0(tl.cfc)}</td><td>${brl0(tl.cfv)}</td></tr></tfoot></table></div>` : '<p class="vazio">Nenhum produto D1 ou CF em estoque.</p>'}</div>`}
  <div class="cartao"><div class="linha2"><div><h2>Produtos D1 e CF ${umaLoja ? '· ' + esc(lojaNome(st.loja)) : ''}</h2><p class="ajuda">Produtos com "D1" ou "CF" em qualquer parte da descrição.${umaLoja ? '' : ' Clique num produto para ver cada loja.'}</p></div>
    <div class="top" id="tipos">${[['todos', 'D1 e CF'], ['d1', 'Só D1'], ['cf', 'Só CF']].map(([k, n]) => `<button type="button" data-t="${k}" aria-pressed="${st.d1cf === k}">${n}</button>`).join('')} <button type="button" class="btn-csv" id="csv-d1">Baixar CSV</button></div></div>
    ${lista.length ? `<div class="tabela"><table>${cabecalho('d1', COLS_D1, { k: 'custoT', d: 'desc' })}<tbody>${corpo}</tbody>
    <tfoot><tr class="total"><td></td><td class="txt">Total (${num0(lista.length)} produtos)</td><td></td><td></td><td>${num0(t.q)}</td><td></td><td>${brl0(t.c)}</td><td></td><td>${brl0(t.v)}</td><td>${num0(t.vend)}</td><td></td></tr></tfoot></table></div>` : '<p class="vazio">Nenhum produto com esses filtros.</p>'}</div>`;
  $('tipos').querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { st.d1cf = b.dataset.t; desenhar(); }; });
  $('csv-d1').onclick = () => baixarCSV('estoque-d1-cf', COLS_D1, lista);
  ligarAbre('v-d1cf');
  $('nota').textContent = `Estoque: foto do Microvix de ${br(D.fotoDia)}. Vendas e cobertura: ${br(D.dias[0])} a ${br(D.dias[D.dias.length - 1])}.`;
}

// ---------- 3) Balanço ----------
const COLS_AJ = [
  { k: 'dia', t: 'Data', txt: true, x: (r) => br(r.dia) }, { k: 'loja', t: 'Loja', txt: true }, { k: 'descr', t: 'Descrição do balanço', txt: true }, { k: 'docTxt', t: 'Documento', txt: true },
  { k: 'nome', t: 'Produto', txt: true }, { k: 'setor', t: 'Setor', txt: true }, { k: 'q', t: 'Qtd' }, { k: 'c', t: 'Custo un.' }, { k: 'ct', t: 'Custo total' }, { k: 'v', t: 'Venda un.' }, { k: 'vt', t: 'Venda total' }
];
function linhasBalanco() {
  const lojas = new Set(lojasSel());
  return D.AJ.filter((a) => (st.mes === 'todos' || a.dia.slice(0, 7) === st.mes) && lojas.has(a.emp)).map((a) => {
    const i = inf(a.cod), e = (D.EST[a.emp] || {})[a.cod] || {}, s = a.op === 'E' ? 1 : -1;
    const c = a.custo > 0 ? a.custo : (e.c || 0), v = e.v > 0 ? e.v : (a.tab || 0), q = s * Math.abs(a.qtd);
    return { ...a, nome: i.nome, setor: i.setor, linha: i.linha, loja: lojaNome(a.emp), docTxt: a.doc + (a.serie ? '/' + a.serie : ''), q, c, v, ct: q * c, vt: q * v };
  }).filter((r) => passa(inf(r.cod), r.descr));
}
function balanco() {
  const todas = linhasBalanco(), lista = st.descr ? todas.filter((r) => r.descr === st.descr) : todas;
  const agrupa = (chave, nome) => {
    const g = {};
    lista.forEach((r) => {
      const k = chave(r), o = g[k] = g[k] || { k, nome: nome(r), docs: new Set(), lojas: new Set(), sq: 0, fq: 0, sc: 0, fc: 0, sv: 0, fv: 0 };
      o.docs.add(r.emp + '|' + r.docTxt); o.lojas.add(r.emp);
      if (r.q > 0) { o.sq += r.q; o.sc += r.ct; o.sv += r.vt; } else { o.fq += -r.q; o.fc += -r.ct; o.fv += -r.vt; }
    });
    return Object.values(g).map((o) => Object.assign(o, { nDocs: o.docs.size, nLojas: o.lojas.size, saldoC: o.sc - o.fc, saldoV: o.sv - o.fv }));
  };
  const porDesc = ordenar('bdesc', agrupa((r) => r.descr, (r) => r.descr), { k: 'saldoC', d: 'asc' });
  const porLoja = ordenar('bloja', agrupa((r) => r.emp, (r) => r.loja), { k: 'saldoC', d: 'asc' });
  const tot = porLoja.reduce((s, o) => { ['sq', 'fq', 'sc', 'fc', 'sv', 'fv', 'nDocs'].forEach((k) => { s[k] += o[k]; }); return s; }, { sq: 0, fq: 0, sc: 0, fc: 0, sv: 0, fv: 0, nDocs: 0 });
  kpis([
    ['Sobras', num0(tot.sq) + ' un.', brl0(tot.sc) + ' a custo · ' + brl0(tot.sv) + ' a venda'],
    ['Faltas', num0(tot.fq) + ' un.', brl0(tot.fc) + ' a custo · ' + brl0(tot.fv) + ' a venda'],
    ['Saldo a custo', `<span class="${tot.sc - tot.fc < 0 ? 'ruim' : 'ok'}">${brl0(tot.sc - tot.fc)}</span>`, 'Sobras − faltas'],
    ['Saldo a venda', `<span class="${tot.sv - tot.fv < 0 ? 'ruim' : 'ok'}">${brl0(tot.sv - tot.fv)}</span>`, ''],
    ['Balanços lançados', num0(tot.nDocs), num0(lista.length) + ' itens com divergência']
  ]);
  const COLS_G = (n) => [{ k: 'nome', t: n, txt: true }, { k: 'nDocs', t: 'Lançamentos' }, { k: n === 'Loja' ? 'nDocs' : 'nLojas', t: n === 'Loja' ? '' : 'Lojas' },
    { k: 'sq', t: 'Sobra un.' }, { k: 'fq', t: 'Falta un.' }, { k: 'sc', t: 'Sobra a custo' }, { k: 'fc', t: 'Falta a custo' }, { k: 'saldoC', t: 'Saldo a custo' }, { k: 'saldoV', t: 'Saldo a venda' }];
  const tabG = (id, cols, rows, clic) => `<div class="tabela curta"><table>${cabecalho(id, cols.filter((c) => c.t), { k: 'saldoC', d: 'asc' })}<tbody>${rows.map((o) => `<tr class="${clic ? 'clic' : ''}" data-desc="${clic ? esc(o.k) : ''}">
    <td class="txt ${clic ? 'nome desc' : ''}">${esc(o.nome)}</td><td>${num0(o.nDocs)}</td>${cols[2].t ? `<td>${num0(o.nLojas)}</td>` : ''}<td>${num0(o.sq)}</td><td>${num0(o.fq)}</td><td>${brl0(o.sc)}</td><td>${brl0(o.fc)}</td>
    <td class="${o.saldoC < 0 ? 'ruim' : ''}">${brl0(o.saldoC)}</td><td class="${o.saldoV < 0 ? 'ruim' : ''}">${brl0(o.saldoV)}</td></tr>`).join('')}</tbody></table></div>`;
  const det = ordenar('baj', lista, { k: 'dia', d: 'desc' });
  const umaLoja = st.loja !== 'todas';
  $('v-balanco').innerHTML = !todas.length ? `<div class="cartao"><p class="vazio">Nenhuma divergência de balanço ${st.mes === 'todos' ? 'no período' : 'em ' + nomeMes(st.mes)} com esses filtros.</p></div>` : `
  <div class="grade2">
    <div class="cartao"><h2>Por descrição do balanço</h2><p class="ajuda">A descrição lançada no balanço do Microvix. Clique para ver só os itens dela.</p>${tabG('bdesc', COLS_G('Descrição'), porDesc, true)}</div>
    ${umaLoja ? '' : `<div class="cartao"><h2>Por loja</h2><p class="ajuda">Soma das divergências de cada loja.</p>${tabG('bloja', COLS_G('Loja'), porLoja, false)}</div>`}
  </div>
  <div class="cartao"><div class="linha2"><div><h2>Itens com divergência${st.descr ? ` · “${esc(st.descr)}” <a href="#" id="limpa-desc">(ver todas)</a>` : ''}</h2>
    <p class="ajuda">Quantidade positiva = sobra; negativa = falta. Custo do próprio lançamento; preço de venda do cadastro da loja.</p></div>
    <button type="button" class="btn-csv" id="csv-bal">Baixar CSV</button></div>
    <div class="tabela"><table>${cabecalho('baj', COLS_AJ, { k: 'dia', d: 'desc' })}<tbody>${det.map((r) => `<tr>
      <td class="txt">${br(r.dia)}</td><td class="txt">${esc(r.loja)}</td><td class="txt desc">${esc(r.descr)}</td><td class="txt">${esc(r.docTxt)}</td>
      <td class="txt nome" title="${esc(r.nome)} · cód. ${esc(r.cod)}">${esc(r.nome)}</td><td class="txt">${esc(r.setor)}</td>
      <td class="${r.q < 0 ? 'ruim' : 'ok'}">${r.q > 0 ? '+' : ''}${num0(r.q)}</td><td>${brl2(r.c)}</td><td class="${r.ct < 0 ? 'ruim' : ''}">${brl2(r.ct)}</td><td>${brl2(r.v)}</td><td class="${r.vt < 0 ? 'ruim' : ''}">${brl2(r.vt)}</td></tr>`).join('')}</tbody></table></div></div>`;
  $('v-balanco').querySelectorAll('tr.clic[data-desc]').forEach((tr) => { tr.onclick = () => { st.descr = st.descr === tr.dataset.desc ? '' : tr.dataset.desc; desenhar(); }; });
  const lp = $('limpa-desc'); if (lp) lp.onclick = (e) => { e.preventDefault(); st.descr = ''; desenhar(); };
  const cb = $('csv-bal'); if (cb) cb.onclick = () => baixarCSV('balanco-divergencias', COLS_AJ, det);
  $('nota').textContent = `Divergências lançadas nos balanços do Microvix desde ${br(INICIO + '-01')}, atualizadas de hora em hora. Ajustes automáticos da transferência entre filiais não entram.`;
}

// ---------- filtros e desenho ----------
function montarFiltros() {
  const lojas = Object.keys(D.L).filter((e) => D.EST[e] || D.VEND[e]).sort((a, b) => lojaNome(a).localeCompare(lojaNome(b), 'pt-BR'));
  $('f-loja').innerHTML = '<option value="todas">Todas as lojas</option>' + lojas.map((e) => `<option value="${esc(e)}">${esc(lojaNome(e))}</option>`).join('');
  const cods = new Set(); Object.values(D.EST).forEach((o) => Object.keys(o).forEach((c) => cods.add(c))); Object.values(D.VEND).forEach((o) => Object.keys(o).forEach((c) => cods.add(c)));
  const setores = new Set(); cods.forEach((c) => setores.add(inf(c).setor));
  $('f-setor').innerHTML = '<option value="">Todos os setores</option>' + [...setores].sort().map((s) => `<option>${esc(s)}</option>`).join('');
  const linhas = () => { const l = new Set(); cods.forEach((c) => { const i = inf(c); if (!st.setor || i.setor === st.setor) l.add(i.linha); }); return [...l].sort(); };
  const ml = () => { $('f-linha').innerHTML = '<option value="">Todas as linhas</option>' + linhas().map((s) => `<option ${s === st.linha ? 'selected' : ''}>${esc(s)}</option>`).join(''); };
  ml();
  $('f-mes').innerHTML = '<option value="todos">Todo o período</option>' + D.meses.slice().reverse().map((m) => `<option value="${m}">${nomeMes(m)}</option>`).join('');
  $('f-loja').onchange = () => { st.loja = $('f-loja').value; desenhar(); };
  $('f-setor').onchange = () => { st.setor = $('f-setor').value; st.linha = ''; ml(); desenhar(); };
  $('f-linha').onchange = () => { st.linha = $('f-linha').value; desenhar(); };
  $('f-mes').onchange = () => { st.mes = $('f-mes').value; desenhar(); };
  let tm; $('f-busca').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { st.busca = $('f-busca').value.trim(); desenhar(); }, 250); };
  $('abas').querySelectorAll('button').forEach((b) => { b.onclick = () => { st.v = b.dataset.v; desenhar(); }; });
}

function desenhar() {
  $('abas').querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === st.v)));
  document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== st.v; });
  $('f-mes').hidden = st.v !== 'balanco';
  const y = scrollY;
  if (st.v === 'giro') giro(); else if (st.v === 'd1cf') d1cf(); else balanco();
  scrollTo(0, y);
  $('sub').textContent = `Estoque de ${br(D.fotoDia) || '—'} · vendas de ${br(D.dias[0]) || '—'} a ${br(D.dias[D.dias.length - 1]) || '—'}`;
}

try {
  await carregar();
  if (!D.fotoDia && !D.dias.length) {
    $('es-aviso').hidden = false; $('es-conteudo').hidden = true;
    $('es-aviso').textContent = 'Os dados de estoque ainda não foram gerados pelo coletor do Microvix.';
    $('sub').textContent = '';
  } else {
    montarFiltros();
    const v = location.hash.slice(1); if (['giro', 'd1cf', 'balanco'].includes(v)) st.v = v;
    desenhar();
  }
} catch (e) {
  console.error(e);
  $('es-aviso').hidden = false; $('es-conteudo').hidden = true;
  $('es-aviso').textContent = 'Não foi possível carregar o estoque: ' + (e.message || e);
}
