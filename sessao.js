// Sessão compartilhada pelas páginas internas: confere login, aprovação e perfil, e monta a barra do topo.
// O login em si (cadastro, senha, aprovação) acontece em index.html.
import { app, ADMIN_EMAIL } from "./firebase-config.js?v=5";
import { getAuth, initializeAuth, browserSessionPersistence, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocFromServer, setDoc, updateDoc, deleteField, FieldPath, collection, query, where, getCountFromServer } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { AREAS, acessoDe } from "./perfis.js?v=12";
import { precisaTrocar } from "./senha.js?v=1";

// Login só vale enquanto a aba/janela estiver aberta: fechou o navegador, precisa entrar de novo.
function criarAuth() {
  try { return initializeAuth(app, { persistence: browserSessionPersistence }); } catch (e) { return getAuth(app); }
}
export const auth = criarAuth();
auth.languageCode = 'pt';
export const db = getFirestore(app);

// Resolve quem é o usuário e o que ele pode fazer. Devolve null se não puder entrar no site.
export async function lerSessao(user) {
  if (!user) return null;
  const admin = (user.email || '').toLowerCase() === ADMIN_EMAIL && user.emailVerified;
  if (admin) {
    return { user, admin: true, perfil: 'editor_geral', nomePerfil: 'Administrador', ve: Object.keys(AREAS), edita: Object.keys(AREAS).filter((k) => !AREAS[k].soLeitura), todasLojas: true, lojas: [] };
  }
  const snap = await getDocFromServer(doc(db, 'usuarios', user.uid));
  if (!snap.exists()) return null;
  const u = snap.data();
  if (u.status !== 'aprovado' || u.trocarSenha) return null;
  const ac = acessoDe(u);   // permissões tela por tela (ou o perfil antigo, convertido)
  return { user, admin: false, perfil: u.perfil || '', nomePerfil: ac.nome, ve: ac.ve, edita: ac.edita, nome: u.nome || '', todasLojas: ac.todasLojas, lojas: ac.todasLojas ? [] : ac.lojas };
}

// Barra do topo: logo, links para o que a pessoa pode acessar, e-mail e Sair.
export function montarBarra(s, ativa) {
  const el = document.getElementById('barra');
  if (!el) return;
  const links = [['inicio', 'Início', './']];
  Object.entries(AREAS).forEach(([k, a]) => { if (s.ve.includes(k) && (!a.previa || k === ativa)) links.push([k, a.nome, a.pagina]); });
  if (s.edita.some((k) => AREAS[k].envio)) links.push(['atualizar', 'Atualizar dados', 'atualizar.html']);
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
  const ts = document.createElement('a'); ts.href = './#trocar-senha'; ts.textContent = 'Trocar senha'; ts.style.cssText = 'color:inherit;font-size:13px';
  usu.append(em, ts, sair);
  el.append(marca, nav, usu);
  import('./notificacoes.js?v=5').then((m) => m.iniciarNotificacoes(el, usu, s.user)).catch((e) => console.error('notificações', e));   // sininho (28/12)
  vigiarInatividade();
  medirTopo(el);
  // 31/12: selos com o número de avisos pendentes no menu (Faturamento: descontos + PayJoy; Financeiro: devoluções + caixa)
  // e nos cartões dos relatórios (data-selo). O mesmo número do sininho: ao auditar num lugar, some de todos.
  const lf = nav.querySelector('[data-link="faturamento"]'), lfi = nav.querySelector('[data-link="financeiro"]');
  if (lf) lf.dataset.selo = 'descontos payjoy'; if (lfi) lfi.dataset.selo = 'devolucoes caixa';
  if (s.ve.includes('faturamento')) { avisarDescontos(el, nav, s.user.uid); avisarPayjoy(el, s.user.uid); }
  if (s.ve.includes('financeiro')) { avisarDevolucoes(el); avisarCaixa(el); }
  // Exportar para Excel em todas as páginas de relatório
  if (!['admin', 'atualizar', 'inicio'].includes(ativa) && !document.querySelector('script[data-excel]')) {
    const sc = document.createElement('script'); sc.src = 'excel.js?v=4'; sc.dataset.excel = '1'; document.head.append(sc);
  }
  if (s.admin) contarPendentes().then((n) => {
    if (!n) return;
    const a = nav.querySelector('[data-link="admin"]');
    const b = document.createElement('span'); b.className = 'barra-badge'; b.textContent = n; b.title = n + ' cadastro(s) aguardando aprovação';
    a.append(b);
  });
}

