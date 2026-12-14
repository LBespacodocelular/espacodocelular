// Login, aprovação de usuários e carregamento dos dados do relatório.
import { app, ADMIN_EMAIL } from "./firebase-config.js?v=3";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, updatePassword, updateProfile, signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, doc, getDocFromServer, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { lerRelatorio } from "./dados.js?v=3";

const auth = getAuth(app);
auth.languageCode = 'pt';
const db = getFirestore(app);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
let nomeCadastro = '';

// ---------- telas ----------
function mostrar(estado, tela) {
  document.body.classList.remove('mostra-auth', 'mostra-relatorio');
  if (estado) document.body.classList.add(estado);
  if (tela) {
    $$('#tela-auth [data-tela]').forEach((s) => { s.hidden = s.dataset.tela !== tela; });
    $$('#tela-auth [data-erro], #tela-auth [data-ok]').forEach((m) => { if (!m.closest('[data-tela="erro"]')) m.hidden = true; });
    const f = $(`#tela-auth [data-tela="${tela}"] input`); if (f) setTimeout(() => f.focus(), 30);
  }
  const email = auth.currentUser ? auth.currentUser.email : '';
  $$('[data-email]').forEach((e) => { e.textContent = email; });
}
function carregando(texto) {
  document.body.classList.remove('mostra-auth', 'mostra-relatorio');
  $('#carregando-texto').textContent = texto || 'Carregando…';
}
function erro(form, texto) { const m = $('[data-erro]', form); m.textContent = texto; m.hidden = !texto; }
function ok(scope, texto) { const m = $('[data-ok]', scope); m.textContent = texto; m.hidden = !texto; }
function ocupado(form, sim) { $$('button', form).forEach((b) => { b.disabled = sim; }); }

const MSG = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/wrong-password': 'E-mail ou senha incorretos.',
  'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.',
  'auth/email-already-in-use': 'Já existe uma conta com este e-mail. Use "Esqueci minha senha" se precisar.',
  'auth/weak-password': 'Senha fraca. Use pelo menos 8 caracteres.',
  'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
  'auth/network-request-failed': 'Sem conexão com a internet.',
  'auth/user-disabled': 'Esta conta foi desativada.',
  'auth/requires-recent-login': 'Por segurança, entre de novo para trocar a senha.',
  'auth/operation-not-allowed': 'O login por e-mail e senha não está ativado no Firebase.',
  'permission-denied': 'Sem permissão para ver os dados. Fale com o administrador.'
};
const traduz = (e) => MSG[e && e.code] || ('Erro: ' + (e && (e.message || e.code) || e));
const ehAdmin = (u) => !!u && (u.email || '').toLowerCase() === ADMIN_EMAIL;

// ---------- navegação entre formulários ----------
$$('[data-ir]').forEach((b) => b.addEventListener('click', () => mostrar('mostra-auth', b.dataset.ir)));
$$('[data-acao="sair"]').forEach((b) => b.addEventListener('click', () => signOut(auth)));
$$('[data-acao="recarregar"]').forEach((b) => b.addEventListener('click', async () => {
  const u = auth.currentUser; if (!u) return location.reload();
  carregando('Verificando…');
  try { await u.reload(); await u.getIdToken(true); } catch (e) { }
  rota(auth.currentUser);
}));
$$('[data-acao="reenviar"]').forEach((b) => b.addEventListener('click', async () => {
  const sec = b.closest('[data-tela]');
  try { await sendEmailVerification(auth.currentUser); ok(sec, 'E-mail reenviado. Confira também a caixa de spam.'); }
  catch (e) { ok(sec, traduz(e)); }
}));

$('#f-login').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, '');
  const email = f.email.value.trim(), senha = f.senha.value;
  if (!email || !senha) return erro(f, 'Preencha e-mail e senha.');
  ocupado(f, true);
  try { await signInWithEmailAndPassword(auth, email, senha); f.reset(); }
  catch (e) { erro(f, traduz(e)); }
  finally { ocupado(f, false); }
});

$('#f-cadastro').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, '');
  const nome = f.nome.value.trim(), email = f.email.value.trim(), s1 = f.senha.value, s2 = f.senha2.value;
  if (!nome || !email) return erro(f, 'Preencha nome e e-mail.');
  if (s1.length < 8) return erro(f, 'A senha precisa ter pelo menos 8 caracteres.');
  if (s1 !== s2) return erro(f, 'As senhas não conferem.');
  ocupado(f, true); nomeCadastro = nome;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, s1);
    try { await updateProfile(cred.user, { displayName: nome }); } catch (e) { }
    f.reset();
  } catch (e) { erro(f, traduz(e)); nomeCadastro = ''; }
  finally { ocupado(f, false); }
});

