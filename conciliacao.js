// Financeiro › Conciliação bancária (23/12/2026): o extrato importado no Conciliador Bancário do Microvix × faturas.
// Dados (coletor extColetar, relatorio/microvix/dias):
//   extrato_{AAAA-MM}_{1|2}  id do lançamento -> [número da conta, valor, descrição, dia]   (desde 01/09/2026)
//   extconc_{bloco}          id da conciliação -> [id do lançamento, código da fatura]
//   receber_{AAAA-MM}_{1|2}  R|código -> [empresa, pagador, 'A'|'R', valor, taxa, vencimento]
//   pagas_{AAAA-MM} / apagar_{AAAA-MM}  P|portal|código -> [portal, empresa, cc, categoria, valor, dia]
// Mostra: por conta, quanto do extrato já foi conciliado no Linx; as linhas pendentes com sugestão de títulos;
// e os títulos a receber vencidos sem conciliação. A conciliação em si continua no Linx (a API só lê).
import { db } from "./sessao.js?v=30";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(Math.round((v || 0) * 100) / 100);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const dm = (s) => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fimMes = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
const mesesEntre = (a, b) => { const out = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = ext(m + '-28', 5).slice(0, 7)) out.push(m); return out; };
const N = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s*\(\d[\d.]*\)\s*/g, ' ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const HOJE = hojeSP();
const DESDE = '2026-09-01';   // 28/12: extrato retroativo desde 01/09 (a carga roda de madrugada)
const PORTAL_LOJAS = '25227';

// Contas Santander (agência 1242) -> nome da conta, como na lista da diretoria (23/12/2026), e a empresa no Microvix.
const CONTAS = {
  130052017: ['Blumenau 01', 'ADM DEPOSITO'], 130052646: ['Blumenau 02', 'BLUMENAU CENTRO'], 130052969: ['Blumenau 03', 'BLUMENAU SHOPPING'], 130052024: ['Brusque', 'BRUSQUE'],
  130051951: ['Cachoeirinha', 'CACHOEIRINHA'], 130052725: ['Camboriú', 'CAMBORIU'], 130052196: ['Canoas', 'CANOAS'], 130052639: ['Caxias do Sul', 'CAXIAS DO SUL'], 130052976: ['Colombo', 'COLOMBO'],
  130052323: ['Conect Imp. e Exp.', 'CONECT IMPORTADORA'], 130052031: ['Conect Serv', 'CONECT SERV'], 130051999: ['Criciúma', 'CRICIUMA'], 130052385: ['Estação', 'ESTACAO'], 130052842: ['Esteio', 'ESTEIO'],
  130052079: ['Florianópolis 01', 'FLORIANOPOLIS'], 130051982: ['Floripa Shopping', 'FLORIPA SHOPPING'], 130052048: ['Franchising', 'FRANQUEADORA'], 130052282: ['Gravataí', 'GRAVATAI'],
  130052309: ['Inovare', 'INOVARE'], 130051913: ['Itajaí', 'ITAJAI'], 130052055: ['Jaraguá do Sul', 'JARAGUA DO SUL'], 130051937: ['Joinville 1', 'JOINVILLE 1'], 130051906: ['Joinville 2', 'JOINVILLE 2'],
  130052000: ['Joinville AVT', 'JOINVILLE AVENTUREIRO'], 130051920: ['Navegantes', 'NAVEGANTES'], 130051975: ['Novo Hamburgo', 'NOVO HAMBURGO'], 130051896: ['Palhoça', 'PALHOCA'],
  130052062: ['Porto Alegre', 'PORTO ALEGRE'], 130052622: ['Quality', 'QUALITY'], 130052653: ['São José', 'SAO JOSE'], 130051968: ['São Leopoldo', 'SAO LEOPOLDO'], 130051889: ['Tubarão', 'TUBARAO']
};
const contaDe = (numero) => { const d = String(numero || '').replace(/\D/g, ''); const k = Object.keys(CONTAS).find((c) => d.endsWith(c)); return k ? { k, nome: CONTAS[k][0], emp: CONTAS[k][1] } : { k: d, nome: 'Conta ' + d, emp: '' }; };

