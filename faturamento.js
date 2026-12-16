// Página Faturamento: confere o acesso, lê os dados do coletor (Microvix) no Firestore e desenha o painel.
import { exigir, db } from "./sessao.js?v=7";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const ses = await exigir('ver:faturamento', 'faturamento');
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
  const [p, v, l] = await Promise.all(['_produtos', '_vendedores', '_lojas'].map(lerDoc));
  cad = { p: p ? p.d.p : {}, v: v ? v.d.v : {}, l: l ? l.d.l : {} };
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
    if (!dados.linhas.length) {
      $('sub').textContent = texto;
      aviso(ok.length ? 'Ainda não há vendas registradas neste período.' : 'Os dados deste período ainda não foram carregados do Microvix. O histórico desde 01/12 está sendo carregado de madrugada.');
      return;
    }
    aviso('');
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
$('f-periodo').onchange = carregar;
$('f-dia').onchange = carregar;
carregar();
