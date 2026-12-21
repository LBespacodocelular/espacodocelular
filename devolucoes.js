// Financeiro › Devoluções: faturas a receber que ficaram abertas depois de uma nota de devolução.
// A nota de devolução (operação DS) não cancela as faturas da nota de origem; é preciso cancelar à mão no Microvix.
// Dados: relatorio/devolucoes/meses/{AAAA-MM} (json) = { v: { "dia|loja|ident": rec }, gerado }, gravado pelo coletor
// (devolucoesColetar, de hora em hora). rec = { e, ln, d, id, doc, s, cli, nome (cliente da devolução), v, obs, nat,
//   orig: { doc, s, d, id, como: 'obs'|'chave'|'cliente' } | null, fat: [[codigo, parcela, parcelas, vencimento, valor, baixa, cancelada, plano, pagador]] }
// "Faturas excluídas" é compartilhado por todos: relatorio/devolucoes/baixas/{AAAA-MM} = { v: { chave: { q: e-mail, em: data } } }.
import { db, auth } from "./sessao.js?v=25";
import { doc, getDoc, setDoc, updateDoc, deleteField, FieldPath } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(Math.round((v || 0) * 100) / 100);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const dmy = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '';
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const mais = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const COMO = { obs: 'pela observação da devolução', chave: 'pela chave da nota referenciada', cliente: 'mesmo cliente, produto e valor (provável)' };

// Uma fatura está em aberto se não foi baixada nem cancelada.
export const aberta = (f) => !f[5] && !f[6];
// Precisa de ação: tem fatura em aberto, ou não achamos a nota de origem / as faturas (conferir à mão).
export const pendente = (r) => r.fat.some(aberta) || !r.orig || !r.orig.id;

const st = { per: 'ontem', ini: '', fim: '', filtro: 'pend', C: {}, B: {} };
async function mes(m) {
  if (!(m in st.C)) {
    try { const s = await getDoc(doc(db, 'relatorio', 'devolucoes', 'meses', m)); st.C[m] = s.exists() ? JSON.parse(s.data().json) : null; } catch (e) { st.C[m] = null; }
    try { const b = await getDoc(doc(db, 'relatorio', 'devolucoes', 'baixas', m)); Object.assign(st.B, b.exists() ? (b.data().v || {}) : {}); } catch (e) { /* sem marcações */ }
  }
  return st.C[m];
}
async function marcar(chaves, sim) {
  const quem = (auth.currentUser && auth.currentUser.email) || '', em = new Date().toISOString();
  const por = {}; chaves.forEach((k) => { (por[k.slice(0, 7)] = por[k.slice(0, 7)] || []).push(k); });
  try {
    await Promise.all(Object.entries(por).map(([m, ks]) => {
      const ref = doc(db, 'relatorio', 'devolucoes', 'baixas', m);
      if (sim) { const v = {}; ks.forEach((k) => { v[k] = { q: quem, em }; }); return setDoc(ref, { v }, { merge: true }); }
      const args = []; ks.forEach((k) => args.push(new FieldPath('v', k), deleteField())); return updateDoc(ref, ...args);
    }));
    chaves.forEach((k) => { if (sim) st.B[k] = { q: quem, em }; else delete st.B[k]; });
  } catch (e) { console.error(e); alert('Não foi possível gravar. Confira as regras do Firestore (relatorio/devolucoes/baixas).'); }
  dispatchEvent(new Event('devolucoes-baixas'));
}
function intervalo() {
  const h = hojeSP();
  if (st.per === 'hoje') return [h, h];
  if (st.per === 'ontem') return [mais(h, -1), mais(h, -1)];
  if (st.per === '7') return [mais(h, -7), mais(h, -1)];
  if (st.per === 'mes') return [h.slice(0, 8) + '01', h];
  return [st.ini || mais(h, -1), st.fim || st.ini || mais(h, -1)];
}

