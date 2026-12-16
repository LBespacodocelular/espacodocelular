// Desenho do relatório "Curva de produto – Telefonia". Recebe os dados já lidos do Firestore (curva-telefonia.js).
(function () {
  const $ = (id) => document.getElementById(id);
  const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  const int = (v) => nf0.format(v);
  const brl = (v) => 'R$ ' + nf0.format(v);
  const brlS = (v) => v >= 1e6 ? 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' mi' : v >= 1e3 ? 'R$ ' + Math.round(v / 1e3) + ' mil' : brl(v);
  const pct = (v) => (v * 100).toFixed(1).replace('.', ',') + '%';
  const CORES = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'].map((c) => `var(${c})`);
  const anos = (rows) => Array.from(new Set(rows.map((r) => +r.ano))).sort((a, b) => a - b);
  const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
  const tip = $('tip');
  const mostraTip = (ev, linhas) => { tip.replaceChildren(...linhas.map((l, i) => el(i ? 'div' : 'b', l))); tip.style.display = 'block';
    let x = ev.clientX + 14; if (x + tip.offsetWidth > innerWidth - 8) x = ev.clientX - tip.offsetWidth - 14; tip.style.left = x + 'px'; tip.style.top = (ev.clientY + 14) + 'px'; };
  const escondeTip = () => { tip.style.display = 'none'; };
  const tabela = (t, cab, linhas, totais) => {
    const th = el('thead'), tr = el('tr'); cab.forEach(([txt, cls]) => tr.append(el('th', txt, cls))); th.append(tr);
    const tb = el('tbody'); linhas.forEach((l) => { const r = el('tr'); l.forEach(([txt, cls]) => r.append(el('td', txt, cls))); tb.append(r); });
    if (totais) { const r = el('tr', null, 'total'); totais.forEach(([txt, cls]) => r.append(el('td', txt, cls))); tb.append(r); }
    t.replaceChildren(th, tb);
  };
  const varia = (a, b) => !a ? [b ? 'nova' : '', ''] : [((b - a) / a >= 0 ? '+' : '') + pct((b - a) / a), b > a ? 'pos' : b < a ? 'neg' : ''];

  let D = null;

  function resumo() {
    const R = D.resumo, por = (y) => R.find((r) => +r.ano === y);
    const ys = anos(R), ult = ys[ys.length - 1], cheio = ys.filter((y) => y < ult).pop();
    const a = por(cheio), b = por(ult);
    $('leitura').textContent = `Em ${cheio} a rede vendeu ${int(+a.aparelhos)} aparelhos, e ${a.modelos_A} modelos fizeram 80% do faturamento. Em ${ult} (${b.periodo}) foram ${int(+b.aparelhos)} aparelhos, com o ${b.lider} na liderança (${pct(+b.lider_part)} do faturamento).`;
    $('periodos').textContent = R.map((r) => `${r.ano}: ${r.periodo}`).join(' · ') + '. 2022 tem só Itajaí e Navegantes.';
    $('kpis').replaceChildren(...R.map((r) => { const k = el('div', null, 'kpi');
      k.append(el('div', `${r.ano} · ${r.periodo}`, 'r'), el('div', brlS(+r.faturamento), 'v'), el('div', `${int(+r.aparelhos)} aparelhos · ticket ${brl(+r.ticket_medio)}`, 'd')); return k; }));
    tabela($('t-resumo'), [['Ano', 't'], ['Período', 't'], ['Lojas'], ['Aparelhos'], ['Faturamento'], ['Ticket médio'], ['Modelos'], ['Modelos A'], ['Líder', 't'], ['Part. do líder']],
      R.map((r) => [[r.ano, 't'], [r.periodo, 't'], [r.lojas], [int(+r.aparelhos)], [brl(+r.faturamento)], [brl(+r.ticket_medio)], [r.modelos], [r.modelos_A], [r.lider, 't'], [pct(+r.lider_part)]]));
  }

  function lojasAnos() {
    const k = $('s-metrica').value, L = D.lojas, ys = anos(L), ult = ys[ys.length - 1];
    const f = (v) => k === 'faturamento' || k === 'ticket_medio' ? brl(v) : k === 'part' ? pct(v) : int(v);
    const val = (l, y) => { const r = L.find((r) => r.loja === l && +r.ano === y); return r ? +r[k] : null; };
    const ini = (l) => Math.min(...L.filter((r) => r.loja === l).map((r) => +r.ano));
    const lojas = Array.from(new Set(L.map((r) => r.loja))).sort((a, b) => ini(a) - ini(b) || (val(b, ult) || 0) - (val(a, ult) || 0));
    const tot = k === 'aparelhos' || k === 'faturamento' ? [['Total', 't'], ['']].concat(ys.map((y) => [f(L.filter((r) => +r.ano === y).reduce((s, r) => s + +r[k], 0))])) : null;
    tabela($('t-lojas'), [['Loja', 't'], ['Início', 't']].concat(ys.map((y) => [String(y)])),
      lojas.map((l) => [[l, 't'], [ini(l), 't']].concat(ys.map((y) => { const v = val(l, y); return [v === null ? '' : f(v)]; }))), tot);
  }

  function comparar() {
    const L = D.lojas, A = +$('s-a').value, B = +$('s-b').value;
    const get = (l, y) => L.find((r) => r.loja === l && +r.ano === y);
    const lojas = Array.from(new Set(L.filter((r) => +r.ano === A || +r.ano === B).map((r) => r.loja)))
      .sort((x, y) => (+(get(y, B) || {}).faturamento || 0) - (+(get(x, B) || {}).faturamento || 0));
    let tA = 0, tB = 0, fA = 0, fB = 0;
    const linhas = lojas.map((l) => { const a = get(l, A), b = get(l, B);
      const qa = a ? +a.aparelhos : 0, qb = b ? +b.aparelhos : 0, va = a ? +a.faturamento : 0, vb = b ? +b.faturamento : 0;
      tA += qa; tB += qb; fA += va; fB += vb;
      return [[l, 't'], [a ? int(qa) : ''], [b ? int(qb) : ''], varia(qa, qb), [a ? brl(va) : ''], [b ? brl(vb) : ''], varia(va, vb)]; });
    tabela($('t-comparar'), [['Loja', 't'], ['Aparelhos ' + A], ['Aparelhos ' + B], ['Var.'], ['Faturamento ' + A], ['Faturamento ' + B], ['Var.']],
      linhas, [['Total', 't'], [int(tA)], [int(tB)], varia(tA, tB), [brl(fA)], [brl(fB)], varia(fA, fB)]);
  }

  function pareto() {
    const box = $('g-pareto'), C = D.curva, ys = anos(C);
    const cor = {}; ys.forEach((y, i) => cor[y] = CORES[i % CORES.length]);
    const series = ys.map((y) => { const rows = C.filter((r) => +r.ano === y).sort((a, b) => +a.rank - +b.rank), n = rows.length;
      return { y, pts: [{ x: 0, v: 0 }].concat(rows.map((r) => ({ x: +r.rank / n, v: +r.acum }))) }; });
    box.replaceChildren();
    const W = box.clientWidth, H = 300, m = { t: 10, r: 26, b: 34, l: 44 };
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Curva ABC de faturamento acumulado por ano');
    const x = d3.scaleLinear([0, 1], [m.l, W - m.r]), y = d3.scaleLinear([0, 1], [H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(W < 500 ? 4 : 10).tickFormat(d3.format('.0%'))).call((g) => g.selectAll('line,.domain').attr('stroke', 'var(--line)'));
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('.0%')).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').attr('stroke', 'var(--grid)'));
    [0.8, 0.95].forEach((v) => { svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(v)).attr('y2', y(v)).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '4 3');
      svg.append('text').attr('x', W - m.r).attr('y', y(v) - 4).attr('text-anchor', 'end').text(v === 0.8 ? 'A | 80%' : 'B | 95%'); });
    const linha = d3.line().x((p) => x(p.x)).y((p) => y(p.v));
    series.forEach((s) => svg.append('path').attr('d', linha(s.pts)).attr('fill', 'none').style('stroke', cor[s.y]).attr('stroke-width', 2));
    const guia = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', 'var(--muted)').style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('mousemove', (ev) => { const xv = x.invert(d3.pointer(ev)[0]); guia.attr('x1', x(xv)).attr('x2', x(xv)).style('display', null);
        mostraTip(ev, [`${pct(xv)} dos modelos`].concat(series.map((s) => { const p = s.pts.find((p) => p.x >= xv) || s.pts[s.pts.length - 1]; return `${s.y}: ${pct(p.v)} do faturamento`; }))); })
      .on('mouseleave', () => { guia.style('display', 'none'); escondeTip(); });
    const lg = el('div', null, 'legenda'); ys.forEach((yy) => { const s = el('span'); const i = el('i'); i.style.background = cor[yy]; s.append(i, String(yy)); lg.append(s); }); box.append(lg);
  }

  function empilhado(box, rows, chave, campo, ordem, rotulo, dica) {
    box.replaceChildren();
    const ys = anos(rows), cats = ordem;
    const cor = {}; cats.forEach((c, i) => cor[c] = c === 'Outras' ? 'var(--s8)' : CORES[i % 7]);
    const data = ys.map((y) => { const o = { ano: y }; cats.forEach((c) => { const r = rows.find((r) => +r.ano === y && r[chave] === c); o[c] = r ? +r[campo] : 0; }); return o; });
    const W = box.clientWidth, m = { t: 4, r: 24, b: 24, l: 44 }, H = m.t + m.b + ys.length * 30;
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', rotulo);
    const x = d3.scaleLinear([0, 1], [m.l, W - m.r]), y = d3.scaleBand(ys, [m.t, H - m.b]).padding(0.2);
    const st = d3.stack().keys(cats)(data).flatMap((s) => s.map((p) => Object.assign(p, { key: s.key })));
    svg.append('g').selectAll('rect').data(st).join('rect').style('fill', (p) => cor[p.key])
      .attr('x', (p) => x(p[0])).attr('width', (p) => Math.max(0, x(p[1]) - x(p[0]))).attr('y', (p) => y(p.data.ano)).attr('height', y.bandwidth())
      .on('mousemove', (ev, p) => mostraTip(ev, [`${p.data.ano} · ${p.key}`, dica(p.data.ano, p.key)])).on('mouseleave', escondeTip);
    svg.append('g').selectAll('text').data(st.filter((p) => x(p[1]) - x(p[0]) > 34)).join('text')
      .attr('x', (p) => (x(p[0]) + x(p[1])) / 2).attr('y', (p) => y(p.data.ano) + y.bandwidth() / 2 + 4).attr('text-anchor', 'middle').style('fill', '#fff').text((p) => d3.format('.0%')(p[1] - p[0]));
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).tickSize(0)).call((g) => g.select('.domain').remove());
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(W < 400 ? 3 : 5).tickFormat(d3.format('.0%'))).call((g) => g.selectAll('line,.domain').attr('stroke', 'var(--line)'));
    const lg = el('div', null, 'legenda'); cats.forEach((c) => { const s = el('span'); const i = el('i'); i.style.background = cor[c]; s.append(i, c); lg.append(s); }); box.append(lg);
  }

  function graficos() {
    pareto();
    const F = D.fabricantes, tot = {}; F.forEach((r) => tot[r.fabricante] = (tot[r.fabricante] || 0) + +r.faturamento);
    const ordemF = Object.keys(tot).filter((k) => k !== 'Outras').sort((a, b) => tot[b] - tot[a]).concat(tot.Outras ? ['Outras'] : []);
    empilhado($('g-fabr'), F, 'fabricante', 'part', ordemF, 'Participação de cada fabricante no faturamento por ano',
      (y, k) => { const r = F.find((r) => +r.ano === y && r.fabricante === k); return r ? `${pct(+r.part)} · ${brl(+r.faturamento)} · ${int(+r.qtd)} aparelhos` : ''; });
    const X = D.faixas;
    empilhado($('g-faixa'), X, 'faixa', 'part_qtd', FAIXAS, 'Participação de cada faixa de preço em aparelhos por ano',
      (y, k) => { const r = X.find((r) => +r.ano === y && r.faixa === k); return r ? `${pct(+r.part_qtd)} · ${int(+r.qtd)} aparelhos · ${brl(+r.faturamento)}` : ''; });
    const T = D.tipos;
    empilhado($('g-tipos'), T, 'tipo', 'part_qtd', ['Novo', 'Swap/Recond.', 'Usado'], 'Participação de novos, swap e usados em aparelhos por ano',
      (y, k) => { const r = T.find((r) => +r.ano === y && r.tipo === k); return r ? `${pct(+r.part_qtd)} · ${int(+r.qtd)} aparelhos · ${brl(+r.faturamento)}` : ''; });
  }

  function ranking() {
    const C = D.curva, y = +$('s-ano').value;
    const ant = new Map(C.filter((r) => +r.ano === y - 1).map((r) => [r.modelo, +r.rank]));
    const t = $('t-rank');
    tabela(t, [['#', 't'], ['Modelo', 't'], ['Classe', 't'], ['Aparelhos'], ['Faturamento'], ['Part.'], ['Acumulado'], ['No ano anterior']],
      C.filter((r) => +r.ano === y).sort((a, b) => +a.rank - +b.rank).slice(0, 40)
        .map((r) => [[r.rank, 't'], [r.modelo, 't'], [r.classe, 't'], [int(+r.qtd)], [brl(+r.faturamento)], [pct(+r.part)], [pct(+r.acum)], [ant.has(r.modelo) ? ant.get(r.modelo) + 'º' : 'novo']]));
    t.querySelectorAll('tbody tr').forEach((tr) => { const c = tr.children[2]; const v = c.textContent; c.textContent = ''; c.append(el('span', v, 'pill c' + v)); });
  }

  const FAIXAS = ['Até R$ 999', 'R$ 1.000–1.499', 'R$ 1.500–1.999', 'R$ 2.000–2.999', 'R$ 3.000+'];
  function faixasTab() {
    const X = D.faixas, ys = anos(X);
    const get = (f, y) => X.find((r) => r.faixa === f && +r.ano === y);
    const tq = {}, tv = {}; ys.forEach((y) => { const rs = X.filter((r) => +r.ano === y); tq[y] = rs.reduce((s, r) => s + +r.qtd, 0); tv[y] = rs.reduce((s, r) => s + +r.faturamento, 0); });
    const cel = (txt, pq, cls) => { const td = el('td', null, cls); td.append(el('div', txt)); if (pq != null) td.append(el('div', pq, 'pq')); return td; };
    const th = el('thead'), g = el('tr'), c = el('tr');
    g.append(el('th', '', 't')); c.append(el('th', 'Faixa', 't'));
    ys.forEach((y) => { const h = el('th', String(y), 'grupo sep'); h.colSpan = 2; g.append(h); c.append(el('th', 'Qtd', 'sep'), el('th', 'Valor')); });
    const hT = el('th', 'Total', 'grupo sep'); hT.colSpan = 2; g.append(hT); c.append(el('th', 'Qtd', 'sep'), el('th', 'Valor'));
    th.append(g, c);
    const sq = ys.reduce((s, y) => s + tq[y], 0), sv = ys.reduce((s, y) => s + tv[y], 0);
    const tb = el('tbody');
    FAIXAS.forEach((f) => { const tr = el('tr'); tr.append(el('td', f, 't')); let fq = 0, fv = 0;
      ys.forEach((y) => { const r = get(f, y), q = r ? +r.qtd : 0, v = r ? +r.faturamento : 0; fq += q; fv += v;
        tr.append(cel(int(q), tq[y] ? pct(q / tq[y]) : '', 'sep'), cel(brl(v), tv[y] ? pct(v / tv[y]) : '')); });
      tr.append(cel(int(fq), sq ? pct(fq / sq) : '', 'sep'), cel(brl(fv), sv ? pct(fv / sv) : '')); tb.append(tr); });
    const tt = el('tr', null, 'total'); tt.append(el('td', 'Total', 't'));
    ys.forEach((y) => tt.append(cel(int(tq[y]), null, 'sep'), cel(brl(tv[y]))));
    tt.append(cel(int(sq), null, 'sep'), cel(brl(sv))); tb.append(tt);
    const tm = el('tr'); tm.append(el('td', 'Ticket médio', 't'));
    ys.concat(['T']).forEach((y) => { const q = y === 'T' ? sq : tq[y], v = y === 'T' ? sv : tv[y]; const td = el('td', q ? brl(v / q) : '', 'sep'); td.colSpan = 2; td.style.textAlign = 'center'; tm.append(td); });
    tb.append(tm);
    $('t-faixas').replaceChildren(th, tb);
  }

  function top10() {
    const C = D.curva, ys = anos(C), linhas = [];
    for (let i = 1; i <= 10; i++) linhas.push([[i, 't']].concat(ys.map((y) => { const r = C.find((r) => +r.ano === y && +r.rank === i); return [r ? r.modelo : '', 't']; })));
    tabela($('t-top10'), [['#', 't']].concat(ys.map((y) => [String(y), 't'])), linhas);
  }

  const VISTAS = { painel: 'Painel', resumo: 'Resumo por ano', faixas: 'Faixa de preço por ano', lojas: 'Lojas × anos', comparar: 'Comparar dois anos por loja', ranking: 'Ranking de modelos', top10: 'Top 10 de cada ano' };
  function vista() {
    const v = location.hash.replace('#', '') || 'painel', at = VISTAS[v] ? v : 'painel';
    document.querySelectorAll('#cv [data-v]').forEach((s) => { s.hidden = s.dataset.v !== at; });
    $('trilha').innerHTML = at === 'painel'
      ? '<a href="faturamento.html#relatorios">← Faturamento</a> · <b>Painel</b> · <a href="#relatorios">ver relatórios detalhados ↓</a>'
      : `<a href="#painel">← Painel</a> · <b>${VISTAS[at]}</b>`;
    if (at === 'painel' && D) graficos();
    if (location.hash === '#relatorios') $('relatorios').scrollIntoView({ behavior: 'smooth' }); else if (at !== 'painel') scrollTo(0, 0);
  }

  function opcoes(sel, ys, padrao) { sel.replaceChildren(...ys.map((y) => new Option(String(y), String(y)))); sel.value = String(padrao); }

  function mostrar(dados, rodape) {
    D = dados;
    const ys = anos(D.resumo);
    opcoes($('s-a'), ys, ys[ys.length - 2]); opcoes($('s-b'), ys, ys[ys.length - 1]); opcoes($('s-ano'), ys.slice().reverse(), ys[ys.length - 1]);
    $('s-metrica').onchange = lojasAnos; $('s-a').onchange = comparar; $('s-b').onchange = comparar; $('s-ano').onchange = ranking;
    resumo(); lojasAnos(); comparar(); faixasTab(); ranking(); top10();
    $('rodape').textContent = rodape || '';
    vista();
    if (!mostrar._ok) { let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (!$('g-pareto').closest('[data-v]').hidden) graficos(); }, 150); }); addEventListener('hashchange', vista); mostrar._ok = true; }
  }

  window.curvaTel = { mostrar };
})();
