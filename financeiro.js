// Página Financeiro: confere o acesso e junta os dados do caixa.
//   - Contas pagas e a receber: coletor automático do Microvix (relatorio/microvix) + complemento por CSV (relatorio/complemento).
//   - Saldos bancários: histórico por dia (relatorio/saldos/meses/...) + o último saldo publicado (relatorio/atual), se ainda não estiver no histórico.
import { exigir, db } from "./sessao.js?v=34";
import { lerRelatorio, lerSaldosHistorico } from "./dados.js?v=7";

const s = await exigir('ver:financeiro', 'financeiro');
const aviso = (texto) => {
  const sp = document.querySelector('#tela-carregando .spinner'); if (sp) sp.hidden = true;
  document.getElementById('carregando-texto').textContent = texto;
};
const talvez = (p) => p.catch((e) => { console.warn(e); return null; });
// Quem tem lojas restritas (Administração) vê no Financeiro só o que é por loja: Caixa e Devoluções das suas lojas.
// Visão geral, A receber, A pagar e Saldos são da empresa toda: nem são carregados.
const SO_LOJAS = s.restrito;
window.soLojas = SO_LOJAS;
if (SO_LOJAS) {
  ['geral', 'receber', 'pagar', 'saldos', 'fluxo', 'conciliacao', 'cap'].forEach((k) => {
    document.querySelectorAll(`[data-aba-btn="${k}"], a[href="#${k}"]`).forEach((e) => e.remove());
  });
}
try {
  document.getElementById('carregando-texto').textContent = 'Carregando dados…';
  const [mv, comp, atual, hist, ca] = SO_LOJAS ? [null, null, null, null, null] : await Promise.all([talvez(lerRelatorio(db, 'microvix')), talvez(lerRelatorio(db, 'complemento')),
    talvez(lerRelatorio(db, 'financeiro')), talvez(lerSaldosHistorico(db)), talvez(lerRelatorio(db, 'contaazul'))]);   // ca: lojas Quero Celular (Conta Azul, coletor caColetar)
  const dias = Object.assign({}, hist || {});
  const sa = (atual && atual.dados && atual.dados.saldos) || [];
  sa.forEach((x) => { if (x.data && !hist?.[x.data]) (dias[x.data] = dias[x.data] || []).push({ conta: x.conta, saldo: x.saldo }); });
  const dados = {
    faturas: [].concat(mv ? mv.dados.faturas || [] : [], comp ? comp.dados.faturas || [] : [], ca ? ca.dados.faturas || [] : []),
    receber: [].concat(mv ? mv.dados.receber || [] : [], comp ? comp.dados.receber || [] : [], ca ? ca.dados.receber || [] : []),
    saldosDias: dias
  };
  if (SO_LOJAS) {
    document.body.classList.add('mostra-relatorio');
    window.dash.carregar(dados);
    window.dbAba((location.hash || '').slice(1), false);
  } else if (!mv && !comp && !ca && !Object.keys(dias).length) {
    aviso('Os dados do Financeiro ainda não chegaram. Tente de novo em instantes.');
  } else {
    document.body.classList.add('mostra-relatorio');
    window.dash.carregar(dados);
    rodape(mv, comp, dias, ca);
  }
  if (!SO_LOJAS) import('./conciliacao.js?v=5').then((m) => m.iniciarConciliacao()).catch((e) => console.error(e));
  if (!SO_LOJAS) import('./fluxo.js?v=6').then((m) => m.iniciarFluxo()).catch((e) => console.error(e));
  import('./caixa.js?v=26').then((m) => m.iniciarCaixa(s)).catch((e) => console.error(e));
  import('./devolucoes.js?v=12').then((m) => m.iniciarDevolucoes(s)).catch((e) => console.error(e));
  // Contas a pagar por PDF (31/12): só quem edita o Financeiro (grava pedidos e o que aprendeu em relatorio/cap).
  const podeCap = !SO_LOJAS && (s.edita || []).includes('financeiro');
  document.querySelectorAll('[data-aba-btn="cap"], [data-cap-card]').forEach((b) => { if (podeCap) b.hidden = false; else b.remove(); });   // o acesso é pelo cartão em Relatórios detalhados
  if (podeCap) import('./contas-pagar.js?v=1').then((m) => m.iniciarContasPagar(s)).catch((e) => console.error(e));
  else if (location.hash === '#cap') window.dbAba('geral', false);
} catch (e) {
  console.error(e);
  aviso('Não foi possível carregar os dados: ' + (e.code === 'permission-denied' ? 'sem permissão para esta área.' : (e.message || e)));
}

function rodape(mv, comp, dias, ca) {
  const d = (x) => { const p = String(x || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
  const q = (m) => m && m.atualizadoEm && m.atualizadoEm.toDate ? m.atualizadoEm.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  let res = {}; try { res = mv ? (typeof mv.meta.resumo === 'string' ? JSON.parse(mv.meta.resumo) : mv.meta.resumo || {}) : {}; } catch (e) { res = {}; }
  const ds = Object.keys(dias).sort();
  const partes = [];
  partes.push(mv ? `Microvix (automático) atualizado em ${q(mv.meta)}: pagas de ${d(res.baixa_ini)} a ${d(res.baixa_fim)}, a receber de ${d(res.venc_ini)} a ${d(res.venc_fim)}` : 'Dados do Microvix ainda não disponíveis');
  if (ca) partes.push(`Conta Azul (Quero Celular) atualizada em ${q(ca.meta)}`);
  if (comp) partes.push(`complemento (CSV) publicado em ${q(comp.meta)}`);
  partes.push(ds.length ? `saldos informados em ${ds.length} dia(s), de ${d(ds[0])} a ${d(ds[ds.length - 1])}` : 'nenhum saldo informado');
  document.getElementById('ec-foot').textContent = partes.join(' · ') + '.';
}