$('#f-esqueci').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, ''); ok(f, '');
  const email = f.email.value.trim();
  if (!email) return erro(f, 'Informe o e-mail.');
  ocupado(f, true);
  try { await sendPasswordResetEmail(auth, email); ok(f, 'Se houver uma conta com este e-mail, o link chegará em instantes. Confira também o spam.'); }
  catch (e) { erro(f, traduz(e)); }
  finally { ocupado(f, false); }
});

$('#f-trocar').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, '');
  const s1 = f.senha.value, s2 = f.senha2.value;
  if (s1.length < 8) return erro(f, 'A senha precisa ter pelo menos 8 caracteres.');
  if (s1 !== s2) return erro(f, 'As senhas não conferem.');
  ocupado(f, true);
  try {
    const u = auth.currentUser;
    await updatePassword(u, s1);
    await updateDoc(doc(db, 'usuarios', u.uid), { trocarSenha: false, senhaDefinidaEm: serverTimestamp() });
    f.reset(); rota(u);
  } catch (e) {
    erro(f, traduz(e));
    if (e.code === 'auth/requires-recent-login') setTimeout(() => signOut(auth), 2500);
  } finally { ocupado(f, false); }
});

// ---------- decide o que cada usuário vê ----------
async function rota(user) {
  if (!user) { mostrar('mostra-auth', 'login'); return; }
  carregando('Verificando acesso…');
  try {
    if (ehAdmin(user)) {
      if (!user.emailVerified) {
        if (!sessionStorage.getItem('verif-enviado')) {
          try { await sendEmailVerification(user); sessionStorage.setItem('verif-enviado', '1'); } catch (e) { }
        }
        mostrar('mostra-auth', 'verificar'); return;
      }
      return abrirRelatorio(user, true);
    }
    const ref = doc(db, 'usuarios', user.uid);
    let snap = await getDocFromServer(ref);
    if (!snap.exists()) {
      // Primeiro acesso de quem se cadastrou sozinho: entra como pendente.
      await setDoc(ref, {
        email: user.email, nome: nomeCadastro || user.displayName || '', status: 'pendente',
        trocarSenha: false, criadoEm: serverTimestamp(), criadoPor: 'proprio'
      });
      nomeCadastro = '';
      snap = await getDocFromServer(ref);
    }
    const u = snap.data();
    if (u.status === 'pendente') return mostrar('mostra-auth', 'pendente');
    if (u.status !== 'aprovado') return mostrar('mostra-auth', 'recusado');
    if (u.trocarSenha) return mostrar('mostra-auth', 'trocar');
    return abrirRelatorio(user, false);
  } catch (e) {
    console.error(e);
    $('[data-tela="erro"] [data-erro]').textContent = traduz(e);
    mostrar('mostra-auth', 'erro');
  }
}

async function abrirRelatorio(user, admin) {
  carregando('Carregando dados…');
  const r = await lerRelatorio(db);
  $('#usuario-email').textContent = user.email;
  $('#link-admin').hidden = !admin;
  if (!r || !Array.isArray(r.dados.receber)) {
    $('[data-tela="erro"] [data-erro]').textContent = r
      ? (admin ? 'Os dados publicados estão no formato antigo. Abra a Administração e publique o arquivo no formato novo (faturas, receber e saldos).' : 'Os dados estão sendo atualizados. Tente de novo em instantes.')
      : admin
      ? 'Ainda não há dados publicados. Abra a Administração e importe o arquivo de dados.'
      : 'Ainda não há dados publicados. Tente mais tarde.';
    mostrar('mostra-auth', 'erro');
    if (admin) location.href = 'admin.html';
    return;
  }
  // Mostra a página antes de desenhar, para os gráficos medirem a largura certa.
  mostrar('mostra-relatorio');
  window.dash.carregar(r.dados);
  rodape(r);
}

function rodape(r) {
  const d = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
  const res = r.meta.resumo || {};
  const quando = r.meta.atualizadoEm && r.meta.atualizadoEm.toDate ? r.meta.atualizadoEm.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  $('#ec-foot').textContent =
    `Contas a pagar: baixas de ${d(res.baixa_ini)} a ${d(res.baixa_fim)} · ` +
    `Contas a receber: vencimentos de ${d(res.venc_ini)} a ${d(res.venc_fim)} · ` +
    `Saldos Santander em ${d(res.saldo_data)} · Dados publicados em ${quando}.`;
}

onAuthStateChanged(auth, rota);
