// Arquivos CSV de outros sistemas (sem API): modelos, leitura e conversão.
// Aceita separador ";" (padrão do Excel em português), "," ou tabulação; números "1.234,56" ou "1234.56";
// datas "16/12/2026" ou "2026-12-16". A primeira linha é o cabeçalho (os nomes das colunas abaixo).

export const MODELOS = {
  financeiro: {
    arquivo: 'modelo-financeiro.csv',
    colunas: ['tipo', 'portal', 'empresa', 'centro_custo', 'categoria', 'pagador', 'data', 'status', 'valor', 'taxa_cartao', 'qtd', 'conta'],
    exemplo: [
      ['PAGO', 'Espaço do Celular', 'EXEMPLO Itajaí SC', 'Loja - Itajai (SC)', 'Tarifa Bancária', '', '01/12/2026', '', '7,50', '', '1', ''],
      ['RECEBER', '', 'EXEMPLO Navegantes', '', '', 'Acreditacred', '20/12/2026', 'Em aberto', '6.365,00', '0', '6', ''],
      ['SALDO', '', '', '', '', '', '16/12/2026', '', '74.882,04', '', '', 'EXEMPLO Itajaí'],
    ],
  },
  faturamento: {
    arquivo: 'modelo-faturamento.csv',
    colunas: ['data', 'loja', 'nota', 'vendedor', 'setor', 'produto', 'marca', 'modelo', 'quantidade', 'valor_tabela', 'valor_vendido', 'custo', 'forma_pagamento', 'cliente', 'tipo'],
    exemplo: [
      ['16/12/2026', 'Loja Exemplo', 'EXEMPLO-1', 'Maria Silva', 'Telefonia', 'Samsung A17 128GB', 'Samsung', 'A17', '1', '1.300,00', '1.200,00', '640,00', 'Aiva', '123', 'VENDA'],
      ['16/12/2026', 'Loja Exemplo', 'EXEMPLO-1', 'Maria Silva', 'Acessórios', 'Película 3D A17', '', '', '1', '50,00', '50,00', '5,00', 'Aiva', '123', 'VENDA'],
    ],
  },
};

