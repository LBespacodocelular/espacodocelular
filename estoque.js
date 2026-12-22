// Página Estoque: giro e cobertura, estoque D1 e CF, divergências de balanço.
// Dados gravados pelo coletor do Microvix em faturamento/microvix/dias:
//   _estoque (dia da foto e lojas), _estoque_{empresa} = { dia, p: [[cod, qtd, custo, venda]] }
//   _estmes_{AAAA-MM} = { dias, q: {emp: {cod: qtd vendida}}, a: [[dia, emp, doc, série, E/S, cod, qtd, custo, tabela, descrição, hora]] }
//   _est_{hoje} = { q, a } (ajustes de hoje, ainda fora do mês)
//   _produtos = { p: {cod: [nome, setor, marca, linha]} }, _lojas = { l: {emp: nome} }
import { exigir, db } from "./sessao.js?v=30";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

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

const D = { P: {}, L: {}, EST: {}, VEND: {}, AJ: [], dias: [], fotoDia: '', meses: [], BAL: [], BALP: {} };

async function carregar() {
  const meses = []; for (let m = INICIO; m <= MES_ATUAL; m = somaMes(m, 1)) meses.push(m);
  const [prod, lojas, foto, hoje, bal, ...mds] = await Promise.all([ler('_produtos'), ler('_lojas'), ler('_estoque'), ler('_est_' + HOJE), ler('_estbal'), ...meses.map((m) => ler('_estmes_' + m))]);
  if (bal) { D.BAL = (bal.b || []).map(([id, emp, descr, dt]) => ({ id: String(id), emp: String(emp), descr: limpa(descr), dt: String(dt || '') })); D.BALP = bal.p || {}; }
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
  D.AJ = D.AJ.map(([dia, emp, docN, serie, op, cod, qtd, custo, tab, descr, hora]) => ({ dia, emp: String(emp), doc: docN, serie, op, cod: String(cod), qtd, custo, tab, obs: limpa(descr), hora: String(hora || '') }));
  // Lojas liberadas para o usuário (Administração): quem tem lojas restritas só vê as suas (depósito incluído só se marcado).
  if (ses.restrito) {
    [D.L, D.EST, D.VEND].forEach((o) => Object.keys(o).forEach((e) => { if (!ses.lojaOk(e)) delete o[e]; }));
    D.AJ = D.AJ.filter((x) => ses.lojaOk(x.emp)); D.BAL = D.BAL.filter((b) => ses.lojaOk(b.emp));
  }
  ligarBalancos();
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
const st = { per: '7', mostra: 'ev', soAtivos: true, v: 'giro', loja: 'todas', setor: '', linha: '', busca: '', top: 50, d1cf: 'todos', mes: 'todos', bIni: '', bFim: '', mIni: '', mFim: '', origem: 'todos', fb: null, abertos: new Set(), ord: {} };
const lojasSel = () => { const todas = Object.keys(D.L).filter((e) => D.EST[e] || D.VEND[e]);
  if (st.loja === 'todas') return todas;
  if (String(st.loja).startsWith('reg:')) return todas.filter((e) => window.regionais && window.regionais.noFiltro(e, st.loja));   // regional: as lojas dela
  return [st.loja]; };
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

// Excel: as tabelas principais exportam os dados (sem as linhas abertas por loja); as outras usam o botão automático.
const FORMATO = { c: 'brl', v: 'brl', custoT: 'brl', vendaT: 'brl', ct: 'brl', vt: 'brl', saldoC: 'brl', saldoV: 'brl', sc: 'brl', fc: 'brl',
  vend: 'int', est: 'num', q: 'num', pos: 'int', media: 'num', cob: 'int', dia: 'data' };
function baixarCSV(nome, cols, rows) {
  if (!window.excel) { alert('O exportador de Excel ainda está carregando. Tente de novo em alguns segundos.'); return; }
  const colunas = cols.map((c) => ({ t: (c.csv || c.t).replace(/<[^>]+>/g, ''), f: c.k === 'dia' ? 'txt' : (FORMATO[c.k] || 'txt') }));
  const linhas = rows.map((r) => cols.map((c) => { const v = c.x ? c.x(r) : r[c.k]; return typeof v === 'number' && !Number.isFinite(v) ? null : v; }));
  return window.excel.baixar(nome, [{ nome: nome.replace(/-/g, ' '), colunas, linhas }]);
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
  const umaLoja = st.loja !== 'todas' && !String(st.loja).startsWith('reg:');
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
    <div class="linha2"><div><h2>${st.top === 'parados' ? 'Estoque parado' : 'Mais vendidos'} ${umaLoja ? '· ' + esc(lojaNome(st.loja)) : String(st.loja).startsWith('reg:') ? '· ' + esc(window.regionais.nome(st.loja)) : '· todas as lojas'}</h2>
    <p class="ajuda">${st.top === 'parados' ? 'Produtos com estoque e nenhuma venda no período, do maior valor a custo para o menor.' : 'Ranking pela quantidade vendida no período inteiro. Cobertura = estoque ÷ média de venda por dia.'}${umaLoja ? '' : ' Clique num produto para ver cada loja.'}</p></div>
    <div class="top" id="tops">${tops.map(([k, n]) => `<button type="button" data-top="${k}" aria-pressed="${String(st.top) === String(k)}">${n}</button>`).join('')} <button type="button" class="excel-btn" id="csv-giro">⤓ Excel</button></div></div>
    ${lista.length ? `<div class="tabela"><table data-excel="nao">${cabecalho('giro', COLS_GIRO)}<tbody>${corpo}</tbody>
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
  const umaLoja = st.loja !== 'todas' && !String(st.loja).startsWith('reg:');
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
    <div class="top" id="tipos">${[['todos', 'D1 e CF'], ['d1', 'Só D1'], ['cf', 'Só CF']].map(([k, n]) => `<button type="button" data-t="${k}" aria-pressed="${st.d1cf === k}">${n}</button>`).join('')} <button type="button" class="excel-btn" id="csv-d1">⤓ Excel</button></div></div>
    ${lista.length ? `<div class="tabela"><table data-excel="nao">${cabecalho('d1', COLS_D1, { k: 'custoT', d: 'desc' })}<tbody>${corpo}</tbody>
    <tfoot><tr class="total"><td></td><td class="txt">Total (${num0(lista.length)} produtos)</td><td></td><td></td><td>${num0(t.q)}</td><td></td><td>${brl0(t.c)}</td><td></td><td>${brl0(t.v)}</td><td>${num0(t.vend)}</td><td></td></tr></tfoot></table></div>` : '<p class="vazio">Nenhum produto com esses filtros.</p>'}</div>`;
  $('tipos').querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { st.d1cf = b.dataset.t; desenhar(); }; });
  $('csv-d1').onclick = () => baixarCSV('estoque-d1-cf', COLS_D1, lista);
  ligarAbre('v-d1cf');
  $('nota').textContent = `Estoque: foto do Microvix de ${br(D.fotoDia)}. Vendas e cobertura: ${br(D.dias[0])} a ${br(D.dias[D.dias.length - 1])}.`;
}

