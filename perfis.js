// Perfis de acesso. As mesmas listas estão em firestore.rules (é lá que a segurança vale de verdade).
export const AREAS = {
  financeiro: { nome: 'Financeiro', pagina: 'financeiro.html', descricao: 'Saldo, contas a receber e contas a pagar' },
  faturamento: { nome: 'Faturamento', pagina: 'faturamento.html', descricao: 'Vendas das lojas' }
};

export const PERFIS = {
  leitor_financeiro: { nome: 'Leitor Financeiro', ve: ['financeiro'], edita: [] },
  leitor_comercial: { nome: 'Leitor Comercial', ve: ['faturamento'], edita: [] },
  leitor_geral: { nome: 'Leitor Geral', ve: ['financeiro', 'faturamento'], edita: [] },
  editor_financeiro: { nome: 'Editor Financeiro', ve: ['financeiro'], edita: ['financeiro'] },
  editor_comercial: { nome: 'Editor Comercial', ve: ['faturamento'], edita: ['faturamento'] },
  editor_geral: { nome: 'Editor Geral', ve: ['financeiro', 'faturamento'], edita: ['financeiro', 'faturamento'] }
};

// Quem foi aprovado antes de existirem perfis continua vendo o Financeiro.
export const PERFIL_PADRAO = 'leitor_financeiro';
