// Financeiro › Fluxo de caixa (22/12/2026): dia a dia, por semana ou por mês.
// Etapa 1: o que já está no Firestore, lido direto dos documentos detalhados do coletor (relatorio/microvix/dias):
//   pagas_{AAAA-MM}        chave P|portal|código -> [portal, empresa, centro de custo, categoria, valor pago, dia da baixa, ...]   (saídas realizadas)
//   receber_{AAAA-MM}_{1|2} chave R|código       -> [empresa, pagador, 'A' aberto | 'R' recebido, valor, taxa, vencimento]       (entradas, portal das lojas)
//   _cad                   nomes de categorias, centros de custo e empresas
//   saldos bancários       window.__RAW.saldosDias (o mesmo histórico da aba Saldos)
// Saldo: ancorado no último saldo bancário informado (soma das contas da empresa escolhida) e levado para frente e para trás
// pelo resultado de cada dia (entradas − saídas). Sem saldo informado, começa em zero.
//   apagar_{AAAA-MM}       chave P|portal|código -> [portal, empresa, centro de custo, categoria, valor em aberto, vencimento]  (saídas previstas, etapa 2)
// Contas a pagar em aberto: o coletor grava daqui em diante pelo fluxo; as antigas entram quando a carga finAPagarIniciar rodar.
import { db } from "./sessao.js?v=35";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brl = (v) => BRL.format(Math.round(v || 0));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);
const DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const NOME_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeMes = (m) => NOME_MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(0, 4);
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const fimMes = (m) => { const x = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)); return x.toISOString().slice(0, 10); };
const mesesEntre = (a, b) => { const out = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = ext(m + '-28', 5).slice(0, 7)) out.push(m); return out; };
const limpa = (s) => String(s || '').replace(/\s*\(\d[\d.]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
const PORTAL_LOJAS = '25227';
const INICIO_PAGAS = '2026-07';   // primeiro mês de contas pagas no coletor

const lerJson = async (id) => { try { const s = await getDoc(doc(db, 'relatorio', 'microvix', 'dias', id)); if (!s.exists()) return null; const j = s.data().json; return j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; } catch (e) { return null; } };
const lerCA = async (id) => { try { const s = await getDoc(doc(db, 'relatorio', 'contaazul', 'dias', id)); return s.exists() ? JSON.parse(s.data().json) : null; } catch (e) { return null; } };   // lojas Quero Celular (Conta Azul)
const CACHE = {};
const ler = (id) => (CACHE[id] = CACHE[id] || lerJson(id));

const HOJE = hojeSP();
const st = { vis: 'dia', per: 'mes2', ini: '', fim: '', emp: '', abertos: {} };

export async function iniciarFluxo() {
  const root = document.getElementById('fx-root'); if (!root) return;
  const cad = (await ler('_cad')) || { cat: {}, cc: {}, emp: {} };
  const nomeEmp = (portal, e) => limpa(String(cad.emp[portal + '|' + e] || ('Empresa ' + e)).replace(/^ESPA[ÇC]O DO CELULAR\s+/i, ''));
  const nomeCat = (portal, c) => limpa(cad.cat[portal + '|' + c] || 'Sem categoria').replace(/Sistema \/ Software de TI/i, 'Sistema / Softwares e TI');
  const nomeSite = (n) => (window.dash && window.dash.nomeEmpresa ? window.dash.nomeEmpresa(n) : n);

  function periodo() {
    const p = st.per;
    if (p === 'mes') return [HOJE.slice(0, 8) + '01', fimMes(HOJE.slice(0, 7))];
    if (p === 'prox30') return [HOJE, ext(HOJE, 30)];
    if (p === 'ult30') return [ext(HOJE, -30), HOJE];
    if (p === 'mesant') { const m = ext(HOJE.slice(0, 8) + '01', -1).slice(0, 7); return [m + '-01', fimMes(m)]; }
    if (p === 'datas') { let a = st.ini || HOJE.slice(0, 8) + '01', b = st.fim || ext(HOJE, 30); if (a > b) [a, b] = [b, a]; return [a, b]; }
    const prox = ext(fimMes(HOJE.slice(0, 7)), 1).slice(0, 7);   // mes2: este mês e o próximo
    return [HOJE.slice(0, 8) + '01', fimMes(prox)];
  }

  async function render() {
    const [ini, fim] = periodo();
    root.querySelector('#fx-corpo') ? (root.querySelector('#fx-corpo').innerHTML = '<div class="ec-card"><p class="ec-sub">Carregando…</p></div>') : (root.innerHTML = '<div class="ec-card"><p class="ec-sub">Carregando fluxo de caixa…</p></div>');
    // saldo bancário: o último informado (âncora) pode estar fora do período
    const SD = (window.__RAW && window.__RAW.saldosDias) || {};
    const somaSaldo = (d) => (SD[d] || []).filter((x) => !st.emp || x.empresa === st.emp).reduce((a, x) => a + Number(x.saldo || 0), 0);
    const diasSaldo = Object.keys(SD).filter((d) => d <= HOJE && (SD[d] || []).some((x) => !st.emp || x.empresa === st.emp)).sort();
    const ancora = diasSaldo.length ? diasSaldo[diasSaldo.length - 1] : null;
    const a0 = ancora && ancora < ini ? ancora : ini, a1 = ancora && ancora > fim ? ancora : fim;
    // documentos do período (+ âncora)
    const meses = mesesEntre(a0, a1);
    const idsPagas = meses.filter((m) => m >= INICIO_PAGAS && m <= HOJE.slice(0, 7)).map((m) => 'pagas_' + m);
    const idsRec = meses.flatMap((m) => ['receber_' + m + '_1', 'receber_' + m + '_2']);
    const idsAp = meses.map((m) => 'apagar_' + m);
    const [pagas, recs, aps] = await Promise.all([Promise.all(idsPagas.map(ler)), Promise.all(idsRec.map(ler)), Promise.all(idsAp.map(ler))]);
    // Conta Azul (30/12): mesmas linhas do Microvix, com portal 'ca' e os nomes já no lugar dos códigos
    (await Promise.all(meses.map((m) => (CACHE['ca_' + m] = CACHE['ca_' + m] || lerCA('fluxo_' + m))))).filter(Boolean).forEach((c) => {
      Object.entries(c.emp || {}).forEach(([l, n]) => { cad.emp['ca|' + l] = n; cad.emp[PORTAL_LOJAS + '|ca' + l] = n; });
      [c.pagas, c.apagar].forEach((o) => Object.values(o || {}).forEach((v) => { cad.cat['ca|' + v[3]] = v[3]; }));
      pagas.push(c.pagas); aps.push(c.apagar); recs.push(c.receber);
    });
    // por dia
    const DIA = {};
    const dia = (d) => (DIA[d] = DIA[d] || { entR: 0, entP: 0, sai: 0, saiP: 0, pag: {}, cat: {} });
    let vencidoAberto = 0, vencidoQtd = 0, ultimaBaixa = '', pagarVencido = 0, pagarVencQtd = 0, temAp = false;
    pagas.forEach((doc_) => Object.values(doc_ || {}).forEach((v) => {
      const [portal, e, , cat, valor, d] = v; if (!d || d < a0 || d > a1) return;
      if (st.emp && nomeSite(nomeEmp(portal, e)) !== st.emp && nomeEmp(portal, e) !== st.emp) return;
      const o = dia(d), n = nomeCat(portal, cat); o.sai += Number(valor) || 0; o.cat[n] = (o.cat[n] || 0) + (Number(valor) || 0);
      if (d > ultimaBaixa && d <= HOJE) ultimaBaixa = d;
    }));
    aps.forEach((doc_) => Object.values(doc_ || {}).forEach((v) => {
      const [portal, e, , cat, valor, d] = v; if (!d) return; temAp = true;
      if (st.emp && nomeSite(nomeEmp(portal, e)) !== st.emp && nomeEmp(portal, e) !== st.emp) return;
      if (d < HOJE) { if (d >= ini && d <= fim) { pagarVencido += Number(valor) || 0; pagarVencQtd++; } return; }   // vencida e sem baixa: fora do fluxo, só avisada
      if (d < a0 || d > a1) return;
      const o = dia(d), n = nomeCat(portal, cat) + ' (previsto)'; o.saiP += Number(valor) || 0; o.cat[n] = (o.cat[n] || 0) + (Number(valor) || 0);
    }));
    recs.forEach((doc_) => Object.values(doc_ || {}).forEach((v) => {
      const [e, pag, s, valor, taxa, d] = v; if (!d) return;
      const ne = nomeEmp(PORTAL_LOJAS, e); if (st.emp && nomeSite(ne) !== st.emp && ne !== st.emp) return;
      const liq = (Number(valor) || 0) - (Number(taxa) || 0);
      if (s !== 'R' && d < HOJE) { if (d >= ini && d <= fim) { vencidoAberto += liq; vencidoQtd++; } return; }   // vencido e não baixado: fora do fluxo, só avisado
      if (d < a0 || d > a1) return;
      const o = dia(d), p = (pag || 'Outros') + (s === 'R' ? '' : ' (previsto)');
      if (s === 'R') o.entR += liq; else o.entP += liq;
      o.pag[p] = (o.pag[p] || 0) + liq;
    }));
    // saldo final de cada dia a partir da âncora
    const todos = []; for (let d = a0; d <= a1; d = ext(d, 1)) todos.push(d);
    const net = (d) => { const o = DIA[d]; return o ? o.entR + o.entP - o.sai - o.saiP : 0; };
    const FIM = {};
    if (ancora) {
      FIM[ancora] = somaSaldo(ancora);
      for (let d = ext(ancora, 1); d <= a1; d = ext(d, 1)) FIM[d] = FIM[ext(d, -1)] + net(d);
      for (let d = ancora; d > a0; d = ext(d, -1)) FIM[ext(d, -1)] = FIM[d] - net(d);
    } else { let s = 0; todos.forEach((d) => { s += net(d); FIM[d] = s; }); }
    const inicioDe = (d) => FIM[d] - net(d);
    // linhas por visão
    const dias = todos.filter((d) => d >= ini && d <= fim);
    const chave = (d) => st.vis === 'mes' ? d.slice(0, 7) : st.vis === 'semana' ? ext(d, -((dow(d) + 6) % 7)) : d;
    const grupos = []; const G = {};
    dias.forEach((d) => {
      const k = chave(d);
      if (!G[k]) { G[k] = { k, d0: d, d1: d, entR: 0, entP: 0, sai: 0, saiP: 0, pag: {}, cat: {}, inf: null }; grupos.push(G[k]); }
      const g = G[k], o = DIA[d]; g.d1 = d;
      if (o) { g.entR += o.entR; g.entP += o.entP; g.sai += o.sai; g.saiP += o.saiP; Object.entries(o.pag).forEach(([p, v]) => { g.pag[p] = (g.pag[p] || 0) + v; }); Object.entries(o.cat).forEach(([c, v]) => { g.cat[c] = (g.cat[c] || 0) + v; }); }
      if (SD[d] && (SD[d] || []).some((x) => !st.emp || x.empresa === st.emp)) g.inf = { d, v: somaSaldo(d) };
    });
    grupos.forEach((g) => { g.si = inicioDe(g.d0); g.sf = FIM[g.d1]; g.proj = g.d1 >= HOJE; });
    const rot = (g) => st.vis === 'mes' ? nomeMes(g.k) : st.vis === 'semana' ? `${dm(g.d0)} a ${dm(g.d1)}` : `${dm(g.k)} <span class="fx-mu">${DIAS_SEM[dow(g.k)]}</span>`;
    const tot = grupos.reduce((a, g) => ({ entR: a.entR + g.entR, entP: a.entP + g.entP, sai: a.sai + g.sai, saiP: a.saiP + g.saiP }), { entR: 0, entP: 0, sai: 0, saiP: 0 });
    const menor = grupos.filter((g) => g.d1 >= HOJE).reduce((m, g) => (!m || g.sf < m.sf ? g : m), null);
    const empresas = [...new Set([...Object.values(SD).flat().map((x) => x.empresa), ...((window.__RAW && window.__RAW.faturas) || []).map((f) => f.empresa)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const card = (r, v, n, cor) => `<div class="ec-card db-kpi"><p class="ec-kpi-label">${r}</p><p class="ec-kpi-value"${cor ? ` style="color:${cor}"` : ''}>${v}</p><p class="ec-kpi-note">${n}</p></div>`;
    const sinal = (v) => (v < 0 ? 'var(--color-bad)' : '');
    const linhaDet = (g) => {
      const top = (o, n) => { const e = Object.entries(o).sort((a, b) => b[1] - a[1]); const t = e.slice(0, n), r = e.slice(n).reduce((a, [, v]) => a + v, 0); return r > 0.5 ? [...t, ['Outras', r]] : t; };
      const lista = (o) => top(o, 10).map(([k, v]) => `<li><span>${esc(k)}</span><b>${brl(v)}</b></li>`).join('') || '<li class="fx-mu">nada</li>';
      return `<tr class="fx-det"><td colspan="9"><div class="fx-det-g"><div><h4>Entradas</h4><ul>${lista(g.pag)}</ul></div><div><h4>Saídas por categoria</h4><ul>${lista(g.cat)}</ul></div></div></td></tr>`;
    };
    const linhas = grupos.map((g) => {
      const res = g.entR + g.entP - g.sai - g.saiP, aberto = !!st.abertos[g.k];
      const dif = g.inf ? g.inf.v - FIM[g.inf.d] : null;
      return `<tr class="fx-l${g.proj ? ' fx-proj' : ''}${g.k === chave(HOJE) ? ' fx-hoje' : ''}" data-fx="${g.k}" title="Clique para ver entradas e saídas">
        <td class="nw"><span class="ec-caret">${aberto ? '▾' : '▸'}</span>${rot(g)}</td>
        <td class="ec-num">${brl(g.si)}</td><td class="ec-num fx-pos">${g.entR ? brl(g.entR) : '—'}</td><td class="ec-num fx-pos">${g.entP ? brl(g.entP) : '—'}</td>
        <td class="ec-num fx-neg">${g.sai ? brl(g.sai) : '—'}</td><td class="ec-num fx-neg">${g.saiP ? brl(g.saiP) : '—'}</td>
        <td class="ec-num" style="color:${res < 0 ? 'var(--color-bad)' : 'var(--color-ok)'}">${brl(res)}</td><td class="ec-num" style="${g.sf < 0 ? 'color:var(--color-bad);' : ''}font-weight:600">${brl(g.sf)}</td>
        <td class="ec-num">${g.inf ? `${brl(g.inf.v)}${Math.abs(dif) >= 1 ? `<br><span class="fx-mu" style="color:var(--color-warn)">dif. ${brl(dif)}</span>` : ''}` : ''}</td></tr>` + (aberto ? linhaDet(g) : '');
    }).join('');
    const grafico = desenharGrafico(grupos, rot);
    const corpo = `
      <div class="ec-kpis fx-kpis" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
        ${card('Saldo no início', brl(grupos.length ? grupos[0].si : 0), 'em ' + dataBR(ini))}
        ${card('Entradas', brl(tot.entR + tot.entP), `${brl(tot.entR)} recebidas · ${brl(tot.entP)} previstas (líquido de taxa)`)}
        ${card('Saídas', brl(tot.sai + tot.saiP), `${brl(tot.sai)} pagas · ${temAp ? brl(tot.saiP) + ' previstas' : 'previstas ainda sem dados'}${ultimaBaixa ? ' · última baixa ' + dm(ultimaBaixa) : ''}`)}
        ${card('Saldo no fim', brl(grupos.length ? grupos[grupos.length - 1].sf : 0), (fim >= HOJE ? 'projetado para ' : 'em ') + dataBR(fim), sinal(grupos.length ? grupos[grupos.length - 1].sf : 0))}
        ${menor ? card('Menor saldo projetado', brl(menor.sf), 'em ' + (st.vis === 'dia' ? dataBR(menor.k) : rot(menor).replace(/<[^>]+>/g, '')), sinal(menor.sf)) : ''}
        ${pagarVencQtd ? card('A pagar vencido sem baixa', brl(pagarVencido), `${pagarVencQtd} conta(s) vencidas no período ainda em aberto no Microvix: fora do fluxo`, 'var(--color-warn)') : ''}
        ${vencidoQtd ? card('A receber vencido sem baixa', brl(vencidoAberto), `${vencidoQtd} título(s) vencidos no período ainda em aberto no Microvix: fora do fluxo`, 'var(--color-warn)') : ''}
      </div>
      <div class="ec-card">
        <h3 class="ec-h2">Saldo ${st.vis === 'dia' ? 'dia a dia' : st.vis === 'semana' ? 'por semana' : 'por mês'}</h3>
        <p class="ec-sub">Linha cheia: realizado; tracejada: projetado (de hoje em diante). ${ancora ? `Ancorado no saldo bancário informado de ${dataBR(ancora)} (${brl(somaSaldo(ancora))}).` : '<b style="color:var(--color-warn)">Sem saldo bancário informado: o saldo começa em zero.</b>'}</p>
        ${grafico}
      </div>
      <div class="ec-card">
        <div class="ec-tablehead"><div><h3 class="ec-h2">Fluxo de caixa ${st.vis === 'dia' ? 'dia a dia' : st.vis === 'semana' ? 'por semana' : 'por mês'}</h3>
          <p class="ec-sub">Clique numa linha para ver as entradas por financeira/adquirente e as saídas por categoria. Linhas em itálico: projetado.</p></div>
          <div class="ec-tablebtns"><button type="button" class="excel-btn" id="fx-excel">⤓ Excel</button></div></div>
        <div class="ec-tablewrap"><table class="ec-table fx-tab" data-excel="nao">
          <thead><tr><th>${st.vis === 'dia' ? 'Dia' : st.vis === 'semana' ? 'Semana' : 'Mês'}</th><th class="ec-num">Saldo inicial</th><th class="ec-num">Entradas recebidas</th><th class="ec-num">Entradas previstas</th><th class="ec-num">Saídas pagas</th><th class="ec-num">Saídas previstas</th><th class="ec-num">Resultado</th><th class="ec-num">Saldo final</th><th class="ec-num">Saldo bancário informado</th></tr></thead>
          <tbody>${linhas || '<tr><td colspan="9" class="fx-mu">Sem movimento no período.</td></tr>'}</tbody>
          <tfoot><tr><td><b>Total</b></td><td class="ec-num"><b>${brl(grupos.length ? grupos[0].si : 0)}</b></td><td class="ec-num"><b>${brl(tot.entR)}</b></td><td class="ec-num"><b>${brl(tot.entP)}</b></td><td class="ec-num"><b>${brl(tot.sai)}</b></td><td class="ec-num"><b>${brl(tot.saiP)}</b></td><td class="ec-num"><b>${brl(tot.entR + tot.entP - tot.sai - tot.saiP)}</b></td><td class="ec-num"><b>${brl(grupos.length ? grupos[grupos.length - 1].sf : 0)}</b></td><td></td></tr></tfoot>
        </table></div>
      </div>
      <div class="ec-card fx-notas"><p class="ec-sub" style="margin:0">
        <b>Entradas</b>: contas a receber do portal das lojas (cartões, financeiras e colaboradores), pelo vencimento, já sem a taxa do cartão; "recebidas" são as que já têm baixa no Microvix, "previstas" as em aberto de hoje em diante. Títulos vencidos e ainda em aberto ficam fora do saldo e aparecem no cartão de aviso. O histórico de recebíveis começa em ${dataBR(HOJE.slice(0, 8) + '01')} (o coletor guarda a partir do mês atual).<br>
        <b>Saídas</b>: contas pagas dos dois portais, pela data da baixa no Microvix (histórico desde 01/07/2026). <b>Saídas previstas</b>: contas a pagar em aberto, pelo vencimento (de hoje em diante); as vencidas e ainda em aberto ficam fora do saldo e aparecem no cartão de aviso. ${temAp ? '' : '<b style="color:var(--color-warn)">Ainda sem contas a pagar em aberto na base: o coletor passa a gravá-las a partir de agora e a carga das antigas ainda não rodou; até lá o saldo projetado não desconta o que vai vencer.</b>'}<br>
        <b>Saldo</b>: parte do último saldo bancário informado (aba Saldos) e soma o resultado de cada dia; para trás, desconta. A coluna "Saldo bancário informado" mostra o saldo real dos dias em que foi informado e a diferença para o calculado. Dinheiro das lojas (aba Caixa) ainda não entra. Lojas Quero Celular: entradas e saídas vêm da Conta Azul; o saldo bancário delas ainda não entra.</p></div>`;
    root.innerHTML = `
      <div class="ec-card"><div class="db-filtros fx-filtros">
        <div class="fx-seg" role="tablist" aria-label="Visão">${[['dia', 'Dia a dia'], ['semana', 'Por semana'], ['mes', 'Por mês']].map(([k, n]) => `<button type="button" data-vis="${k}" aria-pressed="${st.vis === k}">${n}</button>`).join('')}</div>
        <label class="db-f">Período<select class="dash-select" id="fx-per">${[['mes2', 'Este mês e o próximo'], ['mes', 'Mês atual'], ['prox30', 'Próximos 30 dias'], ['ult30', 'Últimos 30 dias'], ['mesant', 'Mês anterior'], ['datas', 'Escolher datas…']].map(([k, n]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <span id="fx-datas" ${st.per === 'datas' ? '' : 'hidden'}><label class="db-f">De<input type="date" id="fx-ini" value="${ini}"></label> <label class="db-f">Até<input type="date" id="fx-fim" value="${fim}"></label></span>
        <label class="db-f">Empresa<select class="dash-select" id="fx-emp"><option value="">Todas as empresas</option>${empresas.map((e) => `<option ${st.emp === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <span class="fx-mu" style="align-self:center">${dataBR(ini)} a ${dataBR(fim)}</span>
      </div></div>
      <div id="fx-corpo">${corpo}</div>`;
    root.querySelectorAll('[data-vis]').forEach((b) => { b.onclick = () => { st.vis = b.dataset.vis; st.abertos = {}; render(); }; });
    root.querySelector('#fx-per').onchange = (e) => { st.per = e.target.value; render(); };
    root.querySelector('#fx-emp').onchange = (e) => { st.emp = e.target.value; render(); };
    const di = root.querySelector('#fx-ini'), df = root.querySelector('#fx-fim');
    if (di) { const f = () => { st.ini = di.value; st.fim = df.value; render(); }; di.onchange = f; df.onchange = f; }
    root.querySelectorAll('tr[data-fx]').forEach((tr) => { tr.onclick = () => { const k = tr.dataset.fx; st.abertos[k] = !st.abertos[k]; const w = root.querySelector('.ec-tablewrap'), t = w ? w.scrollTop : 0; render().then(() => { const n = root.querySelector('.ec-tablewrap'); if (n) n.scrollTop = t; }); }; });
    root.querySelector('#fx-excel').onclick = async () => {
      if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
      const nomeG = (g) => st.vis === 'mes' ? nomeMes(g.k) : st.vis === 'semana' ? `${dm(g.d0)} a ${dm(g.d1)}` : g.k;
      const fluxo = { nome: 'Fluxo de caixa', colunas: [{ t: st.vis === 'dia' ? 'Dia' : st.vis === 'semana' ? 'Semana' : 'Mês', f: st.vis === 'dia' ? 'data' : 'txt' }, { t: 'Situação' }, { t: 'Saldo inicial', f: 'brl' }, { t: 'Entradas recebidas', f: 'brl' }, { t: 'Entradas previstas', f: 'brl' }, { t: 'Saídas pagas', f: 'brl' }, { t: 'Saídas previstas', f: 'brl' }, { t: 'Resultado', f: 'brl' }, { t: 'Saldo final', f: 'brl' }, { t: 'Saldo bancário informado', f: 'brl' }],
        linhas: grupos.map((g) => [nomeG(g), g.proj ? 'Projetado' : 'Realizado', g.si, g.entR, g.entP, g.sai, g.saiP, g.entR + g.entP - g.sai - g.saiP, g.sf, g.inf ? g.inf.v : null]) };
      const det = { nome: 'Detalhe', colunas: [{ t: 'Período' }, { t: 'Tipo' }, { t: 'Financeira / categoria' }, { t: 'Valor', f: 'brl' }], linhas: [] };
      grupos.forEach((g) => { Object.entries(g.pag).forEach(([k, v]) => det.linhas.push([nomeG(g), 'Entrada', k, v])); Object.entries(g.cat).forEach(([k, v]) => det.linhas.push([nomeG(g), /\(previsto\)$/.test(k) ? 'Saída prevista' : 'Saída paga', k, v])); });
      await window.excel.baixar('fluxo-de-caixa-' + ini + '-a-' + fim, [fluxo, det]);
    };
  }

  // Gráfico de linha do saldo final (SVG simples): realizado cheio, projetado tracejado.
  function desenharGrafico(grupos, rot) {
    if (grupos.length < 2) return '<p class="ec-sub">Poucos pontos para o gráfico.</p>';
    const W = 1000, H = 220, pl = 64, pr = 10, pt = 10, pb = 26;
    const vs = grupos.map((g) => g.sf), mn = Math.min(0, ...vs), mx = Math.max(0, ...vs), rg = mx - mn || 1;
    const x = (i) => pl + i * (W - pl - pr) / (grupos.length - 1), y = (v) => pt + (mx - v) / rg * (H - pt - pb);
    const iH = grupos.findIndex((g) => g.d1 >= HOJE);
    const pts = (a, b) => grupos.slice(a, b).map((g, i) => `${x(a + i).toFixed(1)},${y(g.sf).toFixed(1)}`).join(' ');
    const real = iH < 0 ? pts(0, grupos.length) : iH > 0 ? pts(0, iH + 1) : '';
    const proj = iH < 0 ? '' : pts(Math.max(iH - (iH > 0 ? 1 : 0), 0), grupos.length);
    const ticks = 4, linhasY = Array.from({ length: ticks + 1 }, (_, i) => mn + rg * i / ticks);
    const passo = Math.max(1, Math.ceil(grupos.length / 12));
    return `<svg class="fx-graf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Saldo final por período">
      ${linhasY.map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="fx-gl${Math.abs(v) < 0.5 ? ' fx-zero' : ''}"/><text x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${BRL.format(Math.round(v / 1000)).replace(/\s/g, ' ')} mil</text>`).join('')}
      ${mn < 0 ? `<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" class="fx-zero"/>` : ''}
      ${real ? `<polyline points="${real}" class="fx-real"/>` : ''}${proj ? `<polyline points="${proj}" class="fx-projl"/>` : ''}
      ${grupos.map((g, i) => i % passo === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${rot(g).replace(/<[^>]+>/g, '').replace(/\s\S+$/, '')}</text>` : '').join('')}
      ${grupos.map((g, i) => `<circle cx="${x(i)}" cy="${y(g.sf)}" r="${grupos.length > 40 ? 2 : 3}" class="${g.d1 >= HOJE ? 'fx-pp' : 'fx-pr'}"><title>${rot(g).replace(/<[^>]+>/g, '')}: ${brl(g.sf)}</title></circle>`).join('')}
    </svg>`;
  }

  await render();
}