// ---------- 3) Balanço ----------
// O movimento do balanço só diz "Balanço do item". Cada balanço finalizado grava seus itens no mesmo minuto:
// o lote (loja + dia + hora) é ligado ao balanço finalizado da loja com mais produtos contados em comum.
const GENERICO = /^balan[cç]o do item\.?$/i;
function ligarBalancos() {
  const lotes = {};
  D.AJ.forEach((a) => {
    if (!GENERICO.test(a.obs)) { a.origem = 'Ajuste manual'; a.descr = a.obs || '(sem descrição)'; return; }
    a.origem = 'Balanço';
    const k = a.emp + '|' + a.dia + '|' + a.hora.slice(0, 5);
    (lotes[k] = lotes[k] || { emp: a.emp, dia: a.dia, itens: [] }).itens.push(a);
  });
  const usados = new Set();
  Object.values(lotes).sort((x, y) => (x.dia + x.itens[0].hora).localeCompare(y.dia + y.itens[0].hora)).forEach((l) => {
    const cods = new Set(l.itens.map((a) => a.cod)), lim = somaDia(l.dia, 1);
    let melhor = null;
    D.BAL.filter((b) => b.emp === l.emp && b.dt.slice(0, 10) <= lim).forEach((b) => {
      const p = D.BALP[b.id] || []; let n = 0; p.forEach((c) => { if (cods.has(String(c))) n++; });
      const nota = [n, usados.has(b.id) ? 0 : 1, b.dt];        // mais produtos em comum; depois ainda não usado; depois o mais recente
      if (n > 0 && (!melhor || cmp(nota, melhor.nota) > 0)) melhor = { b, nota };
    });
    if (melhor) usados.add(melhor.b.id);
    l.itens.forEach((a) => { a.bal = melhor ? melhor.b.id : ''; a.descr = melhor ? melhor.b.descr : 'Balanço não identificado'; });
  });
  D.AJ.forEach((a) => { const m = motivo(a.descr); a.cat = m.cat; a.mot = m.mot; });
  unirParecidos();
}
const cmp = (x, y) => { for (let i = 0; i < x.length; i++) { if (x[i] > y[i]) return 1; if (x[i] < y[i]) return -1; } return 0; };
const somaDia = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// Descrição → categoria e motivo, para agrupar o que cada usuário escreve de um jeito.
const STOP = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'A', 'O', 'AS', 'OS', 'NA', 'NO', 'NAS', 'NOS', 'PARA', 'PRA', 'COM', 'EM', 'POR', 'AO', 'AOS',
  'LOJA', 'DIA', 'REF', 'REFERENTE', 'SC', 'PR', 'RS', 'ESPACO', 'CELULAR', 'FILIAL', 'MES']);
const SINON = { ZERANDO: 'ZERAGEM', ZERAR: 'ZERAGEM', ZERADO: 'ZERAGEM', ZERADA: 'ZERAGEM', ZERAMENTO: 'ZERAGEM', ZERA: 'ZERAGEM',
  AUDITORIA: 'AUDITORIA', AUDITAGEM: 'AUDITORIA', AUDIT: 'AUDITORIA', DIVERGENCIA: 'DIVERGENCIA', DIVERGENTE: 'DIVERGENCIA',
  BALANCO: 'BALANCO', INVENTARIO: 'INVENTARIO', CONTAGEM: 'CONTAGEM', RECONTAGEM: 'CONTAGEM', SOBRA: 'SOBRA', SOBRANDO: 'SOBRA',
  FALTA: 'FALTA', FALTANDO: 'FALTA', FALTANTE: 'FALTA', AVARIA: 'AVARIA', AVARIADO: 'AVARIA', QUEBRA: 'AVARIA', QUEBRADO: 'AVARIA',
  BRINDE: 'BRINDE', SORTEIO: 'SORTEIO', PROMOCAO: 'PROMOCAO', TROCADO: 'TROCADO', TROCA: 'TROCA', ERRADO: 'ERRO', ERRO: 'ERRO' };
// Categoria = a primeira palavra-chave desta lista (em ordem de prioridade) que aparecer na descrição.
const CATS = ['ZERAGEM', 'AUDITORIA', 'DIVERGENCIA', 'AVARIA', 'ERRO', 'SOBRA', 'FALTA', 'PROMOCAO', 'BRINDE', 'SORTEIO', 'RMA', 'INVENTARIO', 'CONTAGEM', 'BALANCO'];
const BONITO = { ZERAGEM: 'Zeragem', AUDITORIA: 'Auditoria', DIVERGENCIA: 'Divergência', INVENTARIO: 'Inventário', BALANCO: 'Balanço', PROMOCAO: 'Promoção',
  NAO: 'não', COD: 'código', CODIGO: 'código', RMA: 'RMA', ADM: 'ADM', SEM: 'sem', JUSTIFICATIVA: 'justificativa', DESCONTADA: 'descontada', CONTABILIZADA: 'contabilizada' };
let PAL_LOJAS = null;
function palavrasLojas() {
  if (PAL_LOJAS) return PAL_LOJAS;
  PAL_LOJAS = new Set();
  Object.values(D.L).forEach((n) => sem(n).replace(/[^A-Z ]/g, ' ').split(/\s+/).forEach((w) => { if (w.length >= 4 && !STOP.has(w) && !CATS.includes(w)) PAL_LOJAS.add(w); }));
  ['ITAJAI', 'JARAGUA', 'BLUMENAU', 'NAVEGANTES', 'JOINVILLE', 'FLORIANOPOLIS', 'BALNEARIO', 'CAMBORIU', 'SHOPPING'].forEach((w) => PAL_LOJAS.add(w));
  return PAL_LOJAS;
}
function palavras(descr) {
  const t = sem(descr)
    .replace(/\b\d{1,2}\s*[\/.\-]\s*\d{1,2}(\s*[\/.\-]\s*\d{2,4})?\b/g, ' ')      // datas
    .replace(/[^A-Z ]/g, ' ');
  const lj = palavrasLojas();
  return t.split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w) && !lj.has(w)).map((w) => {
    if (w.length > 4 && w.endsWith('S') && !w.endsWith('SS')) w = w.slice(0, -1);          // plural
    return SINON[w] || w;
  });
}
const rotulo = (ws) => ws.map((w, i) => { let b = BONITO[w] || w.toLowerCase(); if (!/^[A-Z]{2,}$/.test(b)) b = i ? b.toLowerCase() : b.charAt(0).toUpperCase() + b.slice(1); return b; }).join(' ');
function motivo(descr) {
  const ws = palavras(descr);
  if (!ws.length) return { cat: 'Sem descrição', mot: 'Sem descrição' };
  if (/^Balanço não identificado$/.test(descr)) return { cat: 'Balanço não identificado', mot: 'Balanço não identificado' };
  const c = CATS.find((w) => ws.includes(w)) || ws[0];
  return { cat: rotulo([c]), mot: rotulo(ws.filter((w, i) => ws.indexOf(w) === i)) };
}
// Junta motivos quase iguais na mesma categoria (raiz de 6 letras, 80% das palavras em comum).
function unirParecidos() {
  const grupos = {};
  D.AJ.forEach((a) => { const g = grupos[a.cat] = grupos[a.cat] || {}; g[a.mot] = (g[a.mot] || 0) + 1; });
  const raiz = (m) => new Set(sem(m).split(/\s+/).map((w) => w.slice(0, 6)));
  const troca = {};
  Object.values(grupos).forEach((g) => {
    const ms = Object.keys(g).sort((x, y) => g[y] - g[x] || x.length - y.length), base = [];
    ms.forEach((m) => {
      const r = raiz(m);
      const igual = base.find((b) => { const rb = raiz(b); let n = 0; r.forEach((w) => { if (rb.has(w)) n++; }); return n / (r.size + rb.size - n) >= 0.8; });
      if (igual) troca[m] = igual; else base.push(m);
    });
  });
  D.AJ.forEach((a) => { if (troca[a.mot]) a.mot = troca[a.mot]; });
}

