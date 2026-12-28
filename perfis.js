// Áreas do site e permissões por usuário.
// A segurança de verdade está em firestore.rules (mesma lógica de acessoDe abaixo).
//
// Cadastro do usuário (usuarios/{uid}):
//   acesso: { financeiro: 'ver'|'editar', faturamento: ..., metas: ..., estoque: 'ver' }   (área ausente = sem acesso)
//   todasLojas: true|false  e  lojas: ['3', '7']   (false = só as lojas marcadas, em todas as telas: Financeiro, Faturamento, Metas e Estoque)
// Quem ainda não tem "acesso" (cadastros antigos) usa o perfil antigo, convertido por acessoDe().
export const AREAS = {
  financeiro: { nome: 'Financeiro', pagina: 'financeiro.html', descricao: 'Saldo, contas a receber e contas a pagar', envio: true,
    editar: 'Enviar os arquivos do Financeiro em Atualizar dados' },
  faturamento: { nome: 'Faturamento', pagina: 'faturamento.html', descricao: 'Vendas das lojas', envio: true,
    editar: 'Exceções de alerta de desconto, vendas de outros sistemas (CSV) e curva de Telefonia' },
  metas: { nome: 'Metas', pagina: 'metas.html', descricao: 'Meta x realizado por loja e vendedor', porLoja: true,
    editar: 'Metas das lojas e dos vendedores (com lojas restritas: só os vendedores das lojas marcadas)' },
  estoque: { nome: 'Estoque', pagina: 'estoque.html', descricao: 'Estoque × venda por loja, giro e cobertura, D1 e CF, balanço',
    editar: 'Estoque ideal por loja (planejamento de reposição e compra)' },
  netplace: { nome: 'PayJoy Netplace', pagina: 'netplace.html', descricao: 'Vendas PayJoy para pagamento: cliente, celular, loja e hora da compra', soLeitura: true },
  // Conferência (28/12): quem tem acesso vê os documentos, envia PDFs e marca "Conferido" (um nível só).
  conferencia: { nome: 'Conferência', pagina: 'conferencia.html', descricao: 'PDFs das lojas (contratos e vendas) lidos automaticamente × Microvix e fechamento de caixa', soLeitura: true, ajuda: 'Ver os documentos, enviar PDFs e marcar como conferido' }
};

// Modelos prontos: o administrador escolhe um e ajusta tela por tela, se quiser.
export const PERFIS = {
  leitor_financeiro: { nome: 'Leitor Financeiro', acesso: { financeiro: 'ver' } },
  leitor_comercial: { nome: 'Leitor Comercial', acesso: { faturamento: 'ver', metas: 'ver', estoque: 'ver' } },
  leitor_geral: { nome: 'Leitor Geral', acesso: { financeiro: 'ver', faturamento: 'ver', metas: 'ver', estoque: 'ver' } },
  editor_financeiro: { nome: 'Editor Financeiro', acesso: { financeiro: 'editar' } },
  editor_comercial: { nome: 'Editor Comercial', acesso: { faturamento: 'editar', metas: 'editar', estoque: 'editar' } },
  editor_geral: { nome: 'Editor Geral', acesso: { financeiro: 'editar', faturamento: 'editar', metas: 'editar', estoque: 'editar' } },
  // Gerente: só Metas, só das lojas marcadas; altera as metas dos vendedores delas.
  gerente_loja: { nome: 'Gerente de loja', acesso: { metas: 'editar' }, todasLojas: false }
};

// Quem foi aprovado antes de existirem perfis continua vendo o Financeiro.
export const PERFIL_PADRAO = 'leitor_financeiro';

// Permissões efetivas do cadastro: { acesso, todasLojas, lojas, ve: [...], edita: [...], nome }
export function acessoDe(u) {
  u = u || {};
  let acesso, todasLojas, nome;
  if (u.acesso && typeof u.acesso === 'object') {
    acesso = {};
    Object.keys(AREAS).forEach((k) => { const n = u.acesso[k]; if (n === 'ver' || n === 'editar') acesso[k] = AREAS[k].soLeitura ? 'ver' : n; });
    todasLojas = u.todasLojas !== false;
    nome = PERFIS[u.perfil] && iguais(PERFIS[u.perfil], acesso, todasLojas) ? PERFIS[u.perfil].nome : 'Personalizado';
  } else {
    const p = PERFIS[u.perfil] ? u.perfil : PERFIL_PADRAO;
    acesso = Object.assign({}, PERFIS[p].acesso);
    todasLojas = PERFIS[p].todasLojas !== false;
    nome = PERFIS[p].nome;
  }
  const lojas = Array.isArray(u.lojas) ? u.lojas.map(String) : [];
  const ks = Object.keys(AREAS).filter((k) => acesso[k]);
  return { acesso, todasLojas, lojas, nome, ve: ks, edita: ks.filter((k) => acesso[k] === 'editar') };
}

function iguais(perfil, acesso, todasLojas) {
  const a = perfil.acesso;
  return Object.keys(AREAS).every((k) => (a[k] || '') === (acesso[k] || '')) && (perfil.todasLojas !== false) === todasLojas;
}

// Texto curto para a lista de usuários: "Financeiro: editar · Metas: ver (2 lojas)"
export function resumoAcesso(ac) {
  const partes = Object.keys(AREAS).filter((k) => ac.acesso[k]).map((k) => AREAS[k].nome + ': ' + (ac.acesso[k] === 'editar' ? 'editar' : 'ver'));
  if (!partes.length) return 'Sem acesso a nenhuma tela';
  return partes.join(' · ') + (ac.todasLojas ? ' · todas as lojas' : ` · só ${ac.lojas.length} loja${ac.lojas.length === 1 ? '' : 's'}`);
}
