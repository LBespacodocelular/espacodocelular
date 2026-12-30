// Aba Caixa do Financeiro: CAIXA LOJA (por loja) -> em trânsito (malote) -> CAIXA ADM (central).
// Dados: relatorio/microvix/dias/caixa_resumo, montado pelo coletor (caixaColetar) a partir de
//   - LinxFechamentoCaixa: dinheiro contado em cada fechamento e se a conferência foi feita;
//   - LinxSangriaSuprimentos: retiradas da gaveta com o motivo ("Transferência EDC" = dinheiro que segue para o ADM);
//   - faturas pagas com a conta 199 (CAIXA ADM).
// Saldo inicial e saldo informado no Microvix ficam em relatorio/caixa_config (editável por quem edita o Financeiro).
import { db, auth } from "./sessao.js?v=33";
import { doc, getDoc, setDoc, updateDoc, deleteField, FieldPath } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(Math.round((v || 0) * 100) / 100);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const NOME_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const nomeMes = (m) => NOME_MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(0, 4);
const AVISO = 'Saldos reconstruídos pelos lançamentos do Microvix. Podem estar divergentes devido a erros de usuário que estamos validando.';

const lerJson = async (ref) => {
  const s = await getDoc(ref); if (!s.exists()) return null;
  const j = s.data().json; return j ? (typeof j === 'string' ? JSON.parse(j) : j) : null;
};

