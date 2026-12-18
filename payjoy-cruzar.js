// PayJoy: regras das notas e cruzamento. Usado pelo relatório (payjoy.js) e pelo aviso do topo (sessao.js).
// O certo, para cada venda PayJoy:
//   1) NF-e modelo 55, natureza "venda de mercadoria", em nome da PayJoy, com o nome do cliente nas informações complementares;
//   2) venda interna (série D1) em nome do cliente (a natureza dela pode variar; pode não levar o plano PayJoy).
// Nunca NFC-e (modelo 65).
export const JANELA = 7;              // dias de diferença aceitos entre a NF-e e a venda interna (era 3; 7 desde 18/12, a pedido)
export const INICIO = '2026-12-12';   // o processo das duas notas começou em 12/12/2026; antes disso nada é conferido
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const PARTICULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'CLIENTE', 'NOME', 'CPF', 'DATA', 'NASCIMENTO', 'CEP', 'TELEFONE', 'FONE', 'CEL', 'IMEI', 'RUA', 'AVENIDA', 'BAIRRO', 'NUMERO',
  // texto do sistema, não é nome de cliente (ex.: "Faturas geradas 65625(001)"): NF-e só com isso conta como sem nome
  'FATURA', 'FATURAS', 'GERADA', 'GERADAS', 'PARCELA', 'PARCELAS', 'VENCIMENTO', 'VALOR', 'TOTAL', 'PAYJOY', 'ENTRADA', 'DOCUMENTO', 'ORIGEM', 'PEDIDO', 'REF']);
