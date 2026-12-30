// Página Faturamento: confere o acesso, lê os dados do coletor (Microvix) no Firestore e desenha o painel.
import { exigir, db } from "./sessao.js?v=33";
import { doc, getDoc, setDoc, serverTimestamp, collection, addDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const ses = await exigir('ver:faturamento', 'faturamento');
document.getElementById('exp-dados').onclick = async (e) => {
  const b = e.currentTarget, t = b.textContent; b.disabled = true; b.textContent = 'Gerando…';
  try { await window.painelFat.exportarDados(); } catch (err) { alert(err.message || err); }
  b.disabled = false; b.textContent = t;
};
document.body.classList.add('mostra-pagina');
if (/previa/i.test(location.pathname)) document.getElementById('previa').hidden = false;

const CAMINHO = ['faturamento', 'microvix', 'dias'];
const $ = (id) => document.getElementById(id);
const fmt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const hoje = fmt(new Date());
const somaDias = (dia, n) => { const d = new Date(dia + 'T12:00:00-03:00'); d.setDate(d.getDate() + n); return fmt(d); };
const br = (dia) => dia.split('-').reverse().join('/');

async function lerDoc(id) {
  const s = await getDoc(doc(db, ...CAMINHO, id));
  if (!s.exists()) return null;
  const f = s.data();
  return { d: JSON.parse(f.json), atualizadoEm: f.atualizadoEm && f.atualizadoEm.toDate ? f.atualizadoEm.toDate() : null };
}

// Vendas de outros sistemas enviadas por CSV (Atualizar dados > Faturamento).
async function lerImportado(dia) {
  try { const s = await getDoc(doc(db, 'faturamento', 'importado', 'dias', dia)); return s.exists() ? (JSON.parse(s.data().json).linhas || []) : null; }
  catch (e) { return null; }
}

let cad = null;
async function cadastros() {
  if (cad) return cad;
  const [p, v, l, cu, uc, cl] = await Promise.all(['_produtos', '_vendedores', '_lojas', '_cupons', '_ucase', '_cliusados'].map((k) => lerDoc(k).catch(() => null)));
  cad = { p: p ? p.d.p : {}, v: v ? v.d.v : {}, l: l ? l.d.l : {}, cu: cu ? cu.d : { v: {}, c: {} }, clius: cl && cl.d ? cl.d.v || {} : {} };   // _cliusados: nome do cliente das vendas com usado e dos vales troca (30/12)
  // lojas que vendem pelo uCase (Quero Celular): produtos, vendedores e nomes com códigos 'uc…' (coletor ucColetar, 21/12)
  if (uc && uc.d) { Object.assign(cad.p, uc.d.p || {}); Object.assign(cad.v, uc.d.v || {}); Object.assign(cad.l, uc.d.l || {}); }
  return cad;
}

function periodo() {
  const op = $('f-periodo').value;
  $('f-dia').hidden = op !== 'dia';
  $('f-periodo-box').hidden = op !== 'periodo';
  if (op === 'periodo') {
    let a = $('f-ini').value || hoje.slice(0, 8) + '01', b = $('f-fim').value || hoje;
    if (a > b) [a, b] = [b, a];
    const ds = []; for (let d = a; d <= b && ds.length < 92; d = somaDias(d, 1)) ds.push(d);
    return { dias: ds, texto: `De ${br(ds[0])} a ${br(ds[ds.length - 1])}` + (ds[ds.length - 1] < b ? ' (máximo de 92 dias)' : '') };
  }
  if (op === 'hoje') return { dias: [hoje], texto: `Hoje, ${br(hoje)}` };
  if (op === 'ontem') { const o = somaDias(hoje, -1); return { dias: [o], texto: `Ontem, ${br(o)}` }; }
  if (op === '7') { const ds = []; for (let i = 6; i >= 0; i--) ds.push(somaDias(hoje, -i)); return { dias: ds, texto: `Últimos 7 dias (${br(ds[0]).slice(0, 5)} a ${br(hoje).slice(0, 5)})` }; }
  if (op === 'mes') { const ds = []; for (let d = hoje.slice(0, 8) + '01'; d <= hoje; d = somaDias(d, 1)) ds.push(d); return { dias: ds, texto: `Mês atual (${br(ds[0]).slice(0, 5)} a ${br(hoje).slice(0, 5)})` }; }
  const d = $('f-dia').value || hoje;
  return { dias: [d], texto: br(d) };
}

const aviso = (t) => { $('fat-aviso').hidden = !t; $('fat-aviso').textContent = t || ''; $('fat-conteudo').hidden = !!t; };

async function carregar() {
  const { dias, texto } = periodo();
  $('sub').textContent = texto + ' · carregando…';
  try {
    const [c, docs] = await Promise.all([cadastros(), Promise.all(dias.map(async (dia) => {
      const [r, imp] = await Promise.all([lerDoc(dia), lerImportado(dia)]);
      if (!r && !imp) return null;
      return { dia, d: r ? r.d : { itens: [], planos: [], trocas: [] }, atualizadoEm: r ? r.atualizadoEm : null, imp: imp || [] };
    }))]);
    const ok = docs.filter(Boolean);
    const dados = window.painelFat.montar(ok, c);
    // Sem vendas no período: os painéis aparecem mesmo assim, em branco (28/12), com o aviso em cima.
    aviso('');
    if (!dados.linhas.length) {
      $('fat-aviso').hidden = false;
      $('fat-aviso').textContent = ok.length ? 'Ainda não há vendas registradas neste período.' : 'Os dados deste período ainda não foram carregados do Microvix.';
    }
    window.painelFat.mostrar(dados, texto);
  } catch (e) {
    console.error(e);
    aviso('Não foi possível carregar os dados: ' + (e.code === 'permission-denied' ? 'sem permissão para esta área.' : (e.message || e)));
  }
}

$('f-dia').max = hoje; $('f-dia').value = hoje;
$('f-ini').max = hoje; $('f-fim').max = hoje; $('f-ini').value = hoje.slice(0, 8) + '01'; $('f-fim').value = hoje;
$('f-ini').onchange = carregar; $('f-fim').onchange = carregar;

// Limite do alerta de descontos: lido do Firestore; quem edita o Faturamento pode salvar.
const CONFIG = doc(db, ...CAMINHO, '_config');
(async () => {
  try {
    const c = await getDoc(CONFIG);
    if (c.exists()) { const v = JSON.parse(c.data().json); if (v.alertaPct != null) $('lim-pct').value = v.alertaPct; if (v.alertaValor != null) $('lim-val').value = v.alertaValor; $('lim-pct').dispatchEvent(new Event('input', { bubbles: true })); }
  } catch (e) { /* usa o padrão */ }
  if (ses && ses.edita.includes('faturamento')) {
    const btn = $('lim-salvar'); btn.hidden = false;
    btn.onclick = async () => {
      const pct = Number($('lim-pct').value), val = Number($('lim-val').value);
      if (!(pct >= 0 && pct <= 100) || !(val >= 0)) { $('lim-msg').textContent = 'Confira os valores.'; return; }
      btn.disabled = true; $('lim-msg').textContent = 'Salvando…';
      try {
        await setDoc(CONFIG, { json: JSON.stringify({ alertaPct: pct, alertaValor: val }), atualizadoEm: serverTimestamp(), atualizadoPor: ses.user.email });
        $('lim-msg').textContent = 'Salvo. O aviso passa a usar este limite na próxima atualização (até 1 hora).';
      } catch (e) { $('lim-msg').textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); }
      btn.disabled = false;
    };
  }
})();
// ---------- Exceções de alerta de desconto (promoções) ----------
// Documento faturamento/excecoes_alerta: { json: '{"itens":[...]}' }. Cada exceção: { id, cod, produto, ini, fim, lojas, motivo, limPct, por, em }.
const EXC_DOC = doc(db, 'faturamento', 'excecoes_alerta');
let EXC = [];
const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nomeL = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
// Nomes dos usuários do Microvix (relatório de vendas canceladas): faturamento/usuarios_microvix = { json: '{"u":{"273660":"Fulano"}}' }
const USU_DOC = doc(db, 'faturamento', 'usuarios_microvix');
async function lerUsuariosMv() {
  // nomes do cadastro de usuários do Microvix (coletor: _usuarios) + nomes dados aqui (têm prioridade)
  let u = {}, mv = {};
  try { const d = await lerDoc('_usuarios'); mv = (d && d.u) || {}; } catch (e) { mv = {}; }
  try { const s = await getDoc(USU_DOC); u = s.exists() ? (JSON.parse(s.data().json).u || {}) : {}; } catch (e) { u = {}; }
  window.painelFat.usuariosMicrovix = mv;
  u = Object.assign({}, mv, u);
  window.painelFat.podeEditar = !!(ses && ses.edita.includes('faturamento'));
  window.painelFat.salvarUsuarios = async (m) => setDoc(USU_DOC, { json: JSON.stringify({ u: m }), atualizadoEm: serverTimestamp(), atualizadoPor: ses.user.email });
  window.painelFat.definirUsuarios(u);
}
// Log de cancelamentos importado (Faturamento › Vendas canceladas): faturamento/canc_log/meses/{AAAA-MM} = { json: '{"v":{ident:{...}}}' }, pelo mês do cancelamento.
const CANC_DOC = (m) => doc(db, 'faturamento', 'canc_log', 'meses', m);
window.painelFat.lerCancLog = async (meses) => { const out = {}; await Promise.all(meses.map(async (m) => { try { const s = await getDoc(CANC_DOC(m)); if (s.exists()) Object.assign(out, JSON.parse(s.data().json).v || {}); } catch (e) { /* sem permissão ou sem log */ } })); return out; };
window.painelFat.salvarCancLog = async (regs) => {
  const por = {}; regs.forEach((g) => { (por[g.d.slice(0, 7)] = por[g.d.slice(0, 7)] || {})[g.ident] = g; });
  for (const m of Object.keys(por)) {
    let v = {}; try { const s = await getDoc(CANC_DOC(m)); if (s.exists()) v = JSON.parse(s.data().json).v || {}; } catch (e) { v = {}; }
    Object.assign(v, por[m]);
    await setDoc(CANC_DOC(m), { json: JSON.stringify({ v }), atualizadoEm: serverTimestamp(), atualizadoPor: ses.user.email });
  }
};
async function lerExcecoes() {
  lerUsuariosMv();
  await cadastros().catch(() => {});
  try { const s = await getDoc(EXC_DOC); EXC = s.exists() ? (JSON.parse(s.data().json).itens || []) : []; } catch (e) { EXC = []; }
  window.painelFat.definirExcecoes(EXC);
  desenharExcecoes();
}
function desenharExcecoes() {
  const pode = ses && ses.edita.includes('faturamento');
  const lojas = (cad && cad.l) || {};
  const ord = [...EXC].sort((a, b) => (b.fim >= hoje) - (a.fim >= hoje) || b.ini.localeCompare(a.ini));
  $('exc-lista').innerHTML = ord.length ? ord.map((e) => `<div class="exc-item${e.fim < hoje ? ' passada' : ''}"><div><b>${escH(e.motivo)}</b> · ${escH(e.produto || e.cod)}<br>
      <span class="mu">${br(e.ini)}${e.fim !== e.ini ? ' a ' + br(e.fim) : ''} · ${e.lojas && e.lojas.length ? e.lojas.map((c) => escH(nomeL(lojas[c] || 'Loja ' + c))).join(', ') : 'todas as lojas'} · ${e.limPct == null ? 'sem limite' : 'limite de ' + e.limPct + '%'}${e.fim < hoje ? ' · encerrada' : ''} · por ${escH(e.por || '')}</span></div>
      ${pode ? `<button type="button" class="btn" data-exc-x="${escH(e.id)}">Excluir</button>` : ''}</div>`).join('') : '<div class="vazio">Nenhuma exceção cadastrada.</div>';
  $('exc-lista').querySelectorAll('[data-exc-x]').forEach((b) => { b.onclick = async () => { b.disabled = true; await gravarExcecoes(EXC.filter((e) => e.id !== b.dataset.excX), 'excluiu', EXC.find((e) => e.id === b.dataset.excX)); }; });
}
async function gravarExcecoes(lista, acao, item) {
  try {
    await setDoc(EXC_DOC, { json: JSON.stringify({ itens: lista }), atualizadoEm: serverTimestamp(), atualizadoPor: ses.user.email });
    addDoc(collection(db, 'faturamento', 'excecoes_alerta', 'historico'), { quem: ses.user.email, quando: serverTimestamp(), acao, item: JSON.stringify(item || {}) }).catch(() => {});
    EXC = lista; window.painelFat.definirExcecoes(EXC); desenharExcecoes(); return true;
  } catch (e) { $('exc-msg').textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); return false; }
}
async function prepararFormExcecao() {
  if (!(ses && ses.edita.includes('faturamento'))) return;
  const c = await cadastros(), f = $('exc-form');
  const prods = Object.entries(c.p || {}).filter(([, p]) => /TELEFONIA|TABLET/i.test(String(p[1] || ''))).map(([k, p]) => [k, String(p[0] || '').replace(/\s+/g, ' ').trim()]).sort((a, b) => a[1].localeCompare(b[1]));
  $('exc-prods').innerHTML = prods.map(([k, n]) => `<option value="${escH(k + ' · ' + n)}">`).join('');
  const lojas = Object.entries(c.l || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  $('exc-lojas').innerHTML = lojas.map(([k, n]) => `<label class="ck"><input type="checkbox" value="${escH(k)}"> ${escH(nomeL(n))}</label>`).join('');
  $('exc-todas').onchange = () => { $('exc-lojas').hidden = $('exc-todas').checked; };
  $('exc-tipo').onchange = () => { $('exc-pct-box').hidden = $('exc-tipo').value !== 'pct'; };
  $('exc-ini').value = hoje; $('exc-fim').value = hoje;
  f.hidden = false;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const txt = $('exc-prod').value.trim(), cod = (txt.match(/^(\d+)/) || [])[1];
    const prod = cod && c.p[cod] ? String(c.p[cod][0]).replace(/\s+/g, ' ').trim() : '';
    if (!prod) { $('exc-msg').textContent = 'Escolha o produto da lista (comece a digitar o nome ou o código).'; return; }
    let ini = $('exc-ini').value, fim = $('exc-fim').value; if (ini > fim) [ini, fim] = [fim, ini];
    const lojasSel = $('exc-todas').checked ? [] : [...$('exc-lojas').querySelectorAll('input:checked')].map((i) => i.value);
    if (!$('exc-todas').checked && !lojasSel.length) { $('exc-msg').textContent = 'Marque ao menos uma loja ou "Todas as lojas".'; return; }
    const limPct = $('exc-tipo').value === 'pct' ? Number($('exc-pct').value) : null;
    if (limPct != null && !(limPct >= 0 && limPct <= 100)) { $('exc-msg').textContent = 'Confira o limite em %.'; return; }
    const item = { id: Date.now().toString(36), cod, produto: prod, ini, fim, lojas: lojasSel, motivo: $('exc-motivo').value.trim(), limPct, por: ses.user.email, em: new Date().toISOString() };
    $('exc-msg').textContent = 'Salvando…';
    if (await gravarExcecoes([...EXC, item], 'criou', item)) { $('exc-msg').textContent = 'Exceção salva.'; $('exc-prod').value = ''; $('exc-motivo').value = ''; }
  };
}
lerExcecoes(); prepararFormExcecao();

$('f-periodo').onchange = carregar;
$('f-dia').onchange = carregar;
$('f-periodo').value = 'mes';   // visão inicial: mês atual (28/12)
carregar();
