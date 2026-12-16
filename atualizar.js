// Página "Atualizar dados": só para editores, e só nas áreas do perfil.
import { exigir, db } from "./sessao.js?v=6";
import { AREAS } from "./perfis.js?v=5";
import { validarDados, gravarRelatorio, lerMeta, lerRelatorio } from "./dados.js?v=5";
import { lerSaldosXlsx } from "./saldos-xlsx.js?v=1";
import { MODELOS, textoModelo, converterFinanceiro, converterFaturamento } from "./csv.js?v=1";
import { doc, getDocFromServer, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const $ = (s) => document.querySelector(s);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const quando = (ts) => ts && ts.toDate ? ts.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const el = (tag, attrs = {}, ...filhos) => { const e = document.createElement(tag); Object.assign(e, attrs); e.append(...filhos); return e; };

const ses = await exigir('editar', 'atualizar');
const auth = { currentUser: ses.user };

// Abas só com as áreas que o perfil pode atualizar.
const abas = $('#abas-area');
const abrir = (area) => {
  document.querySelectorAll('[data-area]').forEach((s) => { s.hidden = s.dataset.area !== area; });
  abas.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.a === area)));
};
ses.edita.forEach((k) => { const b = el('button', { type: 'button', textContent: AREAS[k].nome }); b.dataset.a = k; b.setAttribute('role', 'tab'); b.onclick = () => abrir(k); abas.append(b); });
if (ses.edita.length < 2) abas.hidden = true;
abrir(ses.edita[0]);
document.body.classList.add('mostra-pagina');
if (ses.edita.includes('financeiro')) carregarResumoAtual();

// ---------- Financeiro ----------
async function carregarResumoAtual() {
  try {
    const md = await lerMeta(db, 'financeiro');
    if (!md) { $('#dados-atuais').textContent = 'Dados publicados: nenhum ainda.'; return; }
    const m = { data: () => md };
    const r = md.resumo || {};
    const pub = `Atualizado em ${quando(m.data().atualizadoEm)} por ${m.data().atualizadoPor || '—'}.`;
    $('#dados-atuais').textContent = r.receber_bruto === undefined
      ? `Dados publicados no formato antigo (${r.faturas} faturas). Publique o arquivo novo. ${pub}`
      : `Dados publicados: pago ${brl.format(r.pago_total)} em ${r.pago_faturas} faturas (baixas de ${dt(r.baixa_ini)} a ${dt(r.baixa_fim)}); a receber ${brl.format(r.receber_bruto)} bruto, ${brl.format(r.receber_aberto_liq)} em aberto líquido (vencimentos de ${dt(r.venc_ini)} a ${dt(r.venc_fim)}); saldo ${brl.format(r.saldo_total)} em ${r.contas} contas em ${dt(r.saldo_data)}. ${pub}`;
  } catch (e) { $('#dados-atuais').textContent = 'Erro ao ler os dados publicados: ' + e.message; }
}

let validado = null;