export const tokens = (s) => norm(s).split(/[^A-Z]+/).filter((t) => t.length >= 3 && !PARTICULAS.has(t));
const diasEntre = (a, b) => Math.abs((new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / 86400000);
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const nota = (r) => `${r.doc}/${r.s} (${dm(r.d)})`;
export const tipo = (r) => { const m = String(r.mod || ''); if (m === '65' || m === '35') return 'nfce'; if (m === '55' || m === '30') return 'nfe'; if (m === 'interna' || m === '3' || /^D/i.test(r.s || '')) return 'interna'; return 'outra'; };
// Natureza: só avalia quando o coletor já trouxe o campo (registros antigos não têm).
// A natureza da venda interna D1 varia (no Microvix sai como "venda de mercadoria"); só a da NF-e é conferida.
const natOk = (r, t) => { if (t !== 'nfe' || r.nat == null || r.nat === '') return true; return /VENDA DE MERCADORIA/.test(norm(r.nat)); };

// Quanto o nome escrito na observação da NF-e bate com o cliente da venda interna (0 = nada).
function pontos(obs, cli) {
  const a = tokens(obs), bl = tokens(cli), b = new Set(bl); if (!a.length || !b.size) return 0;
  const comuns = a.filter((t) => b.has(t)).length;
  if (comuns >= 2) return comuns + 1;
  if (comuns === 1 && a.includes(bl[0])) return 1;
  return 0;
}

// Situações (a ordem é a de gravidade na tela). "imediato": já é erro na hora; os demais esperam o dia seguinte (a 2ª nota pode sair depois).
export const SIT = {
  nfce: { t: 'Emitida em NFC-e (modelo 65)', c: '#c62828', imediato: true,
    regra: 'A venda está no plano de pagamento PayJoy (ou o cliente da nota é a PayJoy) e a nota foi emitida como NFC-e, modelo 65 (cupom).',
    corrigir: 'Venda PayJoy nunca pode sair em NFC-e. Cancelar a NFC-e e emitir a NF-e modelo 55 em nome da PayJoy e a venda interna D1 em nome do cliente.' },
  nfe_cliente: { t: 'NF-e no nome do cliente', c: '#c62828', imediato: true,
    regra: 'A venda está no plano PayJoy e foi emitida como NF-e modelo 55, mas o destinatário da nota é o próprio cliente, não a PayJoy.',
    corrigir: 'A NF-e da venda PayJoy deve sair em nome da PAYJOY TECNOLOGIA E SERVICOS FINANCEIROS, com o nome do cliente nas informações complementares. A nota no nome do cliente é a venda interna D1.' },
  interna_pj: { t: 'Venda interna no nome da PayJoy', c: '#c62828', imediato: true,
    regra: 'O cliente da nota é a PayJoy, mas a nota não é NF-e modelo 55 (é venda interna D1 ou outro documento).',
    corrigir: 'Só a NF-e modelo 55 fica no nome da PayJoy. A venda interna D1 deve ser refeita no nome do cliente.' },
  natureza: { t: 'Natureza da operação errada', c: '#c62828', imediato: true,
    regra: 'A NF-e da PayJoy foi emitida com natureza da operação diferente de "venda de mercadoria". A natureza da venda interna D1 não é conferida.',
    corrigir: 'Reemitir a NF-e com a natureza venda de mercadoria.' },
  falta_nfe: { t: 'Falta a NF-e da PayJoy', c: '#c62828',
    regra: 'Existe venda interna D1 no plano PayJoy, mas nenhuma NF-e da PayJoy da mesma loja, emitida até 7 dias antes ou depois, tem o nome desse cliente nas informações complementares, cita essa D1 como documento de origem ou tem o mesmo valor (quando a NF-e está sem nome).',
    corrigir: 'Emitir a NF-e modelo 55 em nome da PayJoy com o nome do cliente nas informações complementares. Se a NF-e já existe, conferir se o nome do cliente foi escrito.' },
  falta_interna: { t: 'Falta a venda interna', c: '#c62828',
    regra: 'Existe NF-e da PayJoy com um nome de cliente nas informações complementares, mas não há venda interna D1 desse cliente na mesma loja até 7 dias antes ou depois.',
    corrigir: 'Emitir a venda interna D1 no nome do cliente. Se ela existe com outro nome ou em outra loja, corrigir o cadastro ou a nota.' },
  semnome_sempar: { t: 'NF-e sem nome e sem venda interna', c: '#c62828',
    regra: 'A NF-e da PayJoy não tem o nome do cliente nas informações complementares e não há venda interna D1 com o mesmo valor de venda ou financiado na mesma loja até 7 dias antes ou depois.',
    corrigir: 'Informar o nome do cliente nas informações complementares da NF-e (carta de correção) e emitir a venda interna D1 no nome do cliente.' },
  ok: { t: 'OK', c: '#2e7d32',
    regra: 'NF-e modelo 55 em nome da PayJoy, natureza venda de mercadoria, e venda interna D1 no nome do cliente, na mesma loja, até 7 dias. O par é achado pelo nome do cliente (ou documento de origem) nas informações complementares; se a NF-e não tem o nome, pelo mesmo valor de venda ou financiado (desde 18/12 isso também conta como OK, com uma observação na linha).',
    corrigir: '' }
};

export function cruzar(regs) {
  const vivos = regs.filter((r) => !r.canc && r.d >= INICIO), linhas = [];
  const chave = (r) => r.d + '|pj|' + r.e + '|' + r.id;
  const add = (sit, nf, int, extra) => { const r = nf || int; linhas.push({ sit, nf, int, d: r.d, e: r.e, k: chave(r), erros: extra || [] }); };
  const nfs = [], ints = [], nfces = [];
  vivos.forEach((r) => {
    const t = tipo(r);
    if (r.cand) { if (t === 'interna' && !r.pj) ints.push(r); return; }      // venda interna do dia sem o plano PayJoy: só serve de par
    if (t === 'nfce') { add('nfce', r.pj ? r : null, r.pj ? null : r, [`Nota ${nota(r)} emitida em NFC-e (modelo 65)${r.pj ? ' em nome da PayJoy' : ' para ' + (r.cli || 'o cliente')}. Venda PayJoy só pode ter NF-e modelo 55 (PayJoy) e venda interna D1 (cliente).`]); if (r.pj) nfces.push(linhas[linhas.length - 1]); return; }
    if (t === 'nfe' && !r.pj) { add('nfe_cliente', null, r, [`NF-e ${nota(r)} emitida no nome de ${r.cli || 'cliente'}. A NF-e da venda PayJoy deve sair em nome da PayJoy, com o cliente nas informações complementares.`]); return; }
    if (t !== 'nfe' && r.pj) { add('interna_pj', null, r, [`Venda ${nota(r)} lançada em nome da PayJoy${t === 'interna' ? ' na série interna' : ''}. A venda interna D1 deve sair no nome do cliente; só a NF-e 55 fica no nome da PayJoy.`]); return; }
    if (t === 'nfe') nfs.push(r); else ints.push(r);
  });
  // par NF-e PayJoy × venda interna do cliente
  const usada = new Set(), nfLig = new Map(), pares = [];
  nfs.forEach((n) => ints.forEach((i) => { if (i.e !== n.e || diasEntre(i.d, n.d) > JANELA) return; const p = pontos(n.obs, i.cli); if (p) pares.push([p - diasEntre(i.d, n.d) * 0.01, n, i]); }));
  // a NF-e pode citar a venda interna de origem ("Documento origem 612 D1"): esse par vale mais que o nome
  nfs.forEach((n) => { const m = String(n.obs || '').match(/origem\s*(?:n[ºo°.]*\s*)?(\d+)\s*(?:\/\s*)?(D\w*)/i); if (!m) return;
    ints.forEach((i) => { if (i.e === n.e && String(i.doc) === m[1] && String(i.s).toUpperCase() === m[2].toUpperCase()) pares.push([100, n, i]); }); });
  pares.sort((a, b) => b[0] - a[0]);
  pares.forEach(([, n, i]) => { if (nfLig.has(n) || usada.has(i)) return; nfLig.set(n, [i, 'nome']); usada.add(i); });
  // NF-e sem o nome do cliente: par provável pelo mesmo valor de venda (a NF-e é reemitida pelo valor da venda,
  // não pelo financiado) ou pelo mesmo valor financiado; mesma loja, até 7 dias, o dia mais próximo primeiro
  nfs.forEach((n) => { if (nfLig.has(n) || tokens(n.obs).length) return;
    const igual = (a, b) => a && b && Math.abs(a - b) < 0.01;
    const cands = ints.filter((x) => !usada.has(x) && x.e === n.e && diasEntre(x.d, n.d) <= JANELA && (igual(x.v, n.v) || igual(x.pl, n.pl)))
      .sort((a, b) => diasEntre(a.d, n.d) - diasEntre(b.d, n.d) || (igual(b.v, n.v) - igual(a.v, n.v)) || (b.pl ? 1 : 0) - (a.pl ? 1 : 0));
    const i = cands[0]; if (i) { nfLig.set(n, [i, 'valor']); usada.add(i); } });
  // NFC-e da PayJoy (erro): liga à venda interna do mesmo cliente/valor, para a mesma venda não aparecer também como "Falta a NF-e"
  nfces.forEach((l) => { const n = l.nf; const igual = (a, b) => a && b && Math.abs(a - b) < 0.01;
    const cands = ints.filter((x) => !usada.has(x) && x.e === n.e && diasEntre(x.d, n.d) <= JANELA && (pontos(n.obs, x.cli) || igual(x.v, n.v) || (n.pl && igual(x.pl, n.pl))))
      .sort((a, b) => (pontos(n.obs, b.cli) - pontos(n.obs, a.cli)) || ((a.cand ? 1 : 0) - (b.cand ? 1 : 0)) || diasEntre(a.d, n.d) - diasEntre(b.d, n.d));
    const i = cands[0]; if (!i) return; usada.add(i); l.int = i;
    l.erros.push(`Venda interna correspondente: ${nota(i)} de ${i.cli || 'cliente'} (mesmo ${pontos(n.obs, i.cli) ? 'cliente' : 'valor'}); falta só trocar a NFC-e pela NF-e modelo 55 em nome da PayJoy.`); });
  const natErros = (n, i) => { const e = [];
    if (n && !natOk(n, 'nfe')) e.push(`NF-e ${nota(n)} com natureza "${n.nat}"; o certo é venda de mercadoria.`);
    if (i && !natOk(i, 'interna')) e.push(`Venda interna ${nota(i)} com natureza "${i.nat}"; o certo é venda interna.`);
    return e; };
  nfs.forEach((n) => {
    const lig = nfLig.get(n), i = lig ? lig[0] : null, semNome = !tokens(n.obs).length, e = [];
    let sit;
    if (!lig) { sit = semNome ? 'semnome_sempar' : 'falta_interna';
      e.push(semNome ? `NF-e ${nota(n)} sem o nome do cliente nas informações complementares e sem venda interna correspondente.` : `NF-e ${nota(n)} da PayJoy sem a venda interna D1 em nome do cliente (até ${JANELA} dias).`); }
    else if (lig[1] === 'valor') { sit = 'ok'; e.push(`Observação: par achado pelo valor (${Math.abs(i.v - n.v) < 0.01 ? 'mesmo valor de venda' : 'mesmo valor financiado'}), porque a NF-e ${nota(n)} não tem o nome do cliente nas informações complementares: venda interna ${nota(i)} de ${i.cli}.`); }
    else sit = 'ok';
    const ne = natErros(n, i); if (ne.length) { if (sit === 'ok') sit = 'natureza'; e.push(...ne); }
    add(sit, n, i, e);
  });
  ints.filter((i) => !usada.has(i) && !i.cand).forEach((i) => add('falta_nfe', null, i, [`Venda interna ${nota(i)} de ${i.cli || 'cliente'} no plano PayJoy sem a NF-e modelo 55 em nome da PayJoy com o nome do cliente (até ${JANELA} dias).`, ...natErros(null, i)]));
  linhas.forEach((l) => { l.erro = l.erros.join(' '); });
  return linhas;
}

// Erros que entram no aviso do topo: os imediatos desde hoje; os de par faltando só a partir do dia seguinte.
export const entraNoAviso = (l, hoje) => l.sit !== 'ok' && (SIT[l.sit].imediato ? l.d <= hoje : l.d < hoje);