export async function iniciarCaixa(ses) {
  const root = document.getElementById('cx-root'); if (!root) return;
  const edita = (ses && ses.edita || []).includes('financeiro');
  let R = null, C = null;
  try {
    [R, C] = await Promise.all([
      lerJson(doc(db, 'relatorio', 'microvix', 'dias', 'caixa_resumo')),
      lerJson(doc(db, 'relatorio', 'caixa_config')).catch(() => null)
    ]);
  } catch (e) { console.error(e); }
  if (!R) { root.innerHTML = '<div class="ec-card"><p class="ec-sub">O resumo do caixa ainda não foi gerado pelo coletor. Ele roda de madrugada e nos horários do Financeiro.</p></div>'; return; }
  C = C || {};
  // Alerta da conta corrente: marcação compartilhada por quem vê o Financeiro (vale para todos):
  // relatorio/caixa_auditoria/meses/{AAAA-MM} = { v: { "dia|portal|empresa": { s: 'aud' | 'vale', q: e-mail, em: data } } }
  const MARC = {}, mesesLidos = new Set();
  async function lerMarcas(meses) {
    await Promise.all(meses.filter((m) => !mesesLidos.has(m)).map(async (m) => { mesesLidos.add(m);
      try { const s = await getDoc(doc(db, 'relatorio', 'caixa_auditoria', 'meses', m)); if (s.exists()) Object.assign(MARC, s.data().v || {}); } catch (e) { /* sem marcações */ } }));
  }
  async function marcar(chave, tipo) {
    const ref = doc(db, 'relatorio', 'caixa_auditoria', 'meses', chave.slice(0, 7));
    const quem = (auth.currentUser && auth.currentUser.email) || '', em = new Date().toISOString();
    try {
      if (tipo) { await setDoc(ref, { v: { [chave]: { s: tipo, q: quem, em } } }, { merge: true }); MARC[chave] = { s: tipo, q: quem, em }; }
      else { await updateDoc(ref, new FieldPath('v', chave), deleteField()); delete MARC[chave]; }
    } catch (e) { console.error(e); alert('Não foi possível gravar. Confira as regras do Firestore (relatorio/caixa_auditoria/meses).'); }
    dispatchEvent(new Event('caixa-auditoria')); render();
  }
  if (!C.microvix) C.microvix = { loja: 187071.42, adm: 723229.99, data: '2026-12-17' }; // informados pelo financeiro em 17/12
  const st = { loja: 'todas', ord: 'saldo' };
  const RESTR = !!(window.lojasDoUsuario && window.lojasDoUsuario.restrito);   // lojas restritas: sem o CAIXA ADM (conta central)

  // ---------- cálculo ----------
  // Período do Financeiro (mesmo seletor das outras abas): movimento dentro de [ini, fim]; saldos na posição do fim do período.
  const periodo = () => { const h = window.dash && window.dash.hoje ? window.dash.hoje() : new Date().toISOString().slice(0, 10);
    let [ini, fim] = window.dash && window.dash.intervalo ? window.dash.intervalo() : [h.slice(0, 8) + '01', h]; if (fim > h) fim = h; return [ini, fim]; };
  function calcular(ini, fim) {
    const lojas = [], meses = new Set(); let ultimoDia = '';
    Object.keys(R.lojas || {}).forEach((k) => {
      // lojas liberadas para o usuário: chave "portal|empresa"; com lojas restritas, só o portal principal (25227)
      if (window.lojasDoUsuario && window.lojasDoUsuario.restrito && (k.split('|')[0] !== '25227' || !window.lojasDoUsuario.ok(k.split('|')[1]))) return;
      const L = R.lojas[k]; const ds = Object.keys(L.d).sort(); if (!ds.length) return;     // empresa sem caixa (ex.: franqueadora)
      const t = { k, nome: L.nome, din: 0, sup: 0, desp: 0, edc: 0, saldo: 0, transito: 0, fech: 0, conf: 0, pend: [], mes: {} };
      // a sangria nem sempre cai no mesmo dia do fechamento: o que saiu até o último caixa conferido (até o fim do período) já chegou no ADM
      t.ultConf = ds.filter((d) => d <= fim && L.d[d][5] > 0).pop() || '';
      ds.forEach((d) => {
        if (d > fim) return; if (d > ultimoDia) ultimoDia = d;
        const [din, sup, desp, edc, nf, nc] = L.d[d]; meses.add(d.slice(0, 7));
        t.saldo += din - desp - edc;                                    // saldo acumulado até o fim do período
        const m = (t.mes[d.slice(0, 7)] = t.mes[d.slice(0, 7)] || { edcConf: 0 });
        if (d <= t.ultConf) m.edcConf += edc; else if (edc) { t.transito += edc; t.pend.push([d, edc]); }
        if (d >= ini) { t.din += din; t.sup += sup; t.desp += desp; t.edc += edc; t.fech += nf; t.conf += nc; }
      });
      lojas.push(t);
    });
    // CAIXA ADM por mês: entradas = EDC já conferidas de todas as lojas; saídas = faturas pagas com a conta 199
    const adm = {}; const sd = R.adm || {};
    [...meses].sort().forEach((m) => { adm[m] = { ent: 0, sai: 0, nSai: 0, semConta: sd['_meses_' + m] === 0 }; });
    lojas.forEach((t) => Object.keys(t.mes).forEach((m) => { adm[m].ent += t.mes[m].edcConf; }));
    let saiPer = 0, saiAte = 0;
    Object.keys(sd).forEach((d) => { if (d[0] === '_' || d > fim) return; const m = d.slice(0, 7); if (!adm[m]) adm[m] = { ent: 0, sai: 0, nSai: 0 };
      adm[m].sai += sd[d][0]; adm[m].nSai += sd[d][1]; saiAte += sd[d][0]; if (d >= ini) saiPer += sd[d][0]; });
    return { lojas, adm, ultimoDia, saiPer, saiAte };
  }

  // ---------- tela ----------
  function render() {
    const [ini, fim] = periodo();
    { const ms = []; for (let m = ini.slice(0, 7); m <= fim.slice(0, 7); m = m.slice(5) === '12' ? (Number(m.slice(0, 4)) + 1) + '-01' : m.slice(0, 5) + String(Number(m.slice(5)) + 1).padStart(2, '0')) ms.push(m);
      if (ms.some((m) => !mesesLidos.has(m))) lerMarcas(ms).then(render); }
    const D = calcular(ini, fim);
    const si = C.si || {}, mv = C.microvix || {};
    // filtro: todas, uma loja ("portal|empresa") ou regional ("reg:<id>", lojas do portal principal 25227)
    const noFiltroCx = (k) => st.loja === 'todas' || k === st.loja || (String(st.loja).startsWith('reg:') && k.split('|')[0] === '25227' && window.regionais && window.regionais.noFiltro(k.split('|')[1], st.loja));
    const visiveis = D.lojas.filter((t) => noFiltroCx(t.k));
    const somaLoja = visiveis.reduce((a, t) => a + t.saldo, 0);
    const transito = visiveis.reduce((a, t) => a + t.transito, 0);
    const mesesAdm = Object.keys(D.adm).sort();
    const admAcum = mesesAdm.reduce((a, m) => a + D.adm[m].ent - D.adm[m].sai, 0);
    const temSI = si.loja != null || si.adm != null;
    const saldoLoja = (st.loja === 'todas' && !RESTR ? Number(si.loja || 0) : 0) + somaLoja;
    const saldoAdm = Number(si.adm || 0) + admAcum;
    const txtPer = ini === fim ? dataBR(ini) : dataBR(ini) + ' a ' + dataBR(fim);
    const card = (rot, val, nota, cor) => `<div class="ec-card db-kpi"${cor ? ` style="--db-bg:${cor}"` : ''}><p class="ec-kpi-label">${rot}</p><p class="ec-kpi-value">${val}</p><p class="ec-kpi-note">${nota}</p></div>`;
    const dif = (rec, inf) => inf == null || inf === '' ? '' : ` · Microvix: ${brl(Number(inf))} (diferença ${brl(rec - Number(inf))})`;

    const regOps = window.regionais ? window.regionais.opcoes(D.lojas.filter((t) => t.k.split('|')[0] === '25227').map((t) => t.k.split('|')[1])).replace(`value="${esc(st.loja)}"`, `value="${esc(st.loja)}" selected`) : '';
    const opLoja = '<option value="todas">Todas as lojas</option>' + regOps + D.lojas.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((t) => `<option value="${esc(t.k)}"${st.loja === t.k ? ' selected' : ''}>${esc(t.nome)}</option>`).join('');

    const ordem = { saldo: (a, b) => b.saldo - a.saldo, transito: (a, b) => b.transito - a.transito, nome: (a, b) => a.nome.localeCompare(b.nome), desp: (a, b) => b.desp - a.desp };
    const linhas = visiveis.slice().sort(ordem[st.ord] || ordem.saldo);
    const th = (k, t) => `<th class="ec-num" style="cursor:pointer" data-ord="${k}">${t}${st.ord === k ? ' ▾' : ''}</th>`;

    // despesas pagas pela loja (sangrias da gaveta que não são transferência EDC), por motivo, no período
    const cat = {};
    Object.keys(R.lojas).forEach((k) => { if (!noFiltroCx(k)) return; const c = R.lojas[k].cat || {};
      Object.keys(c).forEach((dk) => { const i = dk.indexOf('|'), d = dk.slice(0, i), desc = dk.slice(i + 1);
        if (d.length === 7 ? (d < ini.slice(0, 7) || d > fim.slice(0, 7)) : (d < ini || d > fim)) return; cat[desc] = (cat[desc] || 0) + c[dk]; }); });
    const cats = Object.keys(cat).sort((a, b) => cat[b] - cat[a]);
    const totCat = cats.reduce((a, k) => a + cat[k], 0);

    // Alerta conta corrente CAIXA LOJA (22/12): no dia, entradas (dinheiro dos fechamentos + suprimento) − saídas
    // (despesas + transferência EDC + suprimento que sai) acima de R$ 1,00. Confere com Tesouraria > Relatórios > Conta corrente,
    // conta 25 – CAIXA LOJA, agrupado por data de lançamento (Itajaí 19/12: 2.130,50 − 2.129,45 = 1,05). Hoje fica de fora (caixa aberto).
    const tratar = (ch) => { const m = MARC[ch];
      if (m) return `${m.s === 'vale' ? '🧾 Vale gerado' : '✓ Auditado'} <span style="color:var(--color-fg-muted);font-size:12px">${esc(String(m.q || '').split('@')[0])} · ${new Date(m.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span> <button type="button" class="btn" data-cxdes="${esc(ch)}" style="padding:2px 8px;font-size:12px">desfazer</button>`;
      return `<button type="button" class="btn" data-cxm="aud" data-ch="${esc(ch)}" style="padding:3px 10px;font-size:13px">Auditado</button> <button type="button" class="btn" data-cxm="vale" data-ch="${esc(ch)}" style="padding:3px 10px;font-size:13px">Vale gerado</button>`; };
    const hojeCx = window.dash && window.dash.hoje ? window.dash.hoje() : new Date().toISOString().slice(0, 10);
    const difs = [];
    Object.keys(R.lojas || {}).forEach((k) => {
      if (!noFiltroCx(k) || (RESTR && (k.split('|')[0] !== '25227' || !window.lojasDoUsuario.ok(k.split('|')[1])))) return;
      const L = R.lojas[k];
      Object.keys(L.d).forEach((d) => { if (d < ini || d > fim || d >= hojeCx) return; const [din, sup, desp, edc, nf, nc] = L.d[d];
        const dif = Math.round((din - desp - edc) * 100) / 100; if (Math.abs(dif) > 1) difs.push({ chave: d + '|' + k, nome: L.nome, d, ent: din + sup, sai: desp + edc + sup, dif, nf, nc }); });
    });
    const pend = difs.filter((x) => !MARC[x.chave]);
    difs.sort((a, b) => (b.d > a.d ? 1 : b.d < a.d ? -1 : Math.abs(b.dif) - Math.abs(a.dif)));
    root.innerHTML = `
    <div class="ec-card" style="border-color:#e0b100;background:color-mix(in srgb,#f5c518 10%,var(--color-panel))">
      <p class="ec-sub" style="margin:0"><b>Atenção:</b> ${AVISO} ${RESTR ? 'Saldos das suas lojas reconstruídos a partir de 01/07/2026 (fechamentos no Microvix).' : temSI ? `Saldo inicial em 30/06/2026 aplicado: loja ${brl(si.loja)}, ADM ${brl(si.adm)}.` : '<b>Saldo inicial em 30/06/2026 ainda não informado</b>: os fechamentos de caixa só existem no Microvix desde 01/07/2026 (antes era usado o uCase). Até ele ser preenchido, os saldos abaixo mostram só a movimentação desde 01/07.'}</p>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:var(--cds-gap-md)">
      ${card('CAIXA LOJA' + (st.loja === 'todas' ? ' (todas as lojas)' : String(st.loja).startsWith('reg:') && window.regionais ? ' (' + esc(window.regionais.nome(st.loja)) + ')' : ''), brl(saldoLoja), 'Saldo em ' + dataBR(fim) + ': dinheiro dos fechamentos − despesas pagas pela loja − transferências EDC' + (st.loja === 'todas' && !RESTR ? dif(saldoLoja, mv.loja) : ''))}
      ${card('Em trânsito (malote)', brl(transito), 'Em ' + dataBR(fim) + ': transferências EDC feitas depois do último caixa conferido de cada loja')}
      ${st.loja === 'todas' && !RESTR ? card('CAIXA ADM (central)', brl(saldoAdm), 'Saldo em ' + dataBR(fim) + ': transferências conferidas − faturas pagas pela conta 199' + dif(saldoAdm, mv.adm)) : ''}
      ${st.loja === 'todas' && !RESTR ? card('Total em dinheiro', brl(saldoLoja + transito + saldoAdm), 'Caixa loja + trânsito + caixa ADM') : ''}
    </div>
    ${mv.data ? `<p class="ec-kpi-note">Saldos informados do Microvix em ${dataBR(mv.data)}. Dados do coletor até ${dataBR(D.ultimoDia)}, gerados em ${new Date(R.gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p>` : `<p class="ec-kpi-note">Dados do coletor até ${dataBR(D.ultimoDia)}.</p>`}

    <div class="ec-card"${pend.length ? ' style="border-color:#c0392b"' : ''}>
      <h3 class="ec-h2">${pend.length ? '⚠ ' : ''}Conta corrente CAIXA LOJA: diferença entre entradas e saídas do dia${difs.length ? ` <span style="font-weight:400;font-size:14px;color:var(--color-fg-muted)">(${pend.length} a tratar de ${difs.length})</span>` : ''}</h3>
      <p class="ec-sub">Por loja e por dia (${txtPer}, sem o dia de hoje): entradas = dinheiro dos fechamentos + suprimento; saídas = despesas pagas na gaveta + transferência EDC + suprimento. Alerta quando a diferença passa de <b>R$ 1,00</b>. Cada alerta é tratado com <b>Auditado</b> ou <b>Vale gerado</b> (um ou outro; vale para todos os usuários e tira o alerta do aviso do topo). É o mesmo saldo do dia em Tesouraria › Relatórios › Conta corrente, conta 25 – CAIXA LOJA, agrupado por data de lançamento.</p>
      ${difs.length ? `<div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Conta corrente caixa loja ${ini} a ${fim}">
        <thead><tr><th>Dia</th><th>Loja</th><th class="ec-num">Entradas</th><th class="ec-num">Saídas</th><th class="ec-num">Diferença</th><th class="ec-num">Fechamentos (conferidos)</th><th>Tratamento</th></tr></thead>
        <tbody>${difs.map((x) => `<tr${MARC[x.chave] ? ' style="opacity:.6"' : ''}><td>${dataBR(x.d)}</td><td>${esc(x.nome)}</td><td class="ec-num">${brl(x.ent)}</td><td class="ec-num">${brl(x.sai)}</td><td class="ec-num" style="color:#c0392b"><b>${brl(x.dif)}</b></td><td class="ec-num">${x.nf ? x.nc + '/' + x.nf : 'nenhum fechamento'}</td><td>${tratar(x.chave)}</td></tr>`).join('')}</tbody>
      </table></div><p class="ec-kpi-note">Diferença positiva: entrou mais do que saiu (dinheiro ficou na gaveta). Negativa: saiu mais do que entrou (despesa ou malote sem o fechamento correspondente no dia).</p>` : '<p class="ec-sub" style="margin:0">✓ Nenhuma loja com diferença acima de R$ 1,00 no período.</p>'}
    </div>

    <div class="ec-card">
      <h3 class="ec-h2">CAIXA LOJA por loja</h3>
      <p class="ec-sub">Movimento de ${txtPer}. Saldo e trânsito na posição de ${dataBR(fim)} (acumulados desde 01/07/2026). Clique no cabeçalho para ordenar.</p>
      <div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Caixa loja por loja ${ini} a ${fim}">
        <thead><tr><th style="cursor:pointer" data-ord="nome">Loja${st.ord === 'nome' ? ' ▾' : ''}</th><th class="ec-num">Dinheiro (fechamentos)</th><th class="ec-num">Suprimentos</th>${th('desp', 'Despesas pagas pela loja')}<th class="ec-num">Transferência EDC</th>${th('saldo', 'Saldo CAIXA LOJA')}${th('transito', 'Em trânsito')}<th class="ec-num">Fechamentos conferidos</th></tr></thead>
        <tbody>${linhas.map((t) => `<tr><td>${esc(t.nome)}</td><td class="ec-num">${brl(t.din)}</td><td class="ec-num">${brl(t.sup)}</td><td class="ec-num">${brl(t.desp)}</td><td class="ec-num">${brl(t.edc)}</td><td class="ec-num"${t.saldo < 0 ? ' style="color:#c0392b"' : ''}><b>${brl(t.saldo)}</b></td><td class="ec-num"${t.transito ? ` title="${esc(t.pend.slice(-12).map((p) => dataBR(p[0]) + ': ' + brl(p[1])).join('\n'))}"` : ''}>${brl(t.transito)}</td><td class="ec-num">${t.conf}/${t.fech}${t.ultConf ? ' · último ' + dataBR(t.ultConf).slice(0, 5) : ''}</td></tr>`).join('')}
        <tr><td><b>Total</b></td>${['din', 'sup', 'desp', 'edc', 'saldo', 'transito'].map((k) => `<td class="ec-num"><b>${brl(linhas.reduce((a, t) => a + t[k], 0))}</b></td>`).join('')}<td class="ec-num">${linhas.reduce((a, t) => a + t.conf, 0)}/${linhas.reduce((a, t) => a + t.fech, 0)}</td></tr></tbody>
      </table></div>
    </div>

    ${st.loja === 'todas' && !RESTR ? `<div class="ec-card">
      <h3 class="ec-h2">CAIXA ADM por mês</h3>
      <p class="ec-sub">Conta central: entra o dinheiro das lojas quando o caixa é conferido e saem as faturas pagas pela conta 199. Saque de conta bancária, se houver, aparece nos extratos dos bancos. Meses até ${dataBR(fim)}.</p>
      <div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Caixa ADM por mes">
        <thead><tr><th>Mês</th><th class="ec-num">Entradas (lojas)</th><th class="ec-num">Saídas (faturas)</th><th class="ec-num">Resultado</th><th class="ec-num">Saldo acumulado</th><th>Observação</th></tr></thead>
        <tbody>${(() => { let ac = Number(si.adm || 0); return mesesAdm.map((m) => { const a = D.adm[m]; ac += a.ent - a.sai; return `<tr><td>${nomeMes(m)}</td><td class="ec-num">${brl(a.ent)}</td><td class="ec-num">${brl(a.sai)} <span style="color:var(--color-fg-muted)">(${a.nSai})</span></td><td class="ec-num">${brl(a.ent - a.sai)}</td><td class="ec-num"><b>${brl(ac)}</b></td><td>${a.semConta ? 'Faturas deste mês ainda sem a conta gravada: saídas incompletas' : ''}</td></tr>`; }).join(''); })()}</tbody>
      </table></div>
    </div>` : ''}

    <div class="ec-card">
      <h3 class="ec-h2">Despesas pagas pela loja, por motivo</h3>
      <p class="ec-sub">Dinheiro do caixa da loja usado para pagar despesas (alimentação, insumos, diárias…), de ${txtPer}${st.loja === 'todas' ? ', todas as lojas' : ''}.</p>
      <div class="ec-tablewrap" style="max-height:420px"><table class="ec-table" data-excel-nome="Despesas pagas pela loja">
        <thead><tr><th>Motivo</th><th class="ec-num">Valor</th><th class="ec-num">%</th></tr></thead>
        <tbody>${cats.map((k) => `<tr><td>${esc(k)}</td><td class="ec-num">${brl(cat[k])}</td><td class="ec-num">${totCat ? (cat[k] / totCat * 100).toFixed(1).replace('.', ',') : '0'}%</td></tr>`).join('')}<tr><td><b>Total</b></td><td class="ec-num"><b>${brl(totCat)}</b></td><td></td></tr></tbody>
      </table></div>
    </div>

    ${RESTR ? '' : `<div class="ec-card">
      <h3 class="ec-h2">Saldo inicial e saldo no Microvix</h3>
      <p class="ec-sub">O saldo inicial em 30/06/2026 completa a reconstrução. O saldo informado do Microvix serve para comparar e achar a diferença.${edita ? '' : ' Só quem edita o Financeiro pode alterar.'}</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:end">
        <label class="db-f">Saldo inicial CAIXA LOJA (todas)<input class="dash-select" id="cx-si-loja" inputmode="decimal" value="${si.loja ?? ''}" placeholder="pendente"${edita ? '' : ' disabled'}></label>
        <label class="db-f">Saldo inicial CAIXA ADM<input class="dash-select" id="cx-si-adm" inputmode="decimal" value="${si.adm ?? ''}" placeholder="pendente"${edita ? '' : ' disabled'}></label>
        <label class="db-f">Microvix: CAIXA LOJA<input class="dash-select" id="cx-mv-loja" inputmode="decimal" value="${mv.loja ?? ''}"${edita ? '' : ' disabled'}></label>
        <label class="db-f">Microvix: CAIXA ADM<input class="dash-select" id="cx-mv-adm" inputmode="decimal" value="${mv.adm ?? ''}"${edita ? '' : ' disabled'}></label>
        <label class="db-f">Data do saldo Microvix<input class="dash-select" type="date" id="cx-mv-data" value="${mv.data || ''}"${edita ? '' : ' disabled'}></label>
        ${edita ? '<button type="button" class="ec-btn" id="cx-salvar">Salvar</button>' : ''}
      </div>
      <p class="ec-kpi-note" id="cx-msg"></p>
    </div>`}`;

    // 30/12: o filtro de loja fica na barra fixa do topo (financeiro.html, #cx-loja), junto do período
    const selLoja = document.getElementById('cx-loja');
    if (selLoja) { selLoja.innerHTML = opLoja; selLoja.value = st.loja; selLoja.onchange = (e) => { st.loja = e.target.value; render(); }; }
    root.querySelectorAll('[data-cxm]').forEach((b) => { b.onclick = () => { b.disabled = true; marcar(b.dataset.ch, b.dataset.cxm); }; });
    root.querySelectorAll('[data-cxdes]').forEach((b) => { b.onclick = () => { if (confirm('Desfazer o tratamento deste alerta?')) { b.disabled = true; marcar(b.dataset.cxdes, null); } }; });
    root.querySelectorAll('[data-ord]').forEach((h) => { h.onclick = () => { st.ord = h.dataset.ord; render(); }; });
    const bt = root.querySelector('#cx-salvar');
    if (bt) bt.onclick = async () => {
      const num = (id) => { const v = root.querySelector(id).value.trim(); if (!v) return null; const n = Number(v.replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? n : null; };
      const novo = { si: { loja: num('#cx-si-loja'), adm: num('#cx-si-adm') }, microvix: { loja: num('#cx-mv-loja'), adm: num('#cx-mv-adm'), data: root.querySelector('#cx-mv-data').value || null } };
      try {
        await setDoc(doc(db, 'relatorio', 'caixa_config'), { json: JSON.stringify(novo), atualizadoEm: new Date(), atualizadoPor: (ses.user && ses.user.email) || '' });
        C = novo; render(); root.querySelector('#cx-msg').textContent = 'Salvo.';
      } catch (e) { root.querySelector('#cx-msg').textContent = 'Não foi possível salvar: ' + (e.code || e.message || e); }
    };
  }
  render();
  if (window.dash && window.dash.onData) window.dash.onData(() => { if (!document.querySelector('[data-aba="caixa"]')?.hidden) render(); });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[href="#caixa"],[data-aba-btn="caixa"]')) setTimeout(render, 0); });
}
