// Página Financeiro: confere o acesso e carrega os dados do relatório de caixa.
import { exigir, db } from "./sessao.js?v=5";
import { lerRelatorio } from "./dados.js?v=5";

const s = await exigir('ver:financeiro', 'financeiro');
const aviso = (texto) => {
  const sp = document.querySelector('#tela-carregando .spinner'); if (sp) sp.hidden = true;
  document.getElementById('carregando-texto').textContent = texto;
};
try {
  document.getElementById('carregando-texto').textContent = 'Carregando dados…';
  const r = await lerRelatorio(db, 'financeiro');
  if (!r || !Array.isArray(r.dados.receber)) {
    aviso(s.edita.includes('financeiro')
      ? 'Ainda não há dados no formato atual. Publique o arquivo em "Atualizar dados".'
      : 'Os dados estão sendo atualizados. Tente de novo em instantes.');
  } else {
    document.body.classList.add('mostra-relatorio');
    window.dash.carregar(r.dados);
    rodape(r);
  }
} catch (e) {
  console.error(e);
  aviso('Não foi possível carregar os dados: ' + (e.code === 'permission-denied' ? 'sem permissão para esta área.' : (e.message || e)));
}

function rodape(r) {
  const d = (x) => { const p = String(x || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
  const res = r.meta.resumo || {};
  const quando = r.meta.atualizadoEm && r.meta.atualizadoEm.toDate ? r.meta.atualizadoEm.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
  document.getElementById('ec-foot').textContent =
    `Contas a pagar: baixas de ${d(res.baixa_ini)} a ${d(res.baixa_fim)} · ` +
    `Contas a receber: vencimentos de ${d(res.venc_ini)} a ${d(res.venc_fim)} · ` +
    `Saldos Santander em ${d(res.saldo_data)} · Dados publicados em ${quando}.`;
}