// Cabeçalho fixo: mede a barra do topo e a faixa de filtros de cada página (marcada com data-fixo)
// e publica as alturas em --barra-h e --topo-h, usadas para prender filtros e títulos das tabelas ao rolar.
function medirTopo(barra) {
  if (medirTopo.ok) return; medirTopo.ok = true;
  const raiz = document.documentElement.style;
  const medir = () => {
    const b = barra.offsetHeight || 0, f = document.querySelector('[data-fixo]');
    raiz.setProperty('--barra-h', b + 'px');
    raiz.setProperty('--topo-h', (b + (f ? f.offsetHeight : 0)) + 'px');
  };
  medir();
  if (window.ResizeObserver) { const ro = new ResizeObserver(medir); ro.observe(barra); const f = document.querySelector('[data-fixo]'); if (f) ro.observe(f); }
  addEventListener('resize', medir);
}

// Sai sozinho depois de 60 minutos sem uso (mouse, teclado, toque ou rolagem).
const LIMITE_INATIVO = 60 * 60 * 1000;
function vigiarInatividade() {
  if (vigiarInatividade.ok) return; vigiarInatividade.ok = true;
  let ultimo = Date.now();
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, () => { ultimo = Date.now(); }, { passive: true }));
  const conferir = async () => {
    if (Date.now() - ultimo < LIMITE_INATIVO) return;
    try { await signOut(auth); } catch (e) { /* segue */ }
    location.replace('./');
  };
  setInterval(conferir, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conferir(); });
}

// Aviso de descontos acima do limite (Telefonia), calculado pelo coletor do Microvix.
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// Auditoria dos alertas: cada usuário marca as vendas que já auditou. Fica no cadastro dele
// (usuarios/{uid}/seguranca/alertas), não no navegador: marcar não some com o aviso dos outros
// e vale em qualquer computador. Chave de cada venda: "AAAA-MM-DD|identificador|ordem".
const AUD = { uid: null, v: {}, pronto: null };
function carregarAuditoria(uid) {
  if (AUD.pronto && AUD.uid === uid) return AUD.pronto;
  AUD.uid = uid;
  try { localStorage.removeItem('alertasVistos'); } catch (e) { /* era compartilhado por todos do navegador */ }
  AUD.pronto = getDoc(doc(db, 'usuarios', uid, 'seguranca', 'alertas'))
    .then((d) => { AUD.v = d.exists() ? (d.data().v || {}) : {}; dispatchEvent(new Event('auditoria-alertas')); })
    .catch(() => { AUD.v = {}; });
  return AUD.pronto;
}
async function salvarAuditoria() {
  const lim = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10);       // guarda 40 dias
  Object.keys(AUD.v).forEach((k) => { if (k.slice(0, 10) < lim) delete AUD.v[k]; });
  try { await setDoc(doc(db, 'usuarios', AUD.uid, 'seguranca', 'alertas'), { v: AUD.v, em: new Date() }); }
  catch (e) { console.error('auditoria', e); }
  dispatchEvent(new Event('auditoria-alertas'));
}
window.auditoriaAlertas = {
  pronto: () => AUD.pronto || Promise.resolve(),
  auditado: (chave) => !!AUD.v[chave],
  marcar: (chaves, sim = true) => { chaves.forEach((k) => { if (sim) AUD.v[k] = 1; else delete AUD.v[k]; }); return salvarAuditoria(); }
};

