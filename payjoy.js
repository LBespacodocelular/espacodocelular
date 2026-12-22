// Faturamento › PayJoy: confere se cada venda PayJoy tem as duas notas.
//   - NF-e (modelo 55) em nome da PayJoy, com o nome do cliente nas informações complementares da DANFE;
//   - venda interna em nome do próprio cliente.
// Dados: faturamento/payjoy/meses/{AAAA-MM} = { v: { "emp|ident": { e, d, id, doc, s, mod, pj, cli, obs, v, pl, vend, prod, canc, chave } } },
// gravados pelo coletor (payjoyColetar, de hora em hora, relendo os últimos 4 dias).
import { db } from "./sessao.js?v=29";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { cruzar, SIT, JANELA, INICIO } from "./payjoy-cruzar.js?v=10";

const $ = (id) => document.getElementById(id);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(v || 0);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const nomeLoja = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());

const cacheMes = {}; let cad = null;
async function lerJson(...caminho) { const s = await getDoc(doc(db, ...caminho)); return s.exists() ? JSON.parse(s.data().json) : null; }
async function mes(m) { if (!(m in cacheMes)) cacheMes[m] = lerJson('faturamento', 'payjoy', 'meses', m).catch(() => null); return cacheMes[m]; }
async function cadastros() {
  if (!cad) { const [p, v, l] = await Promise.all(['_produtos', '_vendedores', '_lojas'].map((id) => lerJson('faturamento', 'microvix', 'dias', id).catch(() => null)));
    cad = { p: (p && p.p) || {}, v: (v && v.v) || {}, l: (l && l.l) || {} }; }
  return cad;
}

