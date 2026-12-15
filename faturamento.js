// Página Faturamento: confere o acesso, lê os dados do coletor (Microvix) no Firestore e desenha o painel.
import { exigir, db } from "./sessao.js?v=5";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

await exigir('ver:faturamento', 'faturamento');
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
    const [c, docs] = await Promise.all([cadastros(), Promise.all(dias.map(async (dia) => { const r = await lerDoc(dia); return r ? { dia, ...r } : null; }))]);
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
$('f-periodo').onchange = carregar;
$('f-dia').onchange = carregar;
carregar();
