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
  'FATURA', 'FATURAS', 'GERADA', 'GERADAS', 'PARCELA', 'PARCELAS', 'VENCIMENTO', 'VALOR', 'TOTAL', 'PAYJOY', 'ENTRADA', 'DOCUMENTO', 'ORIGEM', 'PEDIDO', 'REF',
  // texto padrão de garantia da Quality ("A garantia do produto é mediante a apresentação da Nota Fiscal"), 29/12
  'GARANTIA', 'PRODUTO', 'MEDIANTE', 'APRESENTACAO', 'NOTA', 'FISCAL']);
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
  vale: { t: 'OK · cliente em NFC-e (gerar vale)', c: '#ef6c00',
    regra: 'NF-e modelo 55 em nome da PayJoy e a venda do cliente emitida como NFC-e (modelo 65) em vez da venda interna D1, na mesma loja, até 7 dias. Pode acontecer; nesse caso o imposto sai em dobro.',
    corrigir: 'Gerar o vale referente ao imposto duplicado da NFC-e do cliente.' },
  ok: { t: 'OK', c: '#2e7d32',
    regra: 'NF-e modelo 55 em nome da PayJoy, natureza venda de mercadoria, e venda interna D1 no nome do cliente, na mesma loja, até 7 dias. O par é achado pelo nome do cliente (ou documento de origem) nas informações complementares; se a NF-e não tem o nome, pelo mesmo valor de venda ou financiado (desde 18/12 isso também conta como OK, com uma observação na linha).',
    corrigir: '' }
};