// Botões "Baixar arquivo-modelo" (o arquivo é gerado aqui mesmo, sem dados).
document.querySelectorAll('[data-modelo]').forEach((b) => b.addEventListener('click', () => {
  const area = b.dataset.modelo;
  const url = URL.createObjectURL(new Blob([textoModelo(area)], { type: 'text/csv;charset=utf-8' }));
  const a = el('a', { href: url, download: MODELOS[area].arquivo }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}));

const mostrarMsgs = (box, erros, avisos) => {
  box.replaceChildren();
  if (erros.length) box.append(el('p', { className: 'msg msg-erro', textContent: 'Corrija antes de publicar:' }), el('ul', { className: 'lista-msg' }, ...erros.map((t) => el('li', { textContent: t }))));
  if (avisos.length) box.append(el('ul', { className: 'lista-msg' }, ...avisos.map((t) => el('li', { textContent: 'Aviso: ' + t }))));
};

// ---------- Financeiro: CSV -> mesmo formato de antes -> conferência -> publicação ----------
$('#arquivo').addEventListener('change', async (ev) => {
  const arq = ev.target.files[0]; $('#publicar-msg').hidden = true;
  if (!arq) { validado = null; $('#previa').hidden = true; return; }
  const c = converterFinanceiro(await arq.text());
  let v = { ok: false, erros: c.erros, avisos: [], resumo: null };
  if (!c.erros.length) { v = validarDados(c.dados); v.avisos = c.avisos.concat(v.avisos); }
  validado = v.ok ? v : null;
  const r = v.resumo;
  $('#previa-resumo').textContent = r
    ? `Conferência: CONTAS PAGAS ${brl.format(r.pago_total)} em ${r.pago_faturas} faturas, pagamentos de ${dt(r.baixa_ini)} a ${dt(r.baixa_fim)} (${r.portais.join(', ') || '—'}). A RECEBER ${brl.format(r.receber_bruto)} bruto em ${r.receber_titulos} títulos, ${brl.format(r.receber_aberto_liq)} em aberto líquido, vencimentos de ${dt(r.venc_ini)} a ${dt(r.venc_fim)}. SALDOS ${brl.format(r.saldo_total)} em ${r.contas} contas, em ${dt(r.saldo_data)}. Saldo projetado: ${brl.format(r.saldo_projetado)}.`
    : '';
  mostrarMsgs($('#previa-msgs'), v.erros, v.avisos);
  $('#publicar').hidden = !v.ok;
  $('#previa').hidden = false;
});

$('#publicar').addEventListener('click', async () => {
  if (!validado) return;
  const b = $('#publicar'), msg = $('#publicar-msg');
  b.disabled = true; msg.hidden = true;
  try {
    await gravarRelatorio(db, validado.dados, validado.resumo, auth.currentUser.email, 'financeiro');
    msg.className = 'msg msg-ok'; msg.textContent = 'Publicado. Quem abrir ou recarregar o relatório já vê os dados novos.';
    $('#arquivo').value = ''; $('#previa').hidden = true; validado = null;
    carregarResumoAtual();
  } catch (e) {
    msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível publicar: ' + (e.message || e.code);
  } finally { msg.hidden = false; b.disabled = false; }
});

// ---------- Saldos bancários: planilha .xlsx -> troca só a lista de saldos do relatório publicado ----------
let saldosLidos = null;
$('#saldos-arquivo').addEventListener('change', async (ev) => {
  const arq = ev.target.files[0]; $('#saldos-publicar-msg').hidden = true;
  if (!arq) { saldosLidos = null; $('#saldos-previa').hidden = true; return; }
  const r = await lerSaldosXlsx(await arq.arrayBuffer());
  saldosLidos = r.erros.length ? null : r;
  $('#saldos-previa-resumo').textContent = r.erros.length ? '' :
    `Conferência: ${r.saldos.length} contas, saldo total ${brl.format(r.total)} em ${dt(r.data)}. Ao publicar, substitui os saldos atuais do site.`;
  mostrarMsgs($('#saldos-previa-msgs'), r.erros, r.avisos);
  $('#saldos-publicar').hidden = !!r.erros.length;
  $('#saldos-previa').hidden = false;
});

$('#saldos-publicar').addEventListener('click', async () => {
  if (!saldosLidos) return;
  const b = $('#saldos-publicar'), msg = $('#saldos-publicar-msg');
  b.disabled = true; msg.hidden = true;
  try {
    const atual = await lerRelatorio(db, 'financeiro');
    const base = atual ? atual.dados : {};
    const v = validarDados({ faturas: base.faturas || [], receber: base.receber || [], saldos: saldosLidos.saldos });
    if (!v.ok) throw new Error('os dados publicados hoje têm problemas: ' + v.erros.slice(0, 3).join(' '));
    await gravarRelatorio(db, v.dados, v.resumo, auth.currentUser.email, 'financeiro');
    msg.className = 'msg msg-ok'; msg.textContent = `Saldos publicados: ${brl.format(saldosLidos.total)} em ${saldosLidos.saldos.length} contas (${dt(saldosLidos.data)}).`;
    $('#saldos-arquivo').value = ''; $('#saldos-previa').hidden = true; saldosLidos = null;
    carregarResumoAtual();
  } catch (e) {
    msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível publicar: ' + (e.code === 'permission-denied' ? 'sem permissão para o Financeiro.' : (e.message || e.code));
  } finally { msg.hidden = false; b.disabled = false; }
});

// ---------- Faturamento: CSV de outros sistemas -> faturamento/importado/dias/{dia} ----------
let fatValidado = null;
$('#fat-arquivo').addEventListener('change', async (ev) => {
  const arq = ev.target.files[0]; $('#fat-publicar-msg').hidden = true;
  if (!arq) { fatValidado = null; $('#fat-previa').hidden = true; return; }
  const c = converterFaturamento(await arq.text());
  fatValidado = c.erros.length ? null : c;
  const r = c.resumo;
  $('#fat-previa-resumo').textContent = c.erros.length ? '' :
    `Conferência: ${r.linhas} itens em ${r.notas} notas, total vendido ${brl.format(r.vendido)} (já descontadas devoluções). ` +
    `Dias: ${r.dias.map(dt).join(', ')}. Lojas: ${r.lojas.join(', ')}. Ao publicar, substitui o que já tinha sido enviado destas lojas nestes dias.`;
  mostrarMsgs($('#fat-previa-msgs'), c.erros, c.avisos);
  $('#fat-publicar').hidden = !!c.erros.length;
  $('#fat-previa').hidden = false;
});

$('#fat-publicar').addEventListener('click', async () => {
  if (!fatValidado) return;
  const b = $('#fat-publicar'), msg = $('#fat-publicar-msg');
  b.disabled = true; msg.hidden = true;
  try {
    const n = await gravarImportacao(db, fatValidado.dias, auth.currentUser.email);
    msg.className = 'msg msg-ok'; msg.textContent = `Publicado em ${n} dia(s). As vendas já aparecem no Faturamento.`;
    $('#fat-arquivo').value = ''; $('#fat-previa').hidden = true; fatValidado = null;
  } catch (e) {
    msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível publicar: ' + (e.code === 'permission-denied' ? 'sem permissão para o Faturamento.' : (e.message || e.code));
  } finally { msg.hidden = false; b.disabled = false; }
});

// Junta com o que já foi enviado: troca só as lojas presentes no arquivo, em cada dia (gravação em lote único).
async function gravarImportacao(db, dias, email) {
  const lote = writeBatch(db);
  for (const dia of Object.keys(dias)) {
    const ref = doc(db, 'faturamento', 'importado', 'dias', dia);
    const s = await getDocFromServer(ref);
    const antes = s.exists() ? JSON.parse(s.data().json).linhas || [] : [];
    const lojas = new Set(dias[dia].map((x) => x[0]));
    const linhas = antes.filter((x) => !lojas.has(x[0])).concat(dias[dia]);
    lote.set(ref, { json: JSON.stringify({ dia, linhas }), atualizadoEm: serverTimestamp(), atualizadoPor: email || '' });
  }
  await lote.commit();
  return Object.keys(dias).length;
}
