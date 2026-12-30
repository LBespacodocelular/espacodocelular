// Faturamento › Quality (assistência técnica, empresa 24): OS faturadas, em aberto, RMA e vendas para clientes (28/12).
// Dados: faturamento/microvix/dias/_quality = { gerado, os: { numero: [data_os, cliente, cancelado, vendedor, [serviços], previsão] },
//   sv: [[dia, cliente, cod_serviço, valor, documento, série, vendedor, identificador, qtd]] }, gravado pelo coletor (qualityColetar, hora cheia).
// O Microvix não marca a OS como faturada nem guarda o valor dela. Regra combinada com o financeiro:
//   - OS faturada = OS ligada a uma venda de serviço da Quality do mesmo cliente e com o mesmo serviço (a OS mais antiga ainda sem venda,
//     aberta até 3 dias depois da venda). Valor faturado = valor da venda de serviço.
//   - RMA = serviço faturado a até R$ 1,00. Vendas para clientes = o resto.
//   - OS em aberto = OS não cancelada sem venda ligada. O valor é estimado pelo preço médio do serviço (fora RMA) e aparece marcado como estimado.
import { db } from "./sessao.js?v=34";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const EMP = '24', RMA_ATE = 1, TOLERANCIA = 3;
const $ = (id) => document.getElementById(id);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(v || 0);
const n0 = (v) => new Intl.NumberFormat('pt-BR').format(v || 0);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const soma = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dias = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const titulo = (s) => limpa(s).toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase());

let cache = null, cad = null;
async function lerJson(id) { const s = await getDoc(doc(db, 'faturamento', 'microvix', 'dias', id)); return s.exists() ? JSON.parse(s.data().json) : null; }
async function dados() {
  if (!cache) cache = Promise.all([lerJson('_quality'), lerJson('_produtos').catch(() => null), lerJson('_vendedores').catch(() => null)]);
  const [q, p, v] = await cache;
  if (!cad) cad = { p: (p && p.p) || {}, v: (v && v.v) || {} };
  return q;
}
const nomeServ = (c) => { const p = cad && cad.p[c]; return p ? titulo(p[0]) : 'Serviço ' + c; };
const nomeVend = (c) => { const v = cad && cad.v[EMP + '|' + c]; return v ? titulo(v) : (c ? 'Vendedor ' + c : ''); };

// Liga cada item de venda de serviço a uma OS (mesmo cliente e serviço, a mais antiga ainda sem venda).
function cruzar(q) {
  const os = Object.entries(q.os || {}).map(([n, o]) => ({ n, data: o[0], cli: o[1], canc: o[2] === 'S', vend: o[3], prods: o[4] || [], prev: o[5], itens: [] }))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : Number(a.n) - Number(b.n)));
  const fila = {};
  os.forEach((o) => { if (!o.canc) o.prods.forEach((c) => { (fila[o.cli + '|' + c] = fila[o.cli + '|' + c] || []).push(o); }); });
  const usado = new Set();
  const itens = (q.sv || []).map((x) => ({ dia: x[0], cli: x[1], cod: x[2], valor: x[3], doc: x[4], serie: x[5], vend: x[6], ident: x[7], qtd: x[8] || 1, os: null }));
  itens.forEach((it) => {
    const lista = fila[it.cli + '|' + it.cod] || [];
    const o = lista.find((o) => !usado.has(o.n + '|' + it.cod) && o.data <= soma(it.dia, TOLERANCIA));
    if (o) { usado.add(o.n + '|' + it.cod); o.itens.push(it); it.os = o; }
  });
  os.forEach((o) => {
    o.valor = Math.round(o.itens.reduce((a, i) => a + i.valor, 0) * 100) / 100;
    o.fat = o.itens.length ? o.itens.map((i) => i.dia).sort().pop() : null;
    o.rma = o.itens.length > 0 && o.itens.every((i) => i.valor <= RMA_ATE);
  });
  // preço médio de cada serviço (fora RMA), para estimar as OS em aberto
  const pm = {}; itens.forEach((i) => { if (i.valor > RMA_ATE) { const p = pm[i.cod] = pm[i.cod] || { s: 0, n: 0 }; p.s += i.valor; p.n += i.qtd; } });
  os.forEach((o) => { if (!o.canc && !o.fat) { let e = 0, ok = false; o.prods.forEach((c) => { if (pm[c]) { e += pm[c].s / pm[c].n; ok = true; } }); o.est = ok ? Math.round(e * 100) / 100 : null; } });
  return { os, itens };
}