// Texto do arquivo-modelo: cabeçalho + linhas de exemplo (que devem ser apagadas antes do envio).
export function textoModelo(area) {
  const m = MODELOS[area];
  return '﻿' + [m.colunas, ...m.exemplo].map((l) => l.map(cel).join(';')).join('\r\n') + '\r\n';
}
const cel = (v) => (/[;"\r\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v);

// ---------- Leitura ----------
export function lerCSV(texto) {
  texto = String(texto || '').replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/, 1)[0] || '';
  const conta = (c) => primeira.split(c).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => conta(b) - conta(a))[0];
  const linhas = []; let lin = [], campo = '', aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') { if (texto[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { lin.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && texto[i + 1] === '\n') i++; lin.push(campo); linhas.push(lin); lin = []; campo = ''; }
    else campo += c;
  }
  if (campo !== '' || lin.length) { lin.push(campo); linhas.push(lin); }
  const uteis = linhas.filter((l) => l.some((x) => String(x).trim() !== ''));
  const cab = (uteis.shift() || []).map((x) => norm(x).replace(/\s+/g, '_'));
  return { cab, linhas: uteis.map((l) => l.map((x) => String(x).trim())) };
}
const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function numero(s) {
  let t = String(s == null ? '' : s).replace(/R\$|\s/g, '');
  if (t === '') return null;
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (t.includes(',')) t = t.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}
export function data(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return valida(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return valida(m[3], m[2].padStart(2, '0'), m[1].padStart(2, '0'));
  return null;
}
function valida(a, m, d) { const x = new Date(`${a}-${m}-${d}T12:00:00`); return (x.getMonth() + 1 === +m && x.getDate() === +d) ? `${a}-${m}-${d}` : null; }

// Confere o cabeçalho e devolve uma função para ler cada coluna pelo nome.
function colunas(area, cab, erros) {
  const faltam = MODELOS[area].colunas.filter((c) => !cab.includes(c));
  if (faltam.length) erros.push('Faltam colunas no cabeçalho: ' + faltam.join(', ') + '. Use o arquivo-modelo.');
  const idx = {}; cab.forEach((c, i) => { idx[c] = i; });
  return (linha, nome) => (idx[nome] == null ? '' : (linha[idx[nome]] || '').trim());
}
const limitar = (arr) => (arr.length > 15 ? arr.slice(0, 15).concat('… e mais ' + (arr.length - 15) + ' problema(s).') : arr);
const r2 = (v) => Math.round(v * 100) / 100;
const ehExemplo = (v) => /^EXEMPLO/i.test(v);

// ---------- Financeiro: CSV -> objeto { faturas, receber, saldos } (mesmo formato de antes) ----------
export function converterFinanceiro(texto) {
  const erros = [], { cab, linhas } = lerCSV(texto), col = colunas('financeiro', cab, erros);
  const faturas = new Map(), receber = new Map(), saldos = [];
  const pe = [], avisos = []; let exemplo = 0;
  if (!erros.length) linhas.forEach((l, i) => {
    if (l.some(ehExemplo)) { exemplo++; return; }
    const n = `Linha ${i + 2}`, g = (c) => col(l, c), tipo = norm(g('tipo')).toUpperCase();
    const dt = data(g('data')), v = numero(g('valor'));
    if (!dt) pe.push(`${n}: data "${g('data')}" inválida (use 16/12/2026).`);
    if (v === null || Number.isNaN(v)) pe.push(`${n}: valor "${g('valor')}" inválido.`);
    if (tipo === 'PAGO' || tipo === 'PAGAR') {
      const p = norm(g('portal')), portal = /franq|conect|25197/.test(p) ? 'Conect / Franqueadora' : (/espaco|loja|25227/.test(p) ? 'Espaço do Celular' : '');
      if (!portal) pe.push(`${n}: portal "${g('portal')}" inválido (use "Espaço do Celular" ou "Conect / Franqueadora").`);
      ['empresa', 'centro_custo', 'categoria'].forEach((c) => { if (!g(c)) pe.push(`${n}: ${c} vazio.`); });
      const q = numero(g('qtd') || '1');
      const k = [portal, g('empresa'), g('centro_custo'), g('categoria'), dt].join('|');
      const o = faturas.get(k) || { portal, empresa: g('empresa'), centro_custo: g('centro_custo'), categoria: g('categoria').replace(/Sistema \/ Software de TI/i, 'Sistema / Softwares e TI'), data_baixa: dt, valor: 0, qtd: 0 };
      o.valor += v || 0; o.qtd += q > 0 ? Math.round(q) : 1; faturas.set(k, o);
    } else if (tipo === 'RECEBER' || tipo === 'RECEBIVEL') {
      const st = /receb/i.test(g('status')) ? 'Recebido' : (/aberto/i.test(g('status')) ? 'Em aberto' : '');
      if (!st) pe.push(`${n}: status "${g('status')}" inválido (use "Em aberto" ou "Recebido").`);
      ['empresa', 'pagador'].forEach((c) => { if (!g(c)) pe.push(`${n}: ${c} vazio.`); });
      const tx = numero(g('taxa_cartao') || '0'), q = numero(g('qtd') || '1');
      if (Number.isNaN(tx)) pe.push(`${n}: taxa_cartao "${g('taxa_cartao')}" inválida.`);
      const k = [g('empresa'), g('pagador'), dt, st].join('|');
      const o = receber.get(k) || { empresa: g('empresa'), pagador: g('pagador'), vencimento: dt, status: st, valor: 0, taxa_cartao: 0, qtd: 0 };
      o.valor += v || 0; o.taxa_cartao += tx || 0; o.qtd += q > 0 ? Math.round(q) : 1; receber.set(k, o);
    } else if (tipo === 'SALDO') {
      if (!g('conta')) pe.push(`${n}: conta vazia.`);
      saldos.push({ conta: g('conta'), saldo: String(r2(v || 0)), data: dt || '' });
    } else pe.push(`${n}: tipo "${g('tipo')}" inválido (use PAGO, RECEBER ou SALDO).`);
  });
  erros.push(...limitar(pe));
  if (exemplo) avisos.push(`${exemplo} linha(s) de exemplo do modelo foram ignoradas.`);
  if (linhas.length === exemplo && !erros.length) erros.push('O arquivo não tem linhas de dados (só as de exemplo).');
  const s = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, typeof x === 'number' ? String(r2(x)) : x]));
  return { erros, avisos, dados: { faturas: [...faturas.values()].map(s), receber: [...receber.values()].map(s), saldos } };
}

