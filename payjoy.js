// Faturamento › PayJoy: confere se cada venda PayJoy tem as duas notas.
//   - NF-e (modelo 55) em nome da PayJoy, com o nome do cliente nas informações complementares da DANFE;
//   - venda interna em nome do próprio cliente.
// Dados: faturamento/payjoy/meses/{AAAA-MM} = { v: { "emp|ident": { e, d, id, doc, s, mod, pj, cli, obs, v, pl, vend, prod, canc, chave } } },
// gravados pelo coletor (payjoyColetar, de hora em hora, relendo os últimos 4 dias).
import { db } from "./sessao.js?v=12";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(v || 0);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const PARTICULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'CLIENTE', 'NOME', 'CPF']);
const tokens = (s) => norm(s).split(/[^A-Z]+/).filter((t) => t.length >= 3 && !PARTICULAS.has(t));
const nomeLoja = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
const JANELA = 3;                     // dias de diferença aceitos entre a NF-e e a venda interna
const diasEntre = (a, b) => Math.abs((new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / 86400000);

// Quanto o nome escrito na observação da NF-e bate com o cliente da venda interna (0 = nada).
function pontos(obs, cli) {
  const a = tokens(obs), b = new Set(tokens(cli)); if (!a.length || !b.size) return 0;
  const comuns = a.filter((t) => b.has(t)).length;
  if (comuns >= 2) return comuns + 1;
  if (comuns === 1 && tokens(cli)[0] === a[0]) return 1;          // só o primeiro nome
  return 0;
}

const cacheMes = {}; let cad = null;
async function lerJson(...caminho) { const s = await getDoc(doc(db, ...caminho)); return s.exists() ? JSON.parse(s.data().json) : null; }
async function mes(m) { if (!(m in cacheMes)) cacheMes[m] = lerJson('faturamento', 'payjoy', 'meses', m).catch(() => null); return cacheMes[m]; }
async function cadastros() {
  if (!cad) { const [p, v, l] = await Promise.all(['_produtos', '_vendedores', '_lojas'].map((id) => lerJson('faturamento', 'microvix', 'dias', id).catch(() => null)));
    cad = { p: (p && p.p) || {}, v: (v && v.v) || {}, l: (l && l.l) || {} }; }
  return cad;
}

// Liga cada NF-e PayJoy à venda interna do mesmo cliente (mesma loja, até 3 dias de diferença).
export function cruzar(regs) {
  const nfs = regs.filter((r) => r.pj && !r.canc), ints = regs.filter((r) => !r.pj && !r.canc);
  const usada = new Set(), linhas = [];
  // 1º pelo nome; 2º, para NF-e sem nome, pelo mesmo valor financiado no mesmo dia
  const pares = [];
  nfs.forEach((n) => ints.forEach((i) => { if (i.e !== n.e || diasEntre(i.d, n.d) > JANELA) return; const p = pontos(n.obs, i.cli); if (p) pares.push([p - diasEntre(i.d, n.d) * 0.01, n, i, 'nome']); }));
  pares.sort((a, b) => b[0] - a[0]);
  const nfLig = new Map();
  pares.forEach(([, n, i, como]) => { if (nfLig.has(n) || usada.has(i)) return; nfLig.set(n, [i, como]); usada.add(i); });
  nfs.forEach((n) => { if (nfLig.has(n) || tokens(n.obs).length) return;
    const i = ints.find((x) => !usada.has(x) && x.e === n.e && x.d === n.d && x.pl && Math.abs(x.pl - n.pl) < 0.01);
    if (i) { nfLig.set(n, [i, 'valor']); usada.add(i); } });
  nfs.forEach((n) => {
    const lig = nfLig.get(n), semNome = !tokens(n.obs).length;
    let sit = 'ok';
    if (!lig) sit = semNome ? 'semnome_sempar' : 'falta_interna';
    else if (lig[1] === 'valor') sit = 'semnome';
    linhas.push({ sit, nf: n, int: lig ? lig[0] : null, d: n.d, e: n.e });
  });
  ints.filter((i) => !usada.has(i)).forEach((i) => linhas.push({ sit: 'falta_nfe', nf: null, int: i, d: i.d, e: i.e }));
  return linhas;
}

const SIT = {
  ok: ['As duas notas', '#2e7d32'],
  semnome: ['NF-e sem nome do cliente (par pelo valor)', '#b26a00'],
  semnome_sempar: ['NF-e sem nome do cliente e sem venda interna', '#c62828'],
  falta_interna: ['Falta a venda interna', '#c62828'],
  falta_nfe: ['Falta a NF-e da PayJoy', '#c62828']
};

let st = { sit: 'todas' };
async function render() {
  const root = $('pj-root'); if (!root || root.closest('[data-v]').hidden) return;
  const f = window.painelFat && window.painelFat.filtro ? window.painelFat.filtro() : { dias: [], loja: 'todas' };
  if (!f.dias.length) { root.innerHTML = '<p class="ajuda">Escolha um período no topo.</p>'; return; }
  root.innerHTML = '<p class="ajuda">Carregando…</p>';
  const ini = f.dias[0], fim = f.dias[f.dias.length - 1];
  // lê também 3 dias antes e depois, para achar o par que caiu fora do período
  const meses = new Set(); for (const d of [ini, fim]) meses.add(d.slice(0, 7));
  const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  meses.add(ext(ini, -JANELA).slice(0, 7)); meses.add(ext(fim, JANELA).slice(0, 7));
  const [c, ...docs] = await Promise.all([cadastros(), ...[...meses].map(mes)]);
  const regs = []; docs.forEach((d) => { if (d && d.v) Object.values(d.v).forEach((r) => regs.push(r)); });
  const gerado = docs.filter(Boolean).map((d) => d.gerado).sort().pop();
  const todas = cruzar(regs.filter((r) => r.d >= ext(ini, -JANELA) && r.d <= ext(fim, JANELA)));
  const linhas = todas.filter((l) => l.d >= ini && l.d <= fim && (f.loja === 'todas' || String(l.e) === String(f.loja)));
  const cont = {}; Object.keys(SIT).forEach((k) => { cont[k] = 0; }); linhas.forEach((l) => { cont[l.sit]++; });
  const vis = linhas.filter((l) => st.sit === 'todas' || (st.sit === 'problemas' ? l.sit !== 'ok' : l.sit === st.sit))
    .sort((a, b) => (a.sit === 'ok') - (b.sit === 'ok') || a.d.localeCompare(b.d) || a.e - b.e);
  const loja = (e) => nomeLoja(c.l[e] || ('Loja ' + e));
  const vend = (r) => r ? esc(c.v[r.vend] || r.vend || '') : '';
  const prod = (r) => r ? esc((r.prod || []).map((p) => (c.p[p[0]] ? c.p[p[0]][0] : p[0]) + (p[1] > 1 ? ' ×' + p[1] : '')).join(', ')) : '';
  const nfTxt = (r) => r ? `${esc(r.doc)}/${esc(r.s)} · ${dm(r.d)}` : '<span style="color:#c62828">—</span>';
  const intTxt = (r) => r ? `${esc(r.doc)}/${esc(r.s)} · ${dm(r.d)}` : '<span style="color:#c62828">—</span>';
  const fin = linhas.reduce((a, l) => a + ((l.nf || l.int).pl || 0), 0);
  const chip = (k, t, n) => `<button type="button" class="chip" aria-pressed="${st.sit === k}" data-sit="${k}">${t} <b>${n}</b></button>`;
  const prob = linhas.length - cont.ok;

  root.innerHTML = `
    <section class="kpis">
      <div class="kpi"><div class="r">Vendas PayJoy</div><div class="v">${linhas.length}</div><div class="d">${brl(fin)} financiados</div></div>
      <div class="kpi"><div class="r">Com as duas notas</div><div class="v" style="color:#2e7d32">${cont.ok}</div><div class="d">NF-e PayJoy + venda interna do mesmo cliente</div></div>
      <div class="kpi"><div class="r">Com problema</div><div class="v" style="color:${prob ? '#c62828' : 'inherit'}">${prob}</div><div class="d">${cont.falta_nfe} sem NF-e · ${cont.falta_interna} sem venda interna · ${cont.semnome + cont.semnome_sempar} NF-e sem nome</div></div>
    </section>
    <section class="cartao">
      <h2>Conferência das notas PayJoy</h2>
      <p class="ajuda">Cada venda PayJoy precisa de duas notas: a <b>NF-e modelo 55 em nome da PayJoy</b>, com o nome do cliente nas informações complementares da DANFE, e a <b>venda interna em nome do cliente</b>. O par é feito pelo nome do cliente, na mesma loja, com até ${JANELA} dias de diferença. Quando a NF-e não tem o nome, o painel tenta o par pelo mesmo valor financiado no mesmo dia.</p>
      <div class="filtros" style="margin:8px 0">${chip('todas', 'Todas', linhas.length)}${chip('problemas', 'Só problemas', prob)}${Object.keys(SIT).map((k) => chip(k, SIT[k][0], cont[k])).join('')}</div>
      <div class="tabela" style="max-height:none"><table id="pj-tab" data-excel-nome="PayJoy conferencia ${ini} a ${fim}">
        <thead><tr><th>Situação</th><th>Loja</th><th>NF-e PayJoy (nº/série · dia)</th><th>Nome na observação da NF-e</th><th>Venda interna (nº/série · dia)</th><th>Cliente da venda interna</th><th class="num">Valor da venda</th><th class="num">Financiado PayJoy</th><th>Vendedor</th><th>Produto</th><th>Chave da NF-e</th></tr></thead>
        <tbody>${vis.map((l) => { const r = l.nf || l.int; return `<tr>
          <td><span style="color:${SIT[l.sit][1]};font-weight:600">${SIT[l.sit][0]}</span></td>
          <td>${esc(loja(l.e))}</td><td>${nfTxt(l.nf)}</td><td>${l.nf ? (esc(l.nf.obs) || '<i style="color:#c62828">não informado</i>') : ''}</td>
          <td>${intTxt(l.int)}</td><td>${l.int ? esc(l.int.cli) : ''}</td>
          <td class="num">${brl((l.int || l.nf).v)}</td><td class="num">${brl(r.pl)}</td><td>${vend(l.int || l.nf)}</td><td>${prod(l.int || l.nf)}</td><td style="font-size:11px">${l.nf ? esc(l.nf.chave) : ''}</td></tr>`; }).join('') || '<tr><td colspan="11">Nenhuma venda PayJoy neste filtro.</td></tr>'}</tbody>
      </table></div>
      <p class="ajuda" style="margin-top:8px">Atualizado de hora em hora (9h às 22h), relendo os últimos 4 dias. Última leitura: ${gerado ? new Date(gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}. Notas canceladas não entram.</p>
    </section>`;
  root.querySelectorAll('[data-sit]').forEach((b) => { b.onclick = () => { st.sit = b.dataset.sit; render(); }; });
}

addEventListener('hashchange', () => { if (location.hash === '#payjoy') render(); });
addEventListener('fat-mostrou', () => { if (location.hash === '#payjoy') render(); });
if (location.hash === '#payjoy') setTimeout(render, 0);
