// Exportar para Excel (.xlsx) em todos os relatórios.
// - Toda <table> das páginas de relatório ganha um botão "Excel" (no título da tabela, <caption>).
//   Tabelas com data-excel="nao" ficam de fora (a página tem exportação própria).
// - Todo arquivo ganha a aba "Filtros" com o recorte da tela (página, relatório, período, loja, seleções) na hora da exportação.
// - window.excel.baixar(nome, abas) gera um arquivo com uma ou mais abas a partir de dados:
//   abas = [{ nome, colunas: [{ t: 'Título', f: 'brl'|'pct'|'int'|'num'|'data'|'txt' }], linhas: [[...]] }]
// A biblioteca (xlsx-js-style, SheetJS com estilos) só é baixada quando alguém clica em exportar.
(function () {
'use strict';
const LIB = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
let carregando = null;
function lib() {
  if (window.XLSX && window.XLSX.utils) return Promise.resolve(window.XLSX);
  if (!carregando) carregando = new Promise((ok, erro) => {
    const s = document.createElement('script'); s.src = LIB; s.async = true;
    s.onload = () => ok(window.XLSX); s.onerror = () => { carregando = null; erro(new Error('Não foi possível carregar o gerador de Excel. Confira a internet e tente de novo.')); };
    document.head.append(s);
  });
  return carregando;
}

const FMT = { brl: '"R$" #,##0.00;[Red]-"R$" #,##0.00', pct: '0.0%', int: '#,##0', num: '#,##0.00', data: 'dd/mm/yyyy' };
const CAB = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '2F6F9F' } }, alignment: { vertical: 'center', horizontal: 'center', wrapText: true } };
const TOT = { font: { bold: true }, fill: { fgColor: { rgb: 'EDEBE4' } } };
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const limpaNome = (s) => String(s || 'relatorio').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 60) || 'relatorio';
const nomeAba = (s, usados) => { let n = String(s || 'Dados').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Dados', b = n, i = 2; while (usados.has(n)) n = b.slice(0, 28) + ' ' + i++; usados.add(n); return n; };

// Texto de uma célula do site → valor do Excel (número, %, R$, data) quando dá para reconhecer.
function valorDe(txt) {
  let t = String(txt || '').replace(/\u00a0/g, ' ').trim();
  if (!t || t === '—' || t === '–' || t === '-') return { v: '' };
  const neg = /^[−-]|^▼/.test(t) || /^-R\$/.test(t);
  let m = t.match(/^[▲▼+−-]?\s*-?\s*R\$\s*-?\s*([\d.]+(?:,\d+)?)$/);
  if (m) return { v: (neg || /R\$\s*-/.test(t) ? -1 : 1) * num(m[1]), z: FMT.brl };
  m = t.match(/^[▲▼+−-]?\s*([\d.]+(?:,\d+)?)\s*%$/);
  if (m) return { v: (neg ? -1 : 1) * num(m[1]) / 100, z: FMT.pct };
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return { v: new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])), z: FMT.data, t: 'd' };
  m = t.match(/^[+−-]?\s*([\d.]+(?:,\d+)?)(\s*(un\.?|dias?))?$/);
  if (m && !/^0\d/.test(m[1])) { const v = (neg ? -1 : 1) * num(m[1]); return { v, z: Number.isInteger(v) ? FMT.int : FMT.num }; }
  return { v: t };
}
function num(s) { return Number(String(s).replace(/\./g, '').replace(',', '.')); }
function texto(el) {
  const vals = [...el.querySelectorAll('input:not([type=checkbox]), select')].map((i) => i.value);
  const c = el.cloneNode(true);
  [...c.querySelectorAll('input:not([type=checkbox]), select')].forEach((i, k) => i.replaceWith(vals[k] || ''));
  c.querySelectorAll('button, input, select, .excel-btn, script, style').forEach((x) => x.remove());
  c.querySelectorAll('br').forEach((b) => b.replaceWith(' · '));
  c.querySelectorAll('div, p').forEach((d) => d.prepend(' · '));
  return c.textContent.replace(/\s+/g, ' ').replace(/^ · | · $/g, '').replace(/( · )+/g, ' · ').trim().replace(/^[▸▾]\s*/, '');
}
function corDe(el) {
  const s = el.style && (el.style.backgroundColor || el.style.background);
  if (!s) return null;
  const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) return [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase();
  const h = s.match(/#([0-9a-f]{6})/i); return h ? h[1].toUpperCase() : null;
}

// <table> → planilha (respeita colspan/rowspan do cabeçalho, cores de fundo e linha de total)
function planilhaDaTabela(X, tab) {
  const ws = {}, merges = [], ocupado = {}, larg = [];
  let r = 0, maxC = 0;
  const linhas = [...tab.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')];
  linhas.forEach((tr) => {
    if (tr.closest('table') !== tab || tr.hidden || tr.style.display === 'none') return;
    const cab = tr.parentElement.tagName === 'THEAD' || [...tr.children].every((c) => c.tagName === 'TH');
    const total = tr.parentElement.tagName === 'TFOOT' || tr.classList.contains('total');
    let c = 0;
    [...tr.children].forEach((cel) => {
      while (ocupado[r + ',' + c]) c++;
      const cs = Math.max(1, +cel.getAttribute('colspan') || 1), rs = Math.max(1, +cel.getAttribute('rowspan') || 1);
      const tx = texto(cel), val = cab ? { v: tx } : valorDe(tx);
      const cell = { v: val.v instanceof Date ? val.v : val.v, t: val.t || (typeof val.v === 'number' ? 'n' : 's') };
      if (cell.t === 's') cell.v = String(cell.v);
      if (val.z) cell.z = val.z;
      const st = {}; if (val.z) st.numFmt = val.z;
      if (cab) Object.assign(st, CAB); else if (total) Object.assign(st, TOT);
      const cor = !cab && corDe(cel); if (cor) st.fill = { fgColor: { rgb: cor } };
      if (tr.classList.contains('sub')) st.font = Object.assign({}, st.font, { color: { rgb: '555555' } });
      cell.s = st;
      ws[X.utils.encode_cell({ r, c })] = cell;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) if (i || j) { ocupado[(r + i) + ',' + (c + j)] = 1; if (cab) ws[X.utils.encode_cell({ r: r + i, c: c + j })] = { v: '', t: 's', s: CAB }; }
      if (cs > 1 || rs > 1) merges.push({ s: { r, c }, e: { r: r + rs - 1, c: c + cs - 1 } });
      if (cs === 1) larg[c] = Math.max(larg[c] || 6, Math.min(50, String(tx).length + 2));
      c += cs; maxC = Math.max(maxC, c);
    });
    r++;
  });
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r - 1, 0), c: Math.max(maxC - 1, 0) } });
  ws['!merges'] = merges;
  ws['!cols'] = Array.from({ length: maxC }, (_, i) => ({ wch: larg[i] || 12 }));
  return ws;
}