export async function iniciarDevolucoes() {
  const root = document.getElementById('dv-root'); if (!root) return;
  const desenhar = async () => {
    const [ini, fim] = intervalo();
    const meses = []; for (let m = ini.slice(0, 7); m <= fim.slice(0, 7); m = mais(m + '-28', 5).slice(0, 7)) meses.push(m);
    const docs = await Promise.all(meses.map(mes));
    const todas = []; docs.forEach((d) => { if (d && d.v) Object.entries(d.v).forEach(([k, r]) => { r.k = k; if (r.d >= ini && r.d <= fim) todas.push(r); }); });
    todas.sort((a, b) => a.d.localeCompare(b.d) || a.e - b.e);
    const exc = (r) => st.B[r.k];
    const pend = todas.filter((r) => pendente(r) && !exc(r));
    const vis = st.filtro === 'pend' ? pend : todas;
    const abertasVis = []; pend.forEach((r) => r.fat.filter(aberta).forEach((f) => abertasVis.push([r, f])));
    const valAb = abertasVis.reduce((a, [, f]) => a + f[4], 0);
    const gerado = docs.filter(Boolean).map((d) => d.gerado).sort().pop();
    const copia = [...new Set(abertasVis.map(([, f]) => f[0]))].join(', ');
    const fatHtml = (r) => !r.fat.length ? `<span class="mu">${r.orig && r.orig.id ? 'nenhuma fatura a receber (venda à vista?)' : '—'}</span>` :
      r.fat.map((f) => `<div style="white-space:nowrap${aberta(f) ? '' : ';opacity:.55'}"><b>${esc(f[0])}</b> · parc. ${f[1]}${f[2] ? '/' + f[2] : ''} · venc. ${dm(f[3])} · ${brl(f[4])} · ${aberta(f) ? '<span style="color:#c62828">em aberto</span>' : f[6] ? 'cancelada' : 'baixada ' + dm(f[5])}${f[7] ? ` <span class="mu">${esc(f[7])}</span>` : ''}${f[8] ? ` <span class="mu">· pagador ${esc(f[8])}</span>` : ''}</div>`).join('');
    const origHtml = (r) => !r.orig ? '<span style="color:#c62828">não informada na devolução — conferir</span>' :
      `${esc(r.orig.doc)}/${esc(r.orig.s)}${r.orig.d ? ' · ' + dm(r.orig.d) : ''}<br><span class="mu">${esc(COMO[r.orig.como] || '')}${r.orig.id ? '' : ' · venda não encontrada'}</span>`;
    root.innerHTML = `
      <style>
        #dv-tab{width:100%;border-collapse:collapse;font-size:13px;min-width:1100px}
        #dv-tab th{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line, #ddd);white-space:nowrap;position:sticky;top:0;background:var(--panel, #fff)}
        #dv-tab td{padding:8px 10px;border-bottom:1px solid var(--line, #eee);vertical-align:top}
        #dv-tab tr.exc td{opacity:.5}
        #dv-root .mu{color:var(--muted, #777);font-size:12px}
        #dv-copia{width:100%;min-height:64px;font:14px/1.4 ui-monospace,Consolas,monospace;padding:10px;border-radius:10px;border:2px solid #c62828;background:var(--panel, #fff);color:inherit}
      </style>
      <div class="ec-card">
        <h2 style="margin:0 0 4px">Devoluções com faturas a cancelar</h2>
        <p class="ec-sub" style="margin:0 0 10px">A nota de devolução não cancela as faturas a receber da nota de origem. Aqui estão as devoluções do período, a nota de origem e as faturas dela; cancele no Microvix e marque <b>Faturas excluídas</b> (vale para todos os usuários).</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">
          <select class="dash-select" id="dv-per" aria-label="Período das devoluções">
            ${[['ontem', 'Ontem'], ['hoje', 'Hoje'], ['7', 'Últimos 7 dias'], ['mes', 'Mês atual'], ['datas', 'Escolher datas…']].map(([k, t]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <span id="dv-datas" ${st.per === 'datas' ? '' : 'hidden'}><input type="date" id="dv-ini" class="dash-select" aria-label="Data inicial" value="${st.ini}"> até <input type="date" id="dv-fim" class="dash-select" aria-label="Data final" value="${st.fim}"></span>
          <button type="button" class="chip" data-f="pend" aria-pressed="${st.filtro === 'pend'}">Pendentes <b>${pend.length}</b></button>
          <button type="button" class="chip" data-f="todas" aria-pressed="${st.filtro === 'todas'}">Todas <b>${todas.length}</b></button>
          <button type="button" class="excel-btn" id="dv-excel" style="margin-left:auto">⤓ Excel</button>
        </div>
        <div class="ec-kpis" style="display:flex;flex-wrap:wrap;gap:18px;margin:4px 0 12px;font-size:14px">
          <span>Período: <b>${dmy(ini)}${ini !== fim ? ' a ' + dmy(fim) : ''}</b></span>
          <span>Devoluções: <b>${todas.length}</b> · ${brl(todas.reduce((a, r) => a + r.v, 0))}</span>
          <span>Pendentes: <b style="color:${pend.length ? '#c62828' : 'inherit'}">${pend.length}</b></span>
          <span>Faturas em aberto a cancelar: <b>${abertasVis.length}</b> · ${brl(valAb)}</span>
        </div>
        <div style="overflow:auto;max-height:65vh"><table id="dv-tab" data-excel="nao">
          <thead><tr><th>Faturas excluídas</th><th>Dia</th><th>Loja</th><th>Nota de devolução</th><th>Cliente</th><th style="text-align:right">Valor devolvido</th><th>Nota de origem</th><th>Faturas da nota de origem</th><th>Observação da devolução</th></tr></thead>
          <tbody>${vis.map((r) => `<tr class="${exc(r) ? 'exc' : ''}">
            <td style="white-space:nowrap"><label style="display:inline-flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" data-k="${esc(r.k)}" ${exc(r) ? 'checked' : ''}> excluídas</label>${exc(r) ? `<br><span class="mu">${esc(exc(r).q)} · ${new Date(exc(r).em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}</td>
            <td style="white-space:nowrap">${dm(r.d)}</td>
            <td>${esc(r.ln || 'Loja ' + r.e)}</td>
            <td style="white-space:nowrap">${esc(r.doc)}/${esc(r.s)}</td>
            <td>${esc(r.nome || '—')}${r.cli ? `<br><span class="mu">cód. ${esc(r.cli)}</span>` : ''}</td>
            <td style="text-align:right;white-space:nowrap">${brl(r.v)}</td>
            <td>${origHtml(r)}</td>
            <td>${fatHtml(r)}</td>
            <td class="mu" style="max-width:260px">${esc(r.obs)}</td></tr>`).join('') || `<tr><td colspan="9" class="mu">${st.filtro === 'pend' ? 'Nenhuma devolução pendente neste período.' : 'Nenhuma devolução neste período.'}</td></tr>`}</tbody>
        </table></div>
        <div style="margin-top:16px">
          <label for="dv-copia" style="font-weight:700;display:block;margin-bottom:6px">Faturas em aberto para cancelar no Microvix (${abertasVis.length}) — copie e cole:</label>
          <textarea id="dv-copia" readonly>${esc(copia)}</textarea>
          <div style="display:flex;gap:8px;margin-top:6px;align-items:center"><button type="button" class="btn" id="dv-copiar" ${copia ? '' : 'disabled'}>Copiar faturas</button><span class="mu" id="dv-ok"></span></div>
        </div>
        <p class="mu" style="margin-top:10px">Atualizado de hora em hora (8h às 22h). Última leitura: ${gerado ? new Date(gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}. Origem achada pela observação da devolução, pela chave da nota referenciada no XML ou, sem referência, pela venda anterior do mesmo cliente com o mesmo produto e valor (provável: conferir). Pendente = tem fatura em aberto ou a origem não foi encontrada.</p>
      </div>`;
    const per = document.getElementById('dv-per'); per.onchange = () => { st.per = per.value; desenhar(); };
    const di = document.getElementById('dv-ini'), df = document.getElementById('dv-fim');
    if (di) di.onchange = () => { st.ini = di.value; if (!st.fim || st.fim < st.ini) st.fim = st.ini; desenhar(); };
    if (df) df.onchange = () => { st.fim = df.value; desenhar(); };
    root.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { st.filtro = b.dataset.f; desenhar(); }; });
    root.querySelectorAll('input[data-k]').forEach((i) => { i.onchange = async () => {
      if (!i.checked && !confirm('Desmarcar volta esta devolução para pendente para todos os usuários. Continuar?')) { i.checked = true; return; }
      await marcar([i.dataset.k], i.checked); desenhar(); }; });
    document.getElementById('dv-copiar').onclick = async () => {
      const t = document.getElementById('dv-copia'); t.select();
      try { await navigator.clipboard.writeText(t.value); } catch (e) { document.execCommand('copy'); }
      document.getElementById('dv-ok').textContent = 'Copiado.';
    };
    document.getElementById('dv-excel').onclick = async () => {
      if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
      const colunas = [{ t: 'Dia', f: 'data' }, { t: 'Loja' }, { t: 'Nota de devolução' }, { t: 'Cliente' }, { t: 'Código do cliente' }, { t: 'Valor devolvido', f: 'brl' },
        { t: 'Nota de origem' }, { t: 'Dia da origem', f: 'data' }, { t: 'Como a origem foi achada' }, { t: 'Fatura' }, { t: 'Parcela' }, { t: 'Vencimento', f: 'data' }, { t: 'Valor da fatura', f: 'brl' },
        { t: 'Situação da fatura' }, { t: 'Plano' }, { t: 'Pagador da fatura' }, { t: 'Faturas excluídas' }, { t: 'Observação da devolução' }];
      const lin = [];
      vis.forEach((r) => { const base = [r.d, r.ln || 'Loja ' + r.e, r.doc + '/' + r.s, r.nome, r.cli, r.v, r.orig ? r.orig.doc + '/' + r.orig.s : 'não informada', r.orig ? r.orig.d || '' : '', r.orig ? COMO[r.orig.como] || '' : ''];
        const ex = exc(r) ? 'sim, por ' + exc(r).q : 'não';
        if (!r.fat.length) lin.push([...base, '', '', '', null, r.orig && r.orig.id ? 'sem fatura a receber' : 'origem não encontrada', '', '', ex, r.obs]);
        r.fat.forEach((f) => lin.push([...base, f[0], f[1] + (f[2] ? '/' + f[2] : ''), f[3], f[4], aberta(f) ? 'em aberto' : f[6] ? 'cancelada' : 'baixada ' + dmy(f[5]), f[7], f[8] || '', ex, r.obs])); });
      await window.excel.baixar('devolucoes ' + ini + ' a ' + fim, [{ nome: 'Devoluções', colunas, linhas: lin }]);
    };
  };
  addEventListener('devolucoes-baixas', () => { if (!document.activeElement || !document.activeElement.matches('input[data-k]')) desenhar(); });
  await desenhar();
}
