// Painel de Faturamento: transforma os dados do coletor (Microvix) e desenha as visões.
// Script comum (não-módulo): expõe window.painelFat = { montar, mostrar }.
(function () {
'use strict';

// ---------- 1) Transformação dos dados brutos do coletor ----------
// Item: [empresa, identificador, documento, serie, clienteHash, vendedor, cod_produto, qtd, valor_total, desconto,
//        preco_tabela_epoca, custo_unit, operacao, tipo_transacao, cancelado, excluido, soma_relatorio, natureza, hora, ordem]
const ehVenda = (l) => l[12] === 'S' && (l[13] === '' || l[13] === 'A' || l[13] === 'V') && l[14] === 'N' && l[15] === 'N' && l[16] === 'S';
const ehDevolucao = (l) => l[12] === 'DS' && l[14] === 'N' && l[15] === 'N';
const SETOR_MS = { TELEFONIA: 'Telefonia', 'ACESSÓRIOS': 'Acessórios', ACESSORIOS: 'Acessórios', ASSISTENCIA: 'Assistência', 'ASSISTÊNCIA': 'Assistência', TABLET: 'Tablet', GERAL: 'Geral', INOVARE: 'Inovare' };
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const titulo = (s) => limpa(s).toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(Sc|Rs|Pr|Tcl|Adm|Lg)\b/g, (x) => x.toUpperCase()).replace(/(.)\b(Do|Da|De|Dos|Das|E)\b/g, (m, a, b) => a + b.toLowerCase());

function nomeLoja(n) {
  const t = titulo(String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, ''));
  return t.replace(/^Quality Assistencia e Acessorios$/i, 'Quality').replace(/^Adm - Deposito$/i, 'ADM - Depósito');
}
function setorDe(cod, prod) {
  if (prod && SETOR_MS[limpa(prod[1]).toUpperCase()]) return SETOR_MS[limpa(prod[1]).toUpperCase()];
  const nome = prod ? prod[0] : '';
  return /INOVARE/i.test(nome) ? 'Inovare' : 'Assistência';    // serviços sem estoque
}
function marcaModelo(nome) {
  const n = limpa(nome);
  let m = n.match(/^[A-Z] - AP \w+ - ([^-]+?) - (.+?) -/);
  if (m) { const mc = titulo(m[1]); return [/^Iphone$/i.test(mc) ? 'Apple' : mc, limpa(m[2])]; }
  m = n.match(/^(USADO|SWAP OU AMERICANO) - ([^-]+?) - ([^-]+)/i);
  if (m) return [titulo(m[2]), limpa(m[3]) + ' (usado)'];
  return [null, null];
}
function tipoAcess(setor, nome) {
  if (setor !== 'Acessórios') return null;
  const u = limpa(nome).toUpperCase();
  if (u.startsWith('PEL')) return 'pelicula';
  if (u.startsWith('CAPA') || u.startsWith('CASE')) return 'capa';
  return null;
}
const sem = (s) => limpa(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
function grupoPlano(nome, forma) {
  const n = sem(nome), f = sem(forma);
  if (/VALE TROCA/.test(n) || /VALE TROCA/.test(f)) return 'Vale troca (usado)';
  if (/RENOV/.test(n)) return 'Renov (usados)';
  if (/^AIVA|AIVA/.test(n)) return 'Aiva';
  if (/ACREDITACRED/.test(n)) return 'Acreditacred';
  if (/PAYJOY/.test(n)) return 'PayJoy';
  if (f === 'PIX' || /PIX/.test(n)) return 'Pix';
  if (f === 'DINHEIRO') return 'Dinheiro';
  return 'Cartão (maquininha)';
}

// docs: [{ dia, d: {itens, planos, trocas}, atualizadoEm: Date|null }], cad: { p, v, l }
function montar(docs, cad) {
  const P = cad.p || {}, V = cad.v || {}, L = {};
  Object.keys(cad.l || {}).forEach((k) => { L[k] = nomeLoja(cad.l[k]); });
  const linhas = [], planos = [], vales = [], identVenda = new Set(), vendaPorDoc = {}, identPorDoc = {}, pagto = {}, canc = [];
  const CLIU = cad.clius || {}, cliDe = (emp, id) => (id && CLIU[emp + '|' + id] ? CLIU[emp + '|' + id][1] || '' : '');   // 30/12: cliente (só usados e vales troca)
  let atualizado = null;
  for (const { dia, d, atualizadoEm, imp } of docs) {
    if (atualizadoEm && (!atualizado || atualizadoEm > atualizado)) atualizado = atualizadoEm;
    for (const l of d.itens || []) {
      // venda cancelada (mercadoria ou serviço): vai para o relatório de canceladas, não para o faturamento
      if ((l[12] === 'S' || l[12] === 'N') && (l[13] === '' || l[13] === 'A' || l[13] === 'V') && l[14] === 'S') {
        const pr = P[l[6]];
        canc.push({ dia, loja_cod: l[0], loja: L[l[0]] || ('Loja ' + l[0]), nota: l[2] + '/' + l[3], chave: l[0] + '|' + l[3] + '|' + l[2],
          vendedor: titulo(V[l[0] + '|' + l[5]] || ('Vendedor ' + l[5])), produto: pr ? limpa(pr[0]) : 'Serviço ' + l[6], valor: Math.abs(l[8]),
          hora: l[18] || '', usuario: l[21] || '', quando: l[22] || '', excluido: l[15] === 'S', ident: l[1], cod: l[6] });
        continue;
      }
      const venda = ehVenda(l), dev = !venda && ehDevolucao(l);
      if (!venda && !dev) continue;
      const sinal = venda ? 1 : -1, emp = l[0], prod = P[l[6]];
      const nome = prod ? limpa(prod[0]) : 'Serviço ' + l[6];
      const setor = setorDe(l[6], prod), [marca, modelo] = (setor === 'Telefonia' || setor === 'Tablet') ? marcaModelo(nome) : [null, null];
      const qtd = Math.abs(l[7]), total = Math.abs(l[8]), tab = Math.max(total, Math.abs(l[10]) * qtd);
      const docKey = `${emp}-${l[3]}-${l[2]}`;
      if (venda) identVenda.add(l[1]);
      const vend = V[emp + '|' + l[5]] || ('Vendedor ' + l[5]);
      vendaPorDoc[emp + '|' + l[3] + '|' + l[2]] = titulo(vend); identPorDoc[emp + '|' + l[3] + '|' + l[2]] = l[1];
      linhas.push({
        dia, loja_cod: emp, loja: L[emp] || ('Loja ' + emp), vendedor: titulo(vend), vend_cod: l[5], doc: docKey,
        setor, marca, modelo: modelo || nome, produto: nome, cod: l[6], cliente: cliDe(emp, l[1]),
        venda: dia + '|' + emp + '|' + (l[4] ? 'c' + l[4] : 'd' + l[3] + '-' + l[2]),
        tipo: tipoAcess(setor, nome), qtd: (l[8] / Math.max(qtd, 1) <= 0.05) ? 0 : sinal * qtd,
        liquido: Math.round(sinal * total * 100) / 100, devolucao: dev,
        desconto: Math.round(sinal * (tab - total) * 100) / 100, tabela: Math.round(sinal * tab * 100) / 100,
        custo: Math.round(sinal * Math.abs(l[11]) * qtd * 100) / 100, semCusto: Math.abs(l[11]) <= 0.05, hora: l[18], ident: l[1], ordem: l[19],   // custo R$ 0,01 no Microvix = sem custo: fica fora da margem e do markup
      });
    }
    // Vendas de outros sistemas (CSV): [loja, nota, vendedor, setor, produto, marca, modelo, qtd, tabela, vendido, custo, forma, cliente, devolucao]
    for (const x of imp || []) {
      const sinal = x[13] ? -1 : 1, c = 'csv:' + limpa(x[0]), nome = limpa(x[4]), setor = x[3] || 'Geral';
      if (!L[c]) L[c] = titulo(x[0]);
      const ap = setor === 'Telefonia' || setor === 'Tablet', qtd = Math.abs(x[7]) || 1, vend = Math.abs(x[9]), tab = Math.max(vend, Math.abs(x[8]));
      linhas.push({
        dia, loja_cod: c, loja: L[c], vendedor: titulo(x[2] || 'Sem vendedor'), vend_cod: 'csv:' + limpa(x[2]), doc: c + '-' + x[1],
        setor, marca: ap && x[5] ? titulo(x[5]) : null, modelo: (ap && x[6]) ? limpa(x[6]) : nome, produto: nome, cod: '',
        venda: dia + '|' + c + '|' + (x[12] ? 'c' + x[12] : 'd' + x[1]), tipo: tipoAcess(setor, nome),
        qtd: vend / qtd <= 0.05 ? 0 : sinal * qtd, liquido: Math.round(sinal * vend * 100) / 100, devolucao: !!x[13],
        desconto: Math.round(sinal * (tab - vend) * 100) / 100, tabela: Math.round(sinal * tab * 100) / 100,
        custo: x[10] == null ? 0 : Math.round(sinal * Math.abs(x[10]) * 100) / 100, semCusto: x[10] == null, hora: '',
      });
      if (x[11] && !x[13]) planos.push({ dia, loja_cod: c, plano: limpa(x[11]), forma: limpa(x[11]), grupo: grupoPlano(x[11], x[11]), valor: vend });
    }
    for (const p of d.planos || []) {
      // Forma de pagamento de cada venda (para a auditoria dos descontos): [empresa, identificador, plano, forma, valor, parcelas]
      (pagto[p[0] + '|' + p[1]] = pagto[p[0] + '|' + p[1]] || []).push({ plano: limpa(p[2]), forma: limpa(p[3]), grupo: grupoPlano(p[2], p[3]), valor: p[4], parcelas: p[5] });
      if (!identVenda.has(p[1])) continue;                 // só pagamentos de notas de venda
      planos.push({ dia, loja_cod: p[0], plano: limpa(p[2]), forma: limpa(p[3]), grupo: grupoPlano(p[2], p[3]), valor: p[4] });
    }
    for (const t of d.trocas || []) {
      // [empresa, num_vale, valor_vale, motivo, doc_origem, serie_origem, doc_venda, serie_venda, valor_original, identificador]
      const idVale = t[8] < 0 ? identPorDoc[t[0] + '|' + t[7] + '|' + t[6]] : identPorDoc[t[0] + '|' + t[5] + '|' + t[4]];
      vales.push({ dia, loja_cod: t[0], num: t[1], valor: Math.abs(t[2]), motivo: limpa(t[3]) || 'Sem motivo',
        emitido: t[8] > 0, usado: t[8] < 0, vendedor: t[8] < 0 ? (vendaPorDoc[t[0] + '|' + t[7] + '|' + t[6]] || '') : '',
        cliente: cliDe(t[0], idVale) || cliDe(t[0], t[9]) });
    }
  }
  // Cupom de desconto (Venda Fácil > Cupom) entra no Microvix como desconto da venda. Não é desconto do vendedor:
  // o valor do cupom sai do desconto de cada item da venda (na proporção do desconto) e fica em l.cupom, separado.
  const CU = (cad.cu && cad.cu.v) || {}, CC = (cad.cu && cad.cu.c) || {}, porVenda = {};
  linhas.forEach((l) => { if (l.ident && !l.devolucao && CU[l.loja_cod + '|' + l.ident]) (porVenda[l.loja_cod + '|' + l.ident] = porVenda[l.loja_cod + '|' + l.ident] || []).push(l); });
  Object.entries(porVenda).forEach(([k, ls]) => {
    const [id, valor, , cliCod, cliNome] = CU[k], cod = (CC[id] || [])[0] || ('cupom ' + id), dt = ls.reduce((a, l) => a + Math.max(0, l.desconto), 0), vt = ls.reduce((a, l) => a + l.liquido, 0);
    ls.forEach((l) => { l.cupomId = id; l.cupomDesc = (CC[id] || [])[1] || ''; l.cupomValor = valor; l.cupomCli = cliNome || ''; l.cupomCliCod = cliCod || ''; });
    let resta = valor;
    ls.forEach((l, i) => { const parte = i === ls.length - 1 ? resta : Math.round(valor * (dt > 0.009 ? Math.max(0, l.desconto) / dt : (vt ? l.liquido / vt : 1 / ls.length)) * 100) / 100;
      const c = Math.max(0, Math.min(parte, Math.max(0, l.desconto))); l.cupom = c; l.cupomCod = cod; l.desconto = Math.round((l.desconto - c) * 100) / 100; resta = Math.round((resta - parte) * 100) / 100; });
  });
  // Lojas liberadas para o usuário (cadastro em Administração): quem tem lojas restritas só vê as suas, em tudo.
  const LOK = (e) => !window.lojasDoUsuario || window.lojasDoUsuario.ok(e);
  if (window.lojasDoUsuario && window.lojasDoUsuario.restrito) {
    const fl = (a) => { const b = a.filter((x) => LOK(x.loja_cod)); a.length = 0; b.forEach((x) => a.push(x)); };
    fl(linhas); fl(planos); fl(vales);
    Object.keys(L).forEach((k) => { if (!LOK(k)) delete L[k]; });
    Object.keys(pagto).forEach((k) => { if (!LOK(k.split('|')[0])) delete pagto[k]; });
  }
  const lojas = Object.keys(L).map((k) => [/^\d+$/.test(k) ? Number(k) : k, L[k]])
    .sort((a, b) => (typeof a[0] === 'number' ? 0 : 1) - (typeof b[0] === 'number' ? 0 : 1) || (typeof a[0] === 'number' ? a[0] - b[0] : String(a[1]).localeCompare(b[1])));
  return { linhas, planos, vales, lojas, atualizado, dias: docs.map((x) => x.dia), pagto, canc };
}

// ---------- 2) Desenho ----------
const SETORES = [['Telefonia', '--s1'], ['Acessórios', '--s2'], ['Inovare', '--s3'], ['Assistência', '--s4'], ['Tablet', '--s5'], ['Geral', '--s8']];
const cor = (s) => `var(${(SETORES.find((x) => x[0] === s) || [0, '--s8'])[1]})`;
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const brl0 = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const n0 = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const pct = (v) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (id) => document.getElementById(id);
const dm = (d) => d.split('-').reverse().slice(0, 2).join('/');
const rot = (c, nomeEsc) => (typeof c === 'number' ? c + ' · ' : '') + nomeEsc;
const kpiHtml = (arr) => arr.map(([r, v, d]) => `<div class="kpi"><div class="r">${r}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join('');

let RANK_LOJAS = [];
let D = null, rotulo = '', fLoja = 'todas', fSetor = new Set(SETORES.map((s) => s[0])), fMotivo = null;
let fFinV = '';   // Vendas por vendedor: só as vendas pagas com esta forma (28/12)
let ordem = { k: 'liquido', d: -1 }, ordemOf = { k: 'vendas', d: -1 }, ordemDs = { k: 'pd', d: -1 };
let tip;
function dica(el, html) {
  el.addEventListener('mousemove', (e) => { tip.innerHTML = html; tip.style.display = 'block';
    const w = tip.offsetWidth; tip.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
  el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}
const noFiltroLoja = (c) => window.regionais ? window.regionais.noFiltro(c, fLoja) : (fLoja === 'todas' || String(c) === fLoja);
const porLojaFiltro = (arr) => arr.filter((x) => noFiltroLoja(x.loja_cod));

function somar(ls) {
  const r = { liquido: 0, docs: new Set(), aparelhos: 0, inovare: 0, dev: 0, set: {} }; SETORES.forEach(([s]) => { r.set[s] = 0; });
  for (const l of ls) {
    r.liquido += l.liquido; r.set[l.setor] = (r.set[l.setor] || 0) + l.liquido; if (l.liquido > 0) r.docs.add(l.doc);
    if (l.setor === 'Telefonia' || l.setor === 'Tablet') r.aparelhos += l.qtd; if (l.setor === 'Inovare') r.inovare += l.qtd; if (l.devolucao) r.dev += -l.liquido;
  }
  return r;
}
const trilho = (r, max) => SETORES.filter(([s]) => r.set[s] > 0).map(([s]) => `<span style="width:${r.set[s] / max * 100}%;background:${cor(s)}"></span>`).join('');

function filtros() {
  const sel = $('f-loja'), atual = fLoja;
  const comVenda = D.lojas.filter(([c]) => D.linhas.some((l) => l.loja_cod === c));
  sel.innerHTML = '<option value="todas">Todas as lojas</option>' + (window.regionais ? window.regionais.opcoes(comVenda.map(([c]) => c)) : '')
    + '<optgroup label="Lojas">' + comVenda.map(([c, n]) => `<option value="${c}">${rot(c, esc(n))}</option>`).join('') + '</optgroup>';
  sel.value = [...sel.options].some((o) => o.value === atual) ? atual : 'todas'; fLoja = sel.value;
  sel.onchange = () => { fLoja = sel.value; tudo(); };
  const ATIVOS = SETORES.filter(([s]) => D.linhas.some((l) => l.setor === s));
  const fs = $('f-setor');
  const todos = () => ATIVOS.every(([s]) => fSetor.has(s));
  fs.innerHTML = `<button class="chip todos" aria-pressed="${todos()}" data-s="*">Todos os setores</button>` + ATIVOS.map(([s]) => `<button class="chip" aria-pressed="${fSetor.has(s)}" data-s="${s}"><i style="background:${cor(s)}"></i>${s}</button>`).join('');
  fs.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const s = b.dataset.s;
    if (s === '*') fSetor = new Set(SETORES.map((x) => x[0]));
    else if (todos()) fSetor = new Set([s]);                       // com todos marcados, clicar num setor mostra só ele
    else if (fSetor.has(s)) { fSetor.delete(s); if (!ATIVOS.some(([x]) => fSetor.has(x))) fSetor = new Set(SETORES.map((x) => x[0])); }
    else fSetor.add(s);
    fs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.s === '*' ? todos() : fSetor.has(x.dataset.s))); tudo(); };
}

function visao() {
  const base = porLojaFiltro(D.linhas), ls = base.filter((l) => fSetor.has(l.setor));
  const t = somar(ls), tAp = somar(base), notas = t.docs.size, lojas = D.lojas;   // aparelhos e Inovare por aparelho: sempre com todos os setores (28/12)
  const nomeReg = window.regionais && window.regionais.nome(fLoja);
  const nomeLoja = fLoja === 'todas' ? `${new Set(D.linhas.map((l) => l.loja_cod)).size} lojas com venda` : nomeReg ? `${nomeReg} (${new Set(base.map((l) => l.loja_cod)).size} lojas com venda)` : (lojas.find((x) => String(x[0]) === fLoja) || [0, ''])[1];
  $('sub').textContent = `${rotulo} · ${nomeLoja}` + (fSetor.size < SETORES.length ? ` · setores: ${[...fSetor].join(', ')}` : '');
  const des = ls.reduce((a, l) => a + l.desconto, 0), tb = ls.reduce((a, l) => a + l.tabela, 0);
  $('kpis').innerHTML = kpiHtml([
    ['Faturamento líquido', brl(t.liquido), 'já com descontos e devoluções'],
    ['Notas', n0(notas), 'notas de venda'],
    ['Ticket médio', notas ? brl(t.liquido / notas) : '–', 'faturamento ÷ notas'],
    ['Aparelhos vendidos', n0(tAp.aparelhos), 'celulares e tablets'],
    ['Inovare por aparelho', tAp.aparelhos ? pct(tAp.inovare / tAp.aparelhos) : '–', `${n0(tAp.inovare)} serviços Inovare`],
    ['Descontos concedidos', brl(des), pct(tb ? des / tb : 0) + ' sobre o preço de tabela'],
    ['Devoluções', t.dev ? brl(t.dev) : 'Nenhuma', 'já descontadas do total'],
  ]);
  // setores
  const tbs = somar(base), tot = Object.values(tbs.set).reduce((a, b) => a + b, 0);
  const sb = $('setor-barra');
  sb.innerHTML = SETORES.filter(([s]) => tbs.set[s] > 0).map(([s]) => `<span data-s="${s}" style="flex:${tbs.set[s]};background:${cor(s)};opacity:${fSetor.has(s) ? 1 : 0.25}"></span>`).join('');
  sb.querySelectorAll('span').forEach((e) => dica(e, `<b>${e.dataset.s}</b>${brl(tbs.set[e.dataset.s])} · ${pct(tbs.set[e.dataset.s] / tot)}`));
  $('setor-leg').innerHTML = SETORES.filter(([s]) => tbs.set[s]).map(([s]) => `<span><i style="background:${cor(s)}"></i>${s} <b>${brl0(tbs.set[s])}</b> <span class="mu">(${tot ? pct(tbs.set[s] / tot) : '0%'})</span></span>`).join('');
  // lojas
  const pl = lojas.map(([c, n]) => ({ c, n, r: somar(ls.filter((l) => l.loja_cod === c)) })).filter((x) => x.r.liquido !== 0).sort((a, b) => b.r.liquido - a.r.liquido);
  const maxL = Math.max(...pl.map((x) => x.r.liquido), 1);
  const el = $('lojas');
  RANK_LOJAS = pl;   // exportação para Excel (botão no cartão Lojas)
  el.innerHTML = pl.length ? pl.map((x, i) => `<div class="lin clic"><div class="n"><b class="pos">${i + 1}º</b> ${rot(x.c, esc(x.n))}</div><div class="trilho">${trilho(x.r, maxL)}</div><div class="val">${brl0(x.r.liquido)}</div></div>`).join('') : '<div class="vazio">Sem vendas neste filtro.</div>';
  el.querySelectorAll('.lin').forEach((e, i) => { const x = pl[i];
    dica(e, `<b>${esc(x.n)}</b>${brl(x.r.liquido)} · ${x.r.docs.size} notas<br>` + SETORES.filter(([s]) => x.r.set[s]).map(([s]) => `${s}: ${brl0(x.r.set[s])}`).join('<br>'));
    e.onclick = () => { fLoja = fLoja === String(x.c) ? 'todas' : String(x.c); $('f-loja').value = fLoja; tip.style.display = 'none'; tudo(); }; });
  // marcas e modelos
  const ap = base.filter((l) => (l.setor === 'Telefonia' || l.setor === 'Tablet') && fSetor.has(l.setor));
  const agr = (k) => { const m = new Map(); for (const l of ap) { const key = k(l); const o = m.get(key) || { q: 0, v: 0 }; o.q += l.qtd; o.v += l.liquido; m.set(key, o); }
    return [...m].filter((x) => x[1].q > 0).sort((a, b) => b[1].q - a[1].q || b[1].v - a[1].v); };
  const mc = agr((l) => l.marca || 'Outras'), maxM = Math.max(...mc.map((x) => x[1].q), 1);
  const em = $('marcas');
  em.innerHTML = mc.length ? mc.map(([m, o]) => `<div class="lin"><div class="n">${esc(m)}</div><div class="trilho"><span style="width:${o.q / maxM * 100}%;background:var(--marca);border-radius:0 4px 4px 0"></span></div><div class="val">${n0(o.q)} un.</div></div>`).join('') : '<div class="vazio">Sem aparelhos neste filtro.</div>';
  em.querySelectorAll('.lin').forEach((e, i) => { const [m, o] = mc[i]; dica(e, `<b>${esc(m)}</b>${n0(o.q)} aparelhos · ${brl(o.v)}<br>preço médio ${brl(o.v / o.q)}`); });
  const md = agr((l) => (l.marca ? l.marca + ' ' : '') + l.modelo).slice(0, 60);
  $('modelos').innerHTML = md.length ? '<table><tr><th>Modelo</th><th class="num">Qtd</th><th class="num">Preço médio</th></tr>' + md.map(([m, o]) => `<tr><td>${esc(m)}</td><td class="num">${n0(o.q)}</td><td class="num">${brl0(o.v / o.q)}</td></tr>`).join('') + '</table>' : '<div class="vazio">–</div>';
  // vendedores (filtro de forma de pagamento: só as vendas que tiveram essa forma, ex.: aparelhos vendidos na Aiva)
  const FIN_V = ['Aiva', 'Acreditacred', 'PayJoy', 'Renov (usados)'];
  const pagV = (l) => ((D.pagto || {})[l.loja_cod + '|' + l.ident] || []).filter((p) => fFinV === 'fin' ? FIN_V.includes(p.grupo) : p.grupo === fFinV);
  const lsV = fFinV ? ls.filter((l) => l.ident && pagV(l).length) : ls;
  const baseV = fFinV ? base.filter((l) => l.ident && pagV(l).length) : base, apV = new Map();
  for (const l of baseV) { const k = l.loja_cod + '|' + l.vend_cod; if (!apV.has(k)) apV.set(k, []); apV.get(k).push(l); }   // aparelhos e Inovare do vendedor com todos os setores
  const vm = new Map(); for (const l of lsV) { const k = l.loja_cod + '|' + l.vend_cod; if (!vm.has(k)) vm.set(k, { nome: l.vendedor, loja: l.loja, ls: [] }); vm.get(k).ls.push(l); }
  const vs = [...vm.values()].map((v) => { const r = somar(v.ls); const ids = new Set(v.ls.map((l) => l.loja_cod + '|' + l.ident));
    const fin = fFinV ? [...ids].reduce((s, k) => s + ((D.pagto || {})[k] || []).filter((p) => fFinV === 'fin' ? FIN_V.includes(p.grupo) : p.grupo === fFinV).reduce((a, p) => a + (Number(p.valor) || 0), 0), 0) : 0;
    const ra = somar(apV.get(v.ls[0].loja_cod + '|' + v.ls[0].vend_cod) || []);
    return { nome: v.nome, loja: v.loja, liquido: r.liquido, notas: r.docs.size, ticket: r.docs.size ? r.liquido / r.docs.size : 0, ap: ra.aparelhos, ino: ra.aparelhos ? ra.inovare / ra.aparelhos : -1, ac: r.set['Acessórios'], fin }; });
  vs.sort((a, b) => { const x = a[ordem.k], y = b[ordem.k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * ordem.d; });
  const nomeFin = fFinV === 'fin' ? 'financeiras' : fFinV;
  const cols = [['nome', 'Vendedor'], ['loja', 'Loja'], ['liquido', 'Faturamento', 1], ['notas', 'Notas', 1], ['ticket', 'Ticket médio', 1], ['ap', 'Aparelhos', 1], ['ino', 'Inovare por aparelho', 1], ['ac', 'Acessórios', 1]].concat(fFinV ? [['fin', 'Pago em ' + nomeFin, 1]] : []);
  if (ordem.k === 'fin' && !fFinV) ordem = { k: 'liquido', d: -1 };
  const sel = $('vend-fin');
  if (sel && !sel.dataset.ligado) { sel.dataset.ligado = '1'; sel.addEventListener('change', () => { fFinV = sel.value; visao(); ajustar(); }); }
  if (sel && sel.value !== fFinV) sel.value = fFinV;
  const tv = $('vend');
  tv.innerHTML = '<tr>' + cols.map(([k, t2, n]) => `<th class="${n ? 'num' : ''}" data-k="${k}">${t2}${ordem.k === k ? (ordem.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('') + '</tr>' +
    vs.map((v) => `<tr><td>${esc(v.nome)}</td><td>${esc(v.loja)}</td><td class="num">${brl(v.liquido)}</td><td class="num">${v.notas}</td><td class="num">${brl0(v.ticket)}</td><td class="num">${n0(v.ap)}</td><td class="num">${v.ino < 0 ? '–' : pct(v.ino)}</td><td class="num">${brl0(v.ac)}</td>${fFinV ? `<td class="num">${brl0(v.fin)}</td>` : ''}</tr>`).join('') +
    (vs.length ? '' : `<tr><td colspan="${cols.length}" class="vazio">Sem vendas ${fFinV ? 'pagas em ' + esc(nomeFin) + ' ' : ''}neste filtro.</td></tr>`);
  tv.querySelectorAll('th').forEach((th) => { th.onclick = () => { const k = th.dataset.k; ordem = ordem.k === k ? { k, d: -ordem.d } : { k, d: (k === 'nome' || k === 'loja') ? 1 : -1 }; visao(); ajustar(); }; });
}

function oferta() {
  const base = porLojaFiltro(D.linhas), vendas = new Map();
  for (const l of base) {
    if (!vendas.has(l.venda)) vendas.set(l.venda, { loja_cod: l.loja_cod, ap: 0, ino: 0, pel: 0, capa: 0, vend: new Set() });
    const o = vendas.get(l.venda);
    if ((l.setor === 'Telefonia' || l.setor === 'Tablet') && l.qtd > 0) { o.ap += l.qtd; o.vend.add(l.vendedor + '|' + l.loja); }
    if (l.setor === 'Inovare' && l.liquido > 0) o.ino = 1;
    if (l.tipo === 'pelicula' && l.qtd > 0) o.pel = 1;
    if (l.tipo === 'capa' && l.qtd > 0) o.capa = 1;
  }
  const av = [...vendas.values()].filter((o) => o.ap > 0);
  const conta = (arr) => ({ n: arr.length, ino: arr.filter((o) => o.ino).length, pel: arr.filter((o) => o.pel).length, capa: arr.filter((o) => o.capa).length, ambos: arr.filter((o) => o.pel && o.capa).length, nenhum: arr.filter((o) => !o.pel && !o.capa).length });
  const t = conta(av), p = (a, b) => (b ? a / b : 0);
  const big = (v, l) => `<div><div class="big">${pct(v)}</div><div class="lbl">${l}</div></div>`;
  $('ino-topo').innerHTML = t.n ? big(p(t.ino, t.n), `${t.ino} de ${t.n} vendas com Inovare`) : '<div class="vazio">Sem venda de aparelho neste filtro.</div>';
  $('dash-oferta').innerHTML = t.n ? big(p(t.ino, t.n), `com Inovare (${t.ino} de ${t.n})`) + big(p(t.pel, t.n), `com película (${t.pel})`) + big(p(t.capa, t.n), `com capa (${t.capa})`) : '<div class="vazio">Sem venda de aparelho neste filtro.</div>';
  $('ac-topo').innerHTML = t.n ? big(p(t.pel, t.n), `com película (${t.pel})`) + big(p(t.capa, t.n), `com capa (${t.capa})`) + big(p(t.ambos, t.n), `com as duas (${t.ambos})`) + big(p(t.nenhum, t.n), `sem nenhuma (${t.nenhum})`) : '';
  const pl = D.lojas.map(([c, n]) => ({ c, n, r: conta(av.filter((o) => o.loja_cod === c)) })).filter((x) => x.r.n > 0);
  const li = [...pl].sort((a, b) => p(b.r.ino, b.r.n) - p(a.r.ino, a.r.n) || b.r.n - a.r.n);
  const ei = $('ino-lojas');
  ei.innerHTML = li.map((x) => `<div class="lin2"><div class="n">${rot(x.c, esc(x.n))}</div><div class="barras"><div class="pista"><span style="width:${p(x.r.ino, x.r.n) * 100}%;background:var(--s3)"></span></div></div><div class="val"><b>${pct(p(x.r.ino, x.r.n))}</b> · ${x.r.ino}/${x.r.n}</div></div>`).join('');
  ei.querySelectorAll('.lin2').forEach((e, i) => dica(e, `<b>${esc(li[i].n)}</b>${li[i].r.n} vendas com aparelho<br>${li[i].r.ino} com Inovare`));
  const la = [...pl].sort((a, b) => p(b.r.pel + b.r.capa, b.r.n) - p(a.r.pel + a.r.capa, a.r.n) || b.r.n - a.r.n);
  const ea = $('ac-lojas');
  ea.innerHTML = la.map((x) => `<div class="lin2"><div class="n">${rot(x.c, esc(x.n))}</div><div class="barras"><div class="pista"><span style="width:${p(x.r.pel, x.r.n) * 100}%;background:var(--s2)"></span></div><div class="pista"><span style="width:${p(x.r.capa, x.r.n) * 100}%;background:var(--s4)"></span></div></div><div class="val"><b>${pct(p(x.r.pel, x.r.n))}</b> · <b>${pct(p(x.r.capa, x.r.n))}</b></div></div>`).join('');
  ea.querySelectorAll('.lin2').forEach((e, i) => { const r = la[i].r; dica(e, `<b>${esc(la[i].n)}</b>${r.n} vendas com aparelho<br>película: ${r.pel} · capa: ${r.capa}<br>as duas: ${r.ambos} · nenhuma: ${r.nenhum}`); });
  const vm = new Map();
  for (const o of av) for (const k of o.vend) { if (!vm.has(k)) { const [nome, loja] = k.split('|'); vm.set(k, { nome, loja, arr: [] }); } vm.get(k).arr.push(o); }
  const vs = [...vm.values()].map((v) => { const r = conta(v.arr); return { nome: v.nome, loja: v.loja, vendas: r.n, ino: p(r.ino, r.n), pel: p(r.pel, r.n), capa: p(r.capa, r.n), nenhum: r.nenhum }; });
  vs.sort((a, b) => { const x = a[ordemOf.k], y = b[ordemOf.k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * ordemOf.d || b.vendas - a.vendas; });
  const cols = [['nome', 'Vendedor'], ['loja', 'Loja'], ['vendas', 'Vendas c/ aparelho', 1], ['ino', 'Com Inovare', 1], ['pel', 'Com película', 1], ['capa', 'Com capa', 1], ['nenhum', 'Sem película nem capa', 1]];
  const cel = (v, n) => `<td class="num${n >= 2 && v === 0 ? ' baixo' : ''}">${pct(v)}</td>`;
  const tv = $('oferta-vend');
  tv.innerHTML = '<tr>' + cols.map(([k, tt, n]) => `<th class="${n ? 'num' : ''}" data-k="${k}">${tt}${ordemOf.k === k ? (ordemOf.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('') + '</tr>' +
    vs.map((v) => `<tr><td>${esc(v.nome)}</td><td>${esc(v.loja)}</td><td class="num">${v.vendas}</td>${cel(v.ino, v.vendas)}${cel(v.pel, v.vendas)}${cel(v.capa, v.vendas)}<td class="num">${v.nenhum}</td></tr>`).join('');
  tv.querySelectorAll('th').forEach((th) => { th.onclick = () => { const k = th.dataset.k; ordemOf = ordemOf.k === k ? { k, d: -ordemOf.d } : { k, d: (k === 'nome' || k === 'loja') ? 1 : -1 }; oferta(); }; });
}

const GR = [['Aiva', '--s1'], ['Acreditacred', '--s3'], ['PayJoy', '--s5'], ['Renov (usados)', '--s6'], ['Cartão (maquininha)', '--s2'], ['Pix', '--s4'], ['Vale troca (usado)', '--s7'], ['Dinheiro', '--s8']];
const FN = ['Aiva', 'Acreditacred', 'PayJoy', 'Renov (usados)'];
const nomeL = (c) => (D.lojas.find((x) => x[0] === c) || [0, 'Loja ' + c])[1];

function pagamentos() {
  const pl = porLojaFiltro(D.planos), g = {}; GR.forEach(([k]) => { g[k] = 0; });
  for (const p of pl) g[p.grupo] = (g[p.grupo] || 0) + p.valor;
  const tot = Object.values(g).reduce((a, b) => a + b, 0), fin = FN.reduce((a, f) => a + g[f], 0), q = (v) => (tot ? pct(v / tot) : '–');
  $('pg-kpis').innerHTML = kpiHtml([['Total recebido', brl(tot), 'todas as formas'], ['Financeiras', brl(fin), q(fin) + ' do total'],
    ['Aiva', brl(g.Aiva), q(g.Aiva)], ['Acreditacred', brl(g.Acreditacred), q(g.Acreditacred)], ['PayJoy', brl(g.PayJoy), q(g.PayJoy)], ['Renov', brl(g['Renov (usados)']), q(g['Renov (usados)'])]]);
  const pb = $('pg-barra');
  pb.innerHTML = GR.filter(([k]) => g[k] > 0).map(([k, c]) => `<span data-k="${k}" style="flex:${g[k]};background:var(${c})"></span>`).join('');
  pb.querySelectorAll('span').forEach((e) => dica(e, `<b>${e.dataset.k}</b>${brl(g[e.dataset.k])} · ${q(g[e.dataset.k])}`));
  $('pg-leg').innerHTML = GR.filter(([k]) => g[k] > 0).map(([k, c]) => `<span><i style="background:var(${c})"></i>${k} <b>${brl0(g[k])}</b> <span class="mu">(${q(g[k])})</span></span>`).join('') || '<span class="vazio">Sem pagamentos neste filtro.</span>';
  const fatT = porLojaFiltro(D.linhas).reduce((a, l) => a + l.liquido, 0), mf = Math.max(...FN.map((f) => g[f]), 1);
  const cf = { Aiva: '--s1', Acreditacred: '--s3', PayJoy: '--s5', 'Renov (usados)': '--s6' };
  $('dash-fin').innerHTML = `<div class="oferta-topo"><div><div class="big">${brl0(fin)}</div><div class="lbl">vendido por financeiras · ${fatT ? pct(fin / fatT) : '–'} do faturamento</div></div></div>` +
    FN.map((f) => `<div class="lin"><div class="n">${f.replace(' (usados)', '')}</div><div class="trilho"><span style="width:${g[f] / mf * 100}%;background:var(${cf[f]});border-radius:0 4px 4px 0"></span></div><div class="val">${brl0(g[f])}</div></div>`).join('');
  const lm = new Map();
  for (const p of pl) { if (!FN.includes(p.grupo)) continue; if (!lm.has(p.loja_cod)) { const o = { c: p.loja_cod }; FN.forEach((f) => { o[f] = 0; }); lm.set(p.loja_cod, o); } lm.get(p.loja_cod)[p.grupo] += p.valor; }
  const fatL = (c) => D.linhas.filter((l) => l.loja_cod === c).reduce((a, l) => a + l.liquido, 0);
  const rows = [...lm.values()].map((o) => ({ ...o, t: FN.reduce((a, f) => a + o[f], 0), fat: fatL(o.c) })).sort((a, b) => b.t - a.t);
  $('pg-lojas').innerHTML = '<tr><th>Loja</th>' + FN.map((f) => `<th class="num">${f.replace(' (usados)', '')}</th>`).join('') + '<th class="num">Total financeiras</th><th class="num">% da loja</th></tr>' +
    (rows.length ? rows.map((o) => `<tr><td>${rot(o.c, esc(nomeL(o.c)))}</td>${FN.map((f) => `<td class="num">${o[f] ? brl0(o[f]) : '–'}</td>`).join('')}<td class="num"><b>${brl0(o.t)}</b></td><td class="num">${o.fat > 0 ? pct(Math.min(o.t / o.fat, 9.99)) : '–'}</td></tr>`).join('') : '<tr><td class="vazio" colspan="7">Nenhuma venda por financeira neste filtro.</td></tr>');
  return g;
}

function descontos() {
  const base = porLojaFiltro(D.linhas).filter((l) => fSetor.has(l.setor)), S = (a) => a.reduce((x, l) => x + l, 0);
  const cc = base.filter((l) => !l.semCusto);           // margem só onde há custo informado
  const liq = S(base.map((l) => l.liquido)), des = S(base.map((l) => l.desconto)), tab = S(base.map((l) => l.tabela)), cus = S(cc.map((l) => l.custo)), liqC = S(cc.map((l) => l.liquido));
  const comDesc = new Set(base.filter((l) => l.desconto > 0.009).map((l) => l.doc)).size, notas = new Set(base.filter((l) => l.liquido > 0).map((l) => l.doc)).size;
  const tel = cc.filter((l) => l.setor === 'Telefonia'), ta = S(tel.map((l) => l.liquido)), tc = S(tel.map((l) => l.custo));
  $('ds-kpis').innerHTML = kpiHtml([['Desconto concedido', brl(des), 'sobre preço de tabela de ' + brl0(tab)], ['% de desconto', pct(tab ? des / tab : 0), 'desconto ÷ preço de tabela'],
    ['Vendas com desconto', `${comDesc} de ${notas}`, pct(notas ? comDesc / notas : 0) + ' das notas'], ['Margem bruta estimada', pct(liqC ? (liqC - cus) / liqC : 0), brl0(liqC - cus) + ' de lucro bruto'],
    ['Margem em Telefonia', ta ? pct((ta - tc) / ta) : '–', 'aparelhos'],
    ['Cupons de desconto', brl(S(base.map((l) => l.cupom || 0))), new Set(base.filter((l) => l.cupom > 0).map((l) => l.venda)).size + ' vendas · fora do desconto']]);
  const dl = D.lojas.map(([c, n]) => { const ls = base.filter((l) => l.loja_cod === c); return { c, n, d: S(ls.map((l) => l.desconto)), t: S(ls.map((l) => l.tabela)) }; }).filter((x) => x.t > 0).sort((a, b) => b.d / b.t - a.d / a.t);
  const maxP = Math.max(...dl.map((x) => x.d / x.t), 0.0001), ed = $('ds-lojas');
  ed.innerHTML = dl.map((x) => `<div class="lin2"><div class="n">${rot(x.c, esc(x.n))}</div><div class="barras"><div class="pista"><span style="width:${x.d / x.t / maxP * 100}%;background:var(--s2)"></span></div></div><div class="val"><b>${pct(x.d / x.t)}</b> · ${brl0(x.d)}</div></div>`).join('');
  ed.querySelectorAll('.lin2').forEach((e, i) => dica(e, `<b>${esc(dl[i].n)}</b>Desconto ${brl(dl[i].d)}<br>sobre tabela de ${brl(dl[i].t)}`));
  const st = SETORES.map(([s, c]) => { const ls = cc.filter((l) => l.setor === s); const a = S(ls.map((l) => l.liquido)), b = S(ls.map((l) => l.custo)); return { s, c, a, m: a ? (a - b) / a : 0, d: S(ls.map((l) => l.desconto)) }; }).filter((x) => x.a > 0);
  $('ds-setor').innerHTML = st.map((x) => `<div class="lin2"><div class="n">${x.s}</div><div class="barras"><div class="pista"><span style="width:${Math.max(0, x.m) * 100}%;background:var(${x.c})"></span></div></div><div class="val"><b>${pct(x.m)}</b> · desc. ${brl0(x.d)}</div></div>`).join('');
  markupLojas(cc);
  alerta();
  const vm = new Map(); for (const l of base) { const k = l.loja_cod + '|' + l.vend_cod; if (!vm.has(k)) vm.set(k, { nome: l.vendedor, loja: l.loja, ls: [] }); vm.get(k).ls.push(l); }
  const vs = [...vm.values()].map((v) => { const a = S(v.ls.map((l) => l.liquido)), d = S(v.ls.map((l) => l.desconto)), t = S(v.ls.map((l) => l.tabela)), k = v.ls.filter((l) => !l.semCusto), ak = S(k.map((l) => l.liquido)), c = S(k.map((l) => l.custo)); return { nome: v.nome, loja: v.loja, liquido: a, desconto: d, pd: t ? d / t : 0, cupom: S(v.ls.map((l) => l.cupom || 0)), margem: ak ? (ak - c) / ak : 0 }; });
  vs.sort((a, b) => { const x = a[ordemDs.k], y = b[ordemDs.k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * ordemDs.d; });
  const cols = [['nome', 'Vendedor'], ['loja', 'Loja'], ['liquido', 'Vendido', 1], ['desconto', 'Desconto (R$)', 1], ['pd', '% desconto', 1], ['cupom', 'Cupom (R$)', 1], ['margem', 'Margem estimada', 1]];
  const tv = $('ds-vend');
  tv.innerHTML = '<tr>' + cols.map(([k, t, n]) => `<th class="${n ? 'num' : ''}" data-k="${k}">${t}${ordemDs.k === k ? (ordemDs.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('') + '</tr>' + vs.map((v) => `<tr><td>${esc(v.nome)}</td><td>${esc(v.loja)}</td><td class="num">${brl(v.liquido)}</td><td class="num">${brl(v.desconto)}</td><td class="num">${pct(v.pd)}</td><td class="num">${v.cupom ? brl(v.cupom) : '–'}</td><td class="num">${pct(v.margem)}</td></tr>`).join('');
  tv.querySelectorAll('th').forEach((th) => { th.onclick = () => { const k = th.dataset.k; ordemDs = ordemDs.k === k ? { k, d: -ordemDs.d } : { k, d: (k === 'nome' || k === 'loja') ? 1 : -1 }; descontos(); }; });
}

// Cupons de desconto: uma linha por venda com cupom. Confere se o cupom é do cliente: algum nome do cliente
// (palavra de 3+ letras, fora "de", "da", "dos"...) precisa aparecer no código ou na descrição do cupom.
const SEM_NOME = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'LTDA', 'ME', 'EPP', 'SA', 'S/A', 'CIA']);
const palavras = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z]+/).filter((w) => w.length >= 3 && !SEM_NOME.has(w));
function distNome(a, b) {   // distância de edição (letras trocadas, a mais ou a menos)
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
  return d[b.length];
}
function confereCupom(cli, cod, desc) {
  if (!cli) return { ok: null, t: 'sem cliente na venda' };
  if (/PAYJOY/i.test(cli)) return { ok: null, t: 'venda PayJoy: confira o nome do cupom com o cliente da NF-e da PayJoy' };
  if (!cod || /^cupom \d+$/.test(cod)) return { ok: false, t: 'cupom não encontrado no cadastro de cupons' };
  const nome = palavras(cli), cup = new Set([...palavras(cod), ...palavras(desc)]);
  const achou = nome.filter((w) => cup.has(w) || [...cup].some((c) => c.length >= 4 && (c.startsWith(w) || w.startsWith(c))));
  if (achou.length) return { ok: true, t: 'confere (' + achou.join(', ').toLowerCase() + ')' };
  // 30/12: nome parecido (erro de digitação, ex.: SHIRLEY × DHIRLEY): até 1 letra diferente em nomes de 4 a 6 letras, até 2 a partir de 7
  const perto = nome.map((w) => [w, [...cup].find((c) => w.length >= 4 && c.length >= 4 && Math.abs(w.length - c.length) <= 2 && distNome(w, c) <= (Math.min(w.length, c.length) >= 7 ? 2 : 1))]).filter((x) => x[1]);
  if (perto.length) return { ok: true, t: 'confere, nome parecido (' + perto.map(([w, c]) => w.toLowerCase() + ' × ' + c.toLowerCase()).join(', ') + ')' };
  return { ok: false, t: 'nome do cliente não aparece no cupom' };
}
let stCp = { so: false };
function cupons() {
  const box = $('cp-root'); if (!box) return;
  const g = new Map();
  porLojaFiltro(D.linhas).filter((l) => l.cupom > 0 || l.cupomId).forEach((l) => { const k = l.loja_cod + '|' + l.ident; if (!g.has(k)) g.set(k, []); g.get(k).push(l); });
  const S = (a) => a.reduce((x, v) => x + v, 0);
  const vs = [...g.values()].map((ls) => { const l = ls[0], cf = confereCupom(l.cupomCli, l.cupomCod, l.cupomDesc);
    return { l, ls, dia: l.dia, loja: l.loja, vend: l.vendedor, nota: l.doc.split('-').slice(1).reverse().join('/'), cli: l.cupomCli, cliCod: l.cupomCliCod, cod: l.cupomCod, desc: l.cupomDesc,
      prods: [...new Set(ls.map((x) => x.produto))].join(' + '), tab: S(ls.map((x) => x.tabela)), vendido: S(ls.map((x) => x.liquido)), cupom: S(ls.map((x) => x.cupom || 0)),
      extra: S(ls.map((x) => Math.max(0, x.desconto))), cf }; }).sort((a, b) => a.dia.localeCompare(b.dia) || a.loja.localeCompare(b.loja));
  // 30/12: "Conferido" à mão (vale para todos; gravado com a auditoria compartilhada da PayJoy, chave "dia|cupom|loja|identificador")
  const AP = window.auditoriaPayjoy, ck = (v) => v.dia + '|cupom|' + v.l.loja_cod + '|' + v.l.ident, inf = (v) => (AP ? AP.info(ck(v)) : null);
  if (AP) { const ms = [...new Set(D.dias.map((d) => d.slice(0, 7)))].join(','); if (cupons._ms !== ms) { cupons._ms = ms; AP.carregar(ms.split(',')).then(() => cupons()).catch(() => {}); } }
  if (!cupons._ev) { cupons._ev = 1; addEventListener('auditoria-payjoy', () => { if (D && $('cp-root')) cupons(); }); }
  vs.forEach((v) => { v.conf = inf(v); });
  const pend = (v) => v.cf.ok !== true && !v.conf;
  const vis = stCp.so ? vs.filter(pend) : vs;
  const nao = vs.filter((v) => v.cf.ok === false && !v.conf).length, lojas = new Set(vs.map((v) => v.loja)).size;
  $('cp-kpis').innerHTML = kpiHtml([['Vendas com cupom', n0(vs.length), lojas + ' loja' + (lojas === 1 ? '' : 's')], ['Valor dos cupons', brl(S(vs.map((v) => v.cupom))), 'fora do relatório de desconto'],
    ['Valor original (tabela)', brl0(S(vs.map((v) => v.tab))), 'vendido ' + brl0(S(vs.map((v) => v.vendido)))], ['Desconto além do cupom', brl(S(vs.map((v) => v.extra))), 'dado pelo vendedor'],
    ['Cupom × cliente', nao ? nao + ' não conferem' : 'todos conferem', vs.filter((v) => v.cf.ok === null && !v.conf).length + ' para conferir à mão (PayJoy ou sem cliente) · ' + vs.filter((v) => v.conf).length + ' conferidos']]);
  const cor = (cf) => cf.ok === true ? 'var(--s3, #2e7d32)' : cf.ok === false ? '#e05252' : '#d9a030';
  box.innerHTML = `<div class="filtros" style="margin:0 0 8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <button type="button" class="chip" id="cp-so" aria-pressed="${stCp.so}">Só os pendentes (não conferem ou para conferir) <b>${vs.filter(pend).length}</b></button>
      <button type="button" class="excel-btn" id="cp-excel" style="margin-left:auto">⤓ Excel</button></div>
    <div class="tabela" style="max-height:none"><table id="cp-tab" data-excel="nao" style="min-width:1250px">
    <tr><th>Dia</th><th>Loja</th><th>Vendedor</th><th>Nota</th><th>Cliente</th><th>Cupom</th><th>Produtos</th><th class="num">Valor original</th><th class="num">Vendido</th><th class="num">Cupom</th><th class="num">Desconto além do cupom</th><th>Cupom × cliente</th></tr>
    ${vis.map((v) => `<tr><td class="nw">${dm(v.dia)}</td><td>${esc(v.loja)}</td><td>${esc(v.vend)}</td><td class="nw">${esc(v.nota)}</td>
      <td>${esc(v.cli || '—')}${v.cliCod ? `<br><span class="mu">cód. ${esc(v.cliCod)}</span>` : ''}</td>
      <td><b>${esc(v.cod || '—')}</b>${v.desc ? `<br><span class="mu">${esc(v.desc)}</span>` : ''}</td>
      <td style="max-width:260px">${esc(v.prods)}</td><td class="num">${brl(v.tab)}</td><td class="num">${brl(v.vendido)}</td><td class="num"><b>${brl(v.cupom)}</b></td>
      <td class="num">${v.extra > 0.009 ? brl(v.extra) + `<br><span class="mu">${pct(v.tab ? v.extra / v.tab : 0)}</span>` : '–'}</td>
      <td style="color:${v.conf ? 'var(--s3, #2e7d32)' : cor(v.cf)};font-weight:600">${v.cf.ok === true ? '✓ ' : v.cf.ok === false ? '⚠ ' : ''}${esc(v.cf.t)}${v.cf.ok === true ? '' : v.conf
        ? `<br><span style="font-weight:400" class="mu">✓ conferido por ${esc(String(v.conf.q || '').split('@')[0])} em ${esc(String(v.conf.em || '').slice(8, 10) + '/' + String(v.conf.em || '').slice(5, 7))}</span> <button type="button" class="link" data-cpdes="${esc(ck(v))}" style="font-size:12px">desfazer</button>`
        : `<br><button type="button" class="btn" data-cpok="${esc(ck(v))}" style="margin-top:4px;font-size:12px;padding:3px 9px">Conferido</button>`}</td></tr>`).join('') || '<tr><td colspan="12" class="mu">Nenhuma venda com cupom no período e loja escolhidos.</td></tr>'}
    </table></div>`;
  $('cp-so').onclick = () => { stCp.so = !stCp.so; cupons(); };
  box.querySelectorAll('[data-cpok]').forEach((b) => { b.onclick = () => { if (!AP) return; b.disabled = true; AP.marcar([b.dataset.cpok], true); }; });
  box.querySelectorAll('[data-cpdes]').forEach((b) => { b.onclick = () => { if (!AP || !confirm('Desfazer o "conferido" desta venda?')) return; b.disabled = true; AP.marcar([b.dataset.cpdes], false); }; });
  $('cp-excel').onclick = async () => {
    if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
    const colunas = [{ t: 'Dia', f: 'data' }, { t: 'Loja' }, { t: 'Vendedor' }, { t: 'Nota' }, { t: 'Cliente' }, { t: 'Código do cliente' }, { t: 'Cupom' }, { t: 'Descrição do cupom' }, { t: 'Produtos' },
      { t: 'Valor original (tabela)', f: 'brl' }, { t: 'Vendido', f: 'brl' }, { t: 'Valor do cupom', f: 'brl' }, { t: 'Desconto além do cupom (R$)', f: 'brl' }, { t: 'Desconto além do cupom (%)', f: 'pct' }, { t: 'Cupom × cliente' }, { t: 'Conferido por' }];
    await window.excel.baixar('cupons-de-desconto-' + (rotulo || 'periodo'), [{ nome: 'Cupons de desconto', colunas, linhas: vis.map((v) => [v.dia, v.loja, v.vend, v.nota, v.cli, v.cliCod, v.cod, v.desc, v.prods, v.tab, v.vendido, v.cupom, v.extra, v.tab ? v.extra / v.tab : null, v.cf.t, v.conf ? String(v.conf.q || '') + ' ' + String(v.conf.em || '').slice(0, 10) : '']) }]);
  };
}

// Vendas canceladas: uma linha por nota cancelada, separadas por loja, com o usuário do Microvix que lançou a venda e
// a hora da última alteração da nota (= quando foi cancelada). Nomes dos usuários: cadastrados aqui (faturamento/usuarios_microvix).
let USU_MV = {}, cnFiscal = false;   // cnFiscal: mostrar também as notas canceladas por emissão fiscal (escondidas por padrão)
function definirUsuarios(m) { USU_MV = m || {}; if (D) canceladas(); }
// Log de cancelamentos importado do Microvix (Listagem dos Logs): identificador da venda → { d, h, uid, login, doc, motivo }.
let CANC_LOG = {}, cancLogMeses = '';
function carregarCancLog() {
  if (!D || !window.painelFat.lerCancLog) return;
  const ms = new Set(); D.dias.forEach((d) => { ms.add(d.slice(0, 7)); const [a, m] = d.slice(0, 7).split('-').map(Number); ms.add(m === 12 ? (a + 1) + '-01' : a + '-' + String(m + 1).padStart(2, '0')); });
  const k = [...ms].sort().join(','); if (k === cancLogMeses) return; cancLogMeses = k;
  window.painelFat.lerCancLog([...ms]).then((v) => { CANC_LOG = v || {}; canceladas(); });
}
// Lê o .txt "Listagem dos Logs" do Microvix e devolve os cancelamentos de documento com identificador.
function lerLogMicrovix(txt) {
  const recs = txt.replace(/\r\n/g, '\n').split(/\n(?=\d{2}\/\d{2}\/\d{4}[ \t]\d{1,2}:\d{2})/);
  const out = [], soTela = [];
  recs.forEach((r) => {
    const cab = r.match(/^(\d{2})\/(\d{2})\/(\d{4})[ \t](\d{1,2}:\d{2})(?::\d{2})?(?:\t\d{1,2}:\d{1,2})?\t(\d+)\t[^\t]*\t(\d*)\s*\n?([^\t\n]*)/);
    if (!cab) return;
    const doc = r.match(/Cancelamento do Documento\s*-\s*(\d+)\s*\/\s*([A-Za-z0-9]+)/i);
    if (!doc) { if (/Cancelar\/Excluir Nota Fiscal/i.test(r)) soTela.push(`${cab[3]}-${cab[2]}-${cab[1]} ${cab[4].padStart(5, '0')}|${cab[6]}`); return; }
    const id = r.match(/Identificador:\s*([0-9a-f-]{36})/i), u = r.match(/Usu[aá]rio\s*-\s*(\d+)/i), mo = r.match(/Motivo:\s*([^\t\n]*)/i);
    if (!id) return;
    out.push({ ident: id[1].toLowerCase(), d: `${cab[3]}-${cab[2]}-${cab[1]}`, h: cab[4].padStart(5, '0'), emp: cab[5], uid: (u && u[1]) || cab[6], login: cab[7].trim(), doc: doc[1] + '/' + doc[2], motivo: mo ? mo[1].trim().slice(0, 160) : '' });
  });
  // cancelamentos feitos pela tela de notas sem o registro com número de nota (mesmo usuário e minuto não aparece entre os documentos)
  const tem = new Set(out.map((g) => g.d + ' ' + g.h + '|' + g.uid));
  return { regs: out, semDoc: soTela.filter((k) => !tem.has(k)).length };
}
const nomeUsu = (id) => id ? (USU_MV[id] || 'Usuário ' + id) : 'sem registro';
const cancPor = (n) => { const g = CANC_LOG[String(n.ident || '').toLowerCase()]; return g ? { nome: USU_MV[g.uid] || g.login || 'Usuário ' + g.uid, uid: g.uid, quando: g.d + 'T' + g.h, motivo: g.motivo, log: true } : null; };
function canceladas() {
  const box = $('cn-root'); if (!box) return;
  carregarCancLog();
  const g = new Map();
  (D.canc || []).filter((c) => noFiltroLoja(c.loja_cod)).forEach((c) => { const k = c.dia + '|' + c.chave; if (!g.has(k)) g.set(k, Object.assign({}, c, { itens: [], valor: 0 })); const o = g.get(k); o.itens.push(c.produto); o.valor += c.valor; });
  const notas = [...g.values()].sort((a, b) => a.loja.localeCompare(b.loja, 'pt-BR') || (a.dia + a.hora).localeCompare(b.dia + b.hora));
  const porLoja = new Map(); notas.forEach((n) => { if (!porLoja.has(n.loja)) porLoja.set(n.loja, []); porLoja.get(n.loja).push(n); });
  const S = (a) => a.reduce((x, n) => x + n.valor, 0);
  notas.forEach((n) => { n.por = cancPor(n); });
  // Troca de documento pelo sistema: a nota cancelada tem uma venda ativa na mesma loja e dia, com os mesmos produtos e valores,
  // até 15 minutos depois (ex.: NFC-e que falhou e virou D1, ou D1 que virou NF-e). Não é cancelamento de venda de verdade.
  const minutos = (h) => { const [a, b] = String(h || '').split(':').map(Number); return (a || 0) * 60 + (b || 0); };
  const ativas = new Map(); D.linhas.forEach((l) => { if (l.devolucao) return; const k = l.dia + '|' + l.loja_cod; if (!ativas.has(k)) ativas.set(k, []); ativas.get(k).push(l); });
  notas.forEach((n) => {
    const itens = (D.canc || []).filter((c) => c.dia === n.dia && c.chave === n.chave && c.valor > 0.05);
    const cand = (ativas.get(n.dia + '|' + n.loja_cod) || []).filter((l) => l.doc.split('-').slice(1).join('/') !== n.nota.split('/').reverse().join('/') && minutos(l.hora) >= minutos(n.hora) && minutos(l.hora) - minutos(n.hora) <= 15);
    const ok = itens.length && itens.every((c) => cand.some((l) => String(l.cod) === String(c.cod) && Math.abs(Math.abs(l.liquido) - c.valor) < 0.05));
    if (ok) { const l = cand.find((x) => String(x.cod) === String(itens[0].cod)); n.trocada = l ? l.doc.split('-').reverse().slice(0, 2).join('/') : 'outra nota'; }
  });
  // Cancelada por emissão fiscal de outro documento (não é cancelamento de venda): troca achada nas vendas
  // ou o log do Microvix diz "cancelada automaticamente no ERP" (rotina que exclui a D1 ao emitir a NF-e/NFC-e).
  notas.forEach((n) => { n.fiscal = !!n.trocada || !!(n.por && /cancelad[ao] automaticamen/i.test(n.por.motivo)); });
  const nFiscal = notas.filter((n) => n.fiscal).length, todasNotas = notas.slice();
  if (!cnFiscal) { for (let i = notas.length - 1; i >= 0; i--) if (notas[i].fiscal) notas.splice(i, 1); porLoja.clear(); notas.forEach((n) => { if (!porLoja.has(n.loja)) porLoja.set(n.loja, []); porLoja.get(n.loja).push(n); }); }
  const quemCancelou = (n) => (n.por ? n.por.nome : 'sem log (lançou: ' + nomeUsu(n.usuario) + ')');
  const contaUsu = (ns) => { const m = {}; ns.filter((n) => !n.fiscal).forEach((n) => { const u = n.por ? n.por.nome : 'sem log importado'; m[u] = (m[u] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const nTroca = (ns) => ns.filter((n) => n.fiscal).length;
  const quando = (q) => q ? q.slice(8, 10) + '/' + q.slice(5, 7) + ' ' + q.slice(11, 16) : '—';
  $('cn-kpis').innerHTML = kpiHtml([['Vendas canceladas', n0(notas.length), porLoja.size + ' loja' + (porLoja.size === 1 ? '' : 's')], ['Valor cancelado', brl0(S(notas)), 'soma das notas'],
    ['Com quem cancelou', n0(notas.filter((n) => n.por).length) + ' de ' + n0(notas.length), notas.some((n) => !n.por) ? 'importe o log do Microvix para completar' : 'todas com o log importado']]);
  const ids = [...new Set((D.canc || []).map((c) => c.usuario).filter(Boolean))].sort();
  const pode = window.painelFat && window.painelFat.podeEditar;
  const chipF = nFiscal ? `<div class="filtros" style="margin:0 0 8px"><button type="button" class="chip" id="cn-fiscal" aria-pressed="${cnFiscal}">${cnFiscal ? 'Esconder' : 'Mostrar'} as ${nFiscal} canceladas por emissão fiscal</button>
    <span class="mu" style="font-size:12px">Notas excluídas pelo sistema ao emitir outro documento (D1 que vira NF-e/NFC-e, NFC-e que falha e vira D1). Não são cancelamento de venda.</span></div>` : '';
  box.innerHTML = chipF + (notas.length ? [...porLoja.entries()].map(([loja, ns]) => `<section class="cartao"><h2>${esc(loja)} · ${ns.length} venda${ns.length === 1 ? '' : 's'} cancelada${ns.length === 1 ? '' : 's'} · ${brl0(S(ns))}</h2>
      <p class="ajuda">${contaUsu(ns).map(([u, q]) => `<b>${esc(u)}</b>: ${q}`).join(' · ')}${nTroca(ns) ? `${contaUsu(ns).length ? ' · ' : ''}<span class="mu">${nTroca(ns)} por emissão fiscal (não contam por usuário)</span>` : ''}</p>
      <div class="tabela"><table data-excel="nao"><tr><th>Venda</th><th>Nota</th><th>Vendedor</th><th>Produtos</th><th class="num">Valor</th><th>Cancelada por</th><th>Cancelada em</th><th>Motivo</th></tr>
      ${ns.map((n) => `<tr><td class="nw">${dm(n.dia)} ${esc(String(n.hora).slice(0, 5))}</td><td class="nw">${esc(n.nota)}${n.excluido ? ' <span class="mu">(excluída)</span>' : ''}${n.trocada ? `<br><span class="mu" title="Mesma loja, mesmos produtos e valores, até 15 minutos depois">trocada por ${esc(n.trocada)}</span>` : n.fiscal ? '<br><span class="mu">emissão fiscal</span>' : ''}</td><td>${esc(n.vendedor)}</td>
        <td style="max-width:320px">${esc(n.itens.join(' + '))}</td><td class="num">${brl(n.valor)}</td><td${n.por ? '' : ' class="mu"'}>${esc(quemCancelou(n))}</td><td class="nw">${quando(n.por ? n.por.quando : n.quando)}</td><td class="mu" style="max-width:240px">${esc(n.por ? n.por.motivo : '')}</td></tr>`).join('')}</table></div></section>`).join('')
    : '<section class="cartao"><p class="vazio">Nenhuma venda cancelada no período e loja escolhidos.</p></section>')
    + `<section class="cartao"><h2>Importar log de cancelamentos</h2>
      <p class="ajuda">No Microvix, gere a <b>Listagem dos Logs</b> (um ou mais dias, uma ou todas as lojas) e salve o arquivo .txt. Ao importar, cada cancelamento é ligado à venda pelo identificador e mostra quem cancelou e quando. Pode importar de novo sem duplicar.</p>
      ${pode ? '<input type="file" id="cn-arq" accept=".txt,.csv,text/plain"> <span class="mu" id="cn-imp"></span>' : '<p class="mu">Só quem edita Faturamento pode importar.</p>'}</section>`
    + (ids.length ? `<section class="cartao"><details><summary><b>Nomes dos usuários do Microvix</b> (${ids.length})</summary>
      <p class="ajuda">Os nomes vêm do cadastro de usuários do Microvix. Logins compartilhados (ex.: "Caixa Itajaí") não dizem quem é a pessoa; aqui dá para trocar o nome exibido (vale para todos).</p>
      <div class="filtros" style="flex-direction:column;align-items:flex-start;gap:6px">${ids.map((id) => `<label>${esc(id)} <input data-usu="${esc(id)}" value="${esc(USU_MV[id] || '')}" placeholder="Nome" maxlength="60"${pode ? '' : ' disabled'}></label>`).join('')}</div>
      ${pode ? '<button type="button" class="btn" id="cn-salvar">Salvar nomes</button> <span class="mu" id="cn-msg"></span>' : ''}</details></section>` : '');
  const cf = $('cn-fiscal'); if (cf) cf.onclick = () => { cnFiscal = !cnFiscal; canceladas(); };
  const fa = $('cn-arq'); if (fa) fa.onchange = async () => {
    const f = fa.files[0]; if (!f) return; const msg = $('cn-imp'); msg.textContent = 'Lendo…';
    const buf = await f.arrayBuffer(); let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1252').decode(buf);
    const r = lerLogMicrovix(txt);
    if (!r.regs.length) { msg.textContent = 'Nenhum "Cancelamento do Documento" encontrado neste arquivo.'; return; }
    try { await window.painelFat.salvarCancLog(r.regs); r.regs.forEach((g) => { CANC_LOG[g.ident] = g; });
      const lig = notas.filter((n) => cancPor(n)).length;
      msg.textContent = `${r.regs.length} cancelamento(s) importado(s)` + (r.semDoc ? ` · ${r.semDoc} registro(s) de cancelamento sem número de nota no log` : '') + ` · ${lig} venda(s) do período agora com quem cancelou.`;
      canceladas(); const m2 = $('cn-imp'); if (m2) m2.textContent = msg.textContent;
    } catch (e) { msg.textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão.' : e.message); }
  };
  const bs = $('cn-salvar'); if (bs) bs.onclick = async () => { const m = Object.assign({}, USU_MV); box.querySelectorAll('[data-usu]').forEach((i) => { const v = i.value.trim(); if (v) m[i.dataset.usu] = v; else delete m[i.dataset.usu]; });
    bs.disabled = true; try { await window.painelFat.salvarUsuarios(m); USU_MV = m; $('cn-msg').textContent = 'Salvo.'; canceladas(); } catch (e) { $('cn-msg').textContent = 'Não foi possível salvar: ' + e.message; bs.disabled = false; } };
  const bx = $('cn-excel'); if (bx) bx.onclick = async () => {
    if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
    await window.excel.baixar('vendas-canceladas-' + (rotulo || 'periodo'), [{ nome: 'Vendas canceladas', colunas: [{ t: 'Loja' }, { t: 'Dia da venda', f: 'data' }, { t: 'Hora' }, { t: 'Nota' }, { t: 'Vendedor' }, { t: 'Produtos' }, { t: 'Valor', f: 'brl' }, { t: 'Cancelada por' }, { t: 'Cancelada em' }, { t: 'Motivo' }, { t: 'Lançada por' }, { t: 'Tipo' }],
      linhas: notas.map((n) => [n.loja, n.dia, String(n.hora).slice(0, 5), n.nota, n.vendedor, n.itens.join(' + '), n.valor, n.por ? n.por.nome : 'sem log importado', (n.por ? n.por.quando : n.quando).replace('T', ' '), n.por ? n.por.motivo : '', nomeUsu(n.usuario), n.trocada ? 'emissão fiscal: trocada por ' + n.trocada : n.fiscal ? 'emissão fiscal' : 'cancelamento']) },
      { nome: 'Por loja e usuário', colunas: [{ t: 'Loja' }, { t: 'Cancelada por' }, { t: 'Vendas canceladas', f: 'int' }], linhas: [...porLoja.entries()].flatMap(([loja, ns]) => contaUsu(ns).map(([u, q]) => [loja, u, q])) }]);
  };
}

// Markup por loja (para os gerentes controlarem desconto): markup praticado × markup de tabela, pelo preço de custo do produto (o mesmo do relatório Faturamento por Item do Microvix).
let ordemMk = { k: 'mk', d: 1 };
function markupLojas(cc) {
  const S = (a) => a.reduce((x, v) => x + v, 0);
  const linha = (n, ls) => { const v = S(ls.map((l) => l.liquido)), c = S(ls.map((l) => l.custo)), t = S(ls.map((l) => l.tabela)), d = S(ls.map((l) => l.desconto));
    return { n, v, c, t, d, cu: S(ls.map((l) => l.cupom || 0)), mk: c ? (v - c) / c : 0, mt: c ? (t - c) / c : 0, pd: t ? d / t : 0, mg: v ? (v - c) / v : 0 }; };
  const rs = D.lojas.map(([cod, n]) => linha(n, cc.filter((l) => l.loja_cod === cod))).filter((x) => x.c > 0);
  rs.sort((a, b) => { const x = a[ordemMk.k], y = b[ordemMk.k]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * ordemMk.d; });
  const tot = linha('Total', cc);
  const cols = [['n', 'Loja'], ['v', 'Vendido', 1], ['c', 'Custo', 1], ['mk', 'Markup', 1], ['mt', 'Markup de tabela', 1], ['pd', '% desconto', 1], ['cu', 'Cupom (R$)', 1], ['mg', 'Margem', 1]];
  const td = (r) => `<td>${esc(r.n)}</td><td class="num">${brl(r.v)}</td><td class="num">${brl(r.c)}</td><td class="num"><b>${pct(r.mk)}</b></td><td class="num">${pct(r.mt)}</td><td class="num">${pct(r.pd)}</td><td class="num">${r.cu ? brl(r.cu) : '–'}</td><td class="num">${pct(r.mg)}</td>`;
  const t = $('ds-mk'); if (!t) return;
  t.innerHTML = '<tr>' + cols.map(([k, x, n]) => `<th class="${n ? 'num' : ''}" data-k="${k}">${x}${ordemMk.k === k ? (ordemMk.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('') + '</tr>' +
    rs.map((r) => `<tr>${td(r)}</tr>`).join('') + (rs.length > 1 ? `<tr style="font-weight:700">${td(tot)}</tr>` : '');
  t.querySelectorAll('th').forEach((th) => { th.onclick = () => { const k = th.dataset.k; ordemMk = ordemMk.k === k ? { k, d: -ordemMk.d } : { k, d: 1 }; markupLojas(cc); }; });
}

// Exceções de alerta (promoções com desconto manual), cadastradas em Faturamento > Alerta de descontos.
// Cada uma: { id, cod, produto, ini, fim, lojas: [códigos] (vazio = todas), motivo, limPct: null (sem limite) ou número }
let EXC = [];
function excecaoDe(l) {
  return EXC.find((e) => String(e.cod) === String(l.cod) && l.dia >= e.ini && l.dia <= e.fim && (!e.lojas || !e.lojas.length || e.lojas.map(String).includes(String(l.loja_cod))));
}
let ordemAl = { k: 'pd', d: -1 };
// Colunas do alerta (clique no título para classificar)
const COLS_AL = [
  ['produto', 'Produto'], ['dia', 'Data'], ['loja', 'Loja'], ['vendedor', 'Vendedor'], ['fp', 'Pagamento'],
  ['liquido', 'Vendido', 1], ['pd', 'Desconto', 1], ['custo', 'Custo', 1], ['mp', 'Margem', 1], ['ino', 'Inovare junto', 1], ['aud', 'Auditoria', 1]
];
function alerta() {
  const base = porLojaFiltro(D.linhas).filter((l) => l.setor === 'Telefonia');
  const limP = (+$('lim-pct').value || 0) / 100, limV = +$('lim-val').value || 0;
  const acima = base.filter((l) => l.desconto > 0 && l.tabela > 0 && (l.desconto / l.tabela >= limP || (limV > 0 && l.desconto >= limV)));
  // Troca não é desconto: aparelho a preço simbólico (até R$ 1) ou cliente que devolveu um aparelho na mesma loja e dia.
  const DEV = new Set(porLojaFiltro(D.linhas).filter((x) => x.devolucao && x.setor === 'Telefonia').map((x) => x.venda));
  const ehTroca = (l) => l.liquido <= 1 || DEV.has(l.venda);
  const top = [], promo = [], trocas = [];
  acima.forEach((l) => {
    if (ehTroca(l)) { l._exc = null; trocas.push(l); return; }
    const e = excecaoDe(l); l._exc = null;
    if (!e) { top.push(l); return; }
    if (e.limPct != null && l.desconto / l.tabela >= e.limPct / 100) { l._exc = e; top.push(l); return; }   // passou até do limite da promoção
    l._exc = e; promo.push(l);
  });
  const varios = D.dias.length > 1;
  // Inovare na mesma venda (mesmo cliente, loja e dia — o mesmo critério do relatório de Oferta)
  const INO = {};
  porLojaFiltro(D.linhas).forEach((x) => { if (x.setor !== 'Inovare' || x.devolucao) return; const o = INO[x.venda] = INO[x.venda] || { v: 0, n: [] }; o.v += x.liquido; o.n.push(x.produto.replace(/^INOVARE\s*-\s*/i, '')); });
  const ino = (l) => INO[l.venda] && INO[l.venda].v > 0 ? INO[l.venda] : null;
  const AUD = window.auditoriaAlertas, chave = (l) => l.dia + '|' + l.ident + '|' + l.ordem;
  const aud = (l) => !!(AUD && l.ident && AUD.auditado(chave(l)));
  const pags = (l) => (D.pagto || {})[l.loja_cod + '|' + l.ident] || [];
  const fpTexto = (l) => pags(l).map((p) => p.plano || p.forma).join(' + ');
  const valor = (l, k) => k === 'pd' ? l.desconto / l.tabela : k === 'mg' ? (l.semCusto ? NaN : l.liquido - l.custo) : k === 'mp' ? (l.semCusto || !l.liquido ? NaN : (l.liquido - l.custo) / l.liquido)
    : k === 'ino' ? (ino(l) ? ino(l).v : 0) : k === 'aud' ? (aud(l) ? 1 : 0) : k === 'fp' ? fpTexto(l) : k === 'dia' ? l.dia + (l.hora || '') : k === 'custo' && l.semCusto ? NaN : l[k];
  const ordenar = (arr) => arr.sort((a, b) => {
    const x = valor(a, ordemAl.k), y = valor(b, ordemAl.k);
    const r = typeof x === 'string' || typeof y === 'string' ? String(x || '').localeCompare(String(y || ''), 'pt-BR') : (Number.isFinite(x) ? x : -Infinity) - (Number.isFinite(y) ? y : -Infinity);
    return r * ordemAl.d || b.desconto / b.tabela - a.desconto / a.tabela;
  });
  ordenar(top); ordenar(promo);
  const fp = (l) => {
    const ps = pags(l);
    if (!l.ident) return '<span class="mu">—</span>';
    if (!ps.length) return '<span class="mu" title="O coletor lê os pagamentos das vendas em alerta a cada hora">ainda não lido</span>';
    return ps.map((p) => `${esc(p.plano || p.forma)}${p.parcelas > 1 && !/\d\s*x/i.test(p.plano || '') ? ` <span class="mu">${p.parcelas}x</span>` : ''} <span class="mu">${brl0(p.valor)}</span>`).join('<br>');
  };
  const linha = (l, comExc) => `<tr class="${aud(l) ? 'auditado' : ''}">
    <td class="al-prod">${esc(l.produto.replace(/^[A-Z] - AP \w+ - /, '').slice(0, 48))}<br><span class="mu">nota ${esc(l.doc.split('-').slice(1).join('/'))}</span>${l._exc && !comExc ? `<br><span class="mu">acima até do limite da exceção "${esc(l._exc.motivo)}" (${l._exc.limPct}%)</span>` : ''}${comExc ? `<br><span class="selo-promo">${esc(l._exc ? l._exc.motivo : 'troca')}</span>` : ''}</td>
    <td class="nw">${dm(l.dia)}</td><td>${esc(l.loja)}</td><td>${esc(l.vendedor)}</td><td class="al-fp">${fp(l)}</td>
    <td class="num">${brl0(l.liquido)}<br><span class="mu">tab. ${brl0(l.tabela)}</span></td>
    <td class="num"><b>${pct(l.desconto / l.tabela)}</b><br><span class="mu">${brl0(l.desconto)}</span>${l.cupom ? `<br><span class="mu" title="Cupom de desconto: não entra no desconto">+ cupom ${brl0(l.cupom)}</span>` : ''}</td>
    <td class="num">${l.semCusto ? '<span class="mu">—</span>' : brl0(l.custo)}</td>
    ${(() => { const m = valor(l, 'mg'), p = valor(l, 'mp'); return Number.isFinite(m) ? `<td class="num ${m < 0 ? 'baixo' : ''}"><b>${pct(p)}</b><br><span class="mu">${brl0(m)}</span></td>` : '<td class="num mu">—</td>'; })()}
    <td class="num">${ino(l) ? `<b class="ino-sim">Sim · ${brl0(ino(l).v)}</b>${ino(l).v >= l.desconto ? '<br><span class="selo-promo" title="O valor do Inovare cobre o desconto dado">cobre o desconto</span>' : ''}<br><span class="mu">${esc([...new Set(ino(l).n)].join(', ').slice(0, 40))}</span>` : '<span class="mu">Não</span>'}</td>
    ${comExc ? '' : `<td class="num">${l.ident && AUD ? `<label class="aud"><input type="checkbox" data-aud="${esc(chave(l))}" ${aud(l) ? 'checked' : ''}> ${aud(l) ? 'auditado' : 'auditar'}</label>` : ''}</td>`}</tr>`;
  const cab = (comExc) => '<tr>' + COLS_AL.filter(([k]) => !(comExc && k === 'aud')).map(([k, t, n]) => `<th class="${n ? 'num' : ''}" data-k="${k}" title="Clique para classificar">${t}${ordemAl.k === k ? (ordemAl.d < 0 ? ' ▾' : ' ▴') : ''}</th>`).join('') + '</tr>';
  const tot = (arr, comExc) => { const S = (f) => arr.reduce((a, l) => a + f(l), 0), cc = arr.filter((l) => !l.semCusto), vc = S((l) => l.semCusto ? 0 : l.liquido), c = S((l) => l.semCusto ? 0 : l.custo), tb = S((l) => l.tabela), ds = S((l) => l.desconto);
    return `<tr class="tot"><td colspan="5"><b>Total (${arr.length})</b></td><td class="num">${brl0(S((l) => l.liquido))}<br><span class="mu">tab. ${brl0(tb)}</span></td><td class="num"><b>${tb ? pct(ds / tb) : '—'}</b><br><span class="mu">${brl0(ds)}</span></td><td class="num">${cc.length ? brl0(c) : '—'}</td><td class="num"><b>${vc ? pct((vc - c) / vc) : '—'}</b><br><span class="mu">${cc.length ? brl0(vc - c) : ''}</span></td><td class="num">${arr.filter(ino).length} com Inovare<br><span class="mu">${brl0(S((l) => ino(l) ? ino(l).v : 0))}</span></td>${comExc ? '' : '<td></td>'}</tr>`; };
  const pend = top.filter((l) => !aud(l));
  // Perguntar aos gerentes (22/12): os itens ainda não auditados por você vão para o quadro do WhatsApp (gerentes-descontos.js).
  window.alertaPend = { dias: D.dias.slice(), itens: pend.filter((l) => l.ident).map((l) => ({ id: chave(l), dia: l.dia, emp: String(l.loja_cod), loja: l.loja, nota: l.doc.split('-').slice(1).reverse().join('/'),
    hora: String(l.hora || '').slice(0, 5), vendedor: l.vendedor, produto: l.produto.replace(/^[A-Z] - AP \w+ - /, '').slice(0, 60), tabela: l.tabela, vendido: l.liquido, desconto: l.desconto,
    pct: Math.round(l.desconto / l.tabela * 1000) / 10, fp: pags(l).map((p) => (p.plano || p.forma) + (p.parcelas > 1 && !/\d\s*x/i.test(p.plano || '') ? ' ' + p.parcelas + 'x' : '')).join(' + ') })) };
  dispatchEvent(new Event('alerta-desenhado'));
  const LIM = 1000;
  $('ds-top').innerHTML = (top.length ? `<p style="margin:0 0 6px;font-size:14px;display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center"><span><b class="baixo">${pend.length} ${pend.length === 1 ? 'item' : 'itens'} para você auditar</b>${top.length > pend.length ? ` · ${top.length - pend.length} já auditado(s) por você` : ''} · ${brl(top.reduce((a, l) => a + l.desconto, 0))} em desconto · <b>${top.filter(ino).length} de ${top.length}</b> levaram Inovare junto · clique no título de uma coluna para classificar</span>${pend.length && AUD ? '<button type="button" class="btn" id="aud-todos">Marcar todos como auditados</button>' : ''}<button type="button" class="excel-btn" id="al-excel" title="Uma informação por coluna: desconto, margem, custo e Inovare separados">⤓ Excel</button>${$('f-periodo') && $('f-periodo').value !== 'mes' ? '<button type="button" class="chip" id="al-mes">Ver o mês inteiro</button>' : ''}</p>` : `<div class="vazio">Nenhum desconto acima do limite.${$('f-periodo') && $('f-periodo').value !== 'mes' ? ' <button type="button" class="chip" id="al-mes">Ver o mês inteiro</button>' : ''}</div>`) +
    (top.length ? '<table id="ds-alerta" class="al" data-excel="nao">' + cab(false) + top.slice(0, LIM).map((l) => linha(l, false)).join('') + tot(top, false) + '</table>' + (top.length > LIM ? `<p class="mu" style="font-size:12px">Mostrando ${LIM} de ${top.length}. O Excel "dados do período" no topo traz todas.</p>` : '') : '') +
    (promo.length ? `<details class="promo" data-excel="nao"><summary>${promo.length} ${promo.length > 1 ? 'itens' : 'item'} acima do limite dentro de exceção (promoção), sem alerta · ${brl(promo.reduce((a, l) => a + l.desconto, 0))} em desconto</summary><table class="al">${cab(true)}${promo.slice(0, LIM).map((l) => linha(l, true)).join('')}${tot(promo, true)}</table></details>` : '') +
    (trocas.length ? `<details class="promo" data-excel="nao"><summary>${trocas.length} ${trocas.length > 1 ? 'trocas' : 'troca'} fora do alerta (aparelho a preço simbólico ou cliente que devolveu um aparelho na mesma loja e dia)</summary><table class="al">${cab(true)}${trocas.slice(0, LIM).map((l) => linha(l, true)).join('')}</table></details>` : '');
  $('ds-top').querySelectorAll('th[data-k]').forEach((th) => { th.onclick = () => { const k = th.dataset.k; ordemAl = ordemAl.k === k ? { k, d: -ordemAl.d } : { k, d: ['produto', 'loja', 'vendedor', 'fp'].includes(k) ? 1 : -1 }; alerta(); }; });
  $('ds-top').querySelectorAll('input[data-aud]').forEach((cb) => { cb.onchange = () => { cb.disabled = true; AUD.marcar([cb.dataset.aud], cb.checked); }; });
  const bt = $('aud-todos'); if (bt) bt.onclick = () => { bt.disabled = true; AUD.marcar(pend.filter((l) => l.ident).map(chave)); };
  // Excel do alerta: uma informação por coluna (para filtrar e cobrar cada vendedor), nas mesmas linhas e ordem da tela
  const bx = $('al-excel'); if (bx) bx.onclick = async () => {
    if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
    const colunas = [{ t: 'Data', f: 'data' }, { t: 'Hora' }, { t: 'Loja' }, { t: 'Vendedor' }, { t: 'Nota' }, { t: 'Código' }, { t: 'Produto' }, { t: 'Pagamento' },
      { t: 'Preço de tabela', f: 'brl' }, { t: 'Vendido', f: 'brl' }, { t: 'Desconto (R$)', f: 'brl' }, { t: 'Desconto (%)', f: 'pct' }, { t: 'Cupom de desconto (R$)', f: 'brl' }, { t: 'Código do cupom' },
      { t: 'Custo', f: 'brl' }, { t: 'Margem (R$)', f: 'brl' }, { t: 'Margem (%)', f: 'pct' },
      { t: 'Inovare junto' }, { t: 'Valor Inovare', f: 'brl' }, { t: 'Inovare cobre o desconto' }, { t: 'Itens Inovare' }, { t: 'Exceção / motivo' }, { t: 'Auditado' }];
    const lin = (arr, comExc) => arr.map((l) => { const m = valor(l, 'mg'), p = valor(l, 'mp'), io = ino(l);
      return [l.dia, l.hora || '', l.loja, l.vendedor, l.doc.split('-').slice(1).join('/'), String(l.cod || ''), l.produto, fpTexto(l),
        l.tabela, l.liquido, l.desconto, l.tabela ? l.desconto / l.tabela : null, l.cupom || null, l.cupomCod || '',
        l.semCusto ? null : l.custo, Number.isFinite(m) ? m : null, Number.isFinite(p) ? p : null,
        io ? 'Sim' : 'Não', io ? io.v : null, io ? (io.v >= l.desconto ? 'Sim' : 'Não') : '', io ? [...new Set(io.n)].join(', ') : '',
        comExc ? (l._exc ? l._exc.motivo : 'troca') : (l._exc ? 'acima até do limite da exceção "' + l._exc.motivo + '"' : ''), comExc ? '' : (aud(l) ? 'sim' : 'não')]; });
    const abas = [{ nome: 'Alerta de descontos', colunas, linhas: lin(top, false) }];
    if (promo.length) abas.push({ nome: 'Dentro de exceção', colunas, linhas: lin(promo, true) });
    if (trocas.length) abas.push({ nome: 'Trocas', colunas, linhas: lin(trocas, true) });
    await window.excel.baixar('alerta-descontos-' + (rotulo || 'periodo'), abas);
  };
  const bm = $('al-mes'); if (bm) bm.onclick = () => { const f = $('f-periodo'); f.value = 'mes'; f.dispatchEvent(new Event('change')); };
}
addEventListener('auditoria-alertas', () => { if (D && document.getElementById('ds-top')) alerta(); });
// Excel com os dados do período e dos filtros (loja e setores): itens vendidos, pagamentos e vales.
// Botão do topo: no Painel, os dados brutos do período; dentro de um relatório, exatamente o relatório que está na tela
// (as mesmas tabelas, linhas e colunas, com período, loja e filtros), nunca as vendas do período inteiro.
function vistaAtual() { const v = location.hash.replace('#', ''); return VISTAS[v] ? v : 'painel'; }
function exportarDados() {
  if (!D || !window.excel) return;
  const v = vistaAtual();
  if (v !== 'painel') {
    const sec = document.querySelector('#fat [data-v="' + v + '"]');
    const proprio = sec && [...sec.querySelectorAll('.excel-btn')].find((b) => b.getClientRects().length && !b.closest('caption'));
    if (proprio) { proprio.click(); return; }
    const tabs = sec ? [...sec.querySelectorAll('table')].filter((t) => t.getClientRects().length && t.dataset.excel !== 'nao' && t.querySelector('tbody tr, tr td')) : [];
    if (!tabs.length) { alert('Este relatório não tem linhas para exportar com os filtros atuais.'); return; }
    return window.excel.baixar(VISTAS[v] + ' ' + (rotulo || ''), tabs.map((t, i) => ({ nome: t.dataset.excelNome || (tabs.length > 1 ? VISTAS[v].slice(0, 26) + ' ' + (i + 1) : VISTAS[v]), tabela: t })));
  }
  const ls = porLojaFiltro(D.linhas).filter((l) => fSetor.has(l.setor));
  const fpTxt = (l) => ((D.pagto || {})[l.loja_cod + '|' + l.ident] || []).map((p) => (p.plano || p.forma) + (p.parcelas > 1 && !/\d\s*x/i.test(p.plano || '') ? ' ' + p.parcelas + 'x' : '')).join(' + ');
  const itens = ls.map((l) => [l.dia, l.loja, l.vendedor, l.doc.split('-').slice(1).join('/'), l.hora || '', l.setor, l.marca || '', l.produto, String(l.cod || ''),
    l.qtd, l.tabela, l.desconto, l.tabela ? l.desconto / l.tabela : null, l.liquido, l.custo, l.liquido ? (l.liquido - l.custo) / l.liquido : null, fpTxt(l), l.devolucao ? 'Devolução' : 'Venda']);
  const pg = porLojaFiltro(D.planos).map((p) => [p.dia, (D.lojas.find(([c]) => String(c) === String(p.loja_cod)) || [0, 'Loja ' + p.loja_cod])[1], p.grupo, p.plano, p.forma, p.valor]);
  const vl = porLojaFiltro(D.vales).map((v) => [v.dia, (D.lojas.find(([c]) => String(c) === String(v.loja_cod)) || [0, 'Loja ' + v.loja_cod])[1], v.num, v.emitido ? 'Emitido' : 'Usado', v.motivo, v.cliente || '', v.vendedor, v.valor]);
  const abas = [
    { nome: 'Itens vendidos', colunas: [{ t: 'Data', f: 'data' }, { t: 'Loja' }, { t: 'Vendedor' }, { t: 'Nota' }, { t: 'Hora' }, { t: 'Setor' }, { t: 'Marca' }, { t: 'Produto' }, { t: 'Código' },
      { t: 'Qtd', f: 'int' }, { t: 'Preço de tabela', f: 'brl' }, { t: 'Desconto', f: 'brl' }, { t: '% desconto', f: 'pct' }, { t: 'Vendido', f: 'brl' }, { t: 'Custo', f: 'brl' }, { t: 'Margem', f: 'pct' },
      { t: 'Forma de pagamento' }, { t: 'Tipo' }], linhas: itens },
    { nome: 'Pagamentos', colunas: [{ t: 'Data', f: 'data' }, { t: 'Loja' }, { t: 'Grupo' }, { t: 'Plano' }, { t: 'Forma' }, { t: 'Valor', f: 'brl' }], linhas: pg }
  ];
  if (vl.length) abas.push({ nome: 'Vales troca', colunas: [{ t: 'Data', f: 'data' }, { t: 'Loja' }, { t: 'Vale' }, { t: 'Situação' }, { t: 'Motivo' }, { t: 'Cliente' }, { t: 'Vendedor' }, { t: 'Valor', f: 'brl' }], linhas: vl });
  return window.excel.baixar('faturamento-' + (rotulo || 'periodo'), abas);
}

function definirExcecoes(lista) { EXC = Array.isArray(lista) ? lista : []; if (D) alerta(); }

function usados(g) {
  const base = porLojaFiltro(D.linhas), S = (a) => a.reduce((x, l) => x + l, 0);
  const us = base.filter((l) => /^(USADO|SWAP)/i.test(l.produto)), ua = S(us.map((l) => l.liquido)), uc = S(us.map((l) => l.custo));
  const vl = porLojaFiltro(D.vales), emit = vl.filter((v) => v.emitido), usad = vl.filter((v) => v.usado);
  $('us-kpis').innerHTML = kpiHtml([['Vale troca usado em vendas', brl(g['Vale troca (usado)']), 'aparelhos do cliente aceitos como pagamento'], ['Renov', brl(g['Renov (usados)']), 'financeira dos usados'],
    ['Usados vendidos', `${S(us.map((l) => l.qtd))} un.`, brl(ua)], ['Margem nos usados', ua ? pct((ua - uc) / ua) : '–', 'estimada pelo custo do Microvix']]);
  // vales por motivo
  const MOT = [...new Set(vl.map((v) => v.motivo))].sort((a, b) => vl.filter((v) => v.motivo === b).length - vl.filter((v) => v.motivo === a).length);
  const MC = ['--s7', '--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s8'], corM = (m) => `var(${MC[MOT.indexOf(m) % MC.length]})`;
  if (fMotivo === null) fMotivo = new Set(MOT); MOT.forEach((m) => { if (!fMotivo.has(m) && !fMotivo._vistos?.has(m)) fMotivo.add(m); });
  fMotivo._vistos = new Set(MOT);
  const em = $('vt-motivos');
  em.innerHTML = MOT.length ? '<span class="mu" style="font-size:13px">Motivo:</span>' + MOT.map((m) => `<button class="chip" aria-pressed="${fMotivo.has(m)}" data-m="${esc(m)}"><i style="background:${corM(m)}"></i>${esc(m)} <span class="mu">${vl.filter((v) => v.motivo === m).length}</span></button>`).join('') : '';
  em.querySelectorAll('button').forEach((b) => { b.onclick = () => { const m = b.dataset.m; if (fMotivo.has(m) && fMotivo.size > 1) fMotivo.delete(m); else fMotivo.add(m); usados(g); }; });
  const vs = vl.filter((v) => fMotivo.has(v.motivo)), ve = vs.filter((v) => v.emitido), vu = vs.filter((v) => v.usado);
  const totM = ve.reduce((a, v) => a + v.valor, 0) || 1;
  const mb = $('vt-mbarra');
  mb.innerHTML = MOT.map((m) => { const s = emit.filter((v) => v.motivo === m).reduce((a, v) => a + v.valor, 0); return s ? `<span data-m="${esc(m)}" style="flex:${s};background:${corM(m)};opacity:${fMotivo.has(m) ? 1 : 0.25}"></span>` : ''; }).join('');
  mb.querySelectorAll('span').forEach((e) => { const m = e.dataset.m, a = emit.filter((v) => v.motivo === m), s = a.reduce((x, v) => x + v.valor, 0); dica(e, `<b>${esc(m)}</b>${a.length} vales emitidos · ${brl0(s)}`); });
  $('vt-mleg').innerHTML = MOT.map((m) => { const a = emit.filter((v) => v.motivo === m), s = a.reduce((x, v) => x + v.valor, 0); return `<span><i style="background:${corM(m)}"></i>${esc(m)} <b>${brl0(s)}</b> <span class="mu">(${a.length} emitidos, médio ${a.length ? brl0(s / a.length) : '–'})</span></span>`; }).join('');
  const emitDia = {}; emit.forEach((v) => { emitDia[v.loja_cod + '|' + v.num] = v.dia; });
  const mesmo = vu.filter((v) => emitDia[v.loja_cod + '|' + v.num] === v.dia).length, comEmit = vu.filter((v) => emitDia[v.loja_cod + '|' + v.num]).length;
  const ndias = D.dias.length;
  $('vt-topo').innerHTML = [[ve.length, 'vales emitidos'], [brl0(ve.reduce((a, v) => a + v.valor, 0)), 'em vales emitidos'], [ve.length ? brl0(ve.reduce((a, v) => a + v.valor, 0) / ve.length) : '–', 'valor médio por vale'],
    [vu.length, 'vales usados em vendas'], [brl0(vu.reduce((a, v) => a + v.valor, 0)), 'abatidos nas vendas'], [comEmit ? pct(mesmo / comEmit) : '–', 'usados no mesmo dia da emissão']]
    .concat(ndias > 1 ? [[(ve.length / ndias).toLocaleString('pt-BR', { maximumFractionDigits: 1 }), 'vales por dia, em média']] : [])
    .map(([v, l]) => `<div><div class="big">${v}</div><div class="lbl">${l}</div></div>`).join('');
  // por dia (só com mais de um dia)
  $('vt-dias-box').hidden = ndias < 2;
  if (ndias > 1) {
    const pd = D.dias.map((d) => { const a = ve.filter((v) => v.dia === d); return { d, n: a.length, v: a.reduce((x, y) => x + y.valor, 0) }; });
    const mx = Math.max(...pd.map((x) => x.v), 1), edd = $('vt-dias');
    edd.innerHTML = pd.map((x) => `<span style="flex:1;height:${x.v / mx * 100}%;min-height:${x.v ? 2 : 0}px;background:var(--s7);border-radius:3px 3px 0 0"></span>`).join('');
    edd.querySelectorAll('span').forEach((e, i) => { const x = pd[i]; dica(e, `<b>${dm(x.d)}</b>${x.n} vales · ${brl0(x.v)}`); });
    $('vt-eixo').innerHTML = `<span>${dm(D.dias[0])}</span><span>${dm(D.dias[D.dias.length - 1])}</span>`;
  }
  const lm = new Map(); for (const v of ve) { if (!lm.has(v.loja_cod)) lm.set(v.loja_cod, { c: v.loja_cod, n: 0, v: 0 }); const o = lm.get(v.loja_cod); o.n++; o.v += v.valor; }
  const ls = [...lm.values()].sort((a, b) => b.v - a.v), mL = Math.max(...ls.map((x) => x.v), 1), el = $('vt-lojas');
  el.innerHTML = ls.length ? ls.map((x) => `<div class="lin2"><div class="n">${rot(x.c, esc(nomeL(x.c)))}</div><div class="barras"><div class="pista"><span style="width:${x.v / mL * 100}%;background:var(--s7)"></span></div></div><div class="val"><b>${brl0(x.v)}</b> · ${x.n}</div></div>`).join('') : '<div class="vazio">Nenhum vale emitido neste filtro.</div>';
  el.querySelectorAll('.lin2').forEach((e, i) => dica(e, `<b>${esc(nomeL(ls[i].c))}</b>${ls[i].n} vales · ${brl(ls[i].v)}<br>médio ${brl0(ls[i].v / ls[i].n)}`));
  const vm = new Map(); for (const v of vu) { if (!v.vendedor) continue; const k = v.loja_cod + '|' + v.vendedor; if (!vm.has(k)) vm.set(k, { nome: v.vendedor, loja: nomeL(v.loja_cod), n: 0, v: 0 }); const o = vm.get(k); o.n++; o.v += v.valor; }
  const tv = [...vm.values()].sort((a, b) => b.v - a.v).slice(0, 12);
  $('vt-vend').innerHTML = '<tr><th>Vendedor</th><th>Loja</th><th class="num">Vales</th><th class="num">Total</th><th class="num">Médio</th></tr>' + (tv.length ? tv.map((o) => `<tr><td>${esc(o.nome)}</td><td>${esc(o.loja)}</td><td class="num">${o.n}</td><td class="num">${brl0(o.v)}</td><td class="num">${brl0(o.v / o.n)}</td></tr>`).join('') : '<tr><td class="vazio" colspan="5">Nenhum vale usado em venda neste filtro.</td></tr>');
  $('us-tab').innerHTML = us.length ? '<tr><th>Dia</th><th>Produto</th><th>Loja</th><th>Cliente</th><th>Vendedor</th><th class="num">Vendido</th><th class="num">Custo</th><th class="num">Margem</th></tr>' + us.map((l) => `<tr><td>${dm(l.dia)}</td><td>${esc(l.produto)}</td><td>${esc(l.loja)}</td><td>${esc(l.cliente || '—')}</td><td>${esc(l.vendedor)}</td><td class="num">${brl0(l.liquido)}</td><td class="num">${brl0(l.custo)}</td><td class="num">${l.liquido ? pct((l.liquido - l.custo) / l.liquido) : '–'}</td></tr>`).join('') : '<tr><td class="vazio">Nenhum usado vendido neste filtro.</td></tr>';
  // 30/12: lista dos vales (respeita o filtro de motivo), com o cliente
  const lv = vs.slice().sort((a, b) => b.dia.localeCompare(a.dia) || b.valor - a.valor);
  $('vt-lista').innerHTML = '<tr><th>Dia</th><th>Loja</th><th>Vale</th><th>Situação</th><th>Motivo</th><th>Cliente</th><th>Vendedor</th><th class="num">Valor</th></tr>' + (lv.length ? lv.map((v) => `<tr><td>${dm(v.dia)}</td><td>${esc(nomeL(v.loja_cod))}</td><td>${esc(v.num)}</td><td>${v.emitido ? 'Emitido' : 'Usado em venda'}</td><td>${esc(v.motivo)}</td><td>${esc(v.cliente || '—')}</td><td>${esc(v.vendedor || '—')}</td><td class="num">${brl0(v.valor)}</td></tr>`).join('') : '<tr><td class="vazio" colspan="8">Nenhum vale neste filtro.</td></tr>');
}

function tabelaLojas() {
  const ls = porLojaFiltro(D.linhas).filter((l) => fSetor.has(l.setor));
  const fin = {}; porLojaFiltro(D.planos).forEach((p) => { if (FN.includes(p.grupo)) fin[p.loja_cod] = (fin[p.loja_cod] || 0) + p.valor; });
  const rows = D.lojas.map(([c, n]) => { const x = ls.filter((l) => l.loja_cod === c), r = somar(x), d = x.reduce((a, l) => a + l.desconto, 0), t = x.reduce((a, l) => a + l.tabela, 0);
    return { c, n, r, d, pd: t ? d / t : 0, fin: fin[c] || 0 }; }).filter((o) => o.r.liquido !== 0 || o.r.docs.size);
  rows.sort((a, b) => b.r.liquido - a.r.liquido);
  const tot = somar(ls);
  $('lojas-tab').innerHTML = '<tr><th>Loja</th><th class="num">Faturamento</th><th class="num">Notas</th><th class="num">Ticket médio</th><th class="num">Aparelhos</th><th class="num">Telefonia</th><th class="num">Acessórios</th><th class="num">Inovare</th><th class="num">Financeiras</th><th class="num">% desconto</th></tr>' +
    rows.map((o) => `<tr><td>${rot(o.c, esc(o.n))}</td><td class="num"><b>${brl0(o.r.liquido)}</b></td><td class="num">${o.r.docs.size}</td><td class="num">${o.r.docs.size ? brl0(o.r.liquido / o.r.docs.size) : '–'}</td><td class="num">${n0(o.r.aparelhos)}</td><td class="num">${brl0(o.r.set.Telefonia || 0)}</td><td class="num">${brl0(o.r.set['Acessórios'] || 0)}</td><td class="num">${brl0(o.r.set.Inovare || 0)}</td><td class="num">${o.fin ? brl0(o.fin) : '–'}</td><td class="num">${pct(o.pd)}</td></tr>`).join('') +
    `<tr><td><b>Total</b></td><td class="num"><b>${brl0(tot.liquido)}</b></td><td class="num"><b>${tot.docs.size}</b></td><td class="num">${tot.docs.size ? brl0(tot.liquido / tot.docs.size) : '–'}</td><td class="num"><b>${n0(tot.aparelhos)}</b></td><td></td><td></td><td></td><td></td><td></td></tr>`;
}
function evolucao() {
  const ls = porLojaFiltro(D.linhas).filter((l) => fSetor.has(l.setor)), varios = D.dias.length > 1;
  const chaves = varios ? D.dias : Array.from({ length: 15 }, (_, i) => String(i + 8).padStart(2, '0'));
  const k = (l) => (varios ? l.dia : String(l.hora || '').slice(0, 2));
  const v = {}; chaves.forEach((c) => { v[c] = 0; }); ls.forEach((l) => { if (k(l) in v) v[k(l)] += l.liquido; });
  $('dash-tempo-tit').textContent = varios ? 'Faturamento por dia' : 'Faturamento por hora';
  const mx = Math.max(...chaves.map((c) => v[c]), 1), el = $('dash-tempo');
  el.innerHTML = chaves.map((c) => `<span style="flex:1;height:${Math.max(0, v[c]) / mx * 100}%;min-height:${v[c] > 0 ? 2 : 0}px;background:var(--s1);border-radius:4px 4px 0 0"></span>`).join('');
  el.querySelectorAll('span').forEach((e, i) => { const c = chaves[i]; dica(e, `<b>${varios ? dm(c) : c + 'h'}</b>${brl(v[c])}`); });
  $('dash-tempo-eixo').innerHTML = varios ? `<span>${dm(chaves[0])}</span><span>${dm(chaves[chaves.length - 1])}</span>` : '<span>8h</span><span>15h</span><span>22h</span>';
}
// Dia a dia por loja (22/12): quantidade e valor vendidos em cada dia do período, no formato da aba "Dia a dia" das Metas.
// Respeita período, lojas/regional e setores do topo. Valor = líquido (descontos e devoluções já abatidos); Qtd = unidades.
function diaADia() {
  const box = $('dd-box'); if (!box) return;
  const ls = porLojaFiltro(D.linhas).filter((l) => fSetor.has(l.setor)), dias = D.dias.slice().sort();
  const sem = (d) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(d + 'T12:00:00').getDay()];
  const m = {}; ls.forEach((l) => { const r = m[l.loja_cod] = m[l.loja_cod] || { q: 0, v: 0, d: {} }; const c = r.d[l.dia] = r.d[l.dia] || { q: 0, v: 0 }; c.q += l.qtd; c.v += l.liquido; r.q += l.qtd; r.v += l.liquido; });
  const rows = D.lojas.filter(([c]) => m[c]).map(([c, n]) => ({ c, n, r: m[c] })).sort((a, b) => b.r.v - a.r.v);
  const tot = { q: 0, v: 0, d: {} }; rows.forEach(({ r }) => { tot.q += r.q; tot.v += r.v; Object.keys(r.d).forEach((d) => { const t = tot.d[d] = tot.d[d] || { q: 0, v: 0 }; t.q += r.d[d].q; t.v += r.d[d].v; }); });
  const nomeReg = window.regionais && window.regionais.nome(fLoja);
  const lojaTxt = fLoja === 'todas' ? 'todas as lojas' : nomeReg ? nomeReg : ((D.lojas.find((x) => String(x[0]) === fLoja) || [0, ''])[1]);
  const setTxt = fSetor.size >= SETORES.length || SETORES.every(([s]) => fSetor.has(s) || !D.linhas.some((l) => l.setor === s)) ? 'todos os setores' : [...fSetor].filter((s) => D.linhas.some((l) => l.setor === s)).join(', ');
  const perTxt = dias.length ? (dias.length === 1 ? dm(dias[0]) + '/' + dias[0].slice(0, 4) : `${dm(dias[0])} a ${dm(dias[dias.length - 1])}/${dias[dias.length - 1].slice(0, 4)} (${dias.length} dias)`) : '–';
  $('dd-filtros').innerHTML = `<span><b>Período:</b> ${perTxt}</span><span><b>Lojas:</b> ${esc(lojaTxt)} (${rows.length} com venda)</span><span><b>Setores:</b> ${esc(setTxt)}</span>`;
  if (!rows.length) { box.innerHTML = '<div class="vazio">Sem vendas neste filtro.</div>'; return; }
  const cel = (c) => c && (c.q || c.v) ? `<td class="num g">${n0(c.q)}</td><td class="num">${n0(c.v)}</td>` : '<td class="num g mu">—</td><td class="num"></td>';
  box.innerHTML = `<table class="dia">
    <thead><tr class="grupos"><th class="fixa" rowspan="2">Loja</th>${dias.map((d) => `<th class="num g" colspan="2">${Number(d.slice(8))}/${d.slice(5, 7)} <span class="mu" style="font-weight:400">${sem(d)}</span></th>`).join('')}<th class="num g" colspan="2">Total do período</th></tr>
    <tr class="cols">${dias.map(() => '<th class="num g">Qtd</th><th class="num">Valor R$</th>').join('')}<th class="num g">Qtd</th><th class="num">Valor R$</th></tr></thead>
    <tbody>${rows.map(({ c, n, r }) => `<tr><td class="fixa" title="${esc(n)}">${rot(c, esc(n))}</td>${dias.map((d) => cel(r.d[d])).join('')}<td class="num g"><b>${n0(r.q)}</b></td><td class="num"><b>${n0(r.v)}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="fixa">Total</td>${dias.map((d) => cel(tot.d[d])).join('')}<td class="num g">${n0(tot.q)}</td><td class="num">${n0(tot.v)}</td></tr></tfoot></table>`;
  box.querySelector('table').dataset.excelNome = 'Dia a dia ' + (rotulo || '');
}
const VISTAS = { painel: 'Painel', lojas: 'Vendas por loja', vendedores: 'Vendas por vendedor', produtos: 'Produtos: marcas e modelos', oferta: 'Oferta junto com o aparelho',
  pagamentos: 'Formas de pagamento e financeiras', descontos: 'Descontos e margem', cupons: 'Cupons de desconto', canceladas: 'Vendas canceladas', alerta: 'Alerta de descontos (Telefonia)', usados: 'Usados e vale troca', payjoy: 'PayJoy: NF-e × venda interna', quality: 'Quality: OS e assistência técnica', diaadia: 'Dia a dia por loja' };
function vista() {
  const v = (location.hash.replace('#', '') || 'painel'), at = VISTAS[v] ? v : 'painel';
  document.querySelectorAll('#fat [data-v]').forEach((s) => { s.hidden = s.dataset.v !== at; });
  const ex = $('exp-dados'); if (ex) { ex.textContent = at === 'painel' ? '⤓ Excel: dados do período' : '⤓ Excel: este relatório';
    ex.title = at === 'painel' ? 'Itens vendidos, pagamentos e vales do período e dos filtros escolhidos' : 'Exatamente o relatório da tela, com o período, a loja e os filtros escolhidos'; }
  $('trilha').innerHTML = at === 'painel' ? '<b>Painel</b> · <a href="#relatorios">ver relatórios detalhados ↓</a>' : `<a href="#painel">← Painel</a> · <b>${VISTAS[at]}</b>`;
  if (location.hash === '#relatorios') { $('relatorios').scrollIntoView({ behavior: 'smooth' }); }
  else scrollTo(0, 0);
  ajustar();
}
function ajustar() { document.querySelectorAll('#fat .kpi .v').forEach((v) => { v.style.fontSize = ''; let f = 24; while (v.scrollWidth > v.clientWidth && f > 14) { f--; v.style.fontSize = f + 'px'; } }); }
function tudo() {
  setTimeout(() => dispatchEvent(new Event('fat-mostrou')), 0);
  visao(); tabelaLojas(); evolucao(); oferta(); const g = pagamentos(); descontos(); usados(g); cupons(); canceladas(); diaADia(); ajustar();
  const quando = D.atualizado ? D.atualizado.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '–';
  $('rodape').textContent = `Fonte: Microvix (API de Saída), atualizado automaticamente de hora em hora, nas horas cheias (9h às 22h). Última atualização: ${quando}. ` +
    'Inclui vendas de outros sistemas enviadas por CSV em Atualizar dados. Faturamento = notas de venda (mercadoria e serviço) menos devoluções, como no relatório Faturamento Vendedor. Setores conforme o cadastro de produtos do Microvix.';
}

function mostrar(dados, texto) {
  D = dados; rotulo = texto; tip = $('tip');
  filtros(); tudo(); vista();
  if (!mostrar._ok) {
    document.addEventListener('input', (e) => { if (e.target.id === 'lim-pct' || e.target.id === 'lim-val') alerta(); });
    addEventListener('resize', ajustar); addEventListener('hashchange', vista); mostrar._ok = true;
  }
}

window.painelFat = { montar, mostrar, definirExcecoes, definirUsuarios, exportarDados, filtro: () => ({ dias: D ? D.dias : [], loja: fLoja }) };
// Ranking de lojas em Excel (23/12): posição, código, loja, faturamento por setor, notas, ticket e participação.
document.addEventListener('click', async (ev) => {
  if (!ev.target.closest('#lojas-excel')) return;
  if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
  const tot = RANK_LOJAS.reduce((a, x) => a + x.r.liquido, 0);
  const sets = SETORES.map(([s]) => s).filter((s) => RANK_LOJAS.some((x) => x.r.set[s]));
  const colunas = [{ t: 'Posição' }, { t: 'Código da loja' }, { t: 'Loja' }, { t: 'Faturamento', f: 'brl' }, ...sets.map((s) => ({ t: s, f: 'brl' })), { t: 'Notas' }, { t: 'Ticket médio', f: 'brl' }, { t: 'Aparelhos' }, { t: '% do total', f: 'pct' }];
  const linhas = RANK_LOJAS.map((x, i) => [i + 1, typeof x.c === 'number' ? x.c : '', x.n, x.r.liquido, ...sets.map((s) => x.r.set[s] || 0), x.r.docs.size, x.r.docs.size ? x.r.liquido / x.r.docs.size : 0, x.r.aparelhos || 0, tot ? x.r.liquido / tot : 0]);
  await window.excel.baixar('ranking-de-lojas-' + (rotulo || 'periodo'), [{ nome: 'Ranking de lojas', colunas, linhas }]);
});

})();