// Auditoria PayJoy: COMPARTILHADA. Auditado = corrigido para todos: a venda passa a contar como "com as duas notas"
// e sai do aviso de todos os usuários. Fica em faturamento/payjoy/auditoria/{AAAA-MM} = { v: { chave: { q: e-mail, em: data } } },
// com o mês da chave (a chave começa pelo dia da venda). Marcações antigas, que eram só do usuário, são levadas para cá uma vez.
const PJA = { v: {}, meses: {} };
async function pjaCarregar(meses) {
  meses.forEach((m) => { if (!PJA.meses[m]) PJA.meses[m] = getDoc(doc(db, 'faturamento', 'payjoy', 'auditoria', m))
    .then((d) => { if (d.exists()) Object.assign(PJA.v, d.data().v || {}); }).catch(() => { delete PJA.meses[m]; }); });
  await Promise.all(meses.map((m) => PJA.meses[m]));
  await AUD.pronto;
  const antigas = Object.keys(AUD.v).filter((k) => k.includes('|pj|') && meses.includes(k.slice(0, 7)) && !PJA.v[k]);
  if (antigas.length) await pjaMarcar(antigas, true);
}
async function pjaMarcar(chaves, sim = true) {
  const quem = (auth.currentUser && auth.currentUser.email) || '', em = new Date().toISOString();
  const por = {}; chaves.forEach((k) => { (por[k.slice(0, 7)] = por[k.slice(0, 7)] || []).push(k); });
  try {
    await Promise.all(Object.entries(por).map(([m, ks]) => {
      const ref = doc(db, 'faturamento', 'payjoy', 'auditoria', m);
      if (sim) { const v = {}; ks.forEach((k) => { v[k] = { q: quem, em }; }); return setDoc(ref, { v }, { merge: true }); }
      const args = []; ks.forEach((k) => { args.push(new FieldPath('v', k), deleteField()); });
      return updateDoc(ref, ...args);
    }));
    chaves.forEach((k) => { if (sim) PJA.v[k] = { q: quem, em }; else delete PJA.v[k]; });
  } catch (e) { console.error('auditoria PayJoy', e); alert('Não foi possível gravar a auditoria PayJoy. Confira as regras do Firestore (faturamento/payjoy/auditoria).'); }
  dispatchEvent(new Event('auditoria-payjoy'));
}
window.auditoriaPayjoy = {
  carregar: (meses) => pjaCarregar(meses),
  auditado: (k) => !!PJA.v[k],
  info: (k) => PJA.v[k] || null,
  marcar: (chaves, sim = true) => pjaMarcar(chaves, sim)
};

// Selos de contagem (31/12): data-selo="chave [chave…]" em qualquer elemento (link do menu, cartão de relatório).
// No cartão, o número vai ao lado do título (<b>). Chaves: descontos, payjoy, devolucoes, caixa.
const SELOS = {};
const SELO_TXT = { descontos: 'desconto(s) acima do limite hoje para auditar', payjoy: 'venda(s) PayJoy com erro para auditar', devolucoes: 'devolução(ões) de ontem com faturas a cancelar', caixa: 'loja(s) com diferença no caixa de ontem' };
function pintarSelo(el) {
  const ks = el.dataset.selo.split(' ').filter(Boolean), n = ks.reduce((a, k) => a + (SELOS[k] || 0), 0);
  const alvo = el.matches('a') && el.querySelector(':scope > b') ? el.querySelector(':scope > b') : el;
  let b = alvo.querySelector(':scope > .selo-cont');
  if (!n) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'barra-badge selo-cont'; alvo.append(b); }
  b.textContent = n; b.title = ks.filter((k) => SELOS[k]).map((k) => SELOS[k] + ' ' + SELO_TXT[k]).join(' · ');
}
function selo(chave, n) { SELOS[chave] = n; document.querySelectorAll('[data-selo]').forEach((el) => { if (el.dataset.selo.split(' ').includes(chave)) pintarSelo(el); }); }
window.selosAvisos = { pintar: () => document.querySelectorAll('[data-selo]').forEach(pintarSelo), valor: (k) => SELOS[k] || 0 };

