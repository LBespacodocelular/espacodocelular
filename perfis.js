// Perfis de acesso. As mesmas listas estão em firestore.rules (é lá que a segurança vale de verdade).
export const AREAS = {
  financeiro: { nome: 'Financeiro', pagina: 'financeiro.html', descricao: 'Saldo, contas a receber e contas a pagar' },
  faturamento: { nome: 'Faturamento', pagina: 'faturamento.html', descricao: 'Vendas das lojas' },
  // previa: true = a página funciona pelo link direto, mas ainda não aparece no menu nem na tela inicial.
  metas: { nome: 'Metas', pagina: 'metas.html', descricao: 'Meta x realizado por loja e vendedor', previa: true }
};

export const PERFIS = {
  leitor_financeiro: { nome: 'Leitor Financeiro', ve: ['financeiro'], edita: [] },
  leitor_comercial: { nome: 'Leitor Comercial', ve: ['faturamento', 'metas'], edita: [] },
  leitor_geral: { nome: 'Leitor Geral', ve: ['financeiro', 'faturamento', 'metas'], edita: [] },
  editor_financeiro: { nome: 'Editor Financeiro', ve: ['financeiro'], edita: ['financeiro'] },
  editor_comercial: { nome: 'Editor Comercial', ve: ['faturamento', 'metas'], edita: ['faturamento'] },
  editor_geral: { nome: 'Editor Geral', ve: ['financeiro', 'faturamento', 'metas'], edita: ['financeiro', 'faturamento'] },
  // Gerente: só a página de Metas, e só das lojas marcadas para ele na Administração; altera as metas dos vendedores delas.
  gerente_loja: { nome: 'Gerente de loja', ve: ['metas'], edita: [], porLoja: true }
};

// Quem foi aprovado antes de existirem perfis continua vendo o Financeiro.
export const PERFIL_PADRAO = 'leitor_financeiro';
