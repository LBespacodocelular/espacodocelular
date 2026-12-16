// Página de administração: aprovação de cadastros, perfis e criação de usuários.
import { exigir, db, auth } from "./sessao.js?v=7";
import { PERFIS, PERFIL_PADRAO } from "./perfis.js?v=6";
import { firebaseConfig } from "./firebase-config.js?v=5";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getAuth, signOut, initializeAuth, inMemoryPersistence, createUserWithEmailAndPassword, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  collection, getDocsFromServer, getDoc, doc, setDoc, updateDoc, serverTimestamp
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
      if (PERFIS[selPerfil.value].porLoja || (PERFIS[u.perfil] && PERFIS[u.perfil].porLoja)) carregarUsuarios();
    };
    const celPerfil = el('td', {}, selPerfil);
    if (u.status !== 'pendente' && PERFIS[u.perfil] && PERFIS[u.perfil].porLoja) celPerfil.append(seletorLojas(u));
    const botao = (texto, status, cls) => {
      const b = el('button', { type: 'button', className: 'btn ' + (cls || ''), textContent: texto });
      b.onclick = async () => {
        b.disabled = true;
        const extra = status === 'aprovado' ? { perfil: selPerfil.value } : {};
        try {
          await updateDoc(doc(db, 'usuarios', u.uid), Object.assign({ status, alteradoEm: serverTimestamp() }, extra));
          // Na primeira aprovação, a pessoa recebe o e-mail para criar a senha.
          if (status === 'aprovado' && u.status === 'pendente' && u.email) {
            try { await enviarCriarSenha(u.email); aviso(`Acesso de ${u.email} liberado. Enviamos o e-mail para criar a senha.`); }
            catch (e2) { aviso(`Acesso liberado, mas o e-mail não foi enviado (${e2.code || e2.message}). Use "Reenviar e-mail de senha".`, true); }
          }
          carregarUsuarios();
        } catch (e) { alert('Não foi possível alterar: ' + e.message); b.disabled = false; }
      };
      return b;
    };
    if (u.status === 'pendente') acoes.append(botao('Aprovar', 'aprovado', 'btn-primario'), botao('Recusar', 'recusado', 'btn-perigo'));
    else if (u.status === 'aprovado') {
      const reenviar = el('button', { type: 'button', className: 'btn', textContent: 'Reenviar e-mail de senha', title: 'Manda de novo o link para a pessoa criar ou redefinir a senha' });
      reenviar.onclick = async () => {
        reenviar.disabled = true;
        try { await enviarCriarSenha(u.email); aviso(`E-mail de senha reenviado para ${u.email}.`); }
        catch (e) { aviso('Não foi possível enviar: ' + (e.code || e.message), true); }
        reenviar.disabled = false;
      };
      acoes.append(reenviar, botao('Bloquear', 'bloqueado', 'btn-perigo'));
    }
    else acoes.append(botao('Aprovar', 'aprovado'));
    let situacao = u.status;
    if (u.status === 'aprovado' && u.trocarSenha) situacao = 'aprovado';
    const selo = el('span', { className: 'selo selo-' + u.status, textContent: situacao });
    const obs = u.status === 'aprovado' && u.trocarSenha ? el('div', { className: 'sub', style: 'margin:2px 0 0', textContent: 'ainda não criou a própria senha' }) : '';
    tb.append(el('tr', {},
      el('td', {}, el('div', { textContent: u.nome || '—' }), el('div', { className: 'sub', style: 'margin:0', textContent: u.email || '' })),
      el('td', {}, selo, obs),
      celPerfil,
      el('td', { className: 'col-data', textContent: (u.criadoPor === 'admin' ? 'criado por você · ' : 'autocadastro · ') + quando(u.criadoEm) }),
      acoes));
  });
  alvo.replaceChildren(el('table', { className: 'tab' },
    el('thead', {}, el('tr', {}, el('th', { textContent: 'Pessoa' }), el('th', { textContent: 'Situação' }), el('th', { textContent: 'Perfil' }), el('th', { className: 'col-data', textContent: 'Origem' }), el('th'))),
    tb));
}

