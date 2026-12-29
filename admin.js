// Página de administração: aprovação de cadastros, perfis e criação de usuários.
import { exigir, db, auth } from "./sessao.js?v=31";
import { AREAS, PERFIS, PERFIL_PADRAO, acessoDe, resumoAcesso } from "./perfis.js?v=12";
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
// Permissões gravadas a partir de um modelo
const doModelo = (k) => ({ perfil: k, acesso: Object.assign({}, PERFIS[k].acesso), todasLojas: PERFIS[k].todasLojas !== false });

await exigir('admin', 'admin');
opcoesPerfil($('#f-criar .sel-perfil'), PERFIL_PADRAO);
document.body.classList.add('mostra-pagina');
let USUARIOS = [];
let REG = {};
try { const s = await getDoc(doc(db, 'config', 'regionais')); REG = s.exists() ? (s.data().r || {}) : {}; } catch (e) { REG = {}; }
carregarUsuarios();
desenharRegionais();

// ---------- regionais ----------
// config/regionais = { r: { id: { nome, lojas: ['1', '3'] } } }. Quem tem a regional na permissão: usuarios/{uid}.regionais = [id],
// lojasAvulsas = lojas marcadas uma a uma, e lojas = as duas juntas (é o campo que as telas e as regras do Firebase usam).
const lojasDeRegs = (ids) => { const s = new Set(); (ids || []).forEach((id) => ((REG[id] || {}).lojas || []).forEach((l) => s.add(String(l)))); return s; };
const uniao = (regs, avulsas) => [...new Set([...lojasDeRegs(regs), ...(avulsas || []).map(String)])].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
function avisoReg(t, erro) { const m = $('#reg-msg'); m.className = 'msg ' + (erro ? 'msg-erro' : 'msg-ok'); m.textContent = t; m.hidden = !t; }
async function gravarRegionais(mudou) {
  await setDoc(doc(db, 'config', 'regionais'), { r: REG, atualizadoEm: serverTimestamp() });
  // atualiza as lojas de quem tem a regional (lojas novas entram, as retiradas saem)
  const afetados = USUARIOS.filter((u) => (u.regionais || []).some((id) => mudou.includes(id)));
  for (const u of afetados) {
    const regs = (u.regionais || []).filter((id) => REG[id]);
    const avulsas = u.lojasAvulsas || [];
    await updateDoc(doc(db, 'usuarios', u.uid), { regionais: regs, lojas: uniao(regs, avulsas), alteradoEm: serverTimestamp() });
  }
  return afetados.length;
}
async function desenharRegionais() {
  const box = $('#regionais'), ls = await listaLojas();
  const ids = Object.keys(REG).sort((a, b) => String(REG[a].nome).localeCompare(String(REG[b].nome), 'pt-BR'));
  const emOutra = (k, id) => ids.filter((x) => x !== id && (REG[x].lojas || []).map(String).includes(k)).map((x) => REG[x].nome);
  const cartao = (id) => {
    const r = id ? REG[id] : { nome: '', lojas: [] }, marc = new Set((r.lojas || []).map(String));
    const nome = el('input', { value: r.nome || '', placeholder: 'Nome da regional', maxLength: 60, style: 'min-width:240px' });
    const lista = el('div', { className: 'perm-lista' }, ...ls.map(([k, n]) => {
      const cb = el('input', { type: 'checkbox', value: k, checked: marc.has(k) });
      cb.onchange = () => { cb.checked ? marc.add(k) : marc.delete(k); };
      const outra = emOutra(k, id);
      return el('label', { title: outra.length ? 'Também está em: ' + outra.join(', ') : '' }, cb, n + (outra.length ? ' ·' : ''));
    }));
    const salvar = el('button', { type: 'button', className: 'btn btn-primario', textContent: id ? 'Salvar regional' : 'Criar regional' });
    const excluir = id ? el('button', { type: 'button', className: 'btn', textContent: 'Excluir' }) : null;
    salvar.onclick = async () => {
      const n = nome.value.trim();
      if (!n) { avisoReg('Dê um nome para a regional.', true); return; }
      if (!marc.size) { avisoReg('Marque ao menos uma loja na regional.', true); return; }
      const novoId = id || (n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'regional') ;
      if (!id && REG[novoId]) { avisoReg('Já existe uma regional com esse nome.', true); return; }
      salvar.disabled = true;
      REG[novoId] = { nome: n, lojas: [...marc].sort((a, b) => Number(a) - Number(b)) };
      try { const q = await gravarRegionais([novoId]); avisoReg(`Regional ${n} salva` + (q ? ` e as lojas de ${q} usuário(s) atualizadas.` : '.')); desenharRegionais(); }
      catch (e) { avisoReg('Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'publique a regra de config/regionais no Firebase.' : e.message), true); salvar.disabled = false; }
    };
    if (excluir) excluir.onclick = async () => {
      const usam = USUARIOS.filter((u) => (u.regionais || []).includes(id)).length;
      if (!confirm(`Excluir a regional ${r.nome}?` + (usam ? ` ${usam} usuário(s) perdem as lojas que tinham só por ela.` : ''))) return;
      delete REG[id];
      try { await gravarRegionais([id]); avisoReg(`Regional ${r.nome} excluída.`); desenharRegionais(); }
      catch (e) { avisoReg('Não foi possível excluir: ' + e.message, true); }
    };
    return el('div', { className: 'perm-editor', style: 'margin:0 0 12px' },
      el('div', { className: 'perm-titulo' }, id ? el('b', { textContent: r.nome + ` (${marc.size} lojas)` }) : el('b', { textContent: 'Nova regional' })),
      el('label', { className: 'campo' }, 'Nome ', nome), el('div', { className: 'perm-sub', textContent: 'Lojas da regional' }), lista,
      el('div', { className: 'perm-acoes' }, salvar, ...(excluir ? [excluir] : [])));
  };
  const lista = el('div');
  ids.forEach((id) => {
    const d = el('details', {}, el('summary', { textContent: `${REG[id].nome} — ${(REG[id].lojas || []).length} lojas: ` + (REG[id].lojas || []).map((k) => (ls.find((x) => x[0] === String(k)) || [0, 'Loja ' + k])[1]).join(', ') }));
    d.append(cartao(id)); lista.append(d);
  });
  const nova = el('details', {}, el('summary', { textContent: '+ Nova regional' })); nova.append(cartao(null));
  box.replaceChildren(...(ids.length ? [] : [el('p', { className: 'sub', textContent: 'Nenhuma regional cadastrada ainda.' })]), lista, nova);
}

// ---------- usuários ----------
async function carregarUsuarios() {
  let lista = [];
  try {
    const snap = await getDocsFromServer(collection(db, 'usuarios'));
    lista = snap.docs.map((d) => Object.assign({ uid: d.id }, d.data()));
    USUARIOS = lista;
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
    const selPerfil = opcoesPerfil(el('select', { title: 'Modelo de permissões' }), PERFIS[u.perfil] ? u.perfil : PERFIL_PADRAO);
    const ac = acessoDe(u);
    let celPerfil, linhaEditor = null;
    if (u.status === 'pendente') celPerfil = el('td', {}, selPerfil);
    else {
      const btPerm = el('button', { type: 'button', className: 'btn', textContent: 'Permissões', style: 'margin:4px 0 0;padding:4px 10px;font-size:12px' });
      const semLojas = Object.keys(ac.acesso).length && !ac.todasLojas && !ac.lojas.length;
      celPerfil = el('td', {}, el('div', { className: 'perm-nome', textContent: ac.nome }),
        el('div', { className: 'perm-resumo' + (semLojas ? ' alerta' : ''), textContent: resumoAcesso(ac) + ((u.regionais || []).filter((id) => REG[id]).length && !ac.todasLojas ? ' · regional: ' + u.regionais.filter((id) => REG[id]).map((id) => REG[id].nome).join(', ') : '') + (semLojas ? ' · nenhuma loja marcada' : '') }), btPerm);
      btPerm.onclick = () => {
        if (linhaEditor) { linhaEditor.remove(); linhaEditor = null; return; }
        linhaEditor = el('tr', { className: 'linha-editor' }, el('td', { colSpan: 5 }, editorPermissoes(u, () => { linhaEditor.remove(); linhaEditor = null; })));
        btPerm.closest('tr').after(linhaEditor);
      };
    }
    const botao = (texto, status, cls) => {
      const b = el('button', { type: 'button', className: 'btn ' + (cls || ''), textContent: texto });
      b.onclick = async () => {
        b.disabled = true;
        const extra = status === 'aprovado' && u.status === 'pendente' ? doModelo(selPerfil.value) : {};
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
    el('thead', {}, el('tr', {}, el('th', { textContent: 'Pessoa' }), el('th', { textContent: 'Situação' }), el('th', { textContent: 'Acesso' }), el('th', { className: 'col-data', textContent: 'Origem' }), el('th'))),
    tb));
}

// Lojas do gerente: lista das lojas do Microvix (cadastro do coletor) com caixas de marcar.
let lojasCache = null;
async function listaLojas() {
  if (lojasCache) return lojasCache;
  try {
    const s = await getDoc(doc(db, 'faturamento', 'microvix', 'dias', '_lojas'));
    const l = s.exists() ? (JSON.parse(s.data().json).l || {}) : {};
    try { const u = await getDoc(doc(db, 'faturamento', 'microvix', 'dias', '_ucase')); if (u.exists()) Object.assign(l, JSON.parse(u.data().json).l || {}); } catch (e) { /* sem lojas do uCase */ }   // Quero Celular (uCase)
    const nome = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
    lojasCache = Object.keys(l).map((k) => [k, nome(l[k])]).sort((a, b) => a[1].localeCompare(b[1]));
  } catch (e) { lojasCache = []; }
  return lojasCache;
}
// Editor de permissões: tela por tela (Nenhum / Ver / Editar) e, em Metas, quais lojas.
function editorPermissoes(u, fechar) {
  const ac = acessoDe(u);
  // lojas marcadas uma a uma (cadastro antigo: todas as lojas eram avulsas) e regionais
  const st = { acesso: Object.assign({}, ac.acesso), todasLojas: ac.todasLojas, lojas: new Set((u.lojasAvulsas || (u.regionais && u.regionais.length ? [] : ac.lojas)).map(String)), regs: new Set((u.regionais || []).filter((id) => REG[id])) };
  const box = el('div', { className: 'perm-editor' });
  const titulo = el('div', { className: 'perm-titulo' }, el('b', { textContent: 'Permissões de ' + (u.nome || u.email) }));
  const selMod = el('select', { title: 'Aplicar um modelo' });
  selMod.append(el('option', { value: '', textContent: 'Aplicar modelo…' }), ...Object.entries(PERFIS).map(([k, p]) => el('option', { value: k, textContent: p.nome })));
  titulo.append(selMod);
  const grade = el('table', { className: 'perm-grade' });
  const lojasBox = el('div', { className: 'perm-lojas' });
  const msg = el('p', { className: 'msg', hidden: true, style: 'margin:8px 0 0' });

  function desenhar() {
    grade.replaceChildren(el('thead', {}, el('tr', {}, el('th', { textContent: 'Tela' }), el('th', { textContent: 'Nenhum' }), el('th', { textContent: 'Ver' }), el('th', { textContent: 'Editar' }), el('th', { textContent: 'O que "editar" permite' }))));
    const tb = el('tbody');
    Object.entries(AREAS).forEach(([k, a]) => {
      const nivel = st.acesso[k] || '';
      const radio = (v) => {
        const r = el('input', { type: 'radio', name: 'perm-' + u.uid + '-' + k, value: v, checked: nivel === v, disabled: v === 'editar' && !!a.soLeitura });
        r.onchange = () => { if (v) st.acesso[k] = v; else delete st.acesso[k]; desenhar(); };
        return el('td', { className: 'c' }, r);
      };
      tb.append(el('tr', {}, el('td', { textContent: a.nome }), radio(''), radio('ver'), radio('editar'),
        el('td', { className: 'perm-ajuda', textContent: a.soLeitura ? (a.ajuda || 'Só leitura (vem do Microvix)') : (a.editar || '') })));
    });
    grade.append(tb);
    // Lojas liberadas: valem para todas as telas (Financeiro, Faturamento, Metas e Estoque)
    lojasBox.replaceChildren();
    if (!Object.keys(st.acesso).some((k) => st.acesso[k])) return;
    const op = (v, t) => { const r = el('input', { type: 'radio', name: 'lojas-' + u.uid, checked: st.todasLojas === v }); r.onchange = () => { st.todasLojas = v; desenhar(); }; return el('label', { className: 'perm-op' }, r, t); };
    lojasBox.append(el('div', { className: 'perm-sub', textContent: 'Lojas que a pessoa vê (vale para todas as telas)' }), op(true, 'Todas as lojas'), op(false, 'Só as regionais e lojas marcadas'));
    if (!st.todasLojas) {
      const ids = Object.keys(REG).sort((a, b) => String(REG[a].nome).localeCompare(String(REG[b].nome), 'pt-BR'));
      if (ids.length) {
        lojasBox.append(el('div', { className: 'perm-sub', textContent: 'Regionais (lojas que entrarem depois na regional também valem)' }),
          el('div', { className: 'perm-lista' }, ...ids.map((id) => {
            const cb = el('input', { type: 'checkbox', value: id, checked: st.regs.has(id) });
            cb.onchange = () => { cb.checked ? st.regs.add(id) : st.regs.delete(id); desenhar(); };
            return el('label', {}, cb, `${REG[id].nome} (${(REG[id].lojas || []).length} lojas)`);
          })));
      }
      const lista = el('div', { className: 'perm-lista', textContent: 'Carregando lojas…' });
      lojasBox.append(el('div', { className: 'perm-sub', textContent: 'Lojas, uma a uma' }), lista);
      const pelaReg = lojasDeRegs([...st.regs]);
      listaLojas().then((ls) => {
        lista.replaceChildren(...ls.map(([k, n]) => {
          const viaReg = pelaReg.has(k);
          const cb = el('input', { type: 'checkbox', value: k, checked: viaReg || st.lojas.has(k), disabled: viaReg });
          cb.onchange = () => { cb.checked ? st.lojas.add(k) : st.lojas.delete(k); };
          return el('label', { title: viaReg ? 'Liberada pela regional' : '' }, cb, n + (viaReg ? ' (regional)' : ''));
        }));
      });
    }
  }

  selMod.onchange = () => {
    const p = PERFIS[selMod.value]; if (!p) return;
    st.acesso = Object.assign({}, p.acesso); st.todasLojas = p.todasLojas !== false; selMod.value = ''; desenhar();
  };
  const salvar = el('button', { type: 'button', className: 'btn btn-primario', textContent: 'Salvar permissões' });
  const cancelar = el('button', { type: 'button', className: 'btn', textContent: 'Cancelar' });
  cancelar.onclick = fechar;
  salvar.onclick = async () => {
    const regs = [...st.regs], avulsas = [...st.lojas].filter((k) => !lojasDeRegs(regs).has(k)), lojas = uniao(regs, avulsas);
    if (Object.keys(st.acesso).some((k) => st.acesso[k]) && !st.todasLojas && !lojas.length) { msg.className = 'msg msg-erro'; msg.textContent = 'Marque ao menos uma regional ou loja, ou escolha "Todas as lojas".'; msg.hidden = false; return; }
    // Se bater com um modelo, guarda o nome dele; senão fica "personalizado".
    const modelo = Object.keys(PERFIS).find((k) => { const p = PERFIS[k]; return Object.keys(AREAS).every((a) => (p.acesso[a] || '') === (st.acesso[a] || '')) && (p.todasLojas !== false) === st.todasLojas; });
    salvar.disabled = true;
    try {
      await updateDoc(doc(db, 'usuarios', u.uid), { acesso: st.acesso, todasLojas: st.todasLojas, lojas, regionais: st.todasLojas ? [] : regs, lojasAvulsas: st.todasLojas ? [] : avulsas, perfil: modelo || 'personalizado', alteradoEm: serverTimestamp() });
      aviso(`Permissões de ${u.email || u.nome} salvas. Valem no próximo acesso (ou ao recarregar a página).`);
      carregarUsuarios();
    } catch (e) { msg.className = 'msg msg-erro'; msg.textContent = 'Não foi possível salvar: ' + e.message; msg.hidden = false; salvar.disabled = false; }
  };
  desenhar();
  box.append(titulo, grade, lojasBox, el('div', { className: 'perm-acoes' }, salvar, cancelar), msg);
  return box;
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
      email, nome, ...doModelo(f.perfil.value), status: 'aprovado', trocarSenha: false, criadoEm: serverTimestamp(), criadoPor: 'admin'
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