const COLS_AJ = [
  { k: 'dia', t: 'Data', txt: true, x: (r) => br(r.dia) }, { k: 'loja', t: 'Loja', txt: true }, { k: 'origem', t: 'Origem', txt: true }, { k: 'bal', t: 'Balanço', txt: true },
  { k: 'mot', t: 'Motivo', txt: true }, { k: 'descr', t: 'Descrição lançada', txt: true },
  { k: 'nome', t: 'Produto', txt: true }, { k: 'setor', t: 'Setor', txt: true }, { k: 'q', t: 'Qtd' }, { k: 'c', t: 'Custo un.' }, { k: 'ct', t: 'Custo total' }, { k: 'v', t: 'Venda un.' }, { k: 'vt', t: 'Venda total' }
];
function linhasBalanco() {
  const lojas = new Set(lojasSel());
  const [bi, bf] = intervaloBal();
  return D.AJ.filter((a) => a.dia >= bi && a.dia <= bf && lojas.has(a.emp) && (st.origem === 'todos' || a.origem === st.origem)).map((a) => {
    const i = inf(a.cod), e = (D.EST[a.emp] || {})[a.cod] || {}, s = a.op === 'E' ? 1 : -1;
    const c = a.custo > 0 ? a.custo : (e.c || 0), v = e.v > 0 ? e.v : (a.tab || 0), q = s * Math.abs(a.qtd);
    return { ...a, nome: i.nome, setor: i.setor, linha: i.linha, loja: lojaNome(a.emp), q, c, v, ct: q * c, vt: q * v,
      chaveBal: a.bal ? 'b' + a.bal : 'x' + a.emp + a.dia + a.descr };
  }).filter((r) => passa(inf(r.cod), r.descr + ' ' + r.mot));
}
function somaGrupo(lista) {
  const o = { docs: new Set(), lojas: new Set(), sq: 0, fq: 0, sc: 0, fc: 0, sv: 0, fv: 0, descrs: {} };
  lista.forEach((r) => {
    o.docs.add(r.chaveBal); o.lojas.add(r.emp); o.descrs[r.descr] = (o.descrs[r.descr] || 0) + 1;
    if (r.q > 0) { o.sq += r.q; o.sc += r.ct; o.sv += r.vt; } else { o.fq += -r.q; o.fc += -r.ct; o.fv += -r.vt; }
  });
  return Object.assign(o, { nDocs: o.docs.size, nLojas: o.lojas.size, saldoC: o.sc - o.fc, saldoV: o.sv - o.fv });
}
const COLS_NUM = [{ k: 'nDocs', t: 'Lançamentos' }, { k: 'nLojas', t: 'Lojas' }, { k: 'sq', t: 'Sobra un.' }, { k: 'fq', t: 'Falta un.' },
  { k: 'sc', t: 'Sobra a custo' }, { k: 'fc', t: 'Falta a custo' }, { k: 'saldoC', t: 'Saldo a custo' }, { k: 'saldoV', t: 'Saldo a venda' }];
const celsNum = (o, semLojas) => `<td>${num0(o.nDocs)}</td>${semLojas ? '' : `<td>${num0(o.nLojas)}</td>`}<td>${num0(o.sq)}</td><td>${num0(o.fq)}</td><td>${brl0(o.sc)}</td><td>${brl0(o.fc)}</td>
  <td class="${o.saldoC < 0 ? 'ruim' : ''}">${brl0(o.saldoC)}</td><td class="${o.saldoV < 0 ? 'ruim' : ''}">${brl0(o.saldoV)}</td>`;