// Lojas do gerente: lista das lojas do Microvix (cadastro do coletor) com caixas de marcar.
let lojasCache = null;
async function listaLojas() {
  if (lojasCache) return lojasCache;
  try {
    const s = await getDoc(doc(db, 'faturamento', 'microvix', 'dias', '_lojas'));
    const l = s.exists() ? (JSON.parse(s.data().json).l || {}) : {};
    const nome = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
    lojasCache = Object.keys(l).map((k) => [k, nome(l[k])]).sort((a, b) => a[1].localeCompare(b[1]));
  } catch (e) { lojasCache = []; }
  return lojasCache;
}
function seletorLojas(u) {
  const atuais = new Set((u.lojas || []).map(String));
  const det = el('details', { className: 'sel-lojas' });
  const sum = el('summary', { textContent: atuais.size ? `Lojas (${atuais.size})` : 'Escolher lojas' });
  if (!atuais.size) sum.style.color = 'var(--color-bad)';
  const caixa = el('div', { style: 'display:flex;flex-direction:column;gap:3px;margin:6px 0;max-height:220px;overflow:auto;font-size:13px' });
  const salvar = el('button', { type: 'button', className: 'btn', textContent: 'Salvar lojas', style: 'padding:5px 10px;font-size:12px' });
  det.append(sum, caixa, salvar);
  det.addEventListener('toggle', async () => {
    if (!det.open || caixa.childElementCount) return;
    (await listaLojas()).forEach(([k, n]) => {
      const cb = el('input', { type: 'checkbox', value: k, checked: atuais.has(k) });
      caixa.append(el('label', { style: 'display:flex;gap:6px;align-items:center' }, cb, n));
    });
  });
  salvar.onclick = async () => {
    const lojas = Array.from(caixa.querySelectorAll('input:checked')).map((c) => c.value);
    salvar.disabled = true;
    try { await updateDoc(doc(db, 'usuarios', u.uid), { lojas, alteradoEm: serverTimestamp() }); aviso(`Lojas de ${u.email || u.nome} salvas (${lojas.length}).`); carregarUsuarios(); }
    catch (e) { aviso('Não foi possível salvar as lojas: ' + e.message, true); salvar.disabled = false; }
  };
  return det;
}

// E-mail "crie sua senha" (é o mesmo modelo do "esqueci minha senha", em português e com a logo).
async function enviarCriarSenha(email) {
  auth.languageCode = 'pt';
  await sendPasswordResetEmail(auth, email, { url: "https://lbespacodocelular.github.io/espacodocelular/" });
}

// Cria a conta numa instância separada do Firebase, para o administrador não ser deslogado.
// Senha provisória aleatória: ninguém precisa saber, a pessoa cria a dela pelo link do e-mail.
function senhaTemporaria() {
  const v = crypto.getRandomValues(new Uint32Array(6));
  return Array.from(v, (n) => n.toString(36)).join('') + 'Aa1!';
}
let appSec = null;
function aviso(texto, erro) {
  const m = $('#aviso-lista'); m.className = 'msg ' + (erro ? 'msg-erro' : 'msg-ok'); m.textContent = texto; m.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { m.hidden = true; }, 8000);
}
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
      email, nome, perfil: f.perfil.value, status: 'aprovado', trocarSenha: false, criadoEm: serverTimestamp(), criadoPor: 'admin'
    });
    await signOut(authSec);
    let enviado = true;
    try { await enviarCriarSenha(email); } catch (e2) { enviado = false; }
    okEl.textContent = enviado
      ? `Usuário ${email} criado. Enviamos o e-mail para ele criar a senha.`
      : `Usuário ${email} criado, mas o e-mail não foi enviado. Use "Reenviar e-mail de senha" na lista.`;
    okEl.hidden = false; f.reset(); opcoesPerfil(f.perfil, PERFIL_PADRAO); carregarUsuarios();
  } catch (e) {
    errEl.textContent = e.code === 'auth/email-already-in-use'
      ? 'Já existe uma conta com este e-mail. Se ela estiver pendente, aprove na lista acima.'
      : 'Não foi possível criar: ' + (e.message || e.code);
    errEl.hidden = false;
  } finally { btn.disabled = false; }
});