// Dados → planilha
function planilhaDeDados(X, aba) {
  const ws = {}, cols = aba.colunas || [], larg = cols.map((c) => Math.max(8, String(c.t).length + 2));
  cols.forEach((c, j) => { ws[X.utils.encode_cell({ r: 0, c: j })] = { v: c.t, t: 's', s: CAB }; });
  (aba.linhas || []).forEach((lin, i) => {
    const total = aba.totalUltima && i === aba.linhas.length - 1;
    lin.forEach((v, j) => {
      const f = (cols[j] || {}).f, z = FMT[f];
      let cell;
      if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) cell = { v: '', t: 's' };
      else if (f === 'data' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) cell = { v: new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10))), t: 'd', z };
      else if (typeof v === 'number') cell = { v, t: 'n', z: z || (Number.isInteger(v) ? FMT.int : FMT.num) };
      else cell = { v: String(v), t: 's' };
      const st = {}; if (cell.z) st.numFmt = cell.z; if (total) Object.assign(st, TOT);
      cell.s = st;
      ws[X.utils.encode_cell({ r: i + 1, c: j })] = cell;
      larg[j] = Math.max(larg[j] || 8, Math.min(60, String(cell.t === 'n' ? Math.round(v) : v).length + 3));
    });
  });
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max((aba.linhas || []).length, 0), c: Math.max(cols.length - 1, 0) } });
  ws['!cols'] = larg.map((w) => ({ wch: w }));
  ws['!autofilter'] = { ref: ws['!ref'] };
  return ws;
}