async function avisarDescontos(barra, nav, uid) {
  try {
    const [snap] = await Promise.all([getDoc(doc(db, 'faturamento', 'microvix', 'dias', '_alertas')), carregarAuditoria(uid)]);
    if (!snap.exists()) return;
    const a = JSON.parse(snap.data().json);
    if (a.dia !== hojeSP() || !a.itens || !a.itens.length) return;
    // Exceções de alerta (promoções): o coletor já deve pulá-las; aqui é uma segunda barreira, quando o item traz o produto.
    let exc = [];
    try { const e = await getDoc(doc(db, 'faturamento', 'excecoes_alerta')); if (e.exists()) exc = JSON.parse(e.data().json).itens || []; } catch (e) { /* sem exceções */ }
    const naExcecao = (i) => { const cod = i.cod != null ? i.cod : i.produto_cod, loja = i.emp != null ? i.emp : i.loja_cod; if (cod == null) return false;
      return exc.some((e) => String(e.cod) === String(cod) && a.dia >= e.ini && a.dia <= e.fim && (!e.lojas || !e.lojas.length || loja == null || e.lojas.map(String).includes(String(loja)))
        && (e.limPct == null || (Number(i.pct) || 0) < e.limPct)); };
    const validos = a.itens.filter((i) => !naExcecao(i));
    const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
    const d = document.createElement('div'); d.id = 'aviso-descontos'; d.setAttribute('role', 'status');
    d.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;padding:9px 16px;background:#fdecea;color:#7a1c12;border-bottom:1px solid #f3b8ae;font-size:14px';
    const t = document.createElement('span');
    const ver = document.createElement('a'); ver.href = 'faturamento.html#alerta'; ver.textContent = 'Ver alertas'; ver.style.cssText = 'color:#7a1c12;font-weight:600';
    ver.onclick = () => { if (location.pathname.endsWith('faturamento.html')) { location.hash = 'alerta'; return false; } };
    const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Marcar todos como auditados'; ok.className = 'btn';
    ok.onclick = () => window.auditoriaAlertas.marcar(validos.map((i) => a.dia + '|' + i.id));
    d.append(t, ver, ok);
    const atualizar = () => {
      const novos = validos.filter((i) => !AUD.v[a.dia + '|' + i.id]);
      selo('descontos', novos.length);
      if (!novos.length) { d.remove(); return; }
      const m = novos[0];
      t.textContent = `⚠ ${novos.length} ${novos.length > 1 ? 'descontos' : 'desconto'} acima do limite hoje em Telefonia para você auditar (${a.pct}%${a.valor > 0 && a.valor < 100000 ? ' ou ' + brl(a.valor) : ''}). Maior: ${m.loja}, ${brl(m.desconto)} (${m.pct}%).`;
      if (!d.isConnected && !document.getElementById('aviso-descontos')) barra.insertAdjacentElement('afterend', d);
    };
    addEventListener('auditoria-alertas', atualizar);
    atualizar();
  } catch (e) { /* sem aviso */ }
}