function resumo(q, ini, fim) {
  const { os, itens } = cruzar(q);
  const fat = os.filter((o) => o.fat && o.fat >= ini && o.fat <= fim);
  const rma = fat.filter((o) => o.rma), cli = fat.filter((o) => !o.rma);
  const abertas = os.filter((o) => !o.canc && !o.fat && o.data <= fim);
  const semOs = itens.filter((i) => !i.os && i.dia >= ini && i.dia <= fim);
  const v = (l) => Math.round(l.reduce((a, o) => a + o.valor, 0) * 100) / 100;
  return { fat, rma, cli, abertas, semOs, vFat: v(fat), vRma: v(rma), vCli: v(cli),
    vAb: Math.round(abertas.reduce((a, o) => a + (o.est || 0), 0) * 100) / 100, abSemEst: abertas.filter((o) => o.est == null).length };
}

function pode() {
  const f = window.painelFat && window.painelFat.filtro ? window.painelFat.filtro() : { dias: [], loja: 'todas' };
  const okLoja = !window.lojasDoUsuario || window.lojasDoUsuario.ok(24) || window.lojasDoUsuario.ok(EMP);
  const reg = String(f.loja || '').startsWith('reg:') && window.regionais && window.regionais.noFiltro(EMP, f.loja);   // regional que tem a Quality (28/12)
  return { f, ok: okLoja && (!f.loja || f.loja === 'todas' || String(f.loja) === EMP || reg) };
}
const kpi = (r, v, d) => `<div class="kpi"><div class="r">${r}</div><div class="v">${v}</div><div class="d">${d}</div></div>`;

// Cartão no Painel: OS faturadas no período (quantidade e valor).
async function painel() {
  const box = $('q-dash'); if (!box) return;
  const { f, ok } = pode();
  if (!ok || !f.dias.length) { box.hidden = true; return; }
  let q; try { q = await dados(); } catch (e) { box.hidden = true; return; }
  box.hidden = false;
  if (!q) { box.innerHTML = '<h2>Quality · assistência técnica</h2><p class="ajuda">Os dados das OS ainda não foram carregados.</p>'; return; }
  const r = resumo(q, f.dias[0], f.dias[f.dias.length - 1]);
  box.innerHTML = `<h2 style="display:flex;align-items:center;gap:8px">Quality · assistência técnica<a href="#quality" class="chip" style="margin-left:auto">Ver relatório</a></h2>
    <p class="ajuda">OS faturadas no período (pela venda de serviço ligada à OS).</p>
    <section class="kpis" style="margin:0">${kpi('OS faturadas', n0(r.fat.length), 'no período')}${kpi('Valor faturado', brl(r.vFat), 'vendas de serviço das OS')}
    ${kpi('Em aberto agora', n0(r.abertas.length), brl(r.vAb) + ' estimado')}</section>`;
}