// Aba "Filtros": registra no arquivo exatamente o recorte da tela no momento da exportação
// (página, relatório, período, loja e demais filtros e seleções marcados), para ninguém confundir período ou loja.
const visivel = (el) => !!el && el.getClientRects().length > 0 && !el.closest('[hidden]');
const limpo = (t) => String(t || '').replace(/[⤓✓✕▾▴▸]/g, '').replace(/\s+/g, ' ').trim();
function rotuloDe(el) {
  if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
  if (el.id) { const l = document.querySelector('label[for="' + el.id + '"]'); if (l) return limpo(l.textContent); }
  const l = el.closest('label'); if (l) { const c = l.cloneNode(true); c.querySelectorAll('select, input').forEach((x) => x.remove()); if (limpo(c.textContent)) return limpo(c.textContent); }
  return el.title || el.placeholder || el.name || el.id || 'Filtro';
}
function valorFiltro(el) {
  if (el.tagName === 'SELECT') return el.multiple ? [...el.selectedOptions].map((o) => limpo(o.text)).join(', ') : limpo(el.selectedOptions[0] ? el.selectedOptions[0].text : el.value);
  if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'sim' : 'não';
  if (el.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(el.value)) return el.value.split('-').reverse().join('/');
  return limpo(el.value);
}
function filtrosDaTela() {
  const lin = [];
  const h1 = document.querySelector('h1'); lin.push(['Página', limpo(h1 ? h1.textContent : document.title)]);
  const rel = document.querySelector('#trilha b, [role=tab][aria-selected="true"], [role=tab][aria-pressed="true"], [role=tab].ativo, [data-aba-btn].ativo');
  if (rel && visivel(rel)) lin.push(['Relatório / aba', limpo(rel.textContent)]);
  const sub = document.querySelector('#sub'); if (sub && visivel(sub) && limpo(sub.textContent)) lin.push(['Recorte', limpo(sub.textContent)]);
  const barra = document.getElementById('barra');
  document.querySelectorAll('[data-fixo] select, [data-fixo] input, main select, main input, #app-pagina select, #app-pagina input, #app-relatorio select, #app-relatorio input').forEach((el) => {
    if (!visivel(el) || (barra && barra.contains(el)) || el.type === 'hidden' || el.type === 'button' || el.closest('table') || el.closest('form, [data-excel-filtro="nao"]')) return;
    if (el.type === 'checkbox' && el.matches('[data-k], [data-aud]')) return;
    const r = rotuloDe(el), v = valorFiltro(el);
    if (v !== '' && !lin.some((x) => x[0] === r && x[1] === v)) lin.push([r, v]);
  });
  const sel = [...document.querySelectorAll('button[aria-pressed="true"]')].filter((b) => visivel(b) && !(barra && barra.contains(b)) && b.getAttribute('role') !== 'tab').map((b) => limpo(b.textContent).replace(/\s+\d[\d.]*$/, ''));
  if (sel.length) lin.push(['Seleções marcadas', [...new Set(sel)].join(' · ')]);
  lin.push(['Gerado em', new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })]);
  return { nome: 'Filtros', colunas: [{ t: 'Filtro' }, { t: 'Valor' }], linhas: lin };
}

async function gravar(nome, abas) {
  const X = await lib(), wb = X.utils.book_new(), usados = new Set();
  abas = abas.slice();
  if (!abas.some((a) => a.nome === 'Filtros')) { try { abas.push(filtrosDaTela()); } catch (e) { /* sem aba de filtros */ } }
  abas.forEach((a) => X.utils.book_append_sheet(wb, a.tabela ? planilhaDaTabela(X, a.tabela) : planilhaDeDados(X, a), nomeAba(a.nome, usados)));
  X.writeFile(wb, limpaNome(nome) + '-' + hoje() + '.xlsx', { cellStyles: true, compression: true });
}

// Nome da tabela: título mais próximo (h2/h3) do cartão onde ela está
function tituloDe(tab) {
  if (tab.dataset.excelNome) return tab.dataset.excelNome;
  let el = tab;
  while (el && el !== document.body) {
    const h = el.querySelector && el.querySelector(':scope > h2, :scope > h3, :scope > .topo-cartao h2, :scope > .linha2 h2, :scope > div > h2');
    if (h) return h.textContent.replace(/\s+/g, ' ').trim();
    el = el.parentElement;
  }
  return document.title.split('–')[0].trim();
}

function botao(rotulo, aoClicar) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'excel-btn'; b.textContent = rotulo; b.title = 'Baixar em Excel (.xlsx)';
  b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    const t = b.textContent; b.disabled = true; b.textContent = 'Gerando…';
    try { await aoClicar(); } catch (err) { alert(err.message || err); }
    b.disabled = false; b.textContent = t;
  };
  return b;
}

function marcar(tab) {
  if (tab.dataset.excel === 'nao' || tab.closest('[data-excel="nao"]') || tab.querySelector(':scope > caption.excel-cap')) return;
  if (!tab.querySelector('tr')) return;
  const cap = document.createElement('caption'); cap.className = 'excel-cap';
  cap.append(botao('⤓ Excel', () => gravar(tituloDe(tab), [{ nome: tituloDe(tab), tabela: tab }])));
  tab.prepend(cap);
}
function varrer() { document.querySelectorAll('#app-pagina table, #app-relatorio table').forEach(marcar); }

const css = document.createElement('style');
css.textContent = `caption.excel-cap{caption-side:top;text-align:right;padding:0 0 4px}
.excel-btn{font:inherit;font-size:12px;line-height:1.2;border:1px solid #1d6f42;color:#1d6f42;background:transparent;border-radius:7px;padding:3px 9px;cursor:pointer;white-space:nowrap}
.excel-btn:hover{background:#1d6f42;color:#fff}.excel-btn:disabled{opacity:.6;cursor:wait}
@media (prefers-color-scheme:dark){.excel-btn{border-color:#5fbf8a;color:#5fbf8a}.excel-btn:hover{background:#5fbf8a;color:#111}}
@media print{.excel-btn,caption.excel-cap{display:none}}`;
document.head.append(css);

let agendado = false;
new MutationObserver(() => { if (agendado) return; agendado = true; requestAnimationFrame(() => { agendado = false; varrer(); }); })
  .observe(document.body, { childList: true, subtree: true });
varrer();

window.excel = { baixar: gravar, botao, filtros: filtrosDaTela, tabela: (tab, nome) => gravar(nome || tituloDe(tab), [{ nome: nome || tituloDe(tab), tabela: tab }]) };
})();