let st = { sit: 'problemas', sel: new Set() }; // sit = recorte geral (um só); sel = situações escolhidas (várias ao mesmo tempo)
async function render() {
  const root = $('pj-root'); if (!root || root.closest('[data-v]').hidden) return;
  const f = window.painelFat && window.painelFat.filtro ? window.painelFat.filtro() : { dias: [], loja: 'todas' };
  if (!f.dias.length) { root.innerHTML = '<p class="ajuda">Escolha um período no topo.</p>'; return; }
  root.innerHTML = '<p class="ajuda">Carregando…</p>';
  const ini = f.dias[0], fim = f.dias[f.dias.length - 1];
  const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const meses = new Set([ini.slice(0, 7), fim.slice(0, 7), ext(ini, -JANELA).slice(0, 7), ext(fim, JANELA).slice(0, 7)]);
  const [c, ...docs] = await Promise.all([cadastros(), ...[...meses].map(mes)]);
  const regs = []; docs.forEach((d) => { if (d && d.v) Object.values(d.v).forEach((r) => regs.push(r)); });
  const gerado = docs.filter(Boolean).map((d) => d.gerado).sort().pop();
  // o par pode cair até JANELA (7) dias fora do período; a linha entra pelo dia da sua nota principal, dentro do período e da loja escolhidos
  const LOK = (e) => !window.lojasDoUsuario || window.lojasDoUsuario.ok(e);   // lojas liberadas para o usuário
  const todas = cruzar(regs.filter((r) => LOK(r.e) && r.d >= ext(ini, -JANELA) && r.d <= ext(fim, JANELA)));
  const linhas = todas.filter((l) => l.d >= ini && l.d <= fim && (window.regionais ? window.regionais.noFiltro(l.e, f.loja) : (f.loja === 'todas' || String(l.e) === String(f.loja))));
  // Auditoria compartilhada: auditado = corrigido para todos. A venda passa a contar como "com as duas notas" (OK · auditado),
  // guardando o erro original e quem auditou. Desmarcar volta o erro.
  const AP = window.auditoriaPayjoy;
  if (AP) await AP.carregar([...new Set(linhas.map((l) => l.k.slice(0, 7)))]);
  linhas.forEach((l) => { const a = AP && AP.info(l.k); if (a && l.sit !== 'ok') { l.orig = l.sit; l.aud = a; l.sit = 'ok'; } });
  const aud = (l) => !!l.aud;
  const quando = (a) => (a.q || 'alguém') + (a.em ? ' em ' + new Date(a.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const cont = {}; Object.keys(SIT).forEach((k) => { cont[k] = 0; }); linhas.forEach((l) => { cont[l.sit]++; });
  const prob = linhas.filter((l) => l.sit !== 'ok');
  [...st.sel].forEach((k) => { if (k === 'aud' ? !linhas.some((l) => l.aud) : !cont[k]) st.sel.delete(k); });
  if (st.sit === 'pendentes') st.sit = 'problemas';
  const base = (l) => st.sit === 'todas' || l.sit !== 'ok';
  const vis = linhas.filter((l) => (st.sel.size ? st.sel.has(l.sit) || (st.sel.has('aud') && aud(l)) : base(l)))
    .sort((a, b) => (a.sit === 'ok') - (b.sit === 'ok') || a.d.localeCompare(b.d) || a.e - b.e);
  const loja = (e) => nomeLoja(c.l[e] || ('Loja ' + e));
  const vendN = (r) => r ? (c.v[r.vend] || r.vend || '') : '';
  const prodN = (r) => r ? (r.prod || []).map((p) => (c.p[p[0]] ? c.p[p[0]][0] : p[0]) + (p[1] > 1 ? ' ×' + p[1] : '')).join(', ') : '';
  const nota = (r) => r ? r.doc + '/' + r.s + (String(r.mod) === '65' ? ' (NFC-e 65)' : String(r.mod) === '55' ? ' (NF-e 55)' : ' (interna)') : '';
  const fin = linhas.reduce((a, l) => a + ((l.nf || l.int).pl || 0), 0);
  const nAud = linhas.filter(aud).length;
  const chip = (k, t, n) => `<button type="button" class="chip" aria-pressed="${!st.sel.size && st.sit === k}" data-sit="${k}">${t} <b>${n}</b></button>`;
  const chipS = (k, t, n) => `<button type="button" class="chip" aria-pressed="${st.sel.has(k)}" data-sel="${k}" title="Clique para somar ou tirar esta situação do filtro">${st.sel.has(k) ? '✓ ' : ''}${t} <b>${n}</b></button>`;
  const falta = '<span style="color:#c62828">—</span>';

  root.innerHTML = `
    <style>
      #pj-tab{min-width:1480px;border-collapse:collapse;font-size:13px}
      #pj-tab th{position:sticky;top:0;background:var(--panel);text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
      #pj-tab td{padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
      #pj-tab td.nw{white-space:nowrap}#pj-tab td.num{text-align:right;white-space:nowrap}
      #pj-tab td.obs{min-width:200px;max-width:260px}#pj-tab td.cli{min-width:170px;max-width:220px}
      #pj-tab td.prod{min-width:200px;max-width:260px;font-size:12px}#pj-tab td.err{min-width:300px;max-width:380px;font-size:12px}
      #pj-tab tr.aud td{opacity:.55}
      .pj-sit{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid currentColor}
      .pj-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:8px 0}
    </style>
    <section class="kpis">
      <div class="kpi"><div class="r">Vendas PayJoy</div><div class="v">${linhas.length}</div><div class="d">${brl(fin)} financiados</div></div>
      <div class="kpi"><div class="r">Com as duas notas</div><div class="v" style="color:#2e7d32">${cont.ok}</div><div class="d">NF-e PayJoy + venda interna do cliente${nAud ? ` · ${nAud} corrigida${nAud > 1 ? 's' : ''} e auditada${nAud > 1 ? 's' : ''}` : ''}</div></div>
      <div class="kpi"><div class="r">Com erro</div><div class="v" style="color:${prob.length ? '#c62828' : 'inherit'}">${prob.length}</div><div class="d">ainda não auditados</div></div>
    </section>
    <section class="cartao">
      <h2>Conferência das notas PayJoy</h2>
      <p class="ajuda">O certo, para cada venda PayJoy: <b>NF-e modelo 55, venda de mercadoria, em nome da PayJoy</b>, com o nome do cliente nas informações complementares da DANFE, e <b>venda interna D1 em nome do cliente</b>. NFC-e (modelo 65) não pode. O par é feito pelo nome do cliente, na mesma loja, com até ${JANELA} dias de diferença; sem nome na NF-e, pelo mesmo valor de venda (ou financiado), até ${JANELA} dias. Período: ${dm(ini)} a ${dm(fim)}. A conferência vale a partir de ${dm(INICIO)}/${INICIO.slice(0, 4)}, quando o processo começou.</p>
      <details class="pj-leg" style="margin:8px 0;border:1px solid var(--line);border-radius:10px;padding:8px 12px">
        <summary style="cursor:pointer;font-weight:600">Como ler esta tela: o que cada situação quer dizer e a regra usada</summary>
        <div style="font-size:13px;line-height:1.5;margin-top:8px">
          <p style="margin:0 0 8px"><b>De onde vêm os dados:</b> do Microvix, de hora em hora (9h às 22h). Entram as vendas no plano de pagamento "PAYJOY – loja", as notas em nome da PayJoy e, como possíveis pares, as vendas internas D1 de R$ 300 ou mais da mesma loja (exceto transferências entre lojas). O nome do cliente da NF-e é lido das informações complementares da DANFE (XML da nota), ignorando o texto padrão de garantia, vendedor, token e tributos. Notas canceladas não entram. A conferência vale a partir de 12/12/2026.</p>
          <p style="margin:0 0 8px"><b>Auditado = corrigido, para todos:</b> ao marcar "auditado", a venda passa a contar como <b>com as duas notas</b> (OK · auditado), sai do alerta de todos os usuários e fica registrado quem auditou e quando. O erro original continua na coluna Erro. Desmarcar volta a venda para o erro.</p>
          <p style="margin:0 0 8px"><b>Como o par NF-e × venda interna é feito</b> (mesma loja, até ${JANELA} dias de diferença, na ordem): 1º a NF-e cita a D1 como documento de origem ("Documento origem 612 D1"); 2º pelo nome: pelo menos dois nomes em comum entre as informações complementares da NF-e e o cliente da D1 (ou o primeiro nome do cliente); 3º se a NF-e não tem nome: mesmo valor de venda ou mesmo valor financiado, o dia mais próximo primeiro.</p>
          <p style="margin:0 0 8px"><b>Alerta do topo:</b> mostra os erros dos últimos 7 dias que ninguém auditou ainda. NFC-e, nota no nome errado, natureza errada e NF-e sem nome aparecem na hora; nota faltando só a partir do dia seguinte, porque a segunda nota pode ser emitida depois.</p>
          <table style="width:100%;border-collapse:collapse;font-size:13px">
            <thead><tr><th style="text-align:left;padding:6px;border-bottom:1px solid var(--line)">Situação</th><th style="text-align:left;padding:6px;border-bottom:1px solid var(--line)">Regra usada</th><th style="text-align:left;padding:6px;border-bottom:1px solid var(--line)">Como corrigir</th><th style="text-align:left;padding:6px;border-bottom:1px solid var(--line)">Alerta</th></tr></thead>
            <tbody>${Object.keys(SIT).map((k) => `<tr><td style="padding:6px;border-bottom:1px solid var(--line);white-space:nowrap;vertical-align:top"><span class="pj-sit" style="color:${SIT[k].c}">${SIT[k].t}</span></td><td style="padding:6px;border-bottom:1px solid var(--line);vertical-align:top">${esc(SIT[k].regra)}</td><td style="padding:6px;border-bottom:1px solid var(--line);vertical-align:top">${esc(SIT[k].corrigir || '—')}</td><td style="padding:6px;border-bottom:1px solid var(--line);vertical-align:top;white-space:nowrap">${k === 'ok' ? '—' : SIT[k].imediato ? 'na hora' : 'no dia seguinte'}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </details>
      <div class="pj-top"><div class="filtros">${chip('problemas', 'Erros não auditados', prob.length)}${chip('todas', 'Tudo', linhas.length)}${Object.keys(SIT).filter((k) => k !== 'ok' && cont[k]).map((k) => chipS(k, SIT[k].t, cont[k])).join('')}${nAud ? chipS('aud', 'Corrigidas (auditadas)', nAud) : ''}${st.sel.size ? `<button type="button" class="chip" data-limpar="1">✕ Limpar situações</button>` : ''}</div>
        <p class="ajuda" style="margin:4px 0 0;flex-basis:100%">Dica: clique em mais de uma situação para ver todas juntas (ex.: NFC-e + Falta a NF-e). Clique de novo para tirar.</p>
        <div style="display:flex;gap:8px"><button type="button" class="chip" id="pj-marcar">Marcar visíveis como auditados</button><button type="button" class="excel-btn" id="pj-excel">⤓ Excel</button></div></div>
      <div class="tabela" style="max-height:70vh;overflow:auto"><table id="pj-tab" data-excel="nao">
        <thead><tr><th>Situação</th><th>Loja</th><th>Dia</th><th>NF-e PayJoy</th><th>Nome na observação da NF-e</th><th>Venda interna</th><th>Cliente da venda interna</th><th class="num">Venda</th><th class="num">Financiado</th><th>Vendedor</th><th>Produto</th><th>Erro / observação</th><th>Auditado</th></tr></thead>
        <tbody>${vis.map((l) => { const r = l.nf || l.int; return `<tr class="${aud(l) ? 'aud' : ''}">
          <td class="nw">${l.aud ? `<span class="pj-sit" style="color:${SIT.ok.c}" title="${esc('Corrigido: auditado por ' + quando(l.aud) + '. Erro original: ' + SIT[l.orig].t + '.')}">OK · auditado</span>` : `<span class="pj-sit" style="color:${SIT[l.sit].c}" title="${esc(SIT[l.sit].regra + (SIT[l.sit].corrigir ? ' Como corrigir: ' + SIT[l.sit].corrigir : ''))}">${SIT[l.sit].t}</span>`}</td>
          <td class="nw">${esc(loja(l.e))}</td><td class="nw">${dm(l.d)}</td>
          <td class="nw">${l.nf ? esc(nota(l.nf)) + (l.nf.d !== l.d ? ' · ' + dm(l.nf.d) : '') : falta}</td>
          <td class="obs">${l.nf ? (esc(l.nf.obs) || '<i style="color:#c62828">não informado</i>') : ''}</td>
          <td class="nw">${l.int ? esc(nota(l.int)) + (l.int.d !== l.d ? ' · ' + dm(l.int.d) : '') : falta}</td>
          <td class="cli">${l.int ? (l.int.pj ? '<i style="color:#c62828">PayJoy</i>' : esc(l.int.cli)) : ''}</td>
          <td class="num">${brl((l.int || l.nf).v)}</td><td class="num">${brl(r.pl)}</td>
          <td class="nw">${esc(vendN(l.int || l.nf))}</td><td class="prod">${esc(prodN(l.int || l.nf))}</td>
          <td class="err">${l.aud ? `<b style="color:#2e7d32">Corrigido — auditado por ${esc(quando(l.aud))}.</b> Era: ${esc(SIT[l.orig].t)}. ${esc(l.erro)}` : esc(l.erro)}</td>
          <td class="nw">${l.sit === 'ok' && !l.aud ? '' : `<label style="display:inline-flex;gap:5px;align-items:center;cursor:pointer"><input type="checkbox" data-k="${esc(l.k)}" ${aud(l) ? 'checked' : ''}> auditado</label>`}</td></tr>`; }).join('') || '<tr><td colspan="13">Nenhuma venda PayJoy neste filtro.</td></tr>'}</tbody>
      </table></div>
      <p class="ajuda" style="margin-top:8px">Atualizado de hora em hora (9h às 22h), relendo os últimos 4 dias. Última leitura: ${gerado ? new Date(gerado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}. Notas canceladas não entram. Marcar como auditado vale para todos: a venda conta como com as duas notas.</p>
    </section>`;
  const leg = root.querySelector('.pj-leg'); if (leg) { leg.open = !!st.leg; leg.ontoggle = () => { st.leg = leg.open; }; }
  root.querySelectorAll('[data-sit]').forEach((b) => { b.onclick = () => { st.sit = b.dataset.sit; st.sel.clear(); render(); }; });
  // situações se combinam: cada clique soma ou tira uma situação do filtro
  root.querySelectorAll('[data-sel]').forEach((b) => { b.onclick = () => { const k = b.dataset.sel; if (st.sel.has(k)) st.sel.delete(k); else st.sel.add(k); render(); }; });
  root.querySelectorAll('[data-limpar]').forEach((b) => { b.onclick = () => { st.sel.clear(); render(); }; });
  root.querySelectorAll('input[data-k]').forEach((i) => { i.onchange = async () => {
    if (!i.checked && !confirm('Desmarcar volta esta venda para erro para todos os usuários. Continuar?')) { i.checked = true; return; }
    await AP.marcar([i.dataset.k], i.checked); render(); }; });
  $('pj-marcar').onclick = async () => { const ks = vis.filter((l) => l.sit !== 'ok').map((l) => l.k);
    if (ks.length && confirm(ks.length + ' venda(s) serão marcadas como auditadas (corrigidas) para todos os usuários. Continuar?')) { await AP.marcar(ks, true); render(); } };
  // Excel: exatamente as linhas visíveis (período, loja e filtro de situação), com o erro descrito
  $('pj-excel').onclick = async () => {
    if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
    const colunas = [{ t: 'Situação' }, { t: 'Erro / observação' }, { t: 'Loja' }, { t: 'Dia', f: 'data' }, { t: 'NF-e PayJoy' }, { t: 'Dia da NF-e', f: 'data' }, { t: 'Nome na observação da NF-e' }, { t: 'Chave da NF-e' },
      { t: 'Natureza da NF-e' }, { t: 'Venda interna' }, { t: 'Dia da venda interna', f: 'data' }, { t: 'Natureza da venda interna' }, { t: 'Cliente da venda interna' }, { t: 'Valor da venda', f: 'brl' }, { t: 'Financiado PayJoy', f: 'brl' }, { t: 'Vendedor' }, { t: 'Produto' }, { t: 'Auditado (corrigido)' }];
    const dt = (d) => d || '';
    const lin = vis.map((l) => { const r = l.nf || l.int; return [l.aud ? 'OK · auditado (era: ' + SIT[l.orig].t + ')' : SIT[l.sit].t, l.erro, loja(l.e), dt(l.d), l.nf ? nota(l.nf) : '', l.nf ? dt(l.nf.d) : '', l.nf ? l.nf.obs : '', l.nf ? l.nf.chave || '' : '', l.nf ? l.nf.nat || '' : '',
      l.int ? nota(l.int) : '', l.int ? dt(l.int.d) : '', l.int ? l.int.nat || '' : '', l.int ? (l.int.pj ? 'PAYJOY' : l.int.cli) : '', (l.int || l.nf).v, r.pl, vendN(l.int || l.nf), prodN(l.int || l.nf), l.aud ? 'sim, por ' + quando(l.aud) : l.sit === 'ok' ? '' : 'não']; });
    const legenda = { nome: 'Como ler', colunas: [{ t: 'Situação' }, { t: 'Regra usada' }, { t: 'Como corrigir' }, { t: 'Entra no alerta' }],
      linhas: Object.keys(SIT).map((k) => [SIT[k].t, SIT[k].regra, SIT[k].corrigir || '', k === 'ok' ? '' : SIT[k].imediato ? 'na hora' : 'no dia seguinte']) };
    await window.excel.baixar('PayJoy ' + ini + ' a ' + fim, [{ nome: 'PayJoy', colunas, linhas: lin }, legenda]);
  };
}

addEventListener('hashchange', () => { if (location.hash === '#payjoy') render(); });
addEventListener('fat-mostrou', () => { if (location.hash === '#payjoy') render(); });
addEventListener('auditoria-payjoy', () => { if (location.hash === '#payjoy' && !document.activeElement?.matches?.('input[data-k]')) render(); });
if (location.hash === '#payjoy') setTimeout(render, 0);

// ---------- PayJoy › vendas para pagamento do setor Netplace (22/12) ----------
// Uma linha por venda PayJoy (o mesmo cruzamento da conferência: NF-e da PayJoy + venda interna D1 do cliente contam uma vez só),
// com cliente, celular (cadastro do cliente no Microvix), loja e hora da compra. A situação das notas fica em uma coluna:
// vendas com divergência continuam na lista, marcadas, para quem paga decidir. Período e loja vêm do topo.
const stN = { f: 'todas' };
async function renderNet() {
  const root = $('pjn-root'); if (!root || root.closest('[data-v]').hidden) return;
  const f = window.painelFat && window.painelFat.filtro ? window.painelFat.filtro() : { dias: [], loja: 'todas' };
  if (!f.dias.length) { root.innerHTML = '<p class="ajuda">Escolha um período no topo.</p>'; return; }
  root.innerHTML = '<p class="ajuda">Carregando…</p>';
  const ini = f.dias[0], fim = f.dias[f.dias.length - 1];
  const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const meses = new Set([ini.slice(0, 7), fim.slice(0, 7), ext(ini, -JANELA).slice(0, 7), ext(fim, JANELA).slice(0, 7)]);
  const [c, ...docs] = await Promise.all([cadastros(), ...[...meses].map(mes)]);
  const regs = []; docs.forEach((d) => { if (d && d.v) Object.values(d.v).forEach((r) => regs.push(r)); });
  const LOK = (e) => !window.lojasDoUsuario || window.lojasDoUsuario.ok(e);
  const linhas = cruzar(regs.filter((r) => LOK(r.e) && r.d >= ext(ini, -JANELA) && r.d <= ext(fim, JANELA)))
    .filter((l) => l.d >= ini && l.d <= fim && (window.regionais ? window.regionais.noFiltro(l.e, f.loja) : (f.loja === 'todas' || String(l.e) === String(f.loja))));
  const AP = window.auditoriaPayjoy;
  if (AP) await AP.carregar([...new Set(linhas.map((l) => l.k.slice(0, 7)))]);
  linhas.forEach((l) => { const a = AP && AP.info(l.k); if (a && l.sit !== 'ok') { l.orig = l.sit; l.aud = a; l.sit = 'ok'; } });
  const loja = (e) => nomeLoja(c.l[e] || ('Loja ' + e));
  const vendN = (r) => r ? (c.v[r.vend] || r.vend || '') : '';
  const prodN = (r) => r ? (r.prod || []).map((p) => (c.p[p[0]] ? c.p[p[0]][0] : p[0]) + (p[1] > 1 ? ' ×' + p[1] : '')).join(', ') : '';
  const nota = (r) => r ? r.doc + '/' + r.s : '';
  const fone = (t) => { t = String(t || '').replace(/\D/g, ''); if (t.length > 11 && t.startsWith('55')) t = t.slice(2); return t.length === 11 ? `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}` : t.length === 10 ? `(${t.slice(0, 2)}) ${t.slice(2, 6)}-${t.slice(6)}` : t; };
  // cliente: o da venda interna; sem ela, o nome escrito na NF-e da PayJoy
  const L = linhas.map((l) => { const i = l.int && !l.int.pj ? l.int : null, n = l.nf, r = i || n || l.int;
    return { l, d: l.d, h: (i && i.h) || (n && n.h) || (l.int && l.int.h) || '', e: l.e, cli: i ? i.cli : (n ? n.obs : (l.int && l.int.cli) || ''), cliNf: !i, tel: i ? fone(i.tel) : '',
      v: (l.int || l.nf).v || 0, pl: r.pl || (l.nf && l.nf.pl) || (l.int && l.int.pl) || 0, vend: vendN(l.int || l.nf), prod: prodN(l.int || l.nf),
      nf: l.nf ? nota(l.nf) : '', int: l.int ? nota(l.int) : '', ok: l.sit === 'ok', sitT: l.aud ? 'OK · auditado (era: ' + SIT[l.orig].t + ')' : SIT[l.sit].t, cor: SIT[l.sit].c }; })
    .sort((a, b) => a.d.localeCompare(b.d) || String(a.h).localeCompare(String(b.h)) || a.e - b.e);
  const vis = L.filter((x) => stN.f === 'todas' || (stN.f === 'ok' ? x.ok : !x.ok));
  const soma = (arr, k) => arr.reduce((a, x) => a + (x[k] || 0), 0);
  const ok = L.filter((x) => x.ok), div = L.filter((x) => !x.ok), semTel = L.filter((x) => !x.tel).length;
  const chip = (k, t, n) => `<button type="button" class="chip" aria-pressed="${stN.f === k}" data-nf="${k}">${t} <b>${n}</b></button>`;
  root.innerHTML = `
    <style>#pjn-tab{min-width:1300px;border-collapse:collapse;font-size:13px}#pjn-tab th{position:sticky;top:0;background:var(--panel);text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
    #pjn-tab td{padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}#pjn-tab td.nw{white-space:nowrap}#pjn-tab td.num{text-align:right;white-space:nowrap}#pjn-tab td.prod{min-width:200px;max-width:260px;font-size:12px}
    .pj-sit{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;border:1px solid currentColor}</style>
    <section class="kpis">
      <div class="kpi"><div class="r">Vendas PayJoy no período</div><div class="v">${L.length}</div><div class="d">${brl(soma(L, 'v'))} vendidos · ${brl(soma(L, 'pl'))} financiados</div></div>
      <div class="kpi"><div class="r">Com as duas notas certas</div><div class="v" style="color:#2e7d32">${ok.length}</div><div class="d">${brl(soma(ok, 'pl'))} financiados (inclui as corrigidas e auditadas)</div></div>
      <div class="kpi"><div class="r">Com divergência nas notas</div><div class="v" style="color:${div.length ? '#c62828' : 'inherit'}">${div.length}</div><div class="d">${brl(soma(div, 'pl'))} financiados · detalhe em "PayJoy: NF-e × venda interna"</div></div>
    </section>
    <section class="cartao">
      <h2>PayJoy: vendas para pagamento (Netplace)</h2>
      <p class="ajuda">Uma linha por venda PayJoy de ${dm(ini)} a ${dm(fim)}, na loja ou regional escolhida no topo. A NF-e da PayJoy e a venda interna D1 do cliente são a <b>mesma venda</b> e contam uma vez só. <b>Cliente e celular</b> vêm do cadastro do cliente da venda interna no Microvix; sem a venda interna, o nome é o escrito na NF-e (sem celular). <b>Hora</b> = hora do lançamento da venda. Vendas com divergência nas notas continuam na lista, com a situação na última coluna; quando forem corrigidas e auditadas na conferência PayJoy, passam a contar como certas. Notas canceladas não entram.${semTel ? ` <b>${semTel} venda${semTel > 1 ? 's' : ''} sem celular</b> (cadastro do cliente sem celular, venda sem a D1 ou venda gravada antes de 22/12, que é recarregada de madrugada).` : ''}</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin:8px 0">
        <div class="filtros">${chip('todas', 'Todas', L.length)}${chip('ok', 'Só com as notas certas', ok.length)}${chip('div', 'Só com divergência', div.length)}</div>
        <button type="button" class="excel-btn" id="pjn-excel">⤓ Excel</button></div>
      <div class="tabela" style="max-height:70vh;overflow:auto"><table id="pjn-tab" data-excel="nao">
        <thead><tr><th>Dia</th><th>Hora</th><th>Loja</th><th>Cliente</th><th>Celular</th><th class="num">Valor da venda</th><th class="num">Financiado PayJoy</th><th>Vendedor</th><th>Produto</th><th>NF-e PayJoy</th><th>Venda interna</th><th>Situação das notas</th></tr></thead>
        <tbody>${vis.map((x) => `<tr><td class="nw">${dm(x.d)}</td><td class="nw">${esc(x.h) || '—'}</td><td class="nw">${esc(loja(x.e))}</td>
          <td>${esc(x.cli) || '<i style="color:#c62828">sem nome</i>'}${x.cliNf && x.cli ? ' <span title="Nome escrito na NF-e (não há venda interna do cliente)" style="color:var(--muted)">(NF-e)</span>' : ''}</td>
          <td class="nw">${esc(x.tel) || '<span style="color:var(--muted)">—</span>'}</td><td class="num">${brl(x.v)}</td><td class="num">${brl(x.pl)}</td>
          <td class="nw">${esc(x.vend)}</td><td class="prod">${esc(x.prod)}</td><td class="nw">${esc(x.nf) || '<span style="color:#c62828">—</span>'}</td><td class="nw">${esc(x.int) || '<span style="color:#c62828">—</span>'}</td>
          <td class="nw"><span class="pj-sit" style="color:${x.ok ? SIT.ok.c : x.cor}">${esc(x.sitT)}</span></td></tr>`).join('') || '<tr><td colspan="12">Nenhuma venda PayJoy neste filtro.</td></tr>'}</tbody>
        ${vis.length ? `<tfoot><tr><td colspan="5"><b>Total (${vis.length} venda${vis.length > 1 ? 's' : ''})</b></td><td class="num"><b>${brl(soma(vis, 'v'))}</b></td><td class="num"><b>${brl(soma(vis, 'pl'))}</b></td><td colspan="5"></td></tr></tfoot>` : ''}
      </table></div>
    </section>`;
  root.querySelectorAll('[data-nf]').forEach((b) => { b.onclick = () => { stN.f = b.dataset.nf; renderNet(); }; });
  $('pjn-excel').onclick = async () => {
    if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
    const colunas = [{ t: 'Dia', f: 'data' }, { t: 'Hora' }, { t: 'Loja' }, { t: 'Cliente' }, { t: 'Celular' }, { t: 'Valor da venda', f: 'brl' }, { t: 'Financiado PayJoy', f: 'brl' }, { t: 'Vendedor' }, { t: 'Produto' }, { t: 'NF-e PayJoy' }, { t: 'Venda interna' }, { t: 'Situação das notas' }];
    await window.excel.baixar('PayJoy Netplace ' + ini + ' a ' + fim, [{ nome: 'Vendas PayJoy', colunas, linhas: vis.map((x) => [x.d, x.h, loja(x.e), x.cli + (x.cliNf && x.cli ? ' (nome da NF-e)' : ''), x.tel, x.v, x.pl, x.vend, x.prod, x.nf, x.int, x.sitT]) }]);
  };
}
addEventListener('hashchange', () => { if (location.hash === '#netplace') renderNet(); });
addEventListener('fat-mostrou', () => { if (location.hash === '#netplace') renderNet(); });
addEventListener('auditoria-payjoy', () => { if (location.hash === '#netplace') renderNet(); });
if (location.hash === '#netplace') setTimeout(renderNet, 0);
