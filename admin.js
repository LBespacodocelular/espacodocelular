// Página de administração: aprovação de cadastros, perfis e criação de usuários.
import { exigir, db } from "./sessao.js?v=4";
import { PERFIS, PERFIL_PADRAO } from "./perfis.js?v=4";
import { firebaseConfig } from "./firebase-config.js?v=4";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth, signOut, initializeAuth, inMemoryPersistence, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  collection, getDocsFromServer, doc, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const $ = (s) => document.querySelector(s);
const quando = (ts) => ts && ts.toDate ? ts.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const el = (tag, attrs = {}, ...filhos) => { const e = document.createElement(tag); Object.assign(e, attrs); e.append(...filhos); return e; };
const opcoesPerfil = (sel, atual) => { sel.replaceChildren(...Object.entries(PERFIS).map(([k, p]) => el('option', { value: k, textContent: p.nome, selected: k === atual }))); return sel; };

await exigir('admin', 'admin');
opcoesPerfil($('#f-criar .sel-perfil'), PERFIL_PADRAO);
document.body.classList.add('mostra-pagina');
carregarUsuarios();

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
    const selPerfil = opcoesPerfil(el('select', { title: 'Perfil' }), PERFIS[u.perfil] ? u.perfil : PERFIL_PADRAO);
    if (u.status !== 'pendente') selPerfil.onchange = async () => {
      selPerfil.disabled = true;
      try { await updateDoc(doc(db, 'usuarios', u.uid), { perfil: selPerfil.value, alteradoEm: serverTimestamp() }); }
      catch (e) { alert('Não foi possível trocar o perfil: ' + e.message); }
      selPerfil.disabled = false;
    };
    const botao = (texto, status, cls) => {
      const b = el('button', { type: 'button', className: 'btn ' + (cls || ''), textContent: texto });
      b.onclick = async () => {
        b.disabled = true;
        const extra = status === 'aprovado' ? { perfil: selPerfil.value } : {};
        try { await updateDoc(doc(db, 'usuarios', u.uid), Object.assign({ status, alteradoEm: serverTimestamp() }, extra)); carregarUsuarios(); }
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
      el('td', {}, selPerfil),
      el('td', { className: 'col-data', textContent: (u.criadoPor === 'admin' ? 'criado por você · ' : 'autocadastro · ') + quando(u.criadoEm) }),
      acoes));
  });
  alvo.replaceChildren(el('table', { className: 'tab' },
    el('thead', {}, el('tr', {}, el('th', { textContent: 'Pessoa' }), el('th', { textContent: 'Situação' }), el('th', { textContent: 'Perfil' }), el('th', { className: 'col-data', textContent: 'Origem' }), el('th'))),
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
      email, nome, perfil: f.perfil.value, status: 'aprovado', trocarSenha: true, criadoEm: serverTimestamp(), criadoPor: 'admin'
    });
    await signOut(authSec);
    okEl.replaceChildren(
      el('div', { textContent: `Usuário ${email} criado. Senha temporária:` }),
      el('div', { style: 'margin:6px 0' }, el('span', { className: 'senha-temp', textContent: senha })),
      el('div', { textContent: 'Anote agora: ela não aparece de novo. No primeiro login a pessoa vai criar a própria senha.' }));
    okEl.hidden = false; f.reset(); opcoesPerfil(f.perfil, PERFIL_PADRAO); carregarUsuarios();
  } catch (e) {
    errEl.textContent = e.code === 'auth/email-already-in-use'
      ? 'Já existe uma conta com este e-mail. Se ela estiver pendente, aprove na lista acima.'
      : 'Não foi possível criar: ' + (e.message || e.code);
    errEl.hidden = false;
  } finally { btn.disabled = false; }
});

