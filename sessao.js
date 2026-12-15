// Sessão compartilhada pelas páginas internas: confere login, aprovação e perfil, e monta a barra do topo.
// O login em si (cadastro, senha, aprovação) acontece em index.html.
import { app, ADMIN_EMAIL } from "./firebase-config.js?v=5";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { getFirestore, doc, getDocFromServer, collection, query, where, getCountFromServer } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { AREAS, PERFIS, PERFIL_PADRAO } from "./perfis.js?v=5";

export const auth = getAuth(app);
auth.languageCode = 'pt';
export const db = getFirestore(app);

// Resolve quem é o usuário e o que ele pode fazer. Devolve null se não puder entrar no site.
export async function lerSessao(user) {
  if (!user) return null;
  const admin = (user.email || '').toLowerCase() === ADMIN_EMAIL && user.emailVerified;
  if (admin) {
    return { user, admin: true, perfil: 'editor_geral', nomePerfil: 'Administrador', ve: Object.keys(AREAS), edita: Object.keys(AREAS) };
  }
  const snap = await getDocFromServer(doc(db, 'usuarios', user.uid));
  if (!snap.exists()) return null;
  const u = snap.data();
  if (u.status !== 'aprovado' || u.trocarSenha) return null;
  const perfil = PERFIS[u.perfil] ? u.perfil : PERFIL_PADRAO;
  return { user, admin: false, perfil, nomePerfil: PERFIS[perfil].nome, ve: PERFIS[perfil].ve, edita: PERFIS[perfil].edita, nome: u.nome || '' };
}

// Barra do topo: logo, links para o que a pessoa pode acessar, e-mail e Sair.
export function montarBarra(s, ativa) {
  const el = document.getElementById('barra');
  if (!el) return;
  const links = [['inicio', 'Início', './']];
  Object.entries(AREAS).forEach(([k, a]) => { if (s.ve.includes(k)) links.push([k, a.nome, a.pagina]); });
  if (s.edita.length) links.push(['atualizar', 'Atualizar dados', 'atualizar.html']);
  if (s.admin) links.push(['admin', 'Administração', 'admin.html']);
  el.innerHTML = '';
  const marca = document.createElement('a'); marca.href = './'; marca.className = 'barra-marca';
  marca.innerHTML = '<img src="logo.png" alt="" width="30" height="30" style="border-radius:7px"><span>Espaço do Celular</span>';
  const nav = document.createElement('nav'); nav.className = 'barra-nav';
  links.forEach(([k, t, h]) => { const a = document.createElement('a'); a.href = h; a.textContent = t; a.dataset.link = k; if (k === ativa) a.setAttribute('aria-current', 'page'); nav.append(a); });
  const usu = document.createElement('div'); usu.className = 'barra-usu';
  const em = document.createElement('span'); em.textContent = s.user.email; em.title = s.nomePerfil;
  const sair = document.createElement('button'); sair.type = 'button'; sair.className = 'btn'; sair.textContent = 'Sair';
  sair.onclick = async () => { await signOut(auth); location.replace('./'); };
  usu.append(em, sair);
  el.append(marca, nav, usu);
  if (s.admin) contarPendentes().then((n) => {
    if (!n) return;
    const a = nav.querySelector('[data-link="admin"]');
    const b = document.createElement('span'); b.className = 'barra-badge'; b.textContent = n; b.title = n + ' cadastro(s) aguardando aprovação';
    a.append(b);
  });
}

// Quantos cadastros aguardam aprovação (conta no servidor, sem baixar a lista).
export async function contarPendentes() {
  try {
    const r = await getCountFromServer(query(collection(db, 'usuarios'), where('status', '==', 'pendente')));
    return r.data().count || 0;
  } catch (e) { return 0; }
}

// Para páginas internas: espera o login e exige uma permissão ('ver:financeiro', 'editar', 'admin').
// Sem permissão, volta para a tela inicial (que mostra login, pendência etc.).
export function exigir(permissao, ativa) {
  return new Promise((resolve) => {
    onAuthStateChanged(auth, async (user) => {
      let s = null;
      try { s = await lerSessao(user); } catch (e) { console.error(e); }
      const [tipo, area] = permissao.split(':');
      const ok = s && (
        (tipo === 'ver' && s.ve.includes(area)) ||
        (tipo === 'editar' && (area ? s.edita.includes(area) : s.edita.length > 0)) ||
        (tipo === 'admin' && s.admin));
      if (!ok) { location.replace('./'); return; }
      montarBarra(s, ativa);
      resolve(s);
    });
  });
}