function balanco() {
  const todas = linhasBalanco();
  const f = st.fb;      // filtro clicado: { t: 'cat'|'mot'|'bal'|'loja', v, rot }
  const lista = !f ? todas : todas.filter((r) => (f.t === 'cat' && r.cat === f.v) || (f.t === 'mot' && r.cat + '|' + r.mot === f.v) || (f.t === 'bal' && r.chaveBal === f.v) || (f.t === 'loja' && r.emp === f.v));
  const tot = somaGrupo(lista);
  kpis([
    ['Sobras', num0(tot.sq) + ' un.', brl0(tot.sc) + ' a custo · ' + brl0(tot.sv) + ' a venda'],
    ['Faltas', num0(tot.fq) + ' un.', brl0(tot.fc) + ' a custo · ' + brl0(tot.fv) + ' a venda'],
    ['Saldo a custo', `<span class="${tot.saldoC < 0 ? 'ruim' : 'ok'}">${brl0(tot.saldoC)}</span>`, 'Sobras − faltas'],
    ['Saldo a venda', `<span class="${tot.saldoV < 0 ? 'ruim' : 'ok'}">${brl0(tot.saldoV)}</span>`, ''],
    ['Balanços e ajustes', num0(tot.nDocs), num0(lista.length) + ' itens com divergência']
  ]);
  const origens = [['todos', 'Tudo'], ['Balanço', 'Só balanços'], ['Ajuste manual', 'Só ajustes manuais']];
  const chips = `<div class="top" id="origens">${origens.map(([k, n]) => `<button type="button" data-o="${k}" aria-pressed="${st.origem === k}">${n}</button>`).join('')}</div>`;
  if (!todas.length) {
    $('v-balanco').innerHTML = `<div class="cartao"><div class="linha2"><p class="vazio">Nenhuma divergência ${txtBal()} com esses filtros.</p>${chips}</div></div>`;
  } else {
    // Por motivo: categoria → motivo (clique abre)
    const porCat = {};
    todas.forEach((r) => { ((porCat[r.cat] = porCat[r.cat] || {})[r.mot] = porCat[r.cat][r.mot] || []).push(r); });
    const cats = ordenar('bcat', Object.keys(porCat).map((c) => Object.assign(somaGrupo([].concat(...Object.values(porCat[c]))), { nome: c, k: c })), { k: 'saldoC', d: 'asc' });
    let hMot = '';
    cats.forEach((c) => {
      const mots = Object.keys(porCat[c.k]);
      const aberto = st.abertos.has('c' + c.k);
      hMot += `<tr class="clic" data-f="cat" data-v="${esc(c.k)}" data-abre="c${esc(c.k)}"><td class="txt nome"><b>${mots.length > 1 ? (aberto ? '▾ ' : '▸ ') : ''}${esc(c.nome)}</b>${mots.length > 1 ? `<span class="selo">${mots.length} motivos</span>` : ''}</td>${celsNum(c)}</tr>`;
      if (aberto && mots.length > 1) ordenar('bcat', mots.map((m) => Object.assign(somaGrupo(porCat[c.k][m]), { nome: m, k: c.k + '|' + m })), { k: 'saldoC', d: 'asc' }).forEach((m) => {
        const ex = Object.keys(m.descrs).sort((x, y) => m.descrs[y] - m.descrs[x]).slice(0, 4).map(esc).join(' · ');
        hMot += `<tr class="sub clic" data-f="mot" data-v="${esc(m.k)}"><td class="txt nome desc" title="${ex}">${esc(m.nome)}<div class="mu" style="font-size:11px">${ex}</div></td>${celsNum(m)}</tr>`;
      });
    });
    // Por balanço
    const pb = {}; todas.forEach((r) => { (pb[r.chaveBal] = pb[r.chaveBal] || []).push(r); });
    const bals = ordenar('bbal', Object.keys(pb).map((k) => { const r0 = pb[k][0]; return Object.assign(somaGrupo(pb[k]), { k, num: r0.bal || '—', dia: r0.dia, loja: r0.loja, descr: r0.descr, mot: r0.mot, origem: r0.origem, itens: pb[k].length }); }), { k: 'dia', d: 'desc' });
    // Por loja
    const pl = {}; todas.forEach((r) => { (pl[r.emp] = pl[r.emp] || []).push(r); });
    const lojas = ordenar('bloja', Object.keys(pl).map((e) => Object.assign(somaGrupo(pl[e]), { nome: lojaNome(e), k: e })), { k: 'saldoC', d: 'asc' });
    const det = ordenar('baj', lista, { k: 'dia', d: 'desc' });
    const umaLoja = st.loja !== 'todas' && !String(st.loja).startsWith('reg:');
    const hCols = (id, primeira, semLojas) => cabecalho(id, [{ k: 'nome', t: primeira, txt: true }].concat(COLS_NUM.filter((c) => !(semLojas && c.k === 'nLojas'))), { k: 'saldoC', d: 'asc' });
    $('v-balanco').innerHTML = `
    <div class="cartao"><div class="linha2"><div><h2>Por motivo</h2><p class="ajuda">Descrições parecidas ficam juntas (sem datas, nomes de loja, plural e variações de escrita). Clique na categoria para abrir os motivos e filtrar os itens.</p></div>${chips}</div>
      <div class="tabela curta"><table>${hCols('bcat', 'Categoria / motivo')}<tbody>${hMot}</tbody>
      <tfoot><tr class="total"><td class="txt">Total</td>${celsNum(somaGrupo(todas))}</tr></tfoot></table></div></div>
    <div class="grade2">
      <div class="cartao"><h2>Por balanço</h2><p class="ajuda">Cada balanço do Painel de Balanços (e cada ajuste manual). Clique para ver os itens.</p>
        <div class="tabela curta"><table>${cabecalho('bbal', [{ k: 'dia', t: 'Data', txt: true }, { k: 'num', t: 'Nº', txt: true }, { k: 'loja', t: 'Loja', txt: true }, { k: 'descr', t: 'Descrição', txt: true }, { k: 'itens', t: 'Itens' }, { k: 'saldoC', t: 'Saldo a custo' }], { k: 'dia', d: 'desc' })}
        <tbody>${bals.map((b) => `<tr class="clic" data-f="bal" data-v="${esc(b.k)}"><td class="txt">${br(b.dia)}</td><td class="txt">${esc(b.num)}</td><td class="txt">${esc(b.loja)}</td><td class="txt nome desc">${esc(b.descr)}${b.origem === 'Ajuste manual' ? '<span class="selo">ajuste manual</span>' : ''}</td><td>${num0(b.itens)}</td><td class="${b.saldoC < 0 ? 'ruim' : ''}">${brl0(b.saldoC)}</td></tr>`).join('')}</tbody></table></div></div>
      ${umaLoja ? '' : `<div class="cartao"><h2>Por loja</h2><p class="ajuda">Soma das divergências de cada loja. Clique para ver os itens.</p>
        <div class="tabela curta"><table>${hCols('bloja', 'Loja', true)}<tbody>${lojas.map((o) => `<tr class="clic" data-f="loja" data-v="${esc(o.k)}"><td class="txt nome">${esc(o.nome)}</td>${celsNum(o, true)}</tr>`).join('')}</tbody></table></div></div>`}
    </div>
    <div class="cartao"><div class="linha2"><div><h2>Itens com divergência${f ? ` · ${esc(f.rot)} <a href="#" id="limpa-f">(ver todos)</a>` : ''}</h2>
      <p class="ajuda">Quantidade positiva = sobra; negativa = falta. Custo do próprio lançamento; preço de venda do cadastro da loja.</p></div>
      <button type="button" class="excel-btn" id="csv-bal">⤓ Excel</button></div>
      <div class="tabela"><table data-excel="nao">${cabecalho('baj', COLS_AJ, { k: 'dia', d: 'desc' })}<tbody>${det.map((r) => `<tr>
        <td class="txt">${br(r.dia)}</td><td class="txt">${esc(r.loja)}</td><td class="txt">${esc(r.origem)}</td><td class="txt">${esc(r.bal || '—')}</td><td class="txt">${esc(r.mot)}</td><td class="txt desc">${esc(r.descr)}</td>
        <td class="txt nome" title="${esc(r.nome)} · cód. ${esc(r.cod)}">${esc(r.nome)}</td><td class="txt">${esc(r.setor)}</td>
        <td class="${r.q < 0 ? 'ruim' : 'ok'}">${r.q > 0 ? '+' : ''}${num0(r.q)}</td><td>${brl2(r.c)}</td><td class="${r.ct < 0 ? 'ruim' : ''}">${brl2(r.ct)}</td><td>${brl2(r.v)}</td><td class="${r.vt < 0 ? 'ruim' : ''}">${brl2(r.vt)}</td></tr>`).join('')}</tbody></table></div></div>`;
    $('v-balanco').querySelectorAll('tr.clic[data-f]').forEach((tr) => {
      tr.onclick = () => {
        const t = tr.dataset.f, v = tr.dataset.v;
        if (tr.dataset.abre) { const k = tr.dataset.abre; st.abertos.has(k) ? st.abertos.delete(k) : st.abertos.add(k); }
        const rot = t === 'loja' ? lojaNome(v) : t === 'bal' ? tr.children[3].textContent : t === 'mot' ? v.split('|')[1] : v;
        st.fb = st.fb && st.fb.t === t && st.fb.v === v ? null : { t, v, rot: '“' + rot + '”' };
        desenhar();
      };
    });
    const lp = $('limpa-f'); if (lp) lp.onclick = (e) => { e.preventDefault(); st.fb = null; desenhar(); };
    $('csv-bal').onclick = () => baixarCSV('balanco-divergencias', COLS_AJ, det);
  }
  $('origens').querySelectorAll('[data-o]').forEach((b) => { b.onclick = () => { st.origem = b.dataset.o; st.fb = null; desenhar(); }; });
  $('nota').textContent = `Balanços do Painel de Balanços do Microvix e ajustes manuais de estoque desde ${br(INICIO + '-01')}. Cada lote de itens do balanço é ligado ao balanço finalizado da mesma loja com mais produtos contados em comum. Ajustes automáticos da transferência entre filiais não entram.`;
}