export function cruzar(regs) {
  const vivos = regs.filter((r) => !r.canc && r.d >= INICIO), linhas = [];
  const chave = (r) => r.d + '|pj|' + r.e + '|' + r.id;
  const add = (sit, nf, int, extra) => { const r = nf || int; linhas.push({ sit, nf, int, d: r.d, e: r.e, k: chave(r), erros: extra || [] }); };
  const nfs = [], ints = [], nfces = [], pjInts = [];
  vivos.forEach((r) => {
    const t = tipo(r);
    if (r.cand) { if (t === 'interna' && !r.pj) ints.push(r); return; }      // venda interna do dia sem o plano PayJoy: só serve de par
    if (t === 'nfce' && !r.pj) { r.nfce = true; ints.push(r); return; }   // 29/12: venda do cliente em NFC-e pode ser o par da NF-e da PayJoy (gera vale do imposto duplicado)
    if (t === 'nfce') { add('nfce', r.pj ? r : null, r.pj ? null : r, [`Nota ${nota(r)} emitida em NFC-e (modelo 65)${r.pj ? ' em nome da PayJoy' : ' para ' + (r.cli || 'o cliente')}. Venda PayJoy só pode ter NF-e modelo 55 (PayJoy) e venda interna D1 (cliente).`]); if (r.pj) nfces.push(linhas[linhas.length - 1]); return; }
    if (t === 'nfe' && !r.pj) { add('nfe_cliente', null, r, [`NF-e ${nota(r)} emitida no nome de ${r.cli || 'cliente'}. A NF-e da venda PayJoy deve sair em nome da PayJoy, com o cliente nas informações complementares.`]); return; }
    if (t !== 'nfe' && r.pj) { add('interna_pj', null, r, [`Venda ${nota(r)} lançada em nome da PayJoy${t === 'interna' ? ' na série interna' : ''}. A venda interna D1 deve sair no nome do cliente; só a NF-e 55 fica no nome da PayJoy.`]); pjInts.push(linhas[linhas.length - 1]); return; }
    if (t === 'nfe') nfs.push(r); else ints.push(r);
  });
  // par NF-e PayJoy × venda interna do cliente
  const usada = new Set(), nfLig = new Map(), pares = [];
  // 29/12: NF-e reemitida para corrigir uma nota PayJoy devolvida ou cancelada (mesma loja, mesmo valor, emitida antes): a janela
  // de 7 dias também conta a partir da data da nota substituída (ex.: NFC-e 139/4 de 22/12 devolvida e NF-e 29/3 emitida em 29/12).
  const origem = (n) => { const m = String(n.obs || '').match(/origem\s*(?:n[ºo°.]*\s*)?(\d+)\s*(?:\/\s*)?(D\w*)/i); return m ? { doc: m[1], s: m[2].toUpperCase() } : null; };
  const mesmaNota = (r, o) => String(r.doc) === o.doc && String(r.s).toUpperCase() === o.s;
  // D1 citadas como origem que foram canceladas (ex.: a D1 no nome da PayJoy foi cancelada e refeita no nome do cliente) ou devolvidas
  const canceladas = regs.filter((r) => r.canc && tipo(r) === 'interna');
  const origemCancelada = (n) => { const o = origem(n); return o ? canceladas.find((r) => r.e === n.e && mesmaNota(r, o)) || null : null; };
  const substituidas = regs.filter((r) => r.canc && r.pj && !r.dvl && (tipo(r) === 'nfe' || tipo(r) === 'nfce'));
  const datasRef = new Map();
  const refs = (n) => { if (!datasRef.has(n)) { const oc = origemCancelada(n); datasRef.set(n, [n.d, ...(oc ? [oc.d] : []), ...substituidas.filter((o) => o.e === n.e && o.d <= n.d && o !== n && Math.abs((o.v || 0) - (n.v || 0)) <= 0.05).map((o) => o.d)]); } return datasRef.get(n); };
  const dist = (i, n) => Math.min(...refs(n).map((d) => diasEntre(i.d, d)));
  nfs.forEach((n) => ints.forEach((i) => { if (i.e !== n.e || dist(i, n) > JANELA) return; const p = pontos(n.obs, i.cli); if (p) pares.push([p - dist(i, n) * 0.01, n, i]); }));
  // a NF-e pode citar a venda interna de origem ("Documento origem 612 D1"): esse par vale mais que o nome
  nfs.forEach((n) => { const m = String(n.obs || '').match(/origem\s*(?:n[ºo°.]*\s*)?(\d+)\s*(?:\/\s*)?(D\w*)/i); if (!m) return;
    ints.forEach((i) => { if (i.e === n.e && String(i.doc) === m[1] && String(i.s).toUpperCase() === m[2].toUpperCase()) pares.push([100, n, i]); }); });
  // 29/12: a D1 citada como origem existe, mas está no nome da PayJoy: junta a NF-e à linha "Venda interna no nome da PayJoy" (uma linha só)
  const pjLig = new Map();
  nfs.forEach((n) => { const o = origem(n); if (!o || pares.some((p) => p[1] === n)) return;   // só quando a NF-e não achou outro par
    const l = pjInts.find((x) => !x.nf && x.e === n.e && mesmaNota(x.int, o)); if (!l) return;
    l.nf = n; pjLig.set(n, l); l.erros.push(`A NF-e ${nota(n)} da PayJoy cita esta D1 como documento de origem (a NF-e está certa); falta refazer a D1 no nome do cliente.`); });
  pares.sort((a, b) => b[0] - a[0]);
  pares.forEach(([, n, i]) => { if (nfLig.has(n) || usada.has(i)) return; nfLig.set(n, [i, 'nome']); usada.add(i); });
  // NF-e sem o nome do cliente: par provável pelo mesmo valor de venda (a NF-e é reemitida pelo valor da venda,
  // não pelo financiado) ou pelo mesmo valor financiado; mesma loja, até 7 dias, o dia mais próximo primeiro
  // (29/12: também quando a D1 citada como origem foi cancelada: a D1 refeita no nome do cliente tem outro número)
  nfs.forEach((n) => { if (nfLig.has(n) || (tokens(n.obs).length && !origemCancelada(n))) return;
    const igual = (a, b) => a && b && Math.abs(a - b) <= 0.05;   // 29/12: tolera centavos (1700,01 × 1700)
    const cands = ints.filter((x) => !usada.has(x) && x.e === n.e && dist(x, n) <= JANELA && (igual(x.v, n.v) || igual(x.pl, n.pl)))
      .sort((a, b) => dist(a, n) - dist(b, n) || (igual(b.v, n.v) - igual(a.v, n.v)) || (b.pl ? 1 : 0) - (a.pl ? 1 : 0));
    const i = cands[0]; if (i) { nfLig.set(n, [i, 'valor']); usada.add(i); } });
  // NFC-e da PayJoy (erro): liga à venda interna do mesmo cliente/valor, para a mesma venda não aparecer também como "Falta a NF-e"
  nfces.forEach((l) => { const n = l.nf; const igual = (a, b) => a && b && Math.abs(a - b) <= 0.05;   // 29/12: tolera centavos (1700,01 × 1700)
    const cands = ints.filter((x) => !usada.has(x) && x.e === n.e && diasEntre(x.d, n.d) <= JANELA && (pontos(n.obs, x.cli) || igual(x.v, n.v) || (n.pl && igual(x.pl, n.pl))))
      .sort((a, b) => (pontos(n.obs, b.cli) - pontos(n.obs, a.cli)) || ((a.cand ? 1 : 0) - (b.cand ? 1 : 0)) || diasEntre(a.d, n.d) - diasEntre(b.d, n.d));
    const i = cands[0]; if (!i) return; usada.add(i); l.int = i;
    l.erros.push(`Venda interna correspondente: ${nota(i)} de ${i.cli || 'cliente'} (mesmo ${pontos(n.obs, i.cli) ? 'cliente' : 'valor'}); falta só trocar a NFC-e pela NF-e modelo 55 em nome da PayJoy.`); });
  const natErros = (n, i) => { const e = [];
    if (n && !natOk(n, 'nfe')) e.push(`NF-e ${nota(n)} com natureza "${n.nat}"; o certo é venda de mercadoria.`);
    if (i && !natOk(i, 'interna')) e.push(`Venda interna ${nota(i)} com natureza "${i.nat}"; o certo é venda interna.`);
    return e; };
  nfs.forEach((n) => {
    const pl = pjLig.get(n); if (pl) { pl.erros.push(...natErros(n, null)); return; }   // já está na linha da D1 no nome da PayJoy
    const lig = nfLig.get(n), i = lig ? lig[0] : null, semNome = !tokens(n.obs).length, e = [];
    let sit;
    if (!lig) { sit = semNome ? 'semnome_sempar' : 'falta_interna';
      e.push(semNome ? `NF-e ${nota(n)} sem o nome do cliente nas informações complementares e sem venda interna correspondente.` : `NF-e ${nota(n)} da PayJoy sem a venda interna D1 em nome do cliente (até ${JANELA} dias).`);
      const o = origem(n), c = o && canceladas.find((r) => r.e === n.e && mesmaNota(r, o));
      if (c) e.push(`A D1 ${nota(c)} citada como documento de origem está ${c.dev ? 'devolvida (' + c.dev + ')' : 'cancelada'}${c.pj ? ' e estava no nome da PayJoy' : ''}: emitir a venda interna D1 no nome do cliente.`); }
    else if (i.nfce) { sit = 'vale'; e.push(`Venda do cliente ${nota(i)} de ${i.cli || 'cliente'} emitida em NFC-e (modelo 65) em vez da venda interna D1: gerar o vale do imposto duplicado.${lig[1] === 'valor' ? ' (Par achado pelo valor, porque a NF-e não tem o nome do cliente.)' : ''}`); }
    else if (lig[1] === 'valor') { sit = 'ok'; e.push(`Observação: par achado pelo valor (${Math.abs(i.v - n.v) < 0.01 ? 'mesmo valor de venda' : 'mesmo valor financiado'}), porque a NF-e ${nota(n)} não tem o nome do cliente nas informações complementares: venda interna ${nota(i)} de ${i.cli}.`);  const oc = origemCancelada(n); if (oc) e.push(`A D1 ${nota(oc)} citada como origem está cancelada; o par é a D1 refeita ${nota(i)}.`); }
    else sit = 'ok';
    const ne = natErros(n, i); if (ne.length) { if (sit === 'ok') sit = 'natureza'; e.push(...ne); }
    add(sit, n, i, e);
  });
  ints.filter((i) => !usada.has(i) && !i.cand && i.nfce).forEach((i) => add('nfce', null, i, [`Nota ${nota(i)} emitida em NFC-e (modelo 65) para ${i.cli || 'o cliente'} no plano PayJoy, sem NF-e da PayJoy com esse cliente (até ${JANELA} dias). Venda PayJoy precisa da NF-e modelo 55 em nome da PayJoy; se a NFC-e do cliente ficar, gerar o vale do imposto duplicado.`]));
  ints.filter((i) => !usada.has(i) && !i.cand && !i.nfce).forEach((i) => add('falta_nfe', null, i, [`Venda interna ${nota(i)} de ${i.cli || 'cliente'} no plano PayJoy sem a NF-e modelo 55 em nome da PayJoy com o nome do cliente (até ${JANELA} dias).`, ...natErros(null, i)]));
  linhas.forEach((l) => { l.erro = l.erros.join(' '); });
  return linhas;
}

// Erros que entram no aviso do topo: os imediatos desde hoje; os de par faltando só a partir do dia seguinte.
export const entraNoAviso = (l, hoje) => l.sit !== 'ok' && l.sit !== 'vale' && (SIT[l.sit].imediato ? l.d <= hoje : l.d < hoje);
