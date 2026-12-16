// Login, aprovação de usuários e carregamento dos dados do relatório.
import { app, ADMIN_EMAIL, AVISO_CADASTRO_URL } from "./firebase-config.js?v=5";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, updatePassword, updateProfile, signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, doc, getDocFromServer, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { lerSessao, montarBarra, contarPendentes } from "./sessao.js?v=7";
import { AREAS } from "./perfis.js?v=6";
import { lerMeta as lerMetaArea } from "./dados.js?v=5";

const auth = getAuth(app);
auth.languageCode = 'pt';
const db = getFirestore(app);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
let nomeCadastro = '';
let cadastroAgora = false;

// Senha provisória aleatória: ninguém precisa saber. A senha de verdade é criada pelo link do e-mail.
const senhaProvisoria = () => { const v = crypto.getRandomValues(new Uint32Array(6)); return Array.from(v, (n) => n.toString(36)).join('') + 'Aa1!'; };

// ---------- telas ----------
function mostrar(estado, tela) {
  document.body.classList.remove('mostra-auth', 'mostra-relatorio', 'mostra-inicio');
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
  document.body.classList.remove('mostra-auth', 'mostra-relatorio', 'mostra-inicio');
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
  const nome = f.nome.value.trim(), email = f.email.value.trim();
  if (!nome || !email) return erro(f, 'Preencha nome e e-mail.');
  ocupado(f, true); nomeCadastro = nome; cadastroAgora = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, senhaProvisoria());
    try { await updateProfile(cred.user, { displayName: nome }); } catch (e) { }
    f.reset();
  } catch (e) { erro(f, e.code === 'auth/email-already-in-use' ? 'Este e-mail já tem acesso solicitado ou liberado. Se já foi aprovado, use "Esqueci minha senha" para criar sua senha.' : traduz(e)); nomeCadastro = ''; cadastroAgora = false; }
  finally { ocupado(f, false); }
});

$('#f-esqueci').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, ''); ok(f, '');
  const email = f.email.value.trim();
  if (!email) return erro(f, 'Informe o e-mail.');
  ocupado(f, true);
  try { await sendPasswordResetEmail(auth, email, { url: "https://lbespacodocelular.github.io/espacodocelular/" }); ok(f, 'Se houver uma conta com este e-mail, o link chegará em instantes. Confira também o spam.'); }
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
  if (!user) { if (!document.querySelector('[data-tela="cadastrado"]').hidden && document.body.classList.contains('mostra-auth')) return; mostrar('mostra-auth', 'login'); return; }
  carregando('Verificando acesso…');
  try {
    if (ehAdmin(user)) {
      if (!user.emailVerified) {
        if (!sessionStorage.getItem('verif-enviado')) {
          try { await sendEmailVerification(user); sessionStorage.setItem('verif-enviado', '1'); } catch (e) { }
        }
        mostrar('mostra-auth', 'verificar'); return;
      }
      return abrirInicio(user);
    }
    const ref = doc(db, 'usuarios', user.uid);
    let snap = await getDocFromServer(ref);
    if (!snap.exists()) {
      // Primeiro acesso de quem se cadastrou sozinho: entra como pendente.
      await setDoc(ref, {
        email: user.email, nome: nomeCadastro || user.displayName || '', status: 'pendente',
        trocarSenha: false, criadoEm: serverTimestamp(), criadoPor: 'proprio'
      });
      const nomeAviso = nomeCadastro || user.displayName || '';
      nomeCadastro = '';
      if (cadastroAgora) {
        // Avisa o administrador por e-mail e encerra a sessão: a senha só é criada depois da aprovação.
        cadastroAgora = false;
        avisarCadastro(nomeAviso, user.email);
        $('[data-cad-email]').textContent = user.email;
        await signOut(auth);
        mostrar('mostra-auth', 'cadastrado');
        return;
      }
      snap = await getDocFromServer(ref);
    }
    const u = snap.data();
    if (u.status === 'pendente') return mostrar('mostra-auth', 'pendente');
    if (u.status !== 'aprovado') return mostrar('mostra-auth', 'recusado');
    if (u.trocarSenha) return mostrar('mostra-auth', 'trocar');
    return abrirInicio(user);
  } catch (e) {
    console.error(e);
    $('[data-tela="erro"] [data-erro]').textContent = traduz(e);
    mostrar('mostra-auth', 'erro');
  }
}

// Tela de boas-vindas: um cartão para cada área que o perfil pode acessar.
async function abrirInicio(user) {
  carregando('Carregando…');
  const ses = await lerSessao(user);
  if (!ses) { $('[data-tela="erro"] [data-erro]').textContent = 'Seu acesso não está liberado. Fale com o administrador.'; mostrar('mostra-auth', 'erro'); return; }
  montarBarra(ses, 'inicio');
  const primeiro = (ses.nome || '').trim().split(' ')[0];
  $('#boas-vindas').textContent = primeiro ? `Bem-vindo, ${primeiro}` : 'Bem-vindo';
  const cards = [];
  const card = (cls, titulo, texto, href, extra) => {
    const a = document.createElement('a'); a.className = 'inicio-card ' + cls; a.href = href;
    const h = document.createElement('h2'); h.textContent = titulo;
    const p = document.createElement('p'); p.textContent = texto;
    a.append(h, p);
    if (extra) { const q = document.createElement('p'); q.className = 'quando'; q.textContent = extra; a.append(q); }
    cards.push(a); return a;
  };
  for (const k of Object.keys(AREAS)) {
    if (!ses.ve.includes(k) || AREAS[k].previa) continue;
    const c = card(k, AREAS[k].nome, AREAS[k].descricao, AREAS[k].pagina, 'Verificando atualização…');
    lerMeta(k).then((t) => { c.querySelector('.quando').textContent = t; });
  }
  const envia = ses.edita.filter((k) => k !== 'faturamento' && k !== 'metas');   // Faturamento e Metas são atualizados sozinhos
  if (envia.length) card('atualizar', 'Atualizar dados', 'Enviar os arquivos do dia: ' + envia.map((k) => AREAS[k].nome).join(' e ') + '.', 'atualizar.html');
  if (ses.admin) {
    const c = card('admin', 'Administração', 'Aprovar cadastros, criar usuários e definir perfis.', 'admin.html', ' ');
    contarPendentes().then((n) => { const q = c.querySelector('.quando'); q.textContent = n ? `${n} cadastro(s) aguardando aprovação` : 'Nenhum cadastro aguardando.'; if (n) q.classList.add('alerta'); });
  }
  $('#cards').replaceChildren(...cards);
  $('#perfil-txt').textContent = 'Seu perfil: ' + ses.nomePerfil;
  document.body.classList.add('mostra-inicio');
}

function avisarCadastro(nome, email) {
  if (!AVISO_CADASTRO_URL) return;
  try {
    fetch(AVISO_CADASTRO_URL, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ nome: String(nome).slice(0, 80), email: String(email).slice(0, 120) }) }).catch(() => {});
  } catch (e) { }
}

async function lerMeta(area) {
  if (area === 'faturamento' || area === 'metas') return 'Atualizado automaticamente do Microvix, de hora em hora.';
  try {
    const m = await lerMetaArea(db, area);
    if (!m) return 'Ainda sem dados publicados.';
    const t = m.atualizadoEm && m.atualizadoEm.toDate ? m.atualizadoEm.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    return t ? 'Atualizado em ' + t : 'Dados publicados.';
  } catch (e) { return ''; }
}

onAuthStateChanged(auth, rota);