// ---------- 4) Matriz por loja (estoque x venda, modelo da planilha de compra) ----------
// Linhas: produtos agrupados por marca. Colunas: estoque ideal por loja, depósito, e para cada loja estoque e venda
// no período; no fim total da rede, cobertura, ranking e sugestão de reposição/compra.
const EDITA = (ses.edita || []).includes('estoque');
const VENDA_DIA = {};                                   // cache de _est_{dia}
let IDEAL = null, idealMudou = {};
// Edições livres na tabela Estoque × venda (22/12): como no Excel antigo, qualquer número da linha do produto pode ser digitado.
// Ficam só neste navegador (localStorage) e valem até a próxima foto do estoque: quando o coletor traz dados novos, somem.
// Chaves: cod|e|loja (estoque), cod|v|loja (venda), cod|dep, cod|rep (repor), cod|cmp (comprar), cod|c (custo), cod|pv (preço de venda).
const ED_CHAVE = 'estoque-edicoes';
let ED = { foto: '', ov: {} };
try { ED = JSON.parse(localStorage.getItem(ED_CHAVE) || 'null') || ED; } catch (e) { /* sem armazenamento */ }
const edSalvar = () => { try { localStorage.setItem(ED_CHAVE, JSON.stringify(ED)); } catch (e) { /* sem armazenamento */ } };
const ov = (k, padrao) => (k in ED.ov ? ED.ov[k] : padrao);
const edAttr = (k) => ` contenteditable="true" data-ed="${esc(k)}" title="Clique para editar${k in ED.ov ? ' (editado por você; volta ao valor do sistema na próxima atualização)' : ''}"`;
const edCls = (k) => (k in ED.ov ? ' ed' : '');
const ABREV = [[/ITAJA/, 'ITJ'], [/NAVEGANTES/, 'NAV'], [/QUALITY/, 'QUAL'], [/CAMBORI/, 'CAMB'], [/AVENTUREIRO/, 'AVT'], [/JOINVILLE\s*2|JOINVILLE II/, 'JVL 2'], [/JOINVILLE/, 'JVL 1'],
  [/JARAGU/, 'JGS'], [/BRUSQUE/, 'BRQ'], [/BLUMENAU.*SHOP|SHOP.*BLUMENAU/, 'BNU SHOP'], [/BLUMENAU/, 'BNU CENTRO'], [/PALHO/, 'PLH'], [/FLORIPA.*SHOP|FLORIANOPOLIS.*SHOP/, 'FLN SHOP'],
  [/FLORIAN/, 'FLN'], [/SAO JOSE/, 'SJ'], [/CRICI/, 'CRI'], [/TUBAR/, 'TUB'], [/ESTACAO|CURITIBA/, 'CTBA'], [/COLOMBO/, 'CLB'], [/SAO LEOPOLDO/, 'SL'], [/NOVO HAMBURGO/, 'NH'],
  [/CACHOEIRINHA/, 'CACH'], [/PORTO ALEGRE/, 'POA'], [/CANOAS/, 'CAN'], [/GRAVATA/, 'GRV'], [/CAXIAS/, 'CAX'], [/ESTEIO/, 'EST'], [/ADM|DEPOSITO/, 'ADM']];