// Aviso PayJoy: erros de nota dos últimos 7 dias ainda não auditados (auditoria compartilhada, vale para todos) (NFC-e, nome e natureza errados aparecem na hora; nota faltando, a partir do dia seguinte).
async function avisarPayjoy(barra, uid) {
  try {
    const { cruzar, entraNoAviso, SIT, JANELA } = await import('./payjoy-cruzar.js?v=11');
    const hoje = hojeSP(), menos = (n) => new Date(Date.parse(hoje + 'T12:00:00Z') - n * 86400000).toISOString().slice(0, 10);
    const ini = menos(7), meses = [...new Set([menos(7 + 3 * JANELA).slice(0, 7), hoje.slice(0, 7)])];
    carregarAuditoria(uid);
    const [docs] = await Promise.all([Promise.all(meses.flatMap((m) => ['', '-2', '-3', '-4'].map((p) => getDoc(doc(db, 'faturamento', 'payjoy', 'meses', m + p)).catch(() => null)))), pjaCarregar(meses)]);
    const regs = []; docs.forEach((d) => { if (d && d.exists()) Object.values(JSON.parse(d.data().json).v || {}).forEach((r) => { if (lojaOk(r.e)) regs.push(r); }); });
    const erros = cruzar(regs.filter((r) => r.d >= menos(7 + 3 * JANELA))).filter((l) => l.d >= ini && entraNoAviso(l, hoje));
    if (!erros.length) return;
    const d = document.createElement('div'); d.id = 'aviso-payjoy'; d.setAttribute('role', 'status');
    d.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;padding:9px 16px;background:#fff4e5;color:#6b3d00;border-bottom:1px solid #f5c98a;font-size:14px';
    const t = document.createElement('span');
    const ver = document.createElement('a'); ver.href = 'faturamento.html#payjoy'; ver.textContent = 'Ver vendas PayJoy'; ver.style.cssText = 'color:#6b3d00;font-weight:600';
    ver.onclick = () => { if (location.pathname.endsWith('faturamento.html')) { location.hash = 'payjoy'; return false; } };
    const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Marcar todos como auditados'; ok.className = 'btn';
    ok.onclick = () => pjaMarcar(erros.filter((l) => !PJA.v[l.k]).map((l) => l.k));
    d.append(t, ver, ok);
    const atualizar = () => {
      const novos = erros.filter((l) => !PJA.v[l.k]);
      selo('payjoy', novos.length);
      if (!novos.length) { d.remove(); return; }
      const por = {}; novos.forEach((l) => { por[l.sit] = (por[l.sit] || 0) + 1; });
      t.textContent = `⚠ ${novos.length} ${novos.length > 1 ? 'vendas' : 'venda'} PayJoy com erro nas notas nos últimos 7 dias para auditar: ` +
        Object.keys(SIT).filter((k) => por[k]).map((k) => por[k] + ' × ' + SIT[k].t).join(', ') + '.';
      d.style.background = por.nfce ? '#fdecea' : '#fff4e5';
      if (!d.isConnected) { const ref = document.getElementById('aviso-descontos') || barra; ref.insertAdjacentElement('afterend', d); }
    };
    addEventListener('auditoria-payjoy', atualizar);
    atualizar();
  } catch (e) { /* sem aviso */ }
}