// Relatório #quality
async function relatorio() {
  const root = $('q-root'); if (!root || root.closest('[data-v]').hidden) return;
  const { f, ok } = pode();
  if (!ok) { root.innerHTML = '<p class="ajuda">Este relatório é só da Quality (loja 24). Escolha "Todas as lojas", a regional do Fábio ou a Quality no topo.</p>'; return; }
  if (!f.dias.length) { root.innerHTML = '<p class="ajuda">Escolha um período no topo.</p>'; return; }
  root.innerHTML = '<p class="ajuda">Carregando…</p>';
  let q; try { q = await dados(); } catch (e) { root.innerHTML = '<p class="ajuda">Sem permissão para ler os dados da Quality.</p>'; return; }
  const ini = f.dias[0], fim = f.dias[f.dias.length - 1];
  const r = q ? resumo(q, ini, fim) : { fat: [], rma: [], cli: [], abertas: [], semOs: [], vFat: 0, vRma: 0, vCli: 0, vAb: 0, abSemEst: 0 };
  const serv = (o) => esc(o.prods.map(nomeServ).join(' + ') || '–');
  const linFat = (o) => `<tr><td>${esc(o.n)}</td><td>${br(o.data)}</td><td>${br(o.fat)}</td><td class="num">${dias(o.data, o.fat)}</td><td>${esc(o.cli)}</td><td>${serv(o)}</td><td>${esc(o.itens.map((i) => i.doc + (i.serie ? '/' + i.serie : '')).join(', '))}</td><td>${esc(nomeVend(o.itens[0].vend || o.vend))}</td><td>${o.rma ? 'RMA' : 'Cliente'}</td><td class="num">${brl(o.valor)}</td></tr>`;
  const abOrd = [...r.abertas].sort((a, b) => (a.data < b.data ? -1 : 1));
  root.innerHTML = `
  <section class="kpis">
    ${kpi('OS em aberto', n0(r.abertas.length), brl(r.vAb) + ' estimado' + (r.abSemEst ? ` · ${r.abSemEst} sem preço de referência` : ''))}
    ${kpi('OS faturadas', n0(r.fat.length), brl(r.vFat))}
    ${kpi('RMA', n0(r.rma.length), brl(r.vRma) + ' · serviço a até R$ 1')}
    ${kpi('Vendas para clientes', n0(r.cli.length), brl(r.vCli) + ' · tudo que não é RMA')}
  </section>
  <p class="sub">OS faturada = OS com venda de serviço do mesmo cliente e do mesmo serviço; o valor é o da venda. O valor das OS em aberto é estimado pelo preço médio de cada serviço (fora RMA), porque o Microvix não guarda o valor da OS. Faturadas, RMA e vendas pelo dia da venda; em aberto = situação de agora.</p>
  <section class="cartao"><h2>OS faturadas no período</h2><div class="tabela"><table data-excel-nome="OS faturadas"><thead><tr><th>OS</th><th>Abertura</th><th>Faturada em</th><th class="num">Dias</th><th>Cliente</th><th>Serviço</th><th>Nota</th><th>Vendedor</th><th>Tipo</th><th class="num">Valor</th></tr></thead>
    <tbody>${r.fat.length ? [...r.fat].sort((a, b) => (a.fat < b.fat ? 1 : -1)).map(linFat).join('') : '<tr><td colspan="10" class="vazio">Nenhuma OS faturada no período.</td></tr>'}</tbody>
    <tfoot><tr class="total"><td colspan="9">Total</td><td class="num">${brl(r.vFat)}</td></tr></tfoot></table></div></section>
  <section class="cartao"><h2>OS em aberto</h2><div class="tabela"><table data-excel-nome="OS em aberto"><thead><tr><th>OS</th><th>Abertura</th><th class="num">Dias em aberto</th><th>Previsão</th><th>Cliente</th><th>Serviço</th><th>Vendedor</th><th class="num">Valor estimado</th></tr></thead>
    <tbody>${abOrd.length ? abOrd.map((o) => `<tr><td>${esc(o.n)}</td><td>${br(o.data)}</td><td class="num">${dias(o.data, hoje)}</td><td>${br(o.prev)}</td><td>${esc(o.cli)}</td><td>${serv(o)}</td><td>${esc(nomeVend(o.vend))}</td><td class="num">${o.est == null ? '–' : brl(o.est)}</td></tr>`).join('') : '<tr><td colspan="8" class="vazio">Nenhuma OS em aberto.</td></tr>'}</tbody>
    <tfoot><tr class="total"><td colspan="7">Total estimado</td><td class="num">${brl(r.vAb)}</td></tr></tfoot></table></div></section>
  <section class="cartao"><h2>Vendas de serviço sem OS ligada</h2><p class="ajuda">Vendas de serviço da Quality no período que não acharam OS do mesmo cliente e serviço. Não entram nas contas acima.</p>
    <div class="tabela"><table data-excel-nome="Serviço sem OS"><thead><tr><th>Dia</th><th>Nota</th><th>Cliente</th><th>Serviço</th><th>Vendedor</th><th class="num">Valor</th></tr></thead>
    <tbody>${r.semOs.length ? r.semOs.map((i) => `<tr><td>${br(i.dia)}</td><td>${esc(i.doc + (i.serie ? '/' + i.serie : ''))}</td><td>${esc(i.cli)}</td><td>${esc(nomeServ(i.cod))}</td><td>${esc(nomeVend(i.vend))}</td><td class="num">${brl(i.valor)}</td></tr>`).join('') : '<tr><td colspan="6" class="vazio">Nenhuma.</td></tr>'}</tbody></table></div></section>
  <p class="nota">Dados das OS atualizados em ${q && q.gerado ? new Date(q.gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '–'}.</p>`;
}

function tudo() { painel(); relatorio(); }
addEventListener('fat-mostrou', tudo);
addEventListener('hashchange', () => { if (location.hash === '#quality') relatorio(); });
if (location.hash === '#quality') setTimeout(relatorio, 0);
window.qualityCruzar = cruzar;   // usado na conferência
