// Login, aprovação de usuários e carregamento dos dados do relatório.
import { app, ADMIN_EMAIL, AVISO_CADASTRO_URL } from "./firebase-config.js?v=5";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, updatePassword, updateProfile, signOut
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import {
  getFirestore, doc, getDocFromServer, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { lerSessao, montarBarra, contarPendentes } from "./sessao.js?v=33";
import { AREAS } from "./perfis.js?v=12";
import { lerMeta as lerMetaArea } from "./dados.js?v=5";
import { faltas, conferirNoLogin, precisaTrocar, trocarSenha, diasRestantes, PRAZO_DIAS, HISTORICO, LISTA_ESPECIAIS } from "./senha.js?v=1";

const auth = getAuth(app);
auth.languageCode = 'pt';
const db = getFirestore(app);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
let nomeCadastro = '';
let cadastroAgora = false;
let senhaDigitada = '';          // usada só para conferir o histórico logo após o login; apagada em seguida
let modoTroca = '';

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
  senhaDigitada = senha;
  try { await signInWithEmailAndPassword(auth, email, senha); f.reset(); }
  catch (e) { senhaDigitada = ''; erro(f, traduz(e)); }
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

// Tela de troca de senha. Modos: 'primeiro' (senha temporária), 'vencida' (passou de 45 dias),
// 'repetida' (voltou a uma senha antiga pelo link do e-mail) e 'voluntaria' (pelo link "Trocar senha" da barra).
const TEXTO_TROCA = {
  primeiro: ['Crie sua senha', 'É o seu primeiro acesso. Troque a senha temporária por uma senha só sua.'],
  vencida: ['Sua senha venceu', `Por segurança, a senha vale ${PRAZO_DIAS} dias. Crie uma nova senha para continuar.`],
  repetida: ['Crie uma nova senha', `A senha usada é igual a uma das suas últimas ${HISTORICO}. Crie uma senha diferente para continuar.`],
  voluntaria: ['Trocar senha', 'Informe a senha atual e a nova senha.'],
};
function mostrarTrocar(modo) {
  modoTroca = modo;
  const sec = $('[data-tela="trocar"]'), [t, p] = TEXTO_TROCA[modo] || TEXTO_TROCA.voluntaria;
  $('h1', sec).textContent = t; $('.auth-sub', sec).textContent = p;
  const pedeAtual = modo === 'voluntaria' || modo === 'vencida' || modo === 'repetida';
  $('[data-atual]', sec).hidden = !pedeAtual; $('#f-trocar').atual.required = pedeAtual;
  $('[data-cancelar]', sec).hidden = modo !== 'voluntaria';
  $('[data-regra]', sec).textContent = `A senha precisa ter pelo menos 8 caracteres, com letra minúscula, letra maiúscula, número e caractere especial (${LISTA_ESPECIAIS}). Não pode repetir nenhuma das últimas ${HISTORICO} e vale ${PRAZO_DIAS} dias.`;
  mostrar('mostra-auth', 'trocar');
}
$('#f-trocar').senha.addEventListener('input', (e) => { const f = faltas(e.target.value); $('[data-falta]').textContent = e.target.value && f.length ? 'Falta: ' + f.join(', ') + '.' : ''; });
$('[data-cancelar]').addEventListener('click', () => { history.replaceState(null, '', location.pathname); rota(auth.currentUser); });

$('#f-trocar').addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; erro(f, '');
  const atual = f.atual.value, s1 = f.senha.value, s2 = f.senha2.value;
  const fl = faltas(s1);
  if (fl.length) return erro(f, 'A nova senha precisa ter ' + fl.join(', ') + '.');
  if (s1 !== s2) return erro(f, 'As senhas não conferem.');
  if (!$('[data-atual]').hidden && !atual) return erro(f, 'Informe a senha atual.');
  ocupado(f, true);
  try {
    const u = auth.currentUser;
    await trocarSenha(db, u, $('[data-atual]').hidden ? '' : atual, s1);
    if (modoTroca === 'primeiro') await updateDoc(doc(db, 'usuarios', u.uid), { trocarSenha: false, senhaDefinidaEm: serverTimestamp() });
    else try { await updateDoc(doc(db, 'usuarios', u.uid), { senhaDefinidaEm: serverTimestamp() }); } catch (e) { /* admin não tem cadastro */ }
    f.reset(); history.replaceState(null, '', location.pathname); rota(u);
  } catch (e) {
    erro(f, e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password' ? 'Senha atual incorreta.'
      : e.code === 'auth/password-does-not-meet-requirements' ? 'A nova senha não atende às regras de segurança.' : (e.code ? traduz(e) : e.message));
    if (e.code === 'auth/requires-recent-login') setTimeout(() => signOut(auth), 2500);
  } finally { ocupado(f, false); }
});

// Depois de liberado: confere validade e histórico da senha antes de abrir o site.
async function conferirSenha(user) {
  let motivo = '';
  if (senhaDigitada) { const s = senhaDigitada; senhaDigitada = ''; motivo = await conferirNoLogin(db, user, s); }
  else motivo = await precisaTrocar(user);
  if (motivo) { mostrarTrocar(motivo); return false; }
  if (location.hash === '#trocar-senha') { mostrarTrocar('voluntaria'); return false; }
  return true;
}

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
      if (!(await conferirSenha(user))) return;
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
    if (u.trocarSenha) { senhaDigitada = ''; return mostrarTrocar('primeiro'); }
    if (!(await conferirSenha(user))) return;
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
  const envia = ses.edita.filter((k) => AREAS[k].envio && k !== 'faturamento');   // Faturamento vem sozinho do Microvix (o CSV é exceção)
  if (envia.length) card('atualizar', 'Atualizar dados', 'Enviar os arquivos do dia: ' + envia.map((k) => AREAS[k].nome).join(' e ') + '.', 'atualizar.html');
  if (ses.admin) {
    const c = card('admin', 'Administração', 'Aprovar cadastros, criar usuários e definir perfis.', 'admin.html', ' ');
    contarPendentes().then((n) => { const q = c.querySelector('.quando'); q.textContent = n ? `${n} cadastro(s) aguardando aprovação` : 'Nenhum cadastro aguardando.'; if (n) q.classList.add('alerta'); });
  }
  $('#cards').replaceChildren(...cards);
  $('#perfil-txt').textContent = 'Seu acesso: ' + ses.nomePerfil;
  diasRestantes(user).then((d) => { if (d != null && d <= 7) $('#perfil-txt').textContent += ` · sua senha vence em ${Math.max(d, 0)} dia(s): troque em "Trocar senha" no topo.`; });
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
  if (area === 'estoque') return 'Atualizado automaticamente do Microvix, toda noite.';
  if (area === 'netplace') return 'Atualizado automaticamente do Microvix, de hora em hora.';
  if (area === 'conferencia') return 'PDFs lidos automaticamente a cada 10 minutos.';
  try {
    const m = await lerMetaArea(db, area);
    if (!m) return 'Ainda sem dados publicados.';
    const t = m.atualizadoEm && m.atualizadoEm.toDate ? m.atualizadoEm.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    return t ? 'Atualizado em ' + t : 'Dados publicados.';
  } catch (e) { return ''; }
}

onAuthStateChanged(auth, rota);