// Aviso Financeiro: devoluções de ONTEM com faturas a receber ainda em aberto (ou sem a nota de origem achada),
// que ninguém marcou como "faturas excluídas" (marcação compartilhada em relatorio/devolucoes/baixas/{mes}).
async function avisarDevolucoes(barra) {
  try {
    const ontem = new Date(Date.parse(hojeSP() + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10), m = ontem.slice(0, 7);
    const [d, b] = await Promise.all([getDoc(doc(db, 'relatorio', 'devolucoes', 'meses', m)), getDoc(doc(db, 'relatorio', 'devolucoes', 'baixas', m)).catch(() => null)]);
    if (!d.exists()) return;
    const v = JSON.parse(d.data().json).v || {};
    let B = b && b.exists() ? (b.data().v || {}) : {};
    const aberta = (f) => !f[5] && !f[6];
    const lista = Object.entries(v).filter(([k, r]) => lojaOk(r.e) && r.d === ontem && (r.fat.some(aberta) || !r.orig || !r.orig.id));
    if (!lista.length) return;
    const el = document.createElement('div'); el.id = 'aviso-devolucoes'; el.setAttribute('role', 'status');
    el.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;padding:9px 16px;background:#eef4ff;color:#173a7a;border-bottom:1px solid #b9cdf3;font-size:14px';
    const t = document.createElement('span');
    const ver = document.createElement('a'); ver.href = 'financeiro.html#devolucoes'; ver.textContent = 'Ver devoluções'; ver.style.cssText = 'color:#173a7a;font-weight:600';
    ver.onclick = () => { if (location.pathname.endsWith('financeiro.html')) { location.hash = 'devolucoes'; return false; } };
    el.append(t, ver);
    const brl = (x) => x.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const atualizar = async (reler) => {
      if (reler) { try { const n = await getDoc(doc(db, 'relatorio', 'devolucoes', 'baixas', m)); B = n.exists() ? (n.data().v || {}) : {}; } catch (e) { /* mantém */ } }
      const pend = lista.filter(([k]) => !B[k]);
      selo('devolucoes', pend.length);
      if (!pend.length) { el.remove(); return; }
      const fats = []; pend.forEach(([, r]) => r.fat.filter(aberta).forEach((f) => fats.push(f)));
      t.textContent = `⚠ ${pend.length} ${pend.length > 1 ? 'devoluções' : 'devolução'} de ontem com faturas a cancelar: ${fats.length} ${fats.length === 1 ? 'fatura' : 'faturas'} em aberto (${brl(fats.reduce((a, f) => a + f[4], 0))})${pend.some(([, r]) => !r.orig || !r.orig.id) ? ', e nota de origem a conferir' : ''}.`;
      if (!el.isConnected) { const ref = document.getElementById('aviso-payjoy') || document.getElementById('aviso-descontos') || barra; ref.insertAdjacentElement('afterend', el); }
    };
    addEventListener('devolucoes-baixas', () => atualizar(true));
    atualizar(false);
  } catch (e) { /* sem aviso */ }
}

// Aviso Financeiro (22/12): conta corrente CAIXA LOJA de ONTEM com diferença entre entradas e saídas acima de R$ 1,00,
// por loja (relatorio/microvix/dias/caixa_resumo, do coletor caixaColetar; dia = [dinheiro, suprimento, despesas, EDC, fechamentos, conferidos]).
async function avisarCaixa(barra) {
  try {
    const ontem = new Date(Date.parse(hojeSP() + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    const s = await getDoc(doc(db, 'relatorio', 'microvix', 'dias', 'caixa_resumo')); if (!s.exists()) return;
    const j = s.data().json, R = j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; if (!R || !R.lojas) return;
    const todas = [];
    Object.keys(R.lojas).forEach((k) => {
      const [port, emp] = k.split('|'); if (LOJAS && (port !== '25227' || !lojaOk(emp))) return;
      const x = (R.lojas[k].d || {})[ontem]; if (!x) return;
      const dif = Math.round((x[0] - x[2] - x[3]) * 100) / 100; if (Math.abs(dif) > 1) todas.push([R.lojas[k].nome, dif, ontem + '|' + k]);
    });
    if (!todas.length) return;
    // alertas já tratados (Auditado / Vale gerado) na aba Caixa saem do aviso de todos
    const lerM = async () => { try { const a = await getDoc(doc(db, 'relatorio', 'caixa_auditoria', 'meses', ontem.slice(0, 7))); return a.exists() ? (a.data().v || {}) : {}; } catch (e) { return {}; } };
    let M = await lerM(), lista = todas.filter((x) => !M[x[2]]);
    selo('caixa', lista.length);
    if (!lista.length) return;
    const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const nome = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s*/i, '');
    const el = document.createElement('div'); el.id = 'aviso-caixa'; el.setAttribute('role', 'status');
    el.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;justify-content:center;padding:9px 16px;background:#fdecea;color:#7a1c12;border-bottom:1px solid #f1b5ad;font-size:14px';
    const t = document.createElement('span');
    const texto = () => { lista.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    t.textContent = `⚠ Conta corrente CAIXA LOJA de ontem (${ontem.slice(8)}/${ontem.slice(5, 7)}): ${lista.length} ${lista.length > 1 ? 'lojas' : 'loja'} com diferença entre entradas e saídas acima de R$ 1,00 a tratar — ` +
      lista.slice(0, 4).map(([n, d]) => `${nome(n)} ${brl(d)}`).join(', ') + (lista.length > 4 ? ` e mais ${lista.length - 4}` : '') + '.'; };
    texto();
    addEventListener('caixa-auditoria', async () => { M = await lerM(); lista = todas.filter((x) => !M[x[2]]); selo('caixa', lista.length); if (!lista.length) el.remove(); else texto(); });
    const ver = document.createElement('a'); ver.href = 'financeiro.html#caixa'; ver.textContent = 'Ver caixa'; ver.style.cssText = 'color:#7a1c12;font-weight:600';
    ver.onclick = () => { if (location.pathname.endsWith('financeiro.html')) { location.hash = 'caixa'; return false; } };
    el.append(t, ver);
    const ref = document.getElementById('aviso-devolucoes') || document.getElementById('aviso-payjoy') || document.getElementById('aviso-descontos') || barra;
    ref.insertAdjacentElement('afterend', el);
  } catch (e) { /* sem aviso */ }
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
// Lojas liberadas para o usuário (vale para todas as telas). null = todas as lojas.
// Os códigos são os da empresa no Microvix (portal 25227). Filtro de tela: os dados de todas as lojas vêm juntos em um
// documento por dia, então a regra do Firebase não separa por loja.
export let LOJAS = null;
export const lojaOk = (e) => !LOJAS || LOJAS.has(String(e));
export const restrito = () => !!LOJAS;
// Regionais (grupos de lojas), cadastradas em Administração: config/regionais = { r: { id: { nome, lojas: ['1', '3'] } } }.
// Filtro de loja nas telas: valor 'todas', o código da loja ou 'reg:<id>' (todas as lojas da regional).
export let REGIONAIS = {};
async function lerRegionais() {
  try { const s = await getDoc(doc(db, 'config', 'regionais')); REGIONAIS = s.exists() ? (s.data().r || {}) : {}; } catch (e) { REGIONAIS = {}; }
}
const escR = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const lojasDaRegional = (id) => ((REGIONAIS[id] || {}).lojas || []).map(String);
export function noFiltro(cod, f) {
  if (f == null || f === 'todas') return true;
  f = String(f);
  return f.startsWith('reg:') ? lojasDaRegional(f.slice(4)).includes(String(cod)) : String(cod) === f;
}
// <optgroup> com as regionais que têm alguma das lojas visíveis (cods); só a parte das lojas visíveis conta.
export function opcoesRegionais(cods) {
  const vis = new Set((cods || []).map(String));
  const rs = Object.entries(REGIONAIS).filter(([, r]) => (r.lojas || []).some((l) => vis.has(String(l)))).sort((a, b) => String(a[1].nome).localeCompare(String(b[1].nome), 'pt-BR'));
  return rs.length ? `<optgroup label="Regionais">${rs.map(([id, r]) => `<option value="reg:${escR(id)}">${escR(r.nome)}</option>`).join('')}</optgroup>` : '';
}
export const nomeFiltro = (f) => String(f || '').startsWith('reg:') ? ((REGIONAIS[String(f).slice(4)] || {}).nome || 'Regional') : null;
export function exigir(permissao, ativa) {
  return new Promise((resolve) => {
    onAuthStateChanged(auth, async (user) => {
      let s = null;
      try { s = await lerSessao(user); } catch (e) { console.error(e); }
      const [tipo, area] = permissao.split(':');
      const ok = s && (
        (tipo === 'ver' && area.split('|').some((x) => s.ve.includes(x))) ||   // 'ver:a|b' = qualquer uma das áreas
        (tipo === 'editar' && (area ? s.edita.includes(area) : s.edita.some((k) => AREAS[k].envio))) ||
        (tipo === 'admin' && s.admin));
      if (!ok) { location.replace('./'); return; }
      if (await precisaTrocar(user)) { location.replace('./'); return; }   // senha vencida ou repetida: troca na tela inicial
      LOJAS = s.todasLojas !== false ? null : new Set((s.lojas || []).map(String));
      window.lojasDoUsuario = { ok: lojaOk, restrito: restrito() };
      await lerRegionais();
      window.regionais = { lista: () => REGIONAIS, noFiltro, opcoes: opcoesRegionais, nome: nomeFiltro, lojas: lojasDaRegional };
      s.lojaOk = lojaOk; s.restrito = restrito();
      montarBarra(s, ativa);
      resolve(s);
    });
  });
}
