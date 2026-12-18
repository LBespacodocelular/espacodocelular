// Curva de produto – Telefonia: confere o acesso, lê o histórico consolidado no Firestore e desenha o relatório.
// Os dados ficam só no Firestore (faturamento/historico_telefonia); quem edita o Faturamento publica o arquivo por esta página.
import { exigir, db } from "./sessao.js?v=19";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const ses = await exigir('ver:faturamento', 'faturamento');
document.body.classList.add('mostra-pagina');

const DOC = doc(db, 'faturamento', 'historico_telefonia');
const $ = (id) => document.getElementById(id);
const aviso = (t) => { $('cv-aviso').hidden = !t; $('cv-aviso').textContent = t || ''; $('cv-conteudo').hidden = !!t; };

// Formato esperado do arquivo: { resumo, lojas, curva, fabricantes, faixas, tipos, geradoEm }, cada lista com estas colunas.
const ESQUEMA = {
  resumo: ['ano', 'periodo', 'lojas', 'aparelhos', 'faturamento', 'ticket_medio', 'modelos', 'modelos_A', 'lider', 'lider_part'],
  lojas: ['ano', 'loja', 'aparelhos', 'faturamento', 'part', 'ticket_medio', 'fonte'],
  curva: ['ano', 'rank', 'modelo', 'fabricante', 'qtd', 'faturamento', 'part', 'acum', 'classe'],
  fabricantes: ['ano', 'fabricante', 'qtd', 'faturamento', 'part'],
  faixas: ['ano', 'faixa', 'qtd', 'faturamento', 'part_qtd'],
  tipos: ['ano', 'tipo', 'qtd', 'faturamento', 'part_qtd'],
};
function validar(d) {
  if (!d || typeof d !== 'object') return 'O arquivo não é um JSON válido.';
  for (const [k, cols] of Object.entries(ESQUEMA)) {
    if (!Array.isArray(d[k]) || !d[k].length) return `Falta a lista "${k}".`;
    const r = d[k].find((x) => cols.some((c) => !(c in x)));
    if (r) return `A lista "${k}" tem linha sem alguma das colunas: ${cols.join(', ')}.`;
  }
  return '';
}

async function carregar() {
  try {
    const s = await getDoc(DOC);
    if (!s.exists()) { aviso('Os dados deste relatório ainda não foram publicados.'); return; }
    const f = s.data();
    const d = JSON.parse(f.json);
    const quando = f.atualizadoEm && f.atualizadoEm.toDate ? f.atualizadoEm.toDate().toLocaleString('pt-BR') : '';
    aviso('');
    window.curvaTel.mostrar(d, quando ? `Dados publicados em ${quando}${f.atualizadoPor ? ' por ' + f.atualizadoPor : ''}.` : '');
  } catch (e) {
    console.error(e);
    aviso('Não foi possível carregar os dados: ' + (e.code === 'permission-denied' ? 'sem permissão para esta área.' : (e.message || e)));
  }
}

if (ses && ses.edita.includes('faturamento')) {
  $('editor').hidden = false;
  let pronto = null;
  $('arquivo').onchange = async () => {
    pronto = null; $('publicar').disabled = true; $('msg').textContent = '';
    const a = $('arquivo').files[0]; if (!a) return;
    try {
      const d = JSON.parse(await a.text());
      const erro = validar(d);
      if (erro) { $('msg').textContent = erro; return; }
      pronto = d;
      const anos = d.resumo.map((r) => r.ano).join(', ');
      $('msg').textContent = `Arquivo conferido: anos ${anos}, ${d.lojas.length} linhas de loja, ${d.curva.length} modelos. Clique em Publicar.`;
      $('publicar').disabled = false;
    } catch (e) { $('msg').textContent = 'Não consegui ler o arquivo: ' + e.message; }
  };
  $('publicar').onclick = async () => {
    if (!pronto) return;
    const json = JSON.stringify(pronto);
    if (json.length > 900000) { $('msg').textContent = 'Arquivo grande demais para publicar (limite de 900 KB).'; return; }
    $('publicar').disabled = true; $('msg').textContent = 'Publicando…';
    try {
      await setDoc(DOC, { json, atualizadoEm: serverTimestamp(), atualizadoPor: ses.user.email });
      $('msg').textContent = 'Publicado.';
      carregar();
    } catch (e) { $('msg').textContent = 'Não foi possível publicar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); $('publicar').disabled = false; }
  };
}

carregar();
