// Página "Atualizar dados": só para editores, e só nas áreas do perfil.
import { exigir, db } from "./sessao.js?v=5";
import { AREAS } from "./perfis.js?v=5";
import { validarDados, gravarRelatorio, lerMeta } from "./dados.js?v=5";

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
$('#arquivo').addEventListener('change', async (ev) => {
  const arq = ev.target.files[0]; if (!arq) return;
  $('#json-colado').value = await arq.text();
  conferir();
});
$('#conferir').addEventListener('click', conferir);
$('#json-colado').addEventListener('input', () => { validado = null; $('#previa').hidden = true; });

function conferir() {
  const msg = $('#publicar-msg'); msg.hidden = true;
  const texto = $('#json-colado').value.trim();
  if (!texto) { validado = null; $('#previa').hidden = true; return; }
  const v = validarDados(texto);
  validado = v.ok ? v : null;
  const r = v.resumo;
  $('#previa-resumo').textContent = r
    ? `Conferência: CONTAS A PAGAR ${brl.format(r.pago_total)} em ${r.pago_faturas} faturas, baixas de ${dt(r.baixa_ini)} a ${dt(r.baixa_fim)} (${r.portais.join(', ')}). CONTAS A RECEBER ${brl.format(r.receber_bruto)} bruto em ${r.receber_titulos} títulos, ${brl.format(r.receber_aberto_liq)} em aberto líquido, vencimentos de ${dt(r.venc_ini)} a ${dt(r.venc_fim)}. SALDOS ${brl.format(r.saldo_total)} em ${r.contas} contas, em ${dt(r.saldo_data)}. Saldo projetado: ${brl.format(r.saldo_projetado)}.`
    : '';
  const box = $('#previa-msgs'); box.replaceChildren();
  if (v.erros.length) box.append(el('p', { className: 'msg msg-erro', textContent: 'Corrija antes de publicar:' }), el('ul', { className: 'lista-msg' }, ...v.erros.map((t) => el('li', { textContent: t }))));
  if (v.avisos.length) box.append(el('ul', { className: 'lista-msg' }, ...v.avisos.map((t) => el('li', { textContent: 'Aviso: ' + t }))));
  $('#publicar').hidden = !v.ok;
  $('#previa').hidden = false;
}

$('#publicar').addEventListener('click', async () => {
  if (!validado) return;
  const b = $('#publicar'), msg = $('#publicar-msg');
  b.disabled = true; msg.hidden = true;
  try {
    await gravarRelatorio(db, validado.dados, validado.resumo, auth.currentUser.email, 'financeiro');
    msg.className = 'msg msg-ok'; msg.textContent = 'Publicado. Quem abrir ou recarregar o relatório já vê os dados novos.';
    $('#json-colado').value = ''; $('#arquivo').value = ''; $('#previa').hidden = true; validado = null;
    carregarResumoAtual();
  } catch (e) {
    msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível publicar: ' + (e.message || e.code);
  } finally { msg.hidden = false; b.disabled = false; }
});
