// PayJoy: regras das notas e cruzamento. Usado pelo relatório (payjoy.js) e pelo aviso do topo (sessao.js).
// O certo, para cada venda PayJoy:
//   1) NF-e modelo 55, natureza "venda de mercadoria", em nome da PayJoy, com o nome do cliente nas informações complementares;
//   2) venda interna (série D1) em nome do cliente (a natureza dela pode variar; pode não levar o plano PayJoy).
// Nunca NFC-e (modelo 65).
export const JANELA = 3;
export const INICIO = '2026-12-12';   // o processo das duas notas começou em 12/12/2026; antes disso nada é conferido              // dias de diferença aceitos entre a NF-e e a venda interna
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const PARTICULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'CLIENTE', 'NOME', 'CPF', 'DATA', 'NASCIMENTO', 'CEP', 'TELEFONE', 'FONE', 'CEL', 'IMEI', 'RUA', 'AVENIDA', 'BAIRRO', 'NUMERO']);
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
  nfce: { t: 'Emitida em NFC-e (modelo 65)', c: '#c62828', imediato: true },
  nfe_cliente: { t: 'NF-e no nome do cliente', c: '#c62828', imediato: true },
  interna_pj: { t: 'Venda interna no nome da PayJoy', c: '#c62828', imediato: true },
  natureza: { t: 'Natureza da operação errada', c: '#c62828', imediato: true },
  falta_nfe: { t: 'Falta a NF-e da PayJoy', c: '#c62828' },
  falta_interna: { t: 'Falta a venda interna', c: '#c62828' },
  semnome_sempar: { t: 'NF-e sem nome e sem venda interna', c: '#c62828' },
  semnome: { t: 'NF-e sem nome do cliente', c: '#b26a00', imediato: true },
  ok: { t: 'OK', c: '#2e7d32' }
};

export function cruzar(regs) {
  const vivos = regs.filter((r) => !r.canc && r.d >= INICIO), linhas = [];
  const chave = (r) => r.d + '|pj|' + r.e + '|' + r.id;
  const add = (sit, nf, int, extra) => { const r = nf || int; linhas.push({ sit, nf, int, d: r.d, e: r.e, k: chave(r), erros: extra || [] }); };
  const nfs = [], ints = [];
  vivos.forEach((r) => {
    const t = tipo(r);
    if (r.cand) { if (t === 'interna' && !r.pj) ints.push(r); return; }      // venda interna do dia sem o plano PayJoy: só serve de par
    if (t === 'nfce') { add('nfce', r.pj ? r : null, r.pj ? null : r, [`Nota ${nota(r)} emitida em NFC-e (modelo 65)${r.pj ? ' em nome da PayJoy' : ' para ' + (r.cli || 'o cliente')}. Venda PayJoy só pode ter NF-e modelo 55 (PayJoy) e venda interna D1 (cliente).`]); return; }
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
  nfs.forEach((n) => { if (nfLig.has(n) || tokens(n.obs).length) return;
    const i = ints.find((x) => !usada.has(x) && x.e === n.e && x.d === n.d && x.pl && Math.abs(x.pl - n.pl) < 0.01);
    if (i) { nfLig.set(n, [i, 'valor']); usada.add(i); } });
  const natErros = (n, i) => { const e = [];
    if (n && !natOk(n, 'nfe')) e.push(`NF-e ${nota(n)} com natureza "${n.nat}"; o certo é venda de mercadoria.`);
    if (i && !natOk(i, 'interna')) e.push(`Venda interna ${nota(i)} com natureza "${i.nat}"; o certo é venda interna.`);
    return e; };
  nfs.forEach((n) => {
    const lig = nfLig.get(n), i = lig ? lig[0] : null, semNome = !tokens(n.obs).length, e = [];
    let sit;
    if (!lig) { sit = semNome ? 'semnome_sempar' : 'falta_interna';
      e.push(semNome ? `NF-e ${nota(n)} sem o nome do cliente nas informações complementares e sem venda interna correspondente.` : `NF-e ${nota(n)} da PayJoy sem a venda interna D1 em nome do cliente (até ${JANELA} dias).`); }
    else if (lig[1] === 'valor') { sit = 'semnome'; e.push(`NF-e ${nota(n)} sem o nome do cliente nas informações complementares. Par provável pelo valor: venda interna ${nota(i)} de ${i.cli}.`); }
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