const lerJson = async (id) => { try { const s = await getDoc(doc(db, 'relatorio', 'microvix', 'dias', id)); if (!s.exists()) return null; const j = s.data().json; return j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; } catch (e) { return null; } };
const CACHE = {}; const ler = (id) => (CACHE[id] = CACHE[id] || lerJson(id));

const st = { per: 'mes', ini: '', fim: '', conta: '', tipo: 'todos', ver: 'pend' };

export async function iniciarConciliacao() {
  const root = document.getElementById('cb-root'); if (!root) return;
  const cad = (await ler('_cad')) || { emp: {} };
  const empN = (e) => N(String(cad.emp[PORTAL_LOJAS + '|' + e] || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '')).replace(/ (SC|RS|PR)$/, '');
  const mesmaEmp = (alvo, e) => { if (!alvo) return false; const n = empN(e); return n === alvo || n.startsWith(alvo) || alvo.startsWith(n); };

  function periodo() {
    if (st.per === 'mesant') { const m = ext(HOJE.slice(0, 8) + '01', -1).slice(0, 7); return [m + '-01', fimMes(m)]; }
    if (st.per === 'ult7') return [ext(HOJE, -6), HOJE];
    if (st.per === 'ontem') return [ext(HOJE, -1), ext(HOJE, -1)];
    if (st.per === 'datas') { let a = st.ini || DESDE, b = st.fim || HOJE; if (a > b) [a, b] = [b, a]; return [a, b]; }
    return [HOJE.slice(0, 8) + '01', HOJE];
  }

  async function render() {
    let [ini, fim] = periodo(); if (ini < DESDE) ini = DESDE;
    root.innerHTML = '<div class="ec-card"><p class="ec-sub">Carregando conciliação…</p></div>';
    const meses = mesesEntre(ini, fim);
    const exts = await Promise.all(meses.flatMap((m) => ['extrato_' + m + '_1', 'extrato_' + m + '_2']).map(ler));
    const L = {}; exts.forEach((d) => Object.entries(d || {}).forEach(([id, v]) => { L[id] = v; }));
    const ids = Object.keys(L).map(Number);
    if (!ids.length) { root.innerHTML = '<div class="ec-card"><p class="ec-sub">O extrato importado no Conciliador Bancário ainda não chegou para este período. O coletor busca nos horários do Financeiro (8h, 13h, 18h e 22h) e de madrugada.</p></div>'; return; }
    const b0 = Math.floor(Math.min(...ids) / 20000), b1 = Math.floor(Math.max(...ids) / 20000), blocos = []; for (let b = b0; b <= b1; b++) blocos.push('extconc_' + b);
    // faturas: vencimentos/baixas um pouco antes e depois do período (crédito cai depois do vencimento)
    const mF = mesesEntre(ext(ini, -40), ext(fim, 10));
    const [concs, recs, pags, aps] = await Promise.all([Promise.all(blocos.map(ler)), Promise.all(mF.flatMap((m) => ['receber_' + m + '_1', 'receber_' + m + '_2']).map(ler)),
      Promise.all(mF.map((m) => ler('pagas_' + m))), Promise.all(mF.map((m) => ler('apagar_' + m)))]);
    const FAT = {}; recs.forEach((d) => Object.entries(d || {}).forEach(([k, v]) => { FAT[k.split('|').pop()] = { tipo: 'R', v }; }));
    [...pags, ...aps].forEach((d) => Object.entries(d || {}).forEach(([k, v]) => { FAT[k.split('|').pop()] = { tipo: 'P', v }; }));
    const CONC = {}; concs.forEach((d) => Object.values(d || {}).forEach(([idl, cod]) => { (CONC[idl] = CONC[idl] || []).push(String(cod)); }));
    // linhas do extrato no período
    let linhas = Object.entries(L).map(([id, [num, valor, desc, dia]]) => ({ id: Number(id), c: contaDe(num), valor: Number(valor) || 0, desc, dia, fats: CONC[id] || [] }))
      .filter((x) => x.dia >= ini && x.dia <= fim);
    const contasOp = [...new Map(linhas.map((x) => [x.c.k, x.c])).values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    if (st.conta) linhas = linhas.filter((x) => x.c.k === st.conta);
    if (st.tipo === 'cred') linhas = linhas.filter((x) => x.valor > 0); else if (st.tipo === 'deb') linhas = linhas.filter((x) => x.valor < 0);
    const conc = linhas.filter((x) => x.fats.length), pend = linhas.filter((x) => !x.fats.length);
    const soma = (a, f = (x) => Math.abs(x.valor)) => a.reduce((s, x) => s + f(x), 0);
    // títulos a receber em aberto (para sugestões) e vencidos sem conciliação
    const abertos = recs.flatMap((d) => Object.entries(d || {}).filter(([, v]) => v[2] !== 'R').map(([k, v]) => ({ cod: k.split('|').pop(), emp: v[0], pag: v[1], liq: (Number(v[3]) || 0) - (Number(v[4]) || 0), venc: v[5] })));
    const sugestao = (x) => {
      if (x.valor <= 0 || !x.c.emp) return '';
      const perto = abertos.filter((t) => mesmaEmp(x.c.emp, t.emp) && t.venc >= ext(x.dia, -7) && t.venc <= ext(x.dia, 3));
      const um = perto.find((t) => Math.abs(t.liq - x.valor) <= 0.05);
      if (um) return `${esc(um.pag)} · venc. ${dm(um.venc)} · fatura ${esc(um.cod)}`;
      const g = {}; perto.forEach((t) => { const k = t.pag + '|' + t.venc; (g[k] = g[k] || { pag: t.pag, venc: t.venc, v: 0, n: 0 }); g[k].v += t.liq; g[k].n++; });
      const grupo = Object.values(g).find((o) => Math.abs(o.v - x.valor) <= Math.max(0.5, x.valor * 0.001));
      return grupo ? `${esc(grupo.pag)} · venc. ${dm(grupo.venc)} · ${grupo.n} títulos` : '';
    };
    const vencidos = abertos.filter((t) => t.venc >= ini && t.venc <= fim && t.venc < HOJE && (!st.conta || mesmaEmp(contaDe(st.conta).emp, t.emp)));
    const vencPor = {}; vencidos.forEach((t) => { const k = empN(t.emp) + '|' + t.pag; (vencPor[k] = vencPor[k] || { emp: empN(t.emp), pag: t.pag, v: 0, n: 0, min: t.venc }); vencPor[k].v += t.liq; vencPor[k].n++; if (t.venc < vencPor[k].min) vencPor[k].min = t.venc; });
    // por conta
    const porConta = {}; linhas.forEach((x) => { const o = porConta[x.c.k] = porConta[x.c.k] || { c: x.c, cred: 0, deb: 0, conc: 0, pend: 0, npend: 0, n: 0 };
      o.n++; if (x.valor > 0) o.cred += x.valor; else o.deb += -x.valor; if (x.fats.length) o.conc += Math.abs(x.valor); else { o.pend += Math.abs(x.valor); o.npend++; } });
    const contas = Object.values(porConta).sort((a, b) => b.pend - a.pend);
    const pct = (a, b) => (b ? (a / b * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—');
    const card = (r, v, n, cor) => `<div class="ec-card db-kpi"><p class="ec-kpi-label">${r}</p><p class="ec-kpi-value"${cor ? ` style="color:${cor}"` : ''}>${v}</p><p class="ec-kpi-note">${n}</p></div>`;
    const pendC = pend.filter((x) => x.valor > 0), pendD = pend.filter((x) => x.valor < 0);
    const lista = st.ver === 'conc' ? conc : pend;
    const linhasLista = lista.sort((a, b) => a.dia.localeCompare(b.dia) || a.c.nome.localeCompare(b.c.nome) || b.valor - a.valor).slice(0, 1500).map((x) => {
      const fts = x.fats.map((c) => { const f = FAT[c]; return f ? (f.tipo === 'R' ? `${esc(f.v[1])} venc. ${dm(f.v[5])}` : `pagamento ${dm(f.v[5])}`) : 'fatura ' + esc(c); });
      return `<tr><td class="nw">${dataBR(x.dia)}</td><td class="nw">${esc(x.c.nome)}</td><td>${esc(x.desc)}</td><td class="ec-num" style="color:${x.valor < 0 ? 'var(--color-bad)' : 'var(--color-ok)'}">${brl(x.valor)}</td>
        <td>${st.ver === 'conc' ? `${x.fats.length} fatura(s)${fts.length ? ': ' + [...new Set(fts)].slice(0, 3).join('; ') : ''}` : (sugestao(x) || '<span class="fx-mu">—</span>')}</td></tr>`;
    }).join('');
    root.innerHTML = `
      <div class="ec-card"><div class="db-filtros fx-filtros">
        <label class="db-f">Período<select class="dash-select" id="cb-per">${[['mes', 'Mês atual'], ['ontem', 'Ontem'], ['ult7', 'Últimos 7 dias'], ['mesant', 'Mês anterior'], ['datas', 'Escolher datas…']].map(([k, n]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <span ${st.per === 'datas' ? '' : 'hidden'}><label class="db-f">De<input type="date" id="cb-ini" min="${DESDE}" value="${ini}"></label> <label class="db-f">Até<input type="date" id="cb-fim" value="${fim}"></label></span>
        <label class="db-f">Conta<select class="dash-select" id="cb-conta"><option value="">Todas as contas</option>${contasOp.map((c) => `<option value="${c.k}" ${st.conta === c.k ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</select></label>
        <div class="fx-seg">${[['todos', 'Créditos e débitos'], ['cred', 'Créditos'], ['deb', 'Débitos']].map(([k, n]) => `<button type="button" data-cbt="${k}" aria-pressed="${st.tipo === k}">${n}</button>`).join('')}</div>
        <span class="fx-mu" style="align-self:center">${dataBR(ini)} a ${dataBR(fim)}</span>
      </div></div>
      <div class="ec-kpis fx-kpis" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr))">
        ${card('Linhas do extrato', linhas.length.toLocaleString('pt-BR'), `${brl(soma(linhas.filter((x) => x.valor > 0)))} em créditos · ${brl(soma(linhas.filter((x) => x.valor < 0)))} em débitos`)}
        ${card('Conciliado no Linx', pct(soma(conc), soma(linhas)), `${conc.length.toLocaleString('pt-BR')} linhas · ${brl(soma(conc))}`, soma(conc) >= soma(linhas) * 0.99 ? 'var(--color-ok)' : '')}
        ${card('Créditos pendentes', brl(soma(pendC)), `${pendC.length.toLocaleString('pt-BR')} linhas sem fatura ligada`, pendC.length ? 'var(--color-warn)' : '')}
        ${card('Débitos pendentes', brl(soma(pendD)), `${pendD.length.toLocaleString('pt-BR')} linhas sem fatura ligada`, pendD.length ? 'var(--color-warn)' : '')}
        ${card('A receber vencido sem conciliação', brl(soma(vencidos, (t) => t.liq)), `${vencidos.length.toLocaleString('pt-BR')} títulos vencidos no período ainda em aberto`, vencidos.length ? 'var(--color-bad)' : '')}
      </div>
      <div class="ec-card"><h3 class="ec-h2">Por conta</h3><p class="ec-sub">Clique numa conta para filtrar. Conciliado = linhas do extrato já ligadas a uma fatura no Conciliador Bancário do Linx.</p>
        <div class="ec-tablewrap" style="min-height:0"><table class="ec-table" data-excel-nome="Conciliacao por conta ${ini} a ${fim}"><thead><tr><th>Conta</th><th class="ec-num">Linhas</th><th class="ec-num">Créditos</th><th class="ec-num">Débitos</th><th class="ec-num">Conciliado</th><th class="ec-num">%</th><th class="ec-num">Pendente</th><th class="ec-num">Linhas pendentes</th></tr></thead>
        <tbody>${contas.map((o) => `<tr class="fx-l" data-cbc="${o.c.k}"><td>${esc(o.c.nome)}</td><td class="ec-num">${o.n}</td><td class="ec-num">${brl(o.cred)}</td><td class="ec-num">${brl(o.deb)}</td><td class="ec-num">${brl(o.conc)}</td><td class="ec-num">${pct(o.conc, o.conc + o.pend)}</td><td class="ec-num"${o.pend ? ' style="color:var(--color-warn);font-weight:600"' : ''}>${brl(o.pend)}</td><td class="ec-num">${o.npend}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="ec-card"><div class="ec-tablehead"><div><h3 class="ec-h2">${st.ver === 'conc' ? 'Linhas conciliadas' : 'Linhas do extrato pendentes'}</h3>
        <p class="ec-sub">${st.ver === 'conc' ? 'Linhas já ligadas a faturas no Linx.' : 'Ainda sem fatura ligada no Conciliador Bancário. Sugestão: título(s) a receber em aberto da mesma empresa com o mesmo valor líquido, vencendo até 7 dias antes ou 3 depois (um título igual, ou a soma de uma financeira num vencimento).'}${lista.length > 1500 ? ' Mostrando as primeiras 1.500.' : ''}</p></div>
        <div class="fx-seg">${[['pend', 'Pendentes'], ['conc', 'Conciliadas']].map(([k, n]) => `<button type="button" data-cbv="${k}" aria-pressed="${st.ver === k}">${n}</button>`).join('')}</div></div>
        <div class="ec-tablewrap"><table class="ec-table" data-excel-nome="Extrato ${st.ver === 'conc' ? 'conciliado' : 'pendente'} ${ini} a ${fim}"><thead><tr><th>Dia</th><th>Conta</th><th>Descrição no extrato</th><th class="ec-num">Valor</th><th>${st.ver === 'conc' ? 'Faturas' : 'Sugestão'}</th></tr></thead>
        <tbody>${linhasLista || `<tr><td colspan="5" class="fx-mu">${st.ver === 'conc' ? 'Nenhuma linha conciliada.' : 'Nenhuma pendência: tudo conciliado.'}</td></tr>`}</tbody></table></div></div>
      <div class="ec-card"><h3 class="ec-h2">A receber vencido sem conciliação</h3><p class="ec-sub">Títulos do portal das lojas com vencimento no período, já vencidos e ainda em aberto no Microvix: ou o dinheiro não caiu, ou caiu e falta conciliar. Valor líquido de taxa.</p>
        <div class="ec-tablewrap" style="min-height:0"><table class="ec-table" data-excel-nome="Receber vencido sem conciliacao ${ini} a ${fim}"><thead><tr><th>Empresa</th><th>Financeira / adquirente</th><th class="ec-num">Títulos</th><th class="ec-num">Valor</th><th>Vencido desde</th></tr></thead>
        <tbody>${Object.values(vencPor).sort((a, b) => b.v - a.v).map((o) => `<tr><td>${esc(o.emp)}</td><td>${esc(o.pag)}</td><td class="ec-num">${o.n}</td><td class="ec-num">${brl(o.v)}</td><td>${dataBR(o.min)}</td></tr>`).join('') || '<tr><td colspan="5" class="fx-mu">Nenhum.</td></tr>'}</tbody></table></div></div>
      <p class="ec-kpi-note">Fonte: extrato importado no Conciliador Bancário do Microvix (contas Santander, agência 1242), a partir de ${dataBR(DESDE)}. Atualizado nas coletas do Financeiro (8h, 13h, 18h e 22h). A conciliação é feita no Linx; aqui só se acompanha.</p>`;
    root.querySelector('#cb-per').onchange = (e) => { st.per = e.target.value; render(); };
    root.querySelector('#cb-conta').onchange = (e) => { st.conta = e.target.value; render(); };
    const di = root.querySelector('#cb-ini'), df = root.querySelector('#cb-fim'); const f = () => { st.ini = di.value; st.fim = df.value; render(); }; di.onchange = f; df.onchange = f;
    root.querySelectorAll('[data-cbt]').forEach((b) => { b.onclick = () => { st.tipo = b.dataset.cbt; render(); }; });
    root.querySelectorAll('[data-cbv]').forEach((b) => { b.onclick = () => { st.ver = b.dataset.cbv; render(); }; });
    root.querySelectorAll('[data-cbc]').forEach((tr) => { tr.onclick = () => { st.conta = st.conta === tr.dataset.cbc ? '' : tr.dataset.cbc; render(); }; });
  }
  await render();
}
