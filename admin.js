// Página de administração: aprovação de cadastros, criação de usuários e publicação dos dados.
import { app, firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js?v=3";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signOut, initializeAuth, inMemoryPersistence, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, collection, getDocsFromServer, doc, getDocFromServer, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { validarDados, gravarRelatorio } from "./dados.js?v=3";

const auth = getAuth(app);
auth.languageCode = 'pt';
const db = getFirestore(app);
const $ = (s) => document.querySelector(s);
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const quando = (ts) => ts && ts.toDate ? ts.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const el = (tag, attrs = {}, ...filhos) => { const e = document.createElement(tag); Object.assign(e, attrs); e.append(...filhos); return e; };

$('#sair').addEventListener('click', () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  if (!user || (user.email || '').toLowerCase() !== ADMIN_EMAIL || !user.emailVerified) { location.replace('./'); return; }
  $('#usuario-email').textContent = user.email;
  document.body.classList.add('mostra-admin');
  carregarUsuarios();
  carregarResumoAtual();
});

// ---------- usuários ----------
async function carregarUsuarios() {
  let lista = [];
  try {
    const snap = await getDocsFromServer(collection(db, 'usuarios'));
    lista = snap.docs.map((d) => Object.assign({ uid: d.id }, d.data()));
  } catch (e) {
    $('#pendentes').replaceChildren(el('p', { className: 'msg msg-erro', textContent: 'Erro ao ler usuários: ' + e.message }));
    return;
  }
  lista.sort((a, b) => (b.criadoEm && b.criadoEm.seconds || 0) - (a.criadoEm && a.criadoEm.seconds || 0));
  desenharTabela($('#pendentes'), lista.filter((u) => u.status === 'pendente'), 'Nenhum cadastro aguardando.');
  desenharTabela($('#usuarios'), lista.filter((u) => u.status !== 'pendente'), 'Nenhum usuário aprovado ainda.');
}

function desenharTabela(alvo, lista, vazio) {
  if (!lista.length) { alvo.replaceChildren(el('p', { className: 'vazio', textContent: vazio })); return; }
  const tb = el('tbody');
  lista.forEach((u) => {
    const acoes = el('td', { className: 'acoes' });
    const botao = (texto, status, cls) => {
      const b = el('button', { type: 'button', className: 'btn ' + (cls || ''), textContent: texto });
      b.onclick = async () => {
        b.disabled = true;
        try { await updateDoc(doc(db, 'usuarios', u.uid), { status, alteradoEm: serverTimestamp() }); carregarUsuarios(); }
        catch (e) { alert('Não foi possível alterar: ' + e.message); b.disabled = false; }
      };
      return b;
    };
    if (u.status === 'pendente') acoes.append(botao('Aprovar', 'aprovado', 'btn-primario'), botao('Recusar', 'recusado', 'btn-perigo'));
    else if (u.status === 'aprovado') acoes.append(botao('Bloquear', 'bloqueado', 'btn-perigo'));
    else acoes.append(botao('Aprovar', 'aprovado'));
    let situacao = u.status;
    if (u.status === 'aprovado' && u.trocarSenha) situacao = 'aprovado';
    const selo = el('span', { className: 'selo selo-' + u.status, textContent: situacao });
    const obs = u.status === 'aprovado' && u.trocarSenha ? el('div', { className: 'sub', style: 'margin:2px 0 0', textContent: 'ainda não criou a própria senha' }) : '';
    tb.append(el('tr', {},
      el('td', {}, el('div', { textContent: u.nome || '—' }), el('div', { className: 'sub', style: 'margin:0', textContent: u.email || '' })),
      el('td', {}, selo, obs),
      el('td', { className: 'col-data', textContent: (u.criadoPor === 'admin' ? 'criado por você · ' : 'autocadastro · ') + quando(u.criadoEm) }),
      acoes));
  });
  alvo.replaceChildren(el('table', { className: 'tab' },
    el('thead', {}, el('tr', {}, el('th', { textContent: 'Pessoa' }), el('th', { textContent: 'Situação' }), el('th', { className: 'col-data', textContent: 'Origem' }), el('th'))),
    tb));
}

// Cria a conta numa instância separada do Firebase, para o administrador não ser deslogado.
function senhaTemporaria() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const v = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(v, (n) => chars[n % chars.length]).join('');
}
let appSec = null;
$('#f-criar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target, errEl = $('#criar-erro'), okEl = $('#criar-ok');
  errEl.hidden = true; okEl.hidden = true;
  const nome = f.nome.value.trim(), email = f.email.value.trim().toLowerCase();
  if (!nome || !email) { errEl.textContent = 'Preencha nome e e-mail.'; errEl.hidden = false; return; }
  const btn = f.querySelector('button'); btn.disabled = true;
  try {
    if (!appSec) appSec = initializeApp(firebaseConfig, 'criacao-usuarios');
    let authSec;
    try { authSec = initializeAuth(appSec, { persistence: inMemoryPersistence }); } catch (e) { authSec = getAuth(appSec); }
    const senha = senhaTemporaria();
    const cred = await createUserWithEmailAndPassword(authSec, email, senha);
    await setDoc(doc(db, 'usuarios', cred.user.uid), {
      email, nome, status: 'aprovado', trocarSenha: true, criadoEm: serverTimestamp(), criadoPor: 'admin'
    });
    await signOut(authSec);
    okEl.replaceChildren(
      el('div', { textContent: `Usuário ${email} criado. Senha temporária:` }),
      el('div', { style: 'margin:6px 0' }, el('span', { className: 'senha-temp', textContent: senha })),
      el('div', { textContent: 'Anote agora: ela não aparece de novo. No primeiro login a pessoa vai criar a própria senha.' }));
    okEl.hidden = false; f.reset(); carregarUsuarios();
  } catch (e) {
    errEl.textContent = e.code === 'auth/email-already-in-use'
      ? 'Já existe uma conta com este e-mail. Se ela estiver pendente, aprove na lista acima.'
      : 'Não foi possível criar: ' + (e.message || e.code);
    errEl.hidden = false;
  } finally { btn.disabled = false; }
});

// ---------- dados ----------
async function carregarResumoAtual() {
  try {
    const m = await getDocFromServer(doc(db, 'relatorio', 'atual'));
    if (!m.exists()) { $('#dados-atuais').textContent = 'Dados publicados: nenhum ainda.'; return; }
    const r = m.data().resumo || {};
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
    await gravarRelatorio(db, validado.dados, validado.resumo, auth.currentUser.email);
    msg.className = 'msg msg-ok'; msg.textContent = 'Publicado. Quem abrir ou recarregar o relatório já vê os dados novos.';
    $('#json-colado').value = ''; $('#arquivo').value = ''; $('#previa').hidden = true; validado = null;
    carregarResumoAtual();
  } catch (e) {
    msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível publicar: ' + (e.message || e.code);
  } finally { msg.hidden = false; b.disabled = false; }
});