const abrev = (emp) => { const n = sem(D.L[emp] || ''); const a = ABREV.find(([r]) => r.test(n)); return a ? a[1] : lojaNome(emp).slice(0, 8); };
const ehDeposito = (emp) => /ADM|DEPOSITO|IMPORT/.test(sem(D.L[emp] || ''));
const curto = (nome) => limpa(nome).replace(/^[A-Z]\s*-\s*AP\s+\w+\s*-\s*[^-]+-\s*/i, '').replace(/^(USADO|SWAP OU AMERICANO)\s*-\s*/i, 'Usado · ');
function marcaDe(cod) {
  const p = D.P[cod]; let m = p && limpa(p[2]);
  if (!m) { const x = limpa(p ? p[0] : '').match(/^[A-Z]\s*-\s*AP\s+\w+\s*-\s*([^-]+)-/i); m = x ? x[1] : ''; }
  m = titulo(m || 'Outros'); return /^Iphone$|^Apple/i.test(m) ? 'Apple' : m;
}
// Período do balanço: atalhos ou datas escolhidas (de/até).
function intervaloBal() {
  const m = st.mes;
  if (m === 'todos') return ['0000-00-00', '9999-12-31'];
  if (m === 'hoje') return [HOJE, HOJE];
  if (m === 'ontem') return [somaDia(HOJE, -1), somaDia(HOJE, -1)];
  if (m === '7') return [somaDia(HOJE, -6), HOJE];
  if (m === 'custom') { let a = st.bIni || HOJE.slice(0, 8) + '01', b = st.bFim || HOJE; if (a > b) [a, b] = [b, a]; return [a, b]; }
  return [m + '-01', m + '-31'];                                  // um mês
}
const txtBal = () => { const [a, b] = intervaloBal(); return st.mes === 'todos' ? 'no período' : (a === b ? 'em ' + br(a) : st.mes.length === 7 ? 'em ' + nomeMes(st.mes) : 'de ' + br(a) + ' a ' + br(b)); };
function diasPeriodo() {
  if (st.per === 'custom') { let a = st.mIni || somaDia(HOJE, -6), b = st.mFim || HOJE; if (a > b) [a, b] = [b, a]; if (b > HOJE) b = HOJE; if (a < INICIO + '-01') a = INICIO + '-01';
    const out = []; for (let d = a; d <= b && out.length < 92; d = somaDia(d, 1)) out.push(d); return out.length ? out : [HOJE]; }
  if (st.per === 'mes') { const out = []; for (let d = MES_ATUAL + '-01'; d <= HOJE; d = somaDia(d, 1)) out.push(d); return out; }
  const n = Number(st.per) || 7, out = []; for (let i = n - 1; i >= 0; i--) out.push(somaDia(HOJE, -i)); return out.filter((d) => d >= INICIO + '-01');
}
async function carregarVendas(dias) {
  await Promise.all(dias.filter((d) => !(d in VENDA_DIA)).map(async (d) => { VENDA_DIA[d] = await ler('_est_' + d); }));
  if (IDEAL === null) {
    try { const s = await getDoc(doc(db, 'estoque', 'ideal')); IDEAL = s.exists() ? (JSON.parse(s.data().json || '{}').i || {}) : {}; }
    catch (e) { IDEAL = {}; IDEAL._semPermissao = true; }
  }
}
async function matriz() {
  const box = $('v-matriz');
  const dias = diasPeriodo();
  if (dias.some((d) => !(d in VENDA_DIA)) || IDEAL === null) { box.innerHTML = '<div class="cartao"><p class="vazio">Carregando vendas do período…</p></div>'; await carregarVendas(dias); if (st.v !== 'matriz') return; }
  const lojasF = lojasSel(), deps = lojasF.filter(ehDeposito), lojas = lojasF.filter((e) => !ehDeposito(e));
  const ordemLoja = (e) => { const i = ABREV.findIndex(([r]) => r.test(sem(D.L[e] || ''))); return i < 0 ? 99 : i; };
  lojas.sort((a, b) => ordemLoja(a) - ordemLoja(b) || lojaNome(a).localeCompare(lojaNome(b), 'pt-BR'));
  // venda no período por loja/produto
  const V = {}; dias.forEach((d) => { const x = VENDA_DIA[d]; if (!x) return; Object.keys(x.q || {}).forEach((emp) => { const o = V[emp] = V[emp] || {}; Object.keys(x.q[emp]).forEach((c) => { o[c] = (o[c] || 0) + x.q[emp][c]; }); }); });
  const nDias = dias.filter((d) => VENDA_DIA[d]).length || 1;
  const cods = new Set(); [...lojas, ...deps].forEach((e) => { Object.keys(D.EST[e] || {}).forEach((c) => cods.add(c)); Object.keys(V[e] || {}).forEach((c) => cods.add(c)); });
  const ideal = (c) => (c in idealMudou ? idealMudou[c] : (IDEAL[c] || 0));
  let rows = [...cods].map((c) => {
    const i = inf(c); if (!passa(i)) return null;
    const est = {}, ven = {}; let te = 0, tv = 0, dep = 0, repor = 0, rup = 0;
    lojas.forEach((e) => { const q = ov(c + '|e|' + e, ((D.EST[e] || {})[c] || {}).q || 0), v = ov(c + '|v|' + e, (V[e] || {})[c] || 0); est[e] = q; ven[e] = v; te += Math.max(q, 0); tv += v;
      const id = ideal(c); if (id > 0 && q < id) repor += id - Math.max(q, 0); if ((id > 0 || v > 0) && q <= 0) rup++; });
    deps.forEach((e) => { const q = ((D.EST[e] || {})[c] || {}).q || 0; dep += Math.max(q, 0); tv += (V[e] || {})[c] || 0; });
    dep = ov(c + '|dep', dep); repor = ov(c + '|rep', repor);
    const px = Object.values(D.EST).map((o) => o[c]).find((x) => x && x.c) || {};
    return { cod: c, nome: curto(i.nome), nomeTodo: i.nome, marca: marcaDe(c), setor: i.setor, est, ven, te, tv, dep, repor, comprar: ov(c + '|cmp', Math.max(0, repor - dep)), rup,
      cob: tv > 0 ? (te + dep) / (tv / nDias) : (te + dep > 0 ? Infinity : NaN), c: ov(c + '|c', px.c), v: ov(c + '|pv', px.v), ideal: ideal(c) };
  }).filter(Boolean);
  if (st.soAtivos) rows = rows.filter((r) => r.te + r.dep > 0 || r.tv > 0 || r.ideal > 0);
  // ranking: geral e dentro da marca, pela venda no período
  [...rows].sort((a, b) => b.tv - a.tv).forEach((r, k) => { r.rank = r.tv > 0 ? k + 1 : null; });
  const marcas = {}; rows.forEach((r) => { (marcas[r.marca] = marcas[r.marca] || []).push(r); });
  Object.values(marcas).forEach((ls) => [...ls].sort((a, b) => b.tv - a.tv).forEach((r, k) => { r.rankM = r.tv > 0 ? k + 1 : null; }));
  const ordM = Object.keys(marcas).sort((a, b) => marcas[b].reduce((s, r) => s + r.tv, 0) - marcas[a].reduce((s, r) => s + r.tv, 0) || a.localeCompare(b));
  const totV = rows.reduce((s, r) => s + r.tv, 0), totE = rows.reduce((s, r) => s + r.te + r.dep, 0);
  kpis([
    ['Em estoque', num0(totE) + ' un.', `${num0(rows.reduce((s, r) => s + r.dep, 0))} no depósito`],
    ['Vendidos no período', num0(totV) + ' un.', `${nDias} dia(s) · ${num1(totV / nDias)} por dia`],
    ['Cobertura da rede', totV ? num0(totE / (totV / nDias)) + ' dias' : '—', 'estoque ÷ venda média por dia'],
    ['Rupturas', num0(rows.reduce((s, r) => s + r.rup, 0)), 'loja × produto sem estoque com venda ou com estoque ideal'],
    ['Sugestão de compra', num0(rows.reduce((s, r) => s + r.comprar, 0)) + ' un.', `repor nas lojas ${num0(rows.reduce((s, r) => s + r.repor, 0))} − depósito`]
  ]);
  const mE = st.mostra !== 'v', mV = st.mostra !== 'e', porLoja = (mE ? 1 : 0) + (mV ? 1 : 0);
  const COR_RUP = 'rgb(255,199,206)', COR_BAIXO = 'rgb(255,235,156)', COR_VENDA = 'rgb(198,239,206)';
  const celLoja = (r, e) => {
    const q = r.est[e], v = r.ven[e], id = r.ideal;
    const corE = (id > 0 || v > 0) && q <= 0 ? COR_RUP : (id > 0 && q < id ? COR_BAIXO : '');
    const clE = corE === COR_RUP ? ' c-rup' : corE === COR_BAIXO ? ' c-baixo' : '';   // cor no tema escuro e texto legível: classes no estoque.html (a cor inline fica para o Excel)
    const kE = r.cod + '|e|' + e, kV = r.cod + '|v|' + e;
    return (mE ? `<td class="g${clE}${edCls(kE)}" style="${corE ? 'background:' + corE : ''}"${edAttr(kE)}>${q ? num0(q) : ''}</td>` : '') + (mV ? `<td class="${v > 0 ? 'c-venda' : ''}${edCls(kV)}" style="${v > 0 ? 'background:' + COR_VENDA : ''}"${edAttr(kV)}>${v ? num0(v) : ''}</td>` : '');
  };
  const idealCel = (r) => EDITA && !IDEAL._semPermissao ? `<td class="g"><input class="ideal" type="number" min="0" step="1" data-c="${esc(r.cod)}" value="${r.ideal || ''}"></td>` : `<td class="g">${r.ideal || ''}</td>`;
  const fim = (r) => `<td class="g">${num0(r.te + r.dep)}</td><td>${num0(r.tv)}</td><td>${Number.isFinite(r.cob) ? num0(r.cob) : (r.cob === Infinity ? '<span class="mu">sem venda</span>' : '')}</td>
    <td class="mu">${r.rankM || ''}</td><td class="mu">${r.rank || ''}</td><td class="g${edCls(r.cod + '|rep')}"${edAttr(r.cod + '|rep')}>${r.repor ? num0(r.repor) : ''}</td><td class="${r.comprar ? 'ruim' : ''}${edCls(r.cod + '|cmp')}"${edAttr(r.cod + '|cmp')}>${r.comprar ? num0(r.comprar) : ''}</td><td class="${edCls(r.cod + '|c')}"${edAttr(r.cod + '|c')}>${brl0(r.c)}</td><td class="${edCls(r.cod + '|pv')}"${edAttr(r.cod + '|pv')}>${brl0(r.v)}</td>`;
  const somaM = (ls) => { const o = { est: {}, ven: {}, te: 0, tv: 0, dep: 0, repor: 0, comprar: 0 }; ls.forEach((r) => { lojas.forEach((e) => { o.est[e] = (o.est[e] || 0) + Math.max(r.est[e], 0); o.ven[e] = (o.ven[e] || 0) + r.ven[e]; }); ['te', 'tv', 'dep', 'repor', 'comprar'].forEach((k) => { o[k] += r[k]; }); }); return o; };
  const linhaM = (m, o, cls) => `<tr class="${cls}"><td class="txt fixa"><b>${esc(m)}</b></td><td class="g"></td>${deps.length ? `<td class="g">${num0(o.dep)}</td>` : ''}${lojas.map((e) => (mE ? `<td class="g">${o.est[e] ? num0(o.est[e]) : ''}</td>` : '') + (mV ? `<td>${o.ven[e] ? num0(o.ven[e]) : ''}</td>` : '')).join('')}
    <td class="g">${num0(o.te + o.dep)}</td><td>${num0(o.tv)}</td><td>${o.tv ? num0((o.te + o.dep) / (o.tv / nDias)) : ''}</td><td></td><td></td><td class="g">${o.repor ? num0(o.repor) : ''}</td><td>${o.comprar ? num0(o.comprar) : ''}</td><td></td><td></td></tr>`;
  let corpo = '';
  ordM.forEach((m) => {
    const ls = marcas[m].sort((a, b) => b.tv - a.tv || b.te - a.te || a.nome.localeCompare(b.nome, 'pt-BR'));
    corpo += linhaM(String(m).replace(/[\s\-–·]+$/, '') + ` · ${ls.length} ${ls.length === 1 ? 'produto' : 'produtos'}`, somaM(ls), 'marca');
    ls.forEach((r) => { corpo += `<tr><td class="txt fixa nome" title="${esc(r.nomeTodo)} · cód. ${esc(r.cod)}">${esc(r.nome)}</td>${idealCel(r)}${deps.length ? `<td class="g${edCls(r.cod + '|dep')}"${edAttr(r.cod + '|dep')}>${r.dep ? num0(r.dep) : ''}</td>` : ''}${lojas.map((e) => celLoja(r, e)).join('')}${fim(r)}</tr>`; });
  });
  const cabLojas = lojas.map((e) => `<th class="g" colspan="${porLoja}" title="${esc(lojaNome(e))}">${esc(abrev(e))}</th>`).join('');
  const sub2 = lojas.map(() => (mE ? '<th class="g">Est.</th>' : '') + (mV ? '<th>Venda</th>' : '')).join('');
  // participação por marca
  const part = ordM.map((m) => { const o = somaM(marcas[m]); return { m, v: o.tv, e: o.te + o.dep }; });
  const per = { 7: 'Últimos 7 dias', 15: 'Últimos 15 dias', 30: 'Últimos 30 dias', mes: 'Mês atual', custom: 'Datas escolhidas' }[st.per];
  box.innerHTML = `
  <div class="cartao"><div class="linha2"><div><h2>Estoque × venda por loja ${st.setor ? '· ' + esc(st.setor) : ''}</h2>
    <p class="ajuda">${esc(per)} (${br(dias[0])} a ${br(dias[dias.length - 1])}, hoje incluído). Estoque: foto de ${br(D.fotoDia)}. Vermelho: loja sem estoque de um produto que vende ou tem estoque ideal; amarelo: abaixo do ideal; verde: vendeu.${EDITA && !IDEAL._semPermissao ? ' Digite o estoque ideal por loja e salve.' : ''}</p></div>
    <div class="top">
      <select id="m-per" aria-label="Período da venda">${[['7', 'Últimos 7 dias'], ['15', 'Últimos 15 dias'], ['30', 'Últimos 30 dias'], ['mes', 'Mês atual'], ['custom', 'Escolher datas…']].map(([k, n]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <span id="m-datas" ${st.per === 'custom' ? '' : 'hidden'} style="display:${st.per === 'custom' ? 'inline-flex' : 'none'};gap:4px;align-items:center"><input type="date" id="m-ini" min="${INICIO}-01" max="${HOJE}" value="${dias[0]}" aria-label="De"> a <input type="date" id="m-fim" min="${INICIO}-01" max="${HOJE}" value="${dias[dias.length - 1]}" aria-label="Até"></span>
      ${[['ev', 'Estoque e venda'], ['e', 'Só estoque'], ['v', 'Só venda']].map(([k, n]) => `<button type="button" data-mostra="${k}" aria-pressed="${st.mostra === k}">${n}</button>`).join('')}
      <label class="mu" style="font-size:13px;display:inline-flex;gap:5px;align-items:center"><input type="checkbox" id="m-ativos" ${st.soAtivos ? 'checked' : ''}> só com estoque ou venda</label>
      ${EDITA && !IDEAL._semPermissao ? '<button type="button" class="excel-btn" id="m-salvar" style="border-color:var(--marca);color:var(--marca)" hidden>Salvar estoque ideal</button>' : ''}
      ${Object.keys(ED.ov).length ? `<button type="button" class="excel-btn" id="m-desfazer" style="border-color:var(--atencao);color:var(--atencao)" title="Volta todos os números editados aos valores do sistema">Desfazer minhas edições (${Object.keys(ED.ov).length})</button>` : ''}
    </div></div>
    <p class="ajuda" style="margin-top:-4px">Os números das linhas de produto podem ser editados: clique, digite e tecle Enter. As contas da linha (rede, cobertura, repor, comprar) refazem com o valor digitado. A edição fica só neste navegador, em <span class="ed-ex">azul</span>, e volta ao valor do sistema na próxima atualização do estoque.</p>
    ${IDEAL._semPermissao ? '<p class="nota" style="margin:0 0 8px">O estoque ideal por loja ainda não está liberado: publique as regras novas do Firestore.</p>' : ''}
    ${rows.length ? `<div class="tabela matriz"><table class="matriz" data-excel-nome="Estoque x venda por loja">
      <thead><tr><th class="txt fixa" rowspan="2">Produto</th><th class="g" rowspan="2" title="Estoque ideal em cada loja">Ideal / loja</th>${deps.length ? '<th class="g" rowspan="2" title="' + esc(deps.map(lojaNome).join(', ')) + '">Depósito</th>' : ''}${cabLojas}<th class="g" colspan="3">Rede</th><th class="g" colspan="2">Ranking</th><th class="g" colspan="2">Sugestão</th><th class="g" colspan="2">Preço</th></tr>
      <tr>${sub2}<th class="g">Estoque</th><th>Venda</th><th>Cobertura (dias)</th><th class="g">Marca</th><th>Geral</th><th class="g">Repor lojas</th><th>Comprar</th><th class="g">Custo</th><th>Venda</th></tr></thead>
      <tbody>${corpo}</tbody>
      <tfoot>${linhaM('Total', somaM(rows), 'total')}</tfoot></table></div>` : '<p class="vazio">Nenhum produto com esses filtros.</p>'}
  </div>
  <div class="cartao" style="max-width:520px"><h2>Participação por marca</h2><p class="ajuda">Vendidos no período e estoque atual.</p>
    <div class="tabela curta"><table><thead><tr><th class="txt">Marca</th><th>Vendidos</th><th>% venda</th><th>Estoque</th><th>% estoque</th></tr></thead>
    <tbody>${part.map((p) => `<tr><td class="txt">${esc(p.m)}</td><td>${num0(p.v)}</td><td>${totV ? (p.v / totV * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : ''}</td><td>${num0(p.e)}</td><td>${totE ? (p.e / totE * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt">Total</td><td>${num0(totV)}</td><td>100%</td><td>${num0(totE)}</td><td>100%</td></tr></tfoot></table></div></div>`;
  $('m-per').onchange = () => { st.per = $('m-per').value; if (st.per === 'custom' && !st.mIni) { st.mIni = somaDia(HOJE, -6); st.mFim = HOJE; } desenhar(); };
  if ($('m-ini')) { const dt = () => { st.mIni = $('m-ini').value; st.mFim = $('m-fim').value; desenhar(); }; $('m-ini').onchange = dt; $('m-fim').onchange = dt; }
  box.querySelectorAll('[data-mostra]').forEach((b) => { b.onclick = () => { st.mostra = b.dataset.mostra; desenhar(); }; });
  $('m-ativos').onchange = () => { st.soAtivos = $('m-ativos').checked; desenhar(); };
  const redesenhar = () => { const t = box.querySelector('.tabela.matriz'), sl = t ? t.scrollLeft : 0, stp = t ? t.scrollTop : 0; desenhar();
    const n = box.querySelector('.tabela.matriz'); if (n) { n.scrollLeft = sl; n.scrollTop = stp; } };
  if ($('m-desfazer')) $('m-desfazer').onclick = () => { if (!confirm('Voltar todos os números editados aos valores do sistema?')) return; ED.ov = {}; edSalvar(); redesenhar(); };
  box.querySelectorAll('[data-ed]').forEach((td) => {
    const orig = td.textContent;
    td.onfocus = () => { const r = document.createRange(); r.selectNodeContents(td); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); };
    td.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); td.blur(); } else if (ev.key === 'Escape') { td.textContent = orig; td.blur(); } };
    td.onblur = () => {
      const txt = td.textContent.trim(); if (txt === orig.trim()) return;
      const k = td.dataset.ed;
      if (txt === '') delete ED.ov[k];                               // apagar tudo = volta ao valor do sistema
      else { const n = Number(txt.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); if (!Number.isFinite(n)) { td.textContent = orig; return; } ED.ov[k] = n; }
      ED.foto = D.fotoDia; edSalvar(); redesenhar();
    };
  });
  const bs = $('m-salvar');
  if (bs) {
    if (Object.keys(idealMudou).length) bs.hidden = false;
    box.querySelectorAll('input.ideal').forEach((inp) => { inp.onchange = () => { const v = Math.max(0, Math.round(Number(inp.value) || 0)); idealMudou[inp.dataset.c] = v; bs.hidden = false; bs.textContent = `Salvar estoque ideal (${Object.keys(idealMudou).length})`; }; });
    bs.onclick = async () => {
      bs.disabled = true; bs.textContent = 'Salvando…';
      const novo = Object.assign({}, IDEAL); delete novo._semPermissao;
      Object.keys(idealMudou).forEach((c) => { if (idealMudou[c] > 0) novo[c] = idealMudou[c]; else delete novo[c]; });
      try {
        await setDoc(doc(db, 'estoque', 'ideal'), { json: JSON.stringify({ i: novo }), atualizadoEm: new Date(), atualizadoPor: ses.user.email });
        IDEAL = novo; idealMudou = {}; desenhar();
      } catch (e) { alert('Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão (publique as regras novas do Firestore).' : e.message)); bs.disabled = false; bs.textContent = 'Salvar estoque ideal'; }
    };
  }
  $('nota').textContent = 'Venda = quantidade vendida menos devoluções no período (as lojas do uCase ainda não entram). Repor lojas = quanto falta em cada loja para chegar ao estoque ideal; Comprar = repor − estoque do depósito.';
}