// ---------- Faturamento: CSV -> linhas por dia ----------
const SETORES = { telefonia: 'Telefonia', acessorios: 'Acessórios', acessorio: 'Acessórios', inovare: 'Inovare', assistencia: 'Assistência', tablet: 'Tablet', tablets: 'Tablet', geral: 'Geral' };
// Linha guardada: [loja, nota, vendedor, setor, produto, marca, modelo, qtd, tabela, vendido, custo, forma_pagamento, cliente, devolucao(0/1)]
export function converterFaturamento(texto) {
  const erros = [], avisos = [], { cab, linhas } = lerCSV(texto), col = colunas('faturamento', cab, erros);
  const dias = {}, pe = [];
  let exemplo = 0;
  if (!erros.length) linhas.forEach((l, i) => {
    const n = `Linha ${i + 2}`, g = (c) => col(l, c);
    if (l.some(ehExemplo)) { exemplo++; return; }
    const dt = data(g('data')), setor = SETORES[norm(g('setor'))];
    const q = numero(g('quantidade') || '1'), vt = numero(g('valor_tabela')), vv = numero(g('valor_vendido')), cu = numero(g('custo'));
    if (!dt) pe.push(`${n}: data "${g('data')}" inválida (use 16/12/2026).`);
    if (!g('loja')) pe.push(`${n}: loja vazia.`);
    if (!g('nota')) pe.push(`${n}: nota vazia.`);
    if (!setor) pe.push(`${n}: setor "${g('setor')}" inválido (use Telefonia, Acessórios, Inovare, Assistência, Tablet ou Geral).`);
    if (!g('produto')) pe.push(`${n}: produto vazio.`);
    if (q === null || Number.isNaN(q) || q <= 0) pe.push(`${n}: quantidade "${g('quantidade')}" inválida.`);
    if (vv === null || Number.isNaN(vv)) pe.push(`${n}: valor_vendido "${g('valor_vendido')}" inválido.`);
    if (Number.isNaN(vt)) pe.push(`${n}: valor_tabela "${g('valor_tabela')}" inválido.`);
    if (Number.isNaN(cu)) pe.push(`${n}: custo "${g('custo')}" inválido.`);
    if (/^\d{11}$|^\d{14}$|\d{3}\.\d{3}\.\d{3}-\d{2}/.test(g('cliente'))) pe.push(`${n}: a coluna cliente parece ter CPF/CNPJ. Use só o código do cliente.`);
    const dev = /devol/i.test(g('tipo')) ? 1 : 0;
    if (!dt) return;
    (dias[dt] = dias[dt] || []).push([g('loja'), g('nota'), g('vendedor'), setor || 'Geral', g('produto').slice(0, 90), g('marca'), g('modelo'),
      q || 1, r2(Math.abs(vt == null ? (vv || 0) : vt)), r2(Math.abs(vv || 0)), cu == null || Number.isNaN(cu) ? null : r2(Math.abs(cu)), g('forma_pagamento'), g('cliente'), dev]);
  });
  erros.push(...limitar(pe));
  if (exemplo) avisos.push(`${exemplo} linha(s) de exemplo do modelo foram ignoradas.`);
  const todas = Object.values(dias).flat();
  if (!todas.length && !erros.length) erros.push('O arquivo não tem linhas de venda.');
  const lojas = [...new Set(todas.map((x) => x[0]))].sort();
  const resumo = {
    dias: Object.keys(dias).sort(), lojas, linhas: todas.length,
    notas: new Set(todas.map((x) => x[0] + '|' + x[1])).size,
    vendido: r2(todas.reduce((a, x) => a + (x[13] ? -x[9] : x[9]), 0)),
  };
  return { erros, avisos, dias, resumo };
}
