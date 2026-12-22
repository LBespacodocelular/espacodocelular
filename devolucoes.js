// Financeiro › Devoluções: faturas a receber que ficaram abertas depois de uma nota de devolução.
// A nota de devolução (operação DS) não cancela as faturas da nota de origem; é preciso cancelar à mão no Microvix.
// Dados: relatorio/devolucoes/meses/{AAAA-MM} (json) = { v: { "dia|loja|ident": rec }, gerado }, gravado pelo coletor
// (devolucoesColetar, de hora em hora). rec = { e, ln, d, id, doc, s, cli, nome (cliente da devolução), v, obs, nat,
//   orig: { doc, s, d, id, como: 'obs'|'chave'|'cliente' } | null, fat: [[codigo, parcela, parcelas, vencimento, valor, baixa, cancelada, plano, pagador]] }
// "Faturas excluídas" é compartilhado por todos: relatorio/devolucoes/baixas/{AAAA-MM} = { v: { chave: { q: e-mail, em: data } } }.
import { db, auth } from "./sessao.js?v=30";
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

const st = { per: 'ontem', ini: '', fim: '', filtro: 'pend', loja: 'todas', C: {}, B: {} };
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
    const base = []; docs.forEach((d) => { if (d && d.v) Object.entries(d.v).forEach(([k, r]) => { r.k = k; if (r.d >= ini && r.d <= fim && (!window.lojasDoUsuario || window.lojasDoUsuario.ok(r.e))) base.push(r); }); });
    // filtro de loja ou regional
    const lojasPer = {}; base.forEach((r) => { lojasPer[r.e] = String(r.ln || 'Loja ' + r.e).replace(/^ESPA[ÇC]O DO CELULAR\s*/i, '').trim(); });
    const okF = (e) => window.regionais ? window.regionais.noFiltro(e, st.loja) : (st.loja === 'todas' || String(e) === st.loja);
    const todas = base.filter((r) => okF(r.e));
    const opLoja = '<option value="todas">Todas as lojas</option>' + (window.regionais ? window.regionais.opcoes(Object.keys(lojasPer)) : '')
      + '<optgroup label="Lojas">' + Object.keys(lojasPer).sort((a, b) => lojasPer[a].localeCompare(lojasPer[b], 'pt-BR')).map((e) => `<option value="${esc(e)}">${esc(lojasPer[e])}</option>`).join('') + '</optgroup>';
    todas.sort((a, b) => a.d.localeCompare(b.d) || a.e - b.e);
    const exc = (r) => st.B[r.k];
    const pend = todas.filter((r) => pendente(r) && !exc(r));
    const vis = st.filtro === 'pend' ? pend : todas;
    const abertasVis = []; pend.forEach((r) => r.fat.filter(aberta).forEach((f) => abertasVis.push([r, f])));
    const valAb = abertasVis.reduce((a, [, f]) => a + f[4], 0);
    const gerado = docs.filter(Boolean).map((d) => d.gerado).sort().pop();
    const copia = [...new Set(abertasVis.map(([, f]) => f[0]))].join(', ');
    const _fatHtmlAntigo = (r) => !r.fat.length ? `<span class="mu">${r.orig && r.orig.id ? 'nenhuma fatura a receber (venda à vista?)' : '—'}</span>` :
      r.fat.map((f) => `<div style="white-space:nowrap${aberta(f) ? '' : ';opacity:.55'}"><b>${esc(f[0])}</b> · parc. ${f[1]}${f[2] ? '/' + f[2] : ''} · venc. ${dm(f[3])} · ${brl(f[4])} · ${aberta(f) ? '<span style="color:#c62828">em aberto</span>' : f[6] ? 'cancelada' : 'baixada ' + dm(f[5])}${f[7] ? ` <span class="mu">${esc(f[7])}</span>` : ''}${f[8] ? ` <span class="mu">· pagador ${esc(f[8])}</span>` : ''}</div>`).join('');
    const _origHtmlAntigo = (r) => !r.orig ? '<span style="color:#c62828">não informada na devolução — conferir</span>' :
      `${esc(r.orig.doc)}/${esc(r.orig.s)}${r.orig.d ? ' · ' + dm(r.orig.d) : ''}<br><span class="mu">${esc(COMO[r.orig.como] || '')}${r.orig.id ? '' : ' · venda não encontrada'}</span>`;
    const curta = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s*/i, '').trim() || n;
    const fatHtml2 = (r) => !r.fat.length ? `<span class="dv-mu">${r.orig && r.orig.id ? 'sem fatura a receber' : '—'}</span>` :
      r.fat.map((f) => `<div class="dv-fat ${aberta(f) ? 'ab' : 'ok'}"><b>${esc(f[0])}</b> <span>${f[1]}${f[2] ? '/' + f[2] : ''} · venc. ${dm(f[3])}</span> <b class="dv-v">${brl(f[4])}</b> <span class="dv-st">${aberta(f) ? 'em aberto' : f[6] ? 'cancelada' : 'baixada ' + dm(f[5])}</span>${f[8] ? `<div class="dv-mu">pagador: ${esc(f[8])}${f[7] ? ' · ' + esc(f[7]) : ''}</div>` : (f[7] ? `<div class="dv-mu">${esc(f[7])}</div>` : '')}</div>`).join('');
    const origHtml2 = (r) => !r.orig ? '<span class="dv-bad">não informada — conferir</span>' :
      `<b>${esc(r.orig.doc)}/${esc(r.orig.s)}</b>${r.orig.d ? ' · ' + dm(r.orig.d) : ''}<div class="dv-mu">${esc(COMO[r.orig.como] || '')}${r.orig.id ? '' : ' · venda não encontrada'}</div>`;
    root.innerHTML = `
      <style>
        #dv-root .dv-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
        #dv-root .dv-chip{font:inherit;font-size:13px;padding:6px 12px;border-radius:999px;border:1px solid var(--color-border-line);background:var(--color-panel);color:var(--color-fg);cursor:pointer}
        #dv-root .dv-chip[aria-pressed="true"]{background:var(--color-fg);color:var(--color-panel);border-color:var(--color-fg)}
        #dv-root .dv-kpis{display:flex;flex-wrap:wrap;gap:10px;margin:6px 0 4px}
        #dv-root .dv-kpi{border:1px solid var(--color-border-line);border-radius:10px;padding:8px 12px;min-width:150px}
        #dv-root .dv-kpi span{display:block;font-size:12px;color:var(--color-fg-muted)} #dv-root .dv-kpi b{font-size:18px}
        #dv-root .dv-mu{color:var(--color-fg-muted);font-size:12px;line-height:1.35}
        #dv-root .dv-bad{color:var(--color-bad, #e05252);font-weight:600}
        #dv-root .ec-table td{line-height:1.4}
        #dv-root .ec-table tr.exc td{opacity:.45}
        #dv-root .dv-fat{white-space:nowrap;padding:2px 0} #dv-root .dv-fat.ok{opacity:.55}
        #dv-root .dv-fat.ab .dv-st{color:var(--color-bad, #e05252);font-weight:600} #dv-root .dv-v{margin:0 4px}
        #dv-root .dv-obs{max-width:340px;white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
        #dv-copia{width:100%;min-height:70px;font:14px/1.5 ui-monospace,Consolas,monospace;padding:10px;border-radius:10px;border:2px solid var(--color-bad, #e05252);background:var(--color-bg, transparent);color:var(--color-fg);box-sizing:border-box}
      </style>
      <div class="ec-card">
        <h2 style="margin:0 0 4px">Devoluções com faturas a cancelar</h2>
        <p class="dv-mu" style="margin:0">A nota de devolução não cancela as faturas a receber da nota de origem. Cancele no Microvix e marque <b>Excluídas</b> (vale para todos os usuários).</p>
        <div class="dv-top">
          <select class="dash-select" id="dv-per" aria-label="Período das devoluções" style="width:auto;min-width:170px">
            ${[['ontem', 'Ontem'], ['hoje', 'Hoje'], ['7', 'Últimos 7 dias'], ['mes', 'Mês atual'], ['datas', 'Escolher datas…']].map(([k, t]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <select class="dash-select" id="dv-loja" aria-label="Loja ou regional" style="width:auto;min-width:170px">${opLoja}</select>
          <span id="dv-datas" ${st.per === 'datas' ? '' : 'hidden'}><input type="date" id="dv-ini" class="dash-select" style="width:auto" aria-label="Data inicial" value="${st.ini}"> até <input type="date" id="dv-fim" class="dash-select" style="width:auto" aria-label="Data final" value="${st.fim}"></span>
          <button type="button" class="dv-chip" data-f="pend" aria-pressed="${st.filtro === 'pend'}">Pendentes ${pend.length}</button>
          <button type="button" class="dv-chip" data-f="todas" aria-pressed="${st.filtro === 'todas'}">Todas ${todas.length}</button>
          <button type="button" class="excel-btn" id="dv-excel" style="margin-left:auto">⤓ Excel</button>
        </div>
        <div class="dv-kpis">
          <div class="dv-kpi"><span>Período</span><b style="font-size:15px">${dmy(ini)}${ini !== fim ? ' a ' + dmy(fim) : ''}</b></div>
          <div class="dv-kpi"><span>Devoluções</span><b>${todas.length}</b> <span style="display:inline">${brl(todas.reduce((a, r) => a + r.v, 0))}</span></div>
          <div class="dv-kpi"><span>Pendentes</span><b class="${pend.length ? 'dv-bad' : ''}">${pend.length}</b></div>
          <div class="dv-kpi"><span>Faturas em aberto a cancelar</span><b>${abertasVis.length}</b> <span style="display:inline">${brl(valAb)}</span></div>
        </div>
        <div class="ec-tablewrap"><table class="ec-table" id="dv-tab" data-excel="nao">
          <thead><tr><th>Excluídas</th><th>Dia</th><th>Loja</th><th>Devolução</th><th>Cliente</th><th class="ec-num">Valor</th><th>Nota de origem</th><th>Faturas da nota de origem</th></tr></thead>
          <tbody>${vis.map((r) => `<tr class="${exc(r) ? 'exc' : ''}">
            <td><label style="display:inline-flex;gap:6px;align-items:center;cursor:pointer;white-space:nowrap"><input type="checkbox" data-k="${esc(r.k)}" ${exc(r) ? 'checked' : ''}> ${exc(r) ? 'excluídas' : 'marcar'}</label>${exc(r) ? `<div class="dv-mu">${esc(String(exc(r).q).split('@')[0])} · ${new Date(exc(r).em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</div>` : ''}</td>
            <td style="white-space:nowrap">${dm(r.d)}</td>
            <td style="min-width:120px">${esc(curta(r.ln) || 'Loja ' + r.e)}</td>
            <td style="white-space:nowrap"><b>${esc(r.doc)}/${esc(r.s)}</b>${r.obs ? `<div class="dv-mu dv-obs" title="${esc(r.obs)}">${esc(r.obs)}</div>` : ''}</td>
            <td style="min-width:150px">${esc(r.nome || '—')}${r.cli ? `<div class="dv-mu">cód. ${esc(r.cli)}</div>` : ''}</td>
            <td class="ec-num">${brl(r.v)}</td>
            <td style="min-width:150px">${origHtml2(r)}</td>
            <td>${fatHtml2(r)}</td></tr>`).join('') || `<tr><td colspan="8" class="dv-mu">${st.filtro === 'pend' ? 'Nenhuma devolução pendente neste período.' : 'Nenhuma devolução neste período.'}</td></tr>`}</tbody>
        </table></div>
        <div style="margin-top:18px">
          <label for="dv-copia" style="font-weight:700;display:block;margin-bottom:6px">Faturas em aberto para cancelar no Microvix (${abertasVis.length}) — copie e cole:</label>
          <textarea id="dv-copia" readonly>${esc(copia)}</textarea>
          <div style="display:flex;gap:8px;margin-top:6px;align-items:center"><button type="button" class="dv-chip" id="dv-copiar" ${copia ? '' : 'disabled'}>Copiar faturas</button><span class="dv-mu" id="dv-ok"></span></div>
        </div>
        <p class="dv-mu" style="margin-top:10px">Atualizado de hora em hora (8h às 22h). Última leitura: ${gerado ? new Date(gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}. Origem achada pela observação da devolução, pela chave da nota referenciada no XML ou, sem referência, pela venda anterior do mesmo cliente com o mesmo produto e valor (provável: conferir). Pendente = tem fatura em aberto ou a origem não foi encontrada. Passe o mouse na observação para ler inteira.</p>
      </div>`;
    const per = document.getElementById('dv-per'); per.onchange = () => { st.per = per.value; desenhar(); };
    const sl = document.getElementById('dv-loja'); if (sl) { sl.value = [...sl.options].some((o) => o.value === st.loja) ? st.loja : 'todas'; sl.onchange = () => { st.loja = sl.value; desenhar(); }; }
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