// ---------- filtros e desenho ----------
function montarFiltros() {
  const lojas = Object.keys(D.L).filter((e) => D.EST[e] || D.VEND[e]).sort((a, b) => lojaNome(a).localeCompare(lojaNome(b), 'pt-BR'));
  $('f-loja').innerHTML = '<option value="todas">Todas as lojas</option>' + (window.regionais ? window.regionais.opcoes(lojas) : '')
    + '<optgroup label="Lojas">' + lojas.map((e) => `<option value="${esc(e)}">${esc(lojaNome(e))}</option>`).join('') + '</optgroup>';
  const cods = new Set(); Object.values(D.EST).forEach((o) => Object.keys(o).forEach((c) => cods.add(c))); Object.values(D.VEND).forEach((o) => Object.keys(o).forEach((c) => cods.add(c)));
  const setores = new Set(); cods.forEach((c) => setores.add(inf(c).setor));
  $('f-setor').innerHTML = '<option value="">Todos os setores</option>' + [...setores].sort().map((s) => `<option>${esc(s)}</option>`).join('');
  const linhas = () => { const l = new Set(); cods.forEach((c) => { const i = inf(c); if (!st.setor || i.setor === st.setor) l.add(i.linha); }); return [...l].sort(); };
  const ml = () => { $('f-linha').innerHTML = '<option value="">Todas as linhas</option>' + linhas().map((s) => `<option ${s === st.linha ? 'selected' : ''}>${esc(s)}</option>`).join(''); };
  ml();
  $('f-mes').innerHTML = '<option value="todos">Todo o período</option><option value="hoje">Hoje</option><option value="ontem">Ontem</option><option value="7">Últimos 7 dias</option>' +
    D.meses.slice().reverse().map((m) => `<option value="${m}">${nomeMes(m)}</option>`).join('') + '<option value="custom">Escolher datas…</option>';
  $('f-bini').max = HOJE; $('f-bfim').max = HOJE; $('f-bini').value = HOJE.slice(0, 8) + '01'; $('f-bfim').value = HOJE;
  const datasBal = () => { if (st.mes === 'custom') { st.bIni = $('f-bini').value; st.bFim = $('f-bfim').value; } desenhar(); };
  $('f-bini').onchange = datasBal; $('f-bfim').onchange = datasBal;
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
  $('f-mes').hidden = st.v !== 'balanco'; $('f-bdatas').hidden = st.v !== 'balanco' || st.mes !== 'custom';
  if (st.mes === 'custom') { st.bIni = $('f-bini').value; st.bFim = $('f-bfim').value; }
  const y = scrollY;
  if (st.v === 'matriz' && !st.setorMatriz) { st.setorMatriz = true; if (!st.setor) { st.setor = 'Telefonia'; $('f-setor').value = 'Telefonia'; $('f-setor').onchange(); return; } }
  if (st.v === 'giro') giro(); else if (st.v === 'd1cf') d1cf(); else if (st.v === 'matriz') matriz(); else balanco();
  scrollTo(0, y);
  $('sub').textContent = `Estoque de ${br(D.fotoDia) || '—'} · vendas de ${br(D.dias[0]) || '—'} a ${br(D.dias[D.dias.length - 1]) || '—'}`;
}

try {
  await carregar();
  if (ED.foto && ED.foto !== D.fotoDia) { ED = { foto: D.fotoDia, ov: {} }; edSalvar(); }   // dados novos do coletor: edições antigas saem
  if (!D.fotoDia && !D.dias.length) {
    $('es-aviso').hidden = false; $('es-conteudo').hidden = true;
    $('es-aviso').textContent = 'Os dados de estoque ainda não foram gerados pelo coletor do Microvix.';
    $('sub').textContent = '';
  } else {
    montarFiltros();
    const v = location.hash.slice(1); if (['giro', 'd1cf', 'balanco', 'matriz'].includes(v)) st.v = v;
    desenhar();
  }
} catch (e) {
  console.error(e);
  $('es-aviso').hidden = false; $('es-conteudo').hidden = true;
  $('es-aviso').textContent = 'Não foi possível carregar o estoque: ' + (e.message || e);
}
