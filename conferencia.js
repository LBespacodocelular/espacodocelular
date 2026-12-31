// Página Conferência (28/12/2026): conferência dos PDFs das lojas, separada do Financeiro (permissão "Conferência" no Admin).
//   Documentos     -> conferencia-docs.js (PDFs lidos × Microvix × fechamento de caixa; marcação "Conferido")
//   Importar PDFs  -> importar-docs.js (envio dos PDFs pelo site até a pasta do OneDrive ser ligada)
// Lojas restritas do usuário valem aqui também (só vê e envia das suas lojas).
import { exigir } from "./sessao.js?v=35";

const s = await exigir('ver:conferencia', 'conferencia');
document.body.classList.add('mostra-pagina');

const carregados = {};
function aba(nome) {
  if (!['documentos', 'importar'].includes(nome)) nome = 'documentos';
  document.querySelectorAll('[data-aba]').forEach((a) => { a.hidden = a.dataset.aba !== nome; });
  document.querySelectorAll('[data-aba-btn]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.abaBtn === nome)));
  if (location.hash !== '#' + nome) history.replaceState(null, '', '#' + nome);
  if (carregados[nome]) { if (nome === 'documentos' && carregados.recarregar) carregados.recarregar(); return; }
  carregados[nome] = true;
  if (nome === 'documentos') import('./conferencia-docs.js?v=11').then((m) => m.iniciarConferenciaDocs(s)).then((f) => { carregados.recarregar = f; }).catch((e) => console.error(e));
  else import('./importar-docs.js?v=6').then((m) => m.iniciarImportarDocs(s)).catch((e) => console.error(e));
}
document.querySelectorAll('[data-aba-btn]').forEach((b) => b.addEventListener('click', () => aba(b.dataset.abaBtn)));
window.addEventListener('hashchange', () => aba((location.hash || '').slice(1)));
aba((location.hash || '').slice(1));
