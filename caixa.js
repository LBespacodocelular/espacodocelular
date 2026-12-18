// Aba Caixa do Financeiro: CAIXA LOJA (por loja) -> em trânsito (malote) -> CAIXA ADM (central).
// Dados: relatorio/microvix/dias/caixa_resumo, montado pelo coletor (caixaColetar) a partir de
//   - LinxFechamentoCaixa: dinheiro contado em cada fechamento e se a conferência foi feita;
//   - LinxSangriaSuprimentos: retiradas da gaveta com o motivo ("Transferência EDC" = dinheiro que segue para o ADM);
//   - faturas pagas com a conta 199 (CAIXA ADM).
// Saldo inicial e saldo informado no Microvix ficam em relatorio/caixa_config (editável por quem edita o Financeiro).
import { db } from "./sessao.js?v=12";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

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
  if (!C.microvix) C.microvix = { loja: 187071.42, adm: 723229.99, data: '2026-12-17' }; // informados pelo financeiro em 17/12
  const st = { mes: 'todos', loja: 'todas', ord: 'saldo' };

  // ---------- cálculo ----------
  function calcular() {
    const lojas = [];
    const dias = new Set(), meses = new Set();
    Object.keys(R.lojas || {}).forEach((k) => {
      const L = R.lojas[k]; const t = { k, nome: L.nome, din: 0, sup: 0, desp: 0, edc: 0, transito: 0, fech: 0, conf: 0, pend: [], mes: {} };
      const ds = Object.keys(L.d).sort(); if (!ds.length) return;           // empresa sem caixa (ex.: franqueadora)
      // a sangria nem sempre cai no mesmo dia do fechamento: o que foi retirado até o último fechamento conferido já chegou no ADM
      t.ultConf = ds.filter((d) => L.d[d][5] > 0).pop() || '';
      ds.forEach((d) => {
        const [din, sup, desp, edc, nf, nc] = L.d[d]; dias.add(d); meses.add(d.slice(0, 7));
        const m = (t.mes[d.slice(0, 7)] = t.mes[d.slice(0, 7)] || { din: 0, sup: 0, desp: 0, edc: 0, edcConf: 0 });
        m.din += din; m.sup += sup; m.desp += desp; m.edc += edc;
        t.fech += nf; t.conf += nc;
        if (d <= t.ultConf) m.edcConf += edc;                         // até o último caixa conferido: chegou na CAIXA ADM
        else if (edc) { t.transito += edc; t.pend.push([d, edc]); }    // depois dele: em trânsito (malote)
        if (st.mes === 'todos' || d.slice(0, 7) <= st.mes) { t.din += din; t.sup += sup; t.desp += desp; t.edc += edc; }
      });
      // saldo da CAIXA LOJA = dinheiro contado nos fechamentos − despesas pagas na gaveta − transferências EDC
      t.saldo = t.din - t.desp - t.edc;
      lojas.push(t);
    });
    // CAIXA ADM por mês: entradas = EDC conferidas de todas as lojas; saídas = faturas pagas com a conta 199
    const adm = {}; const saidasDia = R.adm || {};
    [...meses].sort().forEach((m) => { adm[m] = { ent: 0, sai: 0, nSai: 0, semConta: saidasDia['_meses_' + m] === 0 }; });
    lojas.forEach((t) => Object.keys(t.mes).forEach((m) => { adm[m].ent += t.mes[m].edcConf; }));
    Object.keys(saidasDia).forEach((d) => { if (d[0] === '_') return; const m = d.slice(0, 7); if (!adm[m]) adm[m] = { ent: 0, sai: 0, nSai: 0 }; adm[m].sai += saidasDia[d][0]; adm[m].nSai += saidasDia[d][1]; });
    return { lojas, adm, meses: [...meses].sort(), ultimoDia: [...dias].sort().pop() };
  }

  // ---------- tela ----------
  function render() {
    const D = calcular();
    const si = C.si || {}, mv = C.microvix || {};
    const ate = st.mes === 'todos' ? null : st.mes;
    const visiveis = D.lojas.filter((t) => st.loja === 'todas' || t.k === st.loja);
    const somaLoja = visiveis.reduce((a, t) => a + t.saldo, 0);
    const transito = visiveis.reduce((a, t) => a + t.transito, 0);
    let admAcum = 0; const mesesAdm = Object.keys(D.adm).sort().filter((m) => !ate || m <= ate);
    mesesAdm.forEach((m) => { admAcum += D.adm[m].ent - D.adm[m].sai; });
    const temSI = si.loja != null || si.adm != null;
    const saldoLoja = (st.loja === 'todas' ? Number(si.loja || 0) : 0) + somaLoja;
    const saldoAdm = Number(si.adm || 0) + admAcum;

    const card = (rot, val, nota, cor) => `<div class="ec-card db-kpi"${cor ? ` style="--db-bg:${cor}"` : ''}><p class="ec-kpi-label">${rot}</p><p class="ec-kpi-value">${val}</p><p class="ec-kpi-note">${nota}</p></div>`;
    const dif = (rec, inf) => inf == null || inf === '' ? '' : ` · Microvix: ${brl(Number(inf))} (diferença ${brl(rec - Number(inf))})`;

    const opMes = '<option value="todos">Até hoje</option>' + D.meses.slice().reverse().map((m) => `<option value="${m}"${st.mes === m ? ' selected' : ''}>Até o fim de ${nomeMes(m)}</option>`).join('');
    const opLoja = '<option value="todas">Todas as lojas</option>' + D.lojas.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((t) => `<option value="${esc(t.k)}"${st.loja === t.k ? ' selected' : ''}>${esc(t.nome)}</option>`).join('');

    const ordem = { saldo: (a, b) => b.saldo - a.saldo, transito: (a, b) => b.transito - a.transito, nome: (a, b) => a.nome.localeCompare(b.nome), desp: (a, b) => b.desp - a.desp };
    const linhas = visiveis.slice().sort(ordem[st.ord] || ordem.saldo);
    const th = (k, t) => `<th class="ec-num" style="cursor:pointer" data-ord="${k}">${t}${st.ord === k ? ' ▾' : ''}</th>`;

    // despesas pagas na gaveta por motivo
    const cat = {};
    Object.keys(R.lojas).forEach((k) => { if (st.loja !== 'todas' && k !== st.loja) return; const c = R.lojas[k].cat || {};
      Object.keys(c).forEach((mk) => { const [m, desc] = [mk.slice(0, 7), mk.slice(8)]; if (ate && m > ate) return; cat[desc] = (cat[desc] || 0) + c[mk]; }); });
    const cats = Object.keys(cat).sort((a, b) => cat[b] - cat[a]);
    const totCat = cats.reduce((a, k) => a + cat[k], 0);

    root.innerHTML = `
    <div class="ec-card" style="border-color:#e0b100;background:color-mix(in srgb,#f5c518 10%,var(--color-panel))">
      <p class="ec-sub" style="margin:0"><b>Atenção:</b> ${AVISO} ${temSI ? `Saldo inicial em 30/06/2026 aplicado: loja ${brl(si.loja)}, ADM ${brl(si.adm)}.` : '<b>Saldo inicial em 30/06/2026 ainda não informado</b>: os fechamentos de caixa só existem no Microvix desde 01/07/2026 (antes era usado o uCase). Até ele ser preenchido, os saldos abaixo mostram só a movimentação desde 01/07.'}</p>
    </div>
    <div class="db-filtros" style="display:flex;gap:12px;flex-wrap:wrap">
      <label class="db-f">Posição<select class="dash-select" id="cx-mes">${opMes}</select></label>
      <label class="db-f">Loja<select class="dash-select" id="cx-loja">${opLoja}</select></label>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:var(--cds-gap-md)">
      ${card('CAIXA LOJA' + (st.loja === 'todas' ? ' (todas as lojas)' : ''), brl(saldoLoja), 'Dinheiro dos fechamentos − despesas na gaveta − transferências EDC' + (st.loja === 'todas' ? dif(saldoLoja, mv.loja) : ''))}
      ${card('Em trânsito (malote)', brl(transito), 'Transferências EDC feitas depois do último caixa conferido de cada loja')}
      ${st.loja === 'todas' ? card('CAIXA ADM (central)', brl(saldoAdm), 'Transferências conferidas − faturas pagas pela conta 199' + dif(saldoAdm, mv.adm)) : ''}
      ${st.loja === 'todas' ? card('Total em dinheiro', brl(saldoLoja + transito + saldoAdm), 'Caixa loja + trânsito + caixa ADM') : ''}
    </div>
    ${mv.data ? `<p class="ec-kpi-note">Saldos informados do Microvix em ${dataBR(mv.data)}. Dados do coletor até ${dataBR(D.ultimoDia)}, gerados em ${new Date(R.gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p>` : `<p class="ec-kpi-note">Dados do coletor até ${dataBR(D.ultimoDia)}.</p>`}

    <div class="ec-card">
      <h3 class="ec-h2">CAIXA LOJA por loja</h3>
      <p class="ec-sub">Movimento desde 01/07/2026${ate ? ' até o fim de ' + nomeMes(ate) : ''}. Clique no cabeçalho para ordenar. O trânsito considera todos os dias até hoje.</p>
      <div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Caixa loja por loja">
        <thead><tr><th style="cursor:pointer" data-ord="nome">Loja${st.ord === 'nome' ? ' ▾' : ''}</th><th class="ec-num">Dinheiro (fechamentos)</th><th class="ec-num">Suprimentos</th>${th('desp', 'Despesas na gaveta')}<th class="ec-num">Transferência EDC</th>${th('saldo', 'Saldo CAIXA LOJA')}${th('transito', 'Em trânsito')}<th class="ec-num">Fechamentos conferidos</th></tr></thead>
        <tbody>${linhas.map((t) => `<tr><td>${esc(t.nome)}</td><td class="ec-num">${brl(t.din)}</td><td class="ec-num">${brl(t.sup)}</td><td class="ec-num">${brl(t.desp)}</td><td class="ec-num">${brl(t.edc)}</td><td class="ec-num"${t.saldo < 0 ? ' style="color:#c0392b"' : ''}><b>${brl(t.saldo)}</b></td><td class="ec-num"${t.transito ? ` title="${esc(t.pend.slice(-12).map((p) => dataBR(p[0]) + ': ' + brl(p[1])).join('\n'))}"` : ''}>${brl(t.transito)}</td><td class="ec-num">${t.conf}/${t.fech}${t.ultConf ? ' · último ' + dataBR(t.ultConf).slice(0, 5) : ''}</td></tr>`).join('')}
        <tr><td><b>Total</b></td>${['din', 'sup', 'desp', 'edc', 'saldo', 'transito'].map((k) => `<td class="ec-num"><b>${brl(linhas.reduce((a, t) => a + t[k], 0))}</b></td>`).join('')}<td class="ec-num">${linhas.reduce((a, t) => a + t.conf, 0)}/${linhas.reduce((a, t) => a + t.fech, 0)}</td></tr></tbody>
      </table></div>
    </div>

    ${st.loja === 'todas' ? `<div class="ec-card">
      <h3 class="ec-h2">CAIXA ADM por mês</h3>
      <p class="ec-sub">Conta central: entra o dinheiro das lojas quando o caixa é conferido e saem as faturas pagas pela conta 199. Saque de conta bancária, se houver, aparece nos extratos dos bancos.</p>
      <div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Caixa ADM por mes">
        <thead><tr><th>Mês</th><th class="ec-num">Entradas (lojas)</th><th class="ec-num">Saídas (faturas)</th><th class="ec-num">Resultado</th><th class="ec-num">Saldo acumulado</th><th>Observação</th></tr></thead>
        <tbody>${(() => { let ac = Number(si.adm || 0); return mesesAdm.map((m) => { const a = D.adm[m]; ac += a.ent - a.sai; return `<tr><td>${nomeMes(m)}</td><td class="ec-num">${brl(a.ent)}</td><td class="ec-num">${brl(a.sai)} <span style="color:var(--color-fg-muted)">(${a.nSai})</span></td><td class="ec-num">${brl(a.ent - a.sai)}</td><td class="ec-num"><b>${brl(ac)}</b></td><td>${a.semConta ? 'Faturas deste mês ainda sem a conta gravada: saídas incompletas' : ''}</td></tr>`; }).join(''); })()}</tbody>
      </table></div>
    </div>` : ''}

    <div class="ec-card">
      <h3 class="ec-h2">Despesas pagas na gaveta, por motivo</h3>
      <p class="ec-sub">Sangrias que não são transferência EDC${st.loja === 'todas' ? ', todas as lojas' : ''}${ate ? ', até o fim de ' + nomeMes(ate) : ''}.</p>
      <div class="ec-tablewrap" style="max-height:420px"><table class="ec-table" data-excel-nome="Despesas na gaveta">
        <thead><tr><th>Motivo</th><th class="ec-num">Valor</th><th class="ec-num">%</th></tr></thead>
        <tbody>${cats.map((k) => `<tr><td>${esc(k)}</td><td class="ec-num">${brl(cat[k])}</td><td class="ec-num">${totCat ? (cat[k] / totCat * 100).toFixed(1).replace('.', ',') : '0'}%</td></tr>`).join('')}<tr><td><b>Total</b></td><td class="ec-num"><b>${brl(totCat)}</b></td><td></td></tr></tbody>
      </table></div>
    </div>

    <div class="ec-card">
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
    </div>`;

    root.querySelector('#cx-mes').onchange = (e) => { st.mes = e.target.value; render(); };
    root.querySelector('#cx-loja').onchange = (e) => { st.loja = e.target.value; render(); };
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
}
