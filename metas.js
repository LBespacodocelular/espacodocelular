// Página Metas: meta x realizado por loja e por vendedor (Aparelhos = Telefonia, Acessórios = Acessórios + Tablet, Serviços = Inovare).
// Metas digitadas aqui: diretoria (quem edita o Faturamento) a da loja; gerente (e diretoria) a de cada vendedor.
// Realizado: gravado pelo coletor do Microvix em metas/{mês}/realizado/{loja}, um documento por loja.
import { exigir, db, noFiltro, opcoesRegionais, nomeFiltro } from "./sessao.js?v=33";
import {
  doc, getDoc, getDocs, collection, query, where, orderBy, limit, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const ses = await exigir('ver:metas', 'metas');
document.body.classList.add('mostra-pagina');

const DIRETORIA = ses.todasLojas !== false;                     // vê todas as lojas
const EDITA = ses.edita.includes('metas');
const EDITA_LOJA = EDITA && DIRETORIA;                           // altera a meta da loja (e de qualquer vendedor)
const MINHAS = (ses.lojas || []).map(String);                    // lojas liberadas quando não vê todas
const podeVend = (loja) => EDITA && (DIRETORIA || MINHAS.includes(String(loja)));
const GRUPOS = [['ap', 'Aparelhos'], ['ac', 'Acessórios'], ['sv', 'Serviços']];
const CARGOS = ['Pista', 'Acessórios', 'Traine', 'VR', 'Gerente', 'Sem meta'];

// ---------- utilidades ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (v) => Math.round(v * 100) / 100;
const brl0 = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const num0 = (v) => (v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const num2 = (v) => (v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v) => Number.isFinite(v) ? (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
const fmtD = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const HOJE = fmtD(new Date()), MES_ATUAL = HOJE.slice(0, 7);
const somaMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const nomeMes = (mes) => new Date(mes + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
const diasDoMes = (mes) => { const [a, m] = mes.split('-').map(Number); const n = new Date(Date.UTC(a, m, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`); };
const semana = (dia) => new Date(dia + 'T12:00:00Z').getUTCDay();
const limpa = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const titulo = (s) => limpa(s).toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase()).replace(/(.)\b(Do|Da|De|Dos|Das|E)\b/g, (m, a, b) => a + b.toLowerCase());
const nomeLoja = (n) => titulo(String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '')).replace(/^Quality Assistencia e Acessorios$/i, 'Quality').replace(/^Adm - Deposito$/i, 'ADM - Depósito');
// Valor digitado: aceita 1.234,56 / 1234,56 / 1234.56 / 1234
function lerValor(s) {
  let t = String(s || '').replace(/R\$|\s/g, '');
  if (!t) return 0;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1 || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  return /^-?\d+(\.\d+)?$/.test(t) && Number(t) >= 0 ? r2(Number(t)) : NaN;
}

// Escala de cores relativa, como no Excel: menor = vermelho, mediana = amarelo, maior = verde.
const CORES = [[248, 105, 107], [255, 235, 132], [99, 190, 123]];
function escala(valores) {
  const s = valores.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return () => '';
  const q = (s.length - 1) / 2, med = s[Math.floor(q)] + (s[Math.ceil(q)] - s[Math.floor(q)]) * (q - Math.floor(q));
  const min = s[0], max = s[s.length - 1];
  const mix = (a, b, t) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(',')})`;
  return (v) => {
    if (!Number.isFinite(v)) return '';
    if (max === min) return mix(CORES[1], CORES[1], 0);
    if (v <= med) return mix(CORES[0], CORES[1], med > min ? (v - min) / (med - min) : 1);
    return mix(CORES[1], CORES[2], max > med ? (v - med) / (max - med) : 1);
  };
}

// Dica ao passar o mouse
const tip = $('tip');
function dica(el, html) {
  el.addEventListener('mousemove', (e) => { tip.innerHTML = html; tip.style.display = 'block'; tip.style.left = Math.min(e.clientX + 14, innerWidth - 290) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
  el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
}

// ---------- leitura ----------
const lerJson = (snap) => { try { return snap.exists() ? JSON.parse(snap.data().json || '{}') : null; } catch (e) { return null; } };
async function lerColecao(mes, nome) {
  const out = {};
  if (DIRETORIA) {
    const s = await getDocs(collection(db, 'metas', mes, nome));
    s.forEach((d) => { out[d.id] = Object.assign(lerJson(d) || {}, { _em: d.data().atualizadoEm, _por: d.data().atualizadoPor }); });
  } else {
    await Promise.all(MINHAS.map(async (l) => { const d = await getDoc(doc(db, 'metas', mes, nome, l)); if (d.exists()) out[l] = Object.assign(lerJson(d) || {}, { _em: d.data().atualizadoEm, _por: d.data().atualizadoPor }); }));
  }
  return out;
}

let D = null;            // dados do mês em tela
async function carregar(mes) {
  const ant = somaMes(mes, -1), anoAnt = somaMes(mes, -12);
  const [lojas, vend, real, realAnt, realAno] = await Promise.all([lerColecao(mes, 'lojas'), lerColecao(mes, 'vendedores'), lerColecao(mes, 'realizado'),
    lerColecao(ant, 'realizado').catch(() => ({})), lerColecao(anoAnt, 'realizado').catch(() => ({}))]);
  // cadastro de vendedores para meses sem realizado ainda (mês seguinte): usa o do mês atual
  let cadExtra = {};
  if (mes > MES_ATUAL) { const ra = await lerColecao(MES_ATUAL, 'realizado').catch(() => ({})); Object.keys(ra).forEach((k) => { cadExtra[k] = ra[k].cadastro || {}; }); }
  const cods = new Set([...Object.keys(lojas), ...Object.keys(vend), ...Object.keys(real), ...Object.keys(realAnt)]);
  if (!DIRETORIA) MINHAS.forEach((l) => cods.add(l));
  const L = {};
  cods.forEach((k) => {
    const nome = nomeLoja((real[k] && real[k].nome) || (lojas[k] && lojas[k].nome) || (realAnt[k] && realAnt[k].nome) || ('Loja ' + k));
    L[k] = { cod: k, nome, meta: lojas[k] || null, vend: (vend[k] && vend[k].itens) || null, vendMeta: vend[k] || null,
      real: real[k] || { dias: {}, nomes: {}, cadastro: cadExtra[k] || {} }, realAnt: realAnt[k] || { dias: {} }, realAno: realAno[k] || { dias: {} } };
  });
  let atualizado = null;
  Object.values(real).forEach((r) => { const t = r._em && r._em.toDate ? r._em.toDate() : null; if (t && (!atualizado || t > atualizado)) atualizado = t; });
  // até que dia do mês anterior / do ano anterior já há dados (a carga do histórico entra aos poucos):
  // a comparação usa só os dias que existem nos dois lados
  const ultDia = (col) => { let u = 0; Object.values(col).forEach((r) => Object.keys(r.dias || {}).forEach((d) => { u = Math.max(u, Number(d.slice(8))); })); return u; };
  D = { mes, L, atualizado, temAnt: Object.keys(realAnt).length > 0, temAno: Object.keys(realAno).length > 0, cobAnt: ultDia(realAnt), cobAno: ultDia(realAno) };
  calcular();
}

// ---------- cálculo ----------
// Calendário da loja: dias da semana em que ela costuma vender (vendeu em pelo menos metade das vezes), pelos dados disponíveis até ontem.
function calendario(lj, inicioDados, comDado) {
  const ontem = fmtD(new Date(new Date(HOJE + 'T12:00:00-03:00').getTime() - 86400000));
  const vendeu = new Set();
  [lj.real.dias, lj.realAnt.dias].forEach((ds) => Object.keys(ds || {}).forEach((d) => {
    if (Object.values(ds[d]).some((a) => a[0] || a[1] || a[2])) vendeu.add(d);
  }));
  // loja nova (ex.: Colombo): conta só a partir da primeira venda dela, senão os dias antes da inauguração
  // fazem parecer que ela não vende em nenhum dia da semana (projeção = realizado e falta/dia = tudo num dia só)
  const primeira = [...vendeu].sort()[0];
  if (primeira && (!inicioDados || primeira > inicioDados)) inicioDados = primeira;
  const tot = [0, 0, 0, 0, 0, 0, 0], sim = [0, 0, 0, 0, 0, 0, 0];
  if (inicioDados) for (let d = inicioDados; d <= ontem; d = fmtD(new Date(new Date(d + 'T12:00:00-03:00').getTime() + 86400000))) {
    if (comDado && !comDado.has(d)) continue;   // dia sem dado em nenhuma loja (histórico ainda não carregado ou feriado geral): não conta
    const w = semana(d); tot[w]++; if (vendeu.has(d)) sim[w]++;
  }
  const cal = tot.map((t, w) => !t || sim[w] / t >= 0.5);
  return cal.some(Boolean) ? cal : cal.map(() => true);
}
function ritmo(mes, cal) {
  const dias = diasDoMes(mes);
  if (mes < MES_ATUAL) return { passados: dias.filter((d) => cal[semana(d)]).length, restantes: 0, encerrado: true };
  if (mes > MES_ATUAL) return { passados: 0, restantes: dias.filter((d) => cal[semana(d)]).length, futuro: true };
  return { passados: dias.filter((d) => d < HOJE && cal[semana(d)]).length, restantes: dias.filter((d) => d >= HOJE && cal[semana(d)]).length };
}
// Soma de um vendedor (ou de todos, cod=null) no mês: total e até ontem, por grupo.
function somaReal(lj, cod) {
  const t = [0, 0, 0], ate = [0, 0, 0];
  Object.keys(lj.real.dias || {}).forEach((d) => {
    const x = lj.real.dias[d];
    (cod == null ? Object.values(x) : [x[cod]]).forEach((a) => { if (!a) return; for (let i = 0; i < 3; i++) { t[i] += a[i]; if (d < HOJE) ate[i] += a[i]; } });
  });
  return { t: t.map(r2), ate: ate.map(r2) };
}
// Linha de resultado: meta, realizado, %, projeção e falta por dia (por grupo e total).
function linha(meta, s, rt) {
  const m = [meta.ap || 0, meta.ac || 0, meta.sv || 0];
  const o = { m, r: s.t, p: [], proj: [], projR: [], falta: [] };
  const tot = (a) => a.reduce((x, y) => x + y, 0);
  const calc = (mm, rr, aa) => {
    let proj = rr, falta = 0;
    if (rt.futuro) proj = NaN;
    else if (!rt.encerrado) {
      const media = rt.passados ? aa / rt.passados : 0;
      proj = Math.max(rr, aa + media * rt.restantes);
      falta = rt.restantes ? Math.max(0, mm - rr) / rt.restantes : Math.max(0, mm - rr);
    }
    return { p: mm ? rr / mm : NaN, proj, pp: mm ? proj / mm : NaN, falta };
  };
  for (let i = 0; i < 3; i++) { const c = calc(m[i], s.t[i], s.ate[i]); o.p.push(c.p); o.proj.push(c.pp); o.projR.push(c.proj); o.falta.push(c.falta); }   // projeção por indicador (Aparelhos, Acessórios, Serviços)
  const c = calc(tot(m), tot(s.t), tot(s.ate));
  const media = rt.futuro || !rt.passados ? NaN : tot(s.ate) / rt.passados;
  Object.assign(o, { mt: tot(m), rt: tot(s.t), pt: c.p, projV: c.proj, projP: c.pp, faltaT: c.falta, media });
  return o;
}
// Comparação com o mesmo período do mês anterior e do mesmo mês do ano anterior.
// Mês em andamento: do dia 1 até ontem nos três meses. Mês encerrado: o mês inteiro.
function limiteComparacao(mes) {
  if (mes > MES_ATUAL) return 0;
  return mes < MES_ATUAL ? 31 : Number(HOJE.slice(8)) - 1;
}
function somaAte(real, cod, mesRef, n) {
  if (!n) return 0;
  const lim = mesRef + '-' + String(Math.min(n, diasDoMes(mesRef).length)).padStart(2, '0');
  let t = 0;
  Object.keys((real && real.dias) || {}).forEach((d) => {
    if (d > lim) return;
    const x = real.dias[d];
    (cod == null ? Object.values(x) : [x[cod]]).forEach((a) => { if (a) t += a[0] + a[1] + a[2]; });
  });
  return r2(t);
}
function comparar(lj, cod) {
  const n = limiteComparacao(D.mes), nM = Math.min(n, D.cobAnt || 0), nA = Math.min(n, D.cobAno || 0);
  return { n, nM, nA, atual: somaAte(lj.real, cod, D.mes, n), atualM: somaAte(lj.real, cod, D.mes, nM), atualA: somaAte(lj.real, cod, D.mes, nA),
    mes: somaAte(lj.realAnt, cod, somaMes(D.mes, -1), nM), ano: somaAte(lj.realAno, cod, somaMes(D.mes, -12), nA) };
}
function variacoes(o, c) {
  o.cmp = c;
  o.vm = D.temAnt && c.nM && c.mes > 0 ? c.atualM / c.mes - 1 : NaN;
  o.va = D.temAno && c.nA && c.ano > 0 ? c.atualA / c.ano - 1 : NaN;
  return o;
}
const somaCmp = (ls) => { const s = (f) => ls.reduce((a, l) => a + f(l), 0);
  return { n: limiteComparacao(D.mes), nM: Math.min(limiteComparacao(D.mes), D.cobAnt || 0), nA: Math.min(limiteComparacao(D.mes), D.cobAno || 0),
    atual: s((l) => l.res.cmp.atual), atualM: s((l) => l.res.cmp.atualM), atualA: s((l) => l.res.cmp.atualA), mes: s((l) => l.res.cmp.mes), ano: s((l) => l.res.cmp.ano) }; };
const perTxt = (n) => D.mes < MES_ATUAL && n >= 28 ? 'mês inteiro' : 'dias 1 a ' + n;

function calcular() {
  const { mes, L } = D;
  let inicio = null;
  const comDado = new Set();
  Object.values(L).forEach((lj) => [lj.real.dias, lj.realAnt.dias].forEach((ds) => Object.keys(ds || {}).forEach((d) => { comDado.add(d); if (!inicio || d < inicio) inicio = d; })));
  Object.values(L).forEach((lj) => {
    lj.cal = calendario(lj, inicio, comDado);
    lj.rt = ritmo(mes, lj.cal);
    lj.res = variacoes(linha(lj.meta || {}, somaReal(lj), lj.rt), comparar(lj, null));
    // vendedores: os da lista + quem vendeu e não está na lista
    const lista = (lj.vend || []).map((v) => Object.assign({}, v));
    const naLista = new Set(lista.map((v) => v.cod));
    Object.keys(lj.real.nomes || {}).forEach((c) => { if (!naLista.has(c)) lista.push({ cod: c, nome: titulo(lj.real.nomes[c]), cargo: '', ap: 0, ac: 0, sv: 0, fora: true }); });
    lj.vs = lista.map((v) => Object.assign(v, { res: variacoes(linha(v, somaReal(lj, v.cod), lj.rt), comparar(lj, v.cod)), temMeta: (v.ap || 0) + (v.ac || 0) + (v.sv || 0) > 0 }))
      .filter((v) => !v.fora || v.res.rt);
    // soma das metas dos vendedores x meta da loja
    const sm = [0, 0, 0]; (lj.vend || []).forEach((v) => { sm[0] += v.ap || 0; sm[1] += v.ac || 0; sm[2] += v.sv || 0; });
    lj.difMeta = lj.vend && lj.meta ? GRUPOS.map(([k], i) => r2(sm[i] - (lj.meta[k] || 0))) : null;
    lj.naoBate = lj.difMeta ? lj.difMeta.some((x) => Math.abs(x) >= 1) : false;
  });
  desenhar();
}

// ---------- estado da tela ----------
let vista = 'lojas', fLoja = 'todas', editando = null, ordem = { k: 'pt', d: -1 };
function lojasVisiveis() {
  return Object.values(D.L).filter((l) => (DIRETORIA || MINHAS.includes(l.cod)) && noFiltro(l.cod, fLoja));
}
function lojasComMeta() { return lojasVisiveis().filter((l) => l.res.mt > 0 || (editando === 'lojas')); }

function montarFiltros() {
  const fm = $('f-mes');
  if (!fm.options.length) {
    const ops = [somaMes(MES_ATUAL, 1)]; for (let i = 0; i < 12; i++) ops.push(somaMes(MES_ATUAL, -i));
    fm.innerHTML = ops.map((m) => `<option value="${m}">${nomeMes(m)}${m === MES_ATUAL ? ' (atual)' : m > MES_ATUAL ? ' (próximo)' : ''}</option>`).join('')
      + '<option value="periodo">Escolher período…</option>';
    fm.value = MES_ATUAL;
    const pi = $('p-ini'), pf = $('p-fim');
    const mudouPer = () => { if (!pi.value || !pf.value) return; if (pf.value < pi.value) pf.value = pi.value; periodo = { ini: pi.value, fim: pf.value }; desenhar(); };
    pi.onchange = mudouPer; pf.onchange = mudouPer;
    fm.onchange = async () => {
      editando = null;
      if (fm.value === 'periodo') {
        const ontem = fmtD(new Date(new Date(HOJE + 'T12:00:00-03:00').getTime() - 86400000));
        if (!pi.value) pi.value = ontem.slice(0, 8) + '01'; if (!pf.value) pf.value = ontem;
        pi.max = HOJE; pf.max = HOJE; $('f-per').hidden = false; periodo = { ini: pi.value, fim: pf.value }; desenhar(); return;
      }
      periodo = null; $('f-per').hidden = true;
      aviso('Carregando…'); try { await carregar(fm.value); aviso(''); } catch (e) { aviso('Não foi possível carregar: ' + (e.message || e.code)); }
    };
  }
  const fl = $('f-loja'), lojas = Object.values(D.L).filter((l) => DIRETORIA || MINHAS.includes(l.cod)).sort((a, b) => a.nome.localeCompare(b.nome));
  fl.innerHTML = (lojas.length > 1 ? '<option value="todas">Todas as lojas</option>' + opcoesRegionais(lojas.map((l) => l.cod)) + '<optgroup label="Lojas">' : '')
    + lojas.map((l) => `<option value="${l.cod}">${esc(l.nome)}</option>`).join('') + (lojas.length > 1 ? '</optgroup>' : '');
  if (fLoja !== 'todas' && !D.L[fLoja] && ![...fl.options].some((o) => o.value === fLoja)) fLoja = 'todas';
  if (lojas.length === 1) fLoja = lojas[0].cod;
  fl.value = fLoja;
  fl.onchange = () => { if (editando && !confirm('Descartar as alterações não salvas?')) { fl.value = fLoja; return; } editando = null; fLoja = fl.value; if (D.L[fLoja] && vista === 'lojas') vista = 'vendedores'; desenhar(); };
  $('abas').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (editando && !confirm('Descartar as alterações não salvas?')) return; editando = null; vista = b.dataset.v; location.hash = vista; desenhar(); };
}
const aviso = (t) => { $('mt-aviso').hidden = !t; $('mt-aviso').textContent = t || ''; $('mt-conteudo').hidden = !!t; };

// ---------- desenho ----------
function desenhar() {
  montarFiltros();
  if (periodo) {   // período escolhido: só o relatório do período
    $('abas').hidden = true; $('kpis').hidden = true;
    document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== 'periodo'; });
    vPeriodo().catch((e) => { console.error(e); $('v-periodo').innerHTML = '<section class="cartao"><p class="vazio">Não foi possível carregar o período.</p></section>'; });
    return;
  }
  $('abas').hidden = false; $('kpis').hidden = false;
  document.querySelectorAll('#abas button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.v === vista)));
  document.querySelectorAll('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== vista; });
  const lojas = lojasVisiveis(), nl = fLoja === 'todas' ? (DIRETORIA ? 'todas as lojas' : 'suas lojas') : nomeFiltro(fLoja) ? `${nomeFiltro(fLoja)} (${lojas.length} lojas)` : D.L[fLoja].nome;
  const rt = lojas[0] ? lojas[0].rt : ritmo(D.mes, [1, 1, 1, 1, 1, 1, 1]);
  $('sub').textContent = `${nomeMes(D.mes)} · ${nl}` + (D.atualizado ? ` · realizado atualizado em ${D.atualizado.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : '');
  kpis(lojas);
  if (vista === 'lojas') vLojas(); else if (vista === 'vendedores') vVendedores(); else if (vista === 'dia') vDia();
  else if (vista === 'mes') vMesMes().catch((e) => { console.error(e); $('v-mes').innerHTML = '<section class="cartao"><p class="vazio">Não foi possível carregar.</p></section>'; });
  else if (vista === 'ano') vAnoAno().catch((e) => { console.error(e); $('v-ano').innerHTML = '<section class="cartao"><p class="vazio">Não foi possível carregar.</p></section>'; });
  else vHistorico();
  $('nota').innerHTML = 'Realizado: vendas do Microvix nos setores Telefonia (Aparelhos), Acessórios e Tablet (Acessórios) e Inovare (Serviços), já com desconto e descontadas as devoluções, sem transferências. Atualiza de hora em hora. ' +
    'Projeção e "falta por dia" usam os dias em que cada loja costuma vender' + (rt.encerrado ? '.' : ` (hoje conta como dia restante).`) +
    ' Média/dia = realizado até ontem ÷ dias de venda já passados; Projeção R$ = realizado até ontem + média/dia × dias de venda restantes.' +
    ' Comparação: realizado do dia 1 até ontem contra o mesmo intervalo do mês anterior e do mesmo mês do ano anterior (mês encerrado: mês inteiro). Passe o mouse para ver os valores.' +
    ' As cores comparam os itens da mesma coluna: vermelho para o menor %, amarelo para o do meio, verde para o maior.';
}

function kpis(lojas) {
  const ls = lojas.filter((l) => l.res.mt > 0 || l.res.rt > 0);
  const s = (f) => ls.reduce((a, l) => a + f(l), 0);
  const mt = s((l) => l.res.mt), rr = s((l) => l.res.rt), proj = s((l) => Number.isFinite(l.res.projV) ? l.res.projV : 0), falta = s((l) => l.res.faltaT);
  const fut = D.mes > MES_ATUAL, enc = D.mes < MES_ATUAL;
  const k = [
    ['Meta do mês', brl0(mt), GRUPOS.map(([g], i) => `${g === 'ap' ? 'Ap' : g === 'ac' ? 'Ac' : 'Sv'} ${brl0(s((l) => l.res.m[i]))}`).join(' · ')],
    ['Realizado', brl0(rr), enc ? 'mês encerrado' : fut ? 'mês ainda não começou' : 'até agora'],
    ['% da meta', mt ? pct(rr / mt) : '—', GRUPOS.map(([, n], i) => { const m = s((l) => l.res.m[i]); return m ? `${['Ap', 'Ac', 'Sv'][i]} ${pct(s((l) => l.res.r[i]) / m)}` : ''; }).filter(Boolean).join(' · ')],
    ['Projeção do mês', fut ? '—' : (mt ? pct(proj / mt) : brl0(proj)), fut ? '' : GRUPOS.map(([, n], i) => { const m = s((l) => l.res.m[i]), pr = s((l) => Number.isFinite((l.res.projR || [])[i]) ? l.res.projR[i] : 0); return m ? `${['Ap', 'Ac', 'Sv'][i]} ${pct(pr / m)}` : ''; }).filter(Boolean).join(' · ') + ` · total ${brl0(proj)}`],
    ['Falta vender por dia', enc || fut ? '—' : brl0(falta), enc || fut ? '' : `para bater a meta (${lojas.length === 1 ? lojas[0].rt.restantes + ' dias de venda restantes' : 'soma das lojas'})`],
  ];
  const media = s((l) => Number.isFinite(l.res.media) ? l.res.media : 0);
  if (!fut) k[1][2] = (enc ? 'mês encerrado' : 'até agora') + (media ? ` · média ${brl0(media)}/dia` : '');
  const c = somaCmp(ls), n = c.n;
  const vv = (a, b, tem, nn) => tem && nn && b > 0 ? varTxt(a / b - 1) : '<span class="mu" style="font-size:15px">sem dados</span>';
  k.push(['Comparação', `<span style="font-size:17px">Mês ${vv(c.atualM, c.mes, D.temAnt, c.nM)}</span>`,
    n ? `${c.nM ? perTxt(c.nM) : 'mês anterior sem dados'} · Ano ${D.temAno && c.nA && c.ano > 0 ? varTxt(c.atualA / c.ano - 1) + ' (' + perTxt(c.nA) + ')' : 'sem dados'}` : 'disponível a partir do dia 2']);
  $('kpis').innerHTML = k.map(([r, v, d]) => `<div class="kpi"><div class="r">${r}</div><div class="v">${v}</div><div class="d">${d}</div></div>`).join('');
}

// Cabeçalho comum das tabelas de resultado
const COLS_FIM = [['pp', 'Projeção %', 'g'], ['pr', 'Projeção R$'], ['md', 'Média/dia'], ['fd', 'Falta/dia'], ['vm', 'x mês ant.', 'g'], ['va', 'x ano ant.']];
function cabecalho(prefixo) {
  const g = GRUPOS.map(([, n]) => `<th class="g" colspan="4">${n}</th>`).join('');
  const c = [...GRUPOS.map(([k]) => [[k + 'm', 'Meta', 'g'], [k + 'r', 'Realizado'], [k + 'p', '%'], [k + 'j', 'Proj. %']]).flat(), ['mt', 'Meta', 'g'], ['rt', 'Realizado'], ['pt', '%'], ...COLS_FIM];
  const n = limiteComparacao(D.mes), nM = Math.min(n, D.cobAnt || 0), per = n ? (nM ? perTxt(nM) : `dias 1 a ${n}`) : '';
  return `<thead><tr class="grupos"><th colspan="${prefixo.length}"></th>${g}<th class="g" colspan="3">Total</th><th class="g" colspan="4">Ritmo</th><th class="g" colspan="2" title="Variação do realizado no mesmo período (${per})">Comparação${per ? ` <span class="mu" style="font-weight:400">(${per})</span>` : ''}</th></tr>
    <tr class="cols">${prefixo.map(([k, n]) => `<th class="txt" data-k="${k}">${n}</th>`).join('')}${c.map(([k, n, cl]) => `<th class="${cl || ''}" data-k="${k}">${n}</th>`).join('')}</tr></thead>`;
}
const valor = (r, k) => ({ apm: r.m[0], apr: r.r[0], app: r.p[0], apj: (r.proj || [])[0], acm: r.m[1], acr: r.r[1], acp: r.p[1], acj: (r.proj || [])[1], svm: r.m[2], svr: r.r[2], svp: r.p[2], svj: (r.proj || [])[2], mt: r.mt, rt: r.rt, pt: r.pt, pp: r.projP,
  pr: r.projV, md: r.media, fd: r.faltaT, vm: r.vm, va: r.va }[k]);
const varTxt = (v) => Number.isFinite(v) ? `<span class="${v >= 0 ? 'ok' : 'ruim'}">${v >= 0 ? '▲' : '▼'} ${pct(Math.abs(v))}</span>` : '—';
function celulas(r, cores) {
  const td = (v, cls, t) => `<td class="${cls || ''}"${t ? ` title="${esc(t)}"` : ''}>${v}</td>`;
  const tdp = (v, k, g) => { const c = cores[k] ? cores[k](v) : ''; return `<td class="${(c ? 'pc ' : '') + (g || '')}"${c ? ` style="background:${c}"` : ''}>${pct(v)}</td>`; };
  let h = '';
  GRUPOS.forEach(([k], i) => { h += td(r.m[i] ? num0(r.m[i]) : '—', 'g') + td(num0(r.r[i])) + tdp(r.p[i], k + 'p') + tdp((r.proj || [])[i], k + 'j'); });
  const c = r.cmp || {};
  h += td(r.mt ? num0(r.mt) : '—', 'g') + td(num0(r.rt)) + tdp(r.pt, 'pt') + tdp(r.projP, 'pp', 'g') + td(Number.isFinite(r.projV) ? num0(r.projV) : '—')
    + td(Number.isFinite(r.media) ? num0(r.media) : '—') + td(r.faltaT ? num0(r.faltaT) : '—')
    + td(varTxt(r.vm), 'g', c.nM ? `${perTxt(c.nM)}: este mês ${brl0(c.atualM)} · mês anterior ${brl0(c.mes)}` : 'Mês anterior sem dados')
    + td(varTxt(r.va), '', c.nA ? `${perTxt(c.nA)}: este mês ${brl0(c.atualA)} · ano anterior ${brl0(c.ano)}` : 'Ano anterior sem dados');
  return h;
}
function coresDe(linhas) {
  const o = {};
  ['app', 'acp', 'svp', 'apj', 'acj', 'svj', 'pt', 'pp'].forEach((k) => { o[k] = escala(linhas.map((r) => valor(r, k))); });
  return o;
}
function ordenar(lista, getRes, getNome) {
  const k = ordem.k;
  return lista.sort((a, b) => {
    if (k === 'nome' || k === 'loja' || k === 'cargo') return ordem.d * String(getNome(a, k)).localeCompare(String(getNome(b, k)));
    const va = valor(getRes(a), k), vb = valor(getRes(b), k);
    return ordem.d * ((Number.isFinite(va) ? va : -1e15) - (Number.isFinite(vb) ? vb : -1e15));
  });
}
function ligarOrdenacao(tabela) {
  tabela.querySelectorAll('tr.cols th[data-k]').forEach((th) => {
    th.onclick = () => { const k = th.dataset.k; ordem = ordem.k === k ? { k, d: -ordem.d } : { k, d: ['nome', 'loja', 'cargo'].includes(k) ? 1 : -1 }; desenhar(); };
  });
}

// ---------- visão Lojas ----------
function vLojas() {
  const box = $('v-lojas');
  if (editando === 'lojas') return editarLojas(box);
  const ls = lojasVisiveis().filter((l) => l.res.mt > 0 || l.res.rt > 0);
  const semMeta = ls.filter((l) => !l.res.mt), comMeta = ls.filter((l) => l.res.mt);
  ordenar(comMeta, (l) => l.res, (l) => l.nome);
  const cores = coresDe(comMeta.map((l) => l.res));
  const tot = linha({ ap: 0, ac: 0, sv: 0 }, { t: [0, 0, 0], ate: [0, 0, 0] }, comMeta[0] ? comMeta[0].rt : { encerrado: true });
  ['m', 'r'].forEach((x) => comMeta.forEach((l) => l.res[x].forEach((v, i) => { tot[x][i] += v; })));
  tot.mt = tot.m.reduce((a, b) => a + b, 0); tot.rt = tot.r.reduce((a, b) => a + b, 0);
  tot.p = tot.m.map((m, i) => m ? tot.r[i] / m : NaN); tot.pt = tot.mt ? tot.rt / tot.mt : NaN;
  tot.projV = comMeta.reduce((a, l) => a + (Number.isFinite(l.res.projV) ? l.res.projV : 0), 0); tot.projP = tot.mt && D.mes <= MES_ATUAL ? tot.projV / tot.mt : NaN;
  tot.faltaT = comMeta.reduce((a, l) => a + l.res.faltaT, 0);
  tot.projR = [0, 1, 2].map((i) => comMeta.reduce((a, l) => a + (Number.isFinite((l.res.projR || [])[i]) ? l.res.projR[i] : 0), 0));
  tot.proj = tot.m.map((m, i) => m && D.mes <= MES_ATUAL ? tot.projR[i] / m : NaN);
  const sm = (f) => comMeta.reduce((a, l) => a + (Number.isFinite(f(l)) ? f(l) : 0), 0);
  tot.media = D.mes > MES_ATUAL ? NaN : sm((l) => l.res.media);
  variacoes(tot, somaCmp(comMeta));
  const linhas = comMeta.map((l) => `<tr class="clic" data-l="${l.cod}"><td class="txt nome">${esc(l.nome)}${l.naoBate ? ' <span title="A soma das metas dos vendedores não bate com a meta da loja">⚠</span>' : ''}</td><td class="txt nome mu">${esc((l.meta && l.meta.gerente) || '')}</td>${celulas(l.res, cores)}</tr>`).join('');
  box.innerHTML = `<section class="cartao"><div class="topo-cartao"><div><h2>Meta x realizado por loja</h2><p class="ajuda">Clique numa loja para ver os vendedores. Clique no título de uma coluna para ordenar.</p></div>
    ${EDITA_LOJA && D.mes >= MES_ATUAL ? '<button class="btn" id="ed-lojas" type="button">Editar metas das lojas</button>' : ''}</div>
    ${comMeta.length ? `<div class="tabela"><table>${cabecalho([['nome', 'Loja'], ['gerente', 'Gerente']])}<tbody>${linhas}</tbody>
      <tfoot><tr class="total"><td class="txt">Total</td><td></td>${celulas(tot, {})}</tr></tfoot></table></div>` : `<p class="vazio">Nenhuma meta cadastrada para ${nomeMes(D.mes).toLowerCase()}.${EDITA_LOJA && D.mes >= MES_ATUAL ? ' Use "Editar metas das lojas".' : ''}</p>`}
    ${semMeta.length ? `<p class="nota">Lojas com venda e sem meta: ${semMeta.map((l) => `${esc(l.nome)} (${brl0(l.res.rt)})`).join(', ')}.</p>` : ''}</section>`;
  const t = box.querySelector('table'); if (t) ligarOrdenacao(t);
  box.querySelectorAll('tr.clic').forEach((tr) => { tr.onclick = () => { fLoja = tr.dataset.l; vista = 'vendedores'; desenhar(); }; });
  const b = $('ed-lojas'); if (b) b.onclick = () => { editando = 'lojas'; desenhar(); };
}

function editarLojas(box) {
  // Com uma loja ou regional escolhida no filtro do topo, edita só ela(s); com "Todas as lojas", edita todas (28/12).
  const todas = !fLoja || fLoja === 'todas';
  const ls = Object.values(D.L).filter((l) => (DIRETORIA || MINHAS.includes(l.cod)) && (todas || noFiltro(l.cod, fLoja))).sort((a, b) => a.nome.localeCompare(b.nome));
  box.innerHTML = `<section class="cartao"><h2>Editar metas das lojas – ${nomeMes(D.mes)}</h2><p class="ajuda">Valores em reais. Deixe 0 nas lojas sem meta. A troca fica registrada no histórico.
    ${todas ? 'Editando todas as lojas; para editar só uma, escolha a loja no filtro do topo.' : `Editando só ${ls.length === 1 ? esc(ls[0].nome) : ls.length + ' lojas do filtro'}; para editar todas, escolha "Todas as lojas" no filtro do topo.`}</p>
    <div class="tabela"><table class="ed"><thead><tr class="cols"><th class="txt">Loja</th><th class="txt">Gerente</th>${GRUPOS.map(([, n]) => `<th>${n}</th>`).join('')}<th>Total</th></tr></thead><tbody>
    ${ls.map((l) => { const m = l.meta || {}; return `<tr data-l="${l.cod}"><td class="txt">${esc(l.nome)}</td><td class="txt"><input type="text" class="txt" data-c="gerente" value="${esc(m.gerente || '')}" maxlength="80"></td>
      ${GRUPOS.map(([k]) => `<td><input type="text" inputmode="decimal" class="num" data-c="${k}" value="${m[k] ? num2(m[k]) : ''}" placeholder="0"></td>`).join('')}<td class="tt">${brl0((m.ap || 0) + (m.ac || 0) + (m.sv || 0))}</td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="acoes"><button class="btn btn-primario" id="salvar" type="button">Salvar metas</button><button class="btn" id="cancelar" type="button">Cancelar</button><span id="msg" class="mu"></span></div></section>`;
  const atualizarTotal = (tr) => { const v = GRUPOS.map(([k]) => lerValor(tr.querySelector(`[data-c="${k}"]`).value)); tr.querySelector('.tt').textContent = v.some(Number.isNaN) ? '—' : brl0(v.reduce((a, b) => a + b, 0)); };
  box.querySelectorAll('input.num').forEach((i) => { i.oninput = () => { i.classList.toggle('erro', Number.isNaN(lerValor(i.value))); atualizarTotal(i.closest('tr')); }; });
  $('cancelar').onclick = () => { editando = null; desenhar(); };
  $('salvar').onclick = async () => {
    const mud = [];
    let erro = false;
    box.querySelectorAll('tbody tr').forEach((tr) => {
      const l = D.L[tr.dataset.l], antes = l.meta || {}, novo = { nome: l.nome, gerente: limpa(tr.querySelector('[data-c="gerente"]').value) };
      GRUPOS.forEach(([k]) => { novo[k] = lerValor(tr.querySelector(`[data-c="${k}"]`).value); if (Number.isNaN(novo[k])) erro = true; });
      const dif = GRUPOS.filter(([k]) => (antes[k] || 0) !== novo[k]).map(([k, n]) => `${n}: ${brl0(antes[k] || 0)} → ${brl0(novo[k])}`);
      if ((antes.gerente || '') !== novo.gerente) dif.push(`Gerente: ${antes.gerente || '—'} → ${novo.gerente || '—'}`);
      if (dif.length) mud.push({ l, novo, dif });
    });
    if (erro) { $('msg').textContent = 'Corrija os valores em vermelho.'; return; }
    if (!mud.length) { editando = null; desenhar(); return; }
    await gravar(mud.map(({ l, novo, dif }) => ({ ref: doc(db, 'metas', D.mes, 'lojas', l.cod), dados: novo, hist: { loja: l.cod, nomeLoja: l.nome, tipo: 'loja', texto: dif.join('\n') } })));
  };
}

// ---------- visão Vendedores ----------
function vVendedores() {
  const box = $('v-vendedores');
  if (editando === 'vendedores') return editarVendedores(box, D.L[fLoja]);
  const ls = lojasVisiveis(), uma = D.L[fLoja] || null;
  const todos = [];
  ls.forEach((l) => l.vs.forEach((v) => todos.push(Object.assign({ loja: l.nome, lojaCod: l.cod }, v))));
  const com = todos.filter((v) => v.temMeta), sem = todos.filter((v) => !v.temMeta);
  ordenar(com, (v) => v.res, (v, k) => v[k] || v.nome);
  sem.sort((a, b) => b.res.rt - a.res.rt);
  const cores = coresDe(com.map((v) => v.res));
  const pref = [['nome', 'Vendedor'], ['cargo', 'Cargo']].concat(uma ? [] : [['loja', 'Loja']]);
  const tr = (v) => `<tr class="${v.temMeta ? '' : 'semmeta'}"><td class="txt nome" title="${esc(v.nome)}">${esc(v.nome)}${String(v.cod).startsWith('m:') ? ' <span class="selo" title="Sem vínculo com o cadastro do Microvix: o realizado fica zerado. Vincule em Editar metas dos vendedores.">sem vínculo</span>' : ''}${v.fora ? ' <span class="selo">fora da lista</span>' : ''}</td>
    <td class="txt mu">${esc(v.cargo || (v.temMeta ? '' : 'Sem meta'))}</td>${uma ? '' : `<td class="txt nome mu">${esc(v.loja)}</td>`}${celulas(v.res, v.temMeta ? cores : {})}</tr>`;
  let avisoMeta = '';
  if (uma && uma.naoBate) avisoMeta = `<div class="aviso">⚠ A soma das metas dos vendedores não bate com a meta da loja: ${GRUPOS.map(([, n], i) => uma.difMeta[i] ? `${n} ${uma.difMeta[i] > 0 ? 'sobram' : 'faltam'} ${brl0(Math.abs(uma.difMeta[i]))}` : '').filter(Boolean).join(' · ')}.</div>`;
  if (uma && !uma.vend && uma.meta) avisoMeta = `<div class="aviso">As metas dos vendedores desta loja ainda não foram lançadas para ${nomeMes(D.mes).toLowerCase()}.</div>`;
  const pode = uma && podeVend(uma.cod) && D.mes >= MES_ATUAL;
  box.innerHTML = `<section class="cartao"><div class="topo-cartao"><div><h2>Meta x realizado por vendedor${uma ? ' – ' + esc(uma.nome) : ''}</h2>
    <p class="ajuda">${uma ? 'Quem vendeu sem meta aparece em cinza e conta no realizado da loja.' : 'Escolha uma loja no topo para editar as metas dos vendedores.'}</p></div>
    ${pode ? '<button class="btn" id="ed-vend" type="button">Editar metas dos vendedores</button>' : ''}</div>${avisoMeta}
    ${todos.length ? `<div class="tabela"><table>${cabecalho(pref)}<tbody>${com.map(tr).join('')}${sem.map(tr).join('')}</tbody></table></div>` : '<p class="vazio">Nenhum vendedor com meta ou venda neste mês.</p>'}</section>`;
  const t = box.querySelector('table'); if (t) ligarOrdenacao(t);
  const b = $('ed-vend'); if (b) b.onclick = () => { editando = 'vendedores'; desenhar(); };
}

function editarVendedores(box, lj) {
  const cad = Object.assign({}, lj.real.cadastro || {});
  Object.keys(lj.real.nomes || {}).forEach((c) => { if (!cad[c]) cad[c] = lj.real.nomes[c]; });
  const opCad = Object.keys(cad).map((c) => [c, titulo(cad[c])]).sort((a, b) => a[1].localeCompare(b[1]));
  let linhas = (lj.vend || []).map((v) => Object.assign({}, v));
  const fora = lj.vs.filter((v) => v.fora);
  const sel = (cod) => `<select class="peq" data-c="cod"><option value="">— sem vínculo —</option>${opCad.map(([c, n]) => `<option value="${esc(c)}"${c === cod ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const linhaHtml = (v) => `<tr data-cod="${esc(v.cod || '')}"><td class="txt vend"><input type="text" class="txt" data-c="nome" value="${esc(v.nome || '')}" maxlength="90" placeholder="Nome">${sel(v.cod && !String(v.cod).startsWith('m:') ? v.cod : '')}</td>
    <td class="txt"><select class="peq" data-c="cargo">${CARGOS.map((c) => `<option${c === (v.cargo || 'Pista') ? ' selected' : ''}>${c}</option>`).join('')}</select></td>
    ${GRUPOS.map(([k]) => `<td><input type="text" inputmode="decimal" class="num" data-c="${k}" value="${v[k] ? num2(v[k]) : ''}" placeholder="0"></td>`).join('')}
    <td><button class="x" type="button" data-x title="Tirar da lista" aria-label="Tirar da lista">✕</button></td></tr>`;
  box.innerHTML = `<section class="cartao"><h2>Editar metas dos vendedores – ${esc(lj.nome)}, ${nomeMes(D.mes)}</h2>
    <p class="ajuda">Ligue cada pessoa ao cadastro do Microvix (caixa abaixo do nome) para o realizado aparecer. Quem fica sem meta pode ficar na lista com cargo "Sem meta".</p>
    <div class="tabela"><table class="ed"><thead><tr class="cols"><th class="txt">Vendedor / cadastro no Microvix</th><th class="txt">Cargo</th>${GRUPOS.map(([, n]) => `<th>${n}</th>`).join('')}<th></th></tr></thead>
    <tbody id="ed-corpo">${linhas.map(linhaHtml).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt" colspan="2">Soma dos vendedores x meta da loja</td>${GRUPOS.map(([k]) => `<td id="soma-${k}"></td>`).join('')}<td></td></tr></tfoot></table></div>
    <div class="acoes"><button class="btn" id="add" type="button">+ Adicionar vendedor</button>
      ${fora.length ? `<button class="btn" id="add-fora" type="button">Incluir quem vendeu e não está na lista (${fora.length})</button>` : ''}
      <button class="btn" id="copiar" type="button">Copiar do mês anterior</button></div>
    <div class="acoes"><button class="btn btn-primario" id="salvar" type="button">Salvar metas</button><button class="btn" id="cancelar" type="button">Cancelar</button><span id="msg" class="mu"></span></div></section>`;
  const corpo = $('ed-corpo'), meta = lj.meta || {};
  const somar = () => {
    GRUPOS.forEach(([k]) => {
      let s = 0, err = false; corpo.querySelectorAll(`[data-c="${k}"]`).forEach((i) => { const v = lerValor(i.value); i.classList.toggle('erro', Number.isNaN(v)); if (Number.isNaN(v)) err = true; else s += v; });
      const m = meta[k] || 0, d = r2(s - m);
      $('soma-' + k).innerHTML = err ? '—' : `${num0(s)} <span class="${Math.abs(d) < 1 ? 'ok' : 'ruim'}">${Math.abs(d) < 1 ? '✓' : (d > 0 ? '+' : '−') + num0(Math.abs(d))}</span><div class="mu" style="font-weight:400">meta ${num0(m)}</div>`;
    });
  };
  const ligar = () => {
    corpo.querySelectorAll('input.num').forEach((i) => { i.oninput = somar; });
    corpo.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => { b.closest('tr').remove(); somar(); }; });
    corpo.querySelectorAll('select[data-c="cod"]').forEach((s) => { s.onchange = () => { const n = s.closest('tr').querySelector('[data-c="nome"]'); if (s.value && !n.value.trim()) n.value = titulo(cad[s.value]); }; });
    somar();
  };
  const adicionar = (v) => { corpo.insertAdjacentHTML('beforeend', linhaHtml(v)); ligar(); };
  ligar();
  $('add').onclick = () => adicionar({ cargo: 'Pista' });
  const bf = $('add-fora'); if (bf) bf.onclick = () => { fora.forEach((v) => adicionar({ cod: v.cod, nome: v.nome, cargo: 'Sem meta' })); bf.remove(); };
  $('copiar').onclick = async () => {
    const s = await getDoc(doc(db, 'metas', somaMes(D.mes, -1), 'vendedores', lj.cod)).catch(() => null);
    const it = s && s.exists() ? (lerJson(s).itens || []) : [];
    if (!it.length) { $('msg').textContent = 'O mês anterior não tem metas de vendedores para esta loja.'; return; }
    if (corpo.children.length && !confirm('Trocar a lista atual pela do mês anterior?')) return;
    corpo.innerHTML = ''; it.forEach(adicionar);
  };
  $('cancelar').onclick = () => { editando = null; desenhar(); };
  $('salvar').onclick = async () => {
    const itens = []; let erro = '';
    const usados = new Set();
    corpo.querySelectorAll('tr').forEach((tr, i) => {
      const g = (c) => tr.querySelector(`[data-c="${c}"]`).value;
      const nome = limpa(g('nome')), codSel = g('cod');
      if (!nome && !codSel) return;
      const orig = tr.dataset.cod || '';
      const o = { cod: codSel || (orig.startsWith('m:') ? orig : 'm:' + Date.now().toString(36) + i), nome: nome || titulo(cad[codSel]), cargo: g('cargo') };
      GRUPOS.forEach(([k]) => { o[k] = lerValor(g(k)); if (Number.isNaN(o[k])) erro = 'Corrija os valores em vermelho.'; });
      if (usados.has(o.cod)) erro = `${o.nome} aparece duas vezes ligado ao mesmo cadastro do Microvix.`;
      usados.add(o.cod); itens.push(o);
    });
    if (erro) { $('msg').textContent = erro; return; }
    // resumo da mudança para o histórico
    const antes = new Map((lj.vend || []).map((v) => [v.cod, v])), depois = new Map(itens.map((v) => [v.cod, v]));
    const linhasH = [];
    itens.forEach((v) => { const a = antes.get(v.cod);
      if (!a) linhasH.push(`+ ${v.nome}: ${GRUPOS.map(([k, n]) => `${n} ${brl0(v[k])}`).join(', ')}`);
      else { const d = GRUPOS.filter(([k]) => (a[k] || 0) !== v[k]).map(([k, n]) => `${n} ${brl0(a[k] || 0)} → ${brl0(v[k])}`); if (a.cargo !== v.cargo) d.push(`cargo ${a.cargo || '—'} → ${v.cargo}`); if (a.nome !== v.nome) d.push(`nome ${a.nome} → ${v.nome}`); if (d.length) linhasH.push(`${v.nome}: ${d.join(', ')}`); } });
    antes.forEach((a, c) => { if (!depois.has(c)) linhasH.push(`− ${a.nome} (saiu da lista)`); });
    if (!linhasH.length) { editando = null; desenhar(); return; }
    await gravar([{ ref: doc(db, 'metas', D.mes, 'vendedores', lj.cod), dados: { itens }, hist: { loja: lj.cod, nomeLoja: lj.nome, tipo: 'vendedores', texto: linhasH.join('\n') } }]);
  };
}

// Grava as alterações e o histórico num lote só.
async function gravar(lista) {
  const b = $('salvar'), msg = $('msg'); b.disabled = true; msg.textContent = 'Salvando…';
  try {
    const lote = writeBatch(db), quem = ses.user.email || '';
    lista.forEach(({ ref, dados, hist }) => {
      lote.set(ref, { json: JSON.stringify(dados), atualizadoEm: serverTimestamp(), atualizadoPor: quem });
      lote.set(doc(collection(db, 'metas', D.mes, 'historico')), Object.assign({ quem, quando: serverTimestamp() }, hist));
    });
    await lote.commit();
    editando = null;
    await carregar(D.mes);
  } catch (e) {
    msg.textContent = 'Não foi possível salvar: ' + (e.code === 'permission-denied' ? 'sem permissão para alterar estas metas.' : (e.message || e.code));
    b.disabled = false;
  }
}

// ---------- visão Histórico ----------
async function vHistorico() {
  const box = $('v-historico');
  box.innerHTML = '<section class="cartao"><h2>Histórico de alterações</h2><p class="vazio">Carregando…</p></section>';
  try {
    const col = collection(db, 'metas', D.mes, 'historico');
    let itens = [];
    if (DIRETORIA) { const s = await getDocs(query(col, orderBy('quando', 'desc'), limit(300))); s.forEach((d) => itens.push(d.data())); }
    else { const ss = await Promise.all(MINHAS.map((l) => getDocs(query(col, where('loja', '==', l))))); ss.forEach((s) => s.forEach((d) => itens.push(d.data()))); }
    itens = itens.filter((h) => noFiltro(h.loja, fLoja) || h.loja === '*');
    itens.sort((a, b) => ((b.quando && b.quando.seconds) || 0) - ((a.quando && a.quando.seconds) || 0));
    const q = (t) => t && t.toDate ? t.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const tipo = { loja: 'Meta da loja', vendedores: 'Metas dos vendedores', importacao: 'Importação' };
    box.innerHTML = `<section class="cartao hist"><h2>Histórico de alterações – ${nomeMes(D.mes)}</h2><p class="ajuda">Quem alterou, quando e o que mudou.</p>
      ${itens.length ? `<ul>${itens.map((h) => `<li><b>${esc(h.nomeLoja || h.loja)}</b> · ${tipo[h.tipo] || esc(h.tipo)} <span class="q">· ${esc(h.quem)} · ${q(h.quando)}</span><pre>${esc(h.texto)}</pre></li>`).join('')}</ul>` : '<p class="vazio">Nenhuma alteração registrada neste mês.</p>'}</section>`;
  } catch (e) { box.innerHTML = `<section class="cartao"><p class="vazio">Não foi possível ler o histórico: ${esc(e.message || e.code)}</p></section>`; }
}

// ---------- Dia a dia (meta do dia x realizado, loja por loja) ----------
// Meta do dia = meta do mês da loja ÷ dias de venda do mês (dias da semana em que a loja costuma vender, sem feriados já passados).
// Verde: bateu a meta do dia; vermelho: ficou abaixo. Hoje aparece sem cor (o dia ainda não fechou).
const VERDE = 'rgb(198,239,206)', VERMELHO = 'rgb(255,199,206)';
function vDia() {
  const box = $('v-dia');
  const lojas = lojasVisiveis().slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const realDia = (lj, d) => Object.values((lj.real.dias || {})[d] || {}).reduce((t, a) => t + (a[0] || 0) + (a[1] || 0) + (a[2] || 0), 0);
  const vendeuAlguem = (d) => Object.values(D.L).some((lj) => realDia(lj, d) !== 0);
  // Colunas: dias em que alguma loja vende; dia passado sem venda em nenhuma loja (feriado) sai.
  const dias = diasDoMes(D.mes).filter((d) => lojas.some((lj) => lj.cal[semana(d)]) && (d >= HOJE || vendeuAlguem(d)));
  if (!lojas.length || !dias.length) { box.innerHTML = '<section class="cartao"><p class="vazio">Sem dados para este mês.</p></section>'; return; }
  const linhas = lojas.map((lj) => {
    const mt = lj.meta ? (lj.meta.ap || 0) + (lj.meta.ac || 0) + (lj.meta.sv || 0) : 0;
    const diasLoja = dias.filter((d) => lj.cal[semana(d)]);
    const md = mt && diasLoja.length ? mt / diasLoja.length : 0;
    const cel = dias.map((d) => { const vende = lj.cal[semana(d)]; const r = d > HOJE ? null : realDia(lj, d); return { d, m: vende ? md : 0, r, p: vende && md && r != null ? r / md : NaN }; });
    const rt = cel.reduce((t, c) => t + (c.r || 0), 0);
    return { lj, mt, cel, rt };
  });
  const tot = dias.map((d, i) => { const m = linhas.reduce((t, l) => t + l.cel[i].m, 0), r = d > HOJE ? null : linhas.reduce((t, l) => t + (l.cel[i].r || 0), 0); return { d, m, r, p: m && r != null ? r / m : NaN }; });
  const mtT = linhas.reduce((t, l) => t + l.mt, 0), rtT = linhas.reduce((t, l) => t + l.rt, 0);
  const cor = (c) => c.d >= HOJE || !Number.isFinite(c.p) ? '' : `background:${c.p >= 1 ? VERDE : VERMELHO}`;
  const nomeDia = (d) => `${Number(d.slice(8))} <span class="mu" style="font-weight:400">${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][semana(d)]}</span>`;
  const celulas = (c) => c.m || c.r ? `<td class="g">${c.m ? num0(c.m) : '<span class="mu">—</span>'}</td><td style="${cor(c)}">${c.r == null ? '' : num0(c.r)}</td><td class="mu">${Number.isFinite(c.p) && c.r != null ? pct(c.p) : ''}</td>`
    : '<td class="g mu">—</td><td></td><td></td>';
  box.innerHTML = `<section class="cartao"><div class="topo-cartao"><div><h2>Meta do dia x realizado, por loja</h2>
    <p class="ajuda">Meta do dia = meta do mês ÷ dias de venda da loja no mês. Verde: bateu a meta do dia; vermelho: ficou abaixo. Valores em R$ (Aparelhos + Acessórios + Serviços).</p></div></div>
    <div class="tabela dia-a-dia"><table class="dia">
    <thead><tr class="grupos"><th class="txt fixa" rowspan="2">Loja</th>${dias.map((d) => `<th class="g" colspan="3">${nomeDia(d)}</th>`).join('')}<th class="g" colspan="3">Total do mês</th></tr>
    <tr class="cols">${dias.map(() => '<th class="g">Meta dia</th><th>Realizado</th><th>%</th>').join('')}<th class="g">Meta</th><th>Realizado</th><th>%</th></tr></thead>
    <tbody>${linhas.map((l) => `<tr><td class="txt nome fixa" title="${esc(l.lj.nome)}">${esc(l.lj.nome)}</td>${l.cel.map(celulas).join('')}
      <td class="g">${l.mt ? num0(l.mt) : '<span class="mu">sem meta</span>'}</td><td>${num0(l.rt)}</td><td class="pc" style="${l.mt ? `background:${l.rt >= l.mt ? VERDE : ''}` : ''}">${l.mt ? pct(l.rt / l.mt) : ''}</td></tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt fixa">Total</td>${tot.map(celulas).join('')}<td class="g">${num0(mtT)}</td><td>${num0(rtT)}</td><td>${mtT ? pct(rtT / mtT) : ''}</td></tr></tfoot>
    </table></div></section>`;
  const t = box.querySelector('table'); t.dataset.excelNome = 'Metas dia a dia ' + D.mes;
}

// ---------- Mês a mês e Ano a ano (realizado) ----------
// Lê metas/{mês}/realizado dos meses anteriores (só quando a aba é aberta; fica em memória).
// Mês em andamento: compara os mesmos dias (1 até ontem). Mês com carga incompleta (histórico ainda entrando) aparece como "parcial".
const HIST = {};
const histMes = (m) => (HIST[m] = HIST[m] || lerColecao(m, 'realizado').catch(() => ({})));
let gHist = 'tot';
const G_HIST = [['tot', 'Total'], ['ap', 'Aparelhos'], ['ac', 'Acessórios'], ['sv', 'Serviços']];
function resumoMes(col, mes) {
  // por loja: soma do mês e soma por dia (no grupo escolhido); ult = último dia com dado em qualquer loja
  const gi = { ap: [0], ac: [1], sv: [2], tot: [0, 1, 2] }[gHist], out = {}; let ult = 0;
  Object.keys(col).forEach((k) => {
    const r = col[k], dia = {}; let t = 0;
    Object.keys(r.dias || {}).forEach((d) => { if (d.slice(0, 7) !== mes) return; let v = 0; Object.values(r.dias[d]).forEach((a) => gi.forEach((i) => { v += a[i] || 0; })); dia[Number(d.slice(8))] = v; t += v; ult = Math.max(ult, Number(d.slice(8))); });
    out[k] = { nome: r.nome, t: r2(t), dia };
  });
  return { lojas: out, ult, nDias: diasDoMes(mes).length, completo: mes < MES_ATUAL ? ult >= diasDoMes(mes).length : false };
}
const ateDia = (x, n) => x ? r2(Object.keys(x.dia).reduce((a, d) => a + (Number(d) <= n ? x.dia[d] : 0), 0)) : 0;
const mesCurto = (m) => new Date(m + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '').replace(' de ', '/');
const selGrupoHist = () => `<label class="mu" style="font-size:13px">Grupo <select id="h-grupo">${G_HIST.map(([k, n]) => `<option value="${k}"${k === gHist ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
function ligarGrupoHist(box) { const s = box.querySelector('#h-grupo'); if (s) s.onchange = () => { gHist = s.value; desenhar(); }; }
const lojasHist = (res) => {
  const cods = new Set(); res.forEach((r) => Object.keys(r.lojas).forEach((k) => cods.add(k)));
  return [...cods].filter((k) => (DIRETORIA || MINHAS.includes(k)) && noFiltro(k, fLoja))
    .map((k) => ({ cod: k, nome: (D.L[k] && D.L[k].nome) || nomeLoja((res.map((r) => r.lojas[k]).find(Boolean) || {}).nome || 'Loja ' + k) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
};
async function vMesMes() {
  const box = $('v-mes'), alvo = D.mes > MES_ATUAL ? MES_ATUAL : D.mes;
  box.innerHTML = '<section class="cartao"><p class="vazio">Carregando os meses anteriores…</p></section>';
  const meses = []; for (let i = 12; i >= 0; i--) meses.push(somaMes(alvo, -i));
  const cols = await Promise.all(meses.map(histMes));
  if (vista !== 'mes') return;
  let res = meses.map((m, i) => Object.assign(resumoMes(cols[i], m), { m }));
  const pri = res.findIndex((r) => r.ult > 0); res = pri < 0 ? [] : res.slice(pri);
  if (!res.length) { box.innerHTML = '<section class="cartao"><p class="vazio">Ainda não há realizado gravado para estes meses.</p></section>'; return; }
  const lojas = lojasHist(res), nHoje = limiteComparacao(MES_ATUAL);
  // variação contra o mês anterior: mês em andamento compara os mesmos dias; mês incompleto não compara
  const variacao = (i, k) => {
    if (!i) return { v: NaN };
    const a = res[i], b = res[i - 1];
    const tot = (r, f) => k ? f(r.lojas[k]) : Object.keys(r.lojas).filter((c) => lojas.some((l) => l.cod === c)).reduce((s, c) => s + f(r.lojas[c]), 0);
    if (a.m === MES_ATUAL) { const n = Math.min(nHoje, b.ult); if (!n) return { v: NaN, t: 'mês anterior sem dados' };
      const va = tot(a, (x) => ateDia(x, n)), vb = tot(b, (x) => ateDia(x, n)); return { v: vb > 0 ? va / vb - 1 : NaN, t: `dias 1 a ${n}: ${brl0(va)} × ${brl0(vb)}` }; }
    if (!a.completo || !b.completo) return { v: NaN, t: 'mês com dados incompletos' };
    const va = tot(a, (x) => x ? x.t : 0), vb = tot(b, (x) => x ? x.t : 0); return { v: vb > 0 ? va / vb - 1 : NaN, t: `${brl0(va)} × ${brl0(vb)}` };
  };
  const rotulo = (r) => r.m === MES_ATUAL ? `até ${String(r.ult).padStart(2, '0')}/${r.m.slice(5)}` : r.completo ? '' : `parcial: até ${String(r.ult).padStart(2, '0')}/${r.m.slice(5)}`;
  const cel = (r, i, k) => { const x = k ? r.lojas[k] : null, val = k ? (x ? x.t : 0) : Object.keys(r.lojas).filter((c) => lojas.some((l) => l.cod === c)).reduce((s, c) => s + r.lojas[c].t, 0), vr = variacao(i, k);
    return `<td class="g">${val ? num0(val) : '<span class="mu">—</span>'}</td><td class="mu"${vr.t ? ` title="${esc(vr.t)}"` : ''}>${i ? varTxt(vr.v) : ''}</td>`; };
  box.innerHTML = `<section class="cartao"><div class="topo-cartao"><div><h2>Realizado mês a mês</h2>
    <p class="ajuda">Realizado de cada mês e a variação contra o mês anterior. O mês em andamento compara os mesmos dias (1 até ontem). Mês marcado como parcial ainda está com o histórico entrando e não é comparado. Passe o mouse na variação para ver os valores.</p></div>${selGrupoHist()}</div>
    <div class="tabela dia-a-dia"><table class="dia">
    <thead><tr class="grupos"><th class="txt fixa" rowspan="2">Loja</th>${res.map((r) => `<th class="g" colspan="2">${mesCurto(r.m)}${rotulo(r) ? `<br><span class="mu" style="font-weight:400">${rotulo(r)}</span>` : ''}</th>`).join('')}</tr>
    <tr class="cols">${res.map(() => '<th class="g">Realizado</th><th>x mês ant.</th>').join('')}</tr></thead>
    <tbody>${lojas.map((l) => `<tr><td class="txt nome fixa">${esc(l.nome)}</td>${res.map((r, i) => cel(r, i, l.cod)).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt fixa">Total</td>${res.map((r, i) => cel(r, i, null)).join('')}</tr></tfoot>
    </table></div></section>`;
  box.querySelector('table').dataset.excelNome = 'Metas mes a mes';
  ligarGrupoHist(box);
}
async function vAnoAno() {
  const box = $('v-ano'), alvo = D.mes > MES_ATUAL ? MES_ATUAL : D.mes, mm = alvo.slice(5), ano = Number(alvo.slice(0, 4));
  box.innerHTML = '<section class="cartao"><p class="vazio">Carregando os anos anteriores…</p></section>';
  const anos = [ano - 2, ano - 1, ano];
  const meses = []; anos.forEach((a) => { for (let i = 1; i <= Number(mm); i++) meses.push(a + '-' + String(i).padStart(2, '0')); });
  const cols = await Promise.all(meses.map(histMes));
  if (vista !== 'ano') return;
  const R = {}; meses.forEach((m, i) => { R[m] = resumoMes(cols[i], m); });
  const nHoje = alvo === MES_ATUAL ? limiteComparacao(MES_ATUAL) : 31;
  const temAno = (a) => meses.some((m) => m.startsWith(a + '-') && R[m].ult > 0);
  const anosOk = anos.filter(temAno);
  if (!anosOk.length) { box.innerHTML = '<section class="cartao"><p class="vazio">Ainda não há realizado gravado para estes anos.</p></section>'; return; }
  const lojas = lojasHist(Object.values(R));
  const soma = (m, k, n) => { const r = R[m]; if (!r) return 0; const ks = k ? [k] : Object.keys(r.lojas).filter((c) => lojas.some((l) => l.cod === c)); return ks.reduce((s, c) => s + (n ? ateDia(r.lojas[c], n) : (r.lojas[c] ? r.lojas[c].t : 0)), 0); };
  // mesmo mês: até o dia de hoje-1 no mês em andamento; acumulado: jan até o mês anterior inteiro + o mês até esse dia
  const mesmoMes = (a, k) => soma(a + '-' + mm, k, alvo === MES_ATUAL ? nHoje : 0);
  const acum = (a, k) => { let t = 0; for (let i = 1; i < Number(mm); i++) t += soma(a + '-' + String(i).padStart(2, '0'), k, 0); return t + mesmoMes(a, k); };
  const completoAte = (a) => { for (let i = 1; i <= Number(mm); i++) { const m = a + '-' + String(i).padStart(2, '0'), r = R[m]; if (m === MES_ATUAL) { if (r.ult < Math.min(nHoje, 1)) return false; continue; } if (!r.completo) return false; } return true; };
  const okMes = (a) => { const m = a + '-' + mm, r = R[m]; return m === MES_ATUAL ? r.ult >= nHoje : r.completo; };
  const cel = (k, f, ok) => anosOk.map((a, i) => { const v = f(a, k), p = i ? anosOk[i - 1] : null, b = p ? f(p, k) : 0, comp = p && ok(a) && ok(p) && b > 0;
    return `<td class="g">${v ? num0(v) : '<span class="mu">—</span>'}</td>${i ? `<td class="mu" title="${esc(comp ? brl0(v) + ' × ' + brl0(b) : 'sem dados completos para comparar')}">${comp ? varTxt(v / b - 1) : '—'}</td>` : ''}`; }).join('');
  const nomeM = new Date(alvo + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long' });
  const per = alvo === MES_ATUAL ? ` (dias 1 a ${nHoje})` : '';
  const cab = (t) => `<th class="g" colspan="${anosOk.length * 2 - 1}">${t}</th>`;
  const sub = anosOk.map((a, i) => `<th class="g">${a}${(!okMes(a)) ? ' <span class="mu" title="dados incompletos">*</span>' : ''}</th>${i ? '<th>x ano ant.</th>' : ''}`).join('');
  const subA = anosOk.map((a, i) => `<th class="g">${a}${(!completoAte(a)) ? ' <span class="mu" title="dados incompletos">*</span>' : ''}</th>${i ? '<th>x ano ant.</th>' : ''}`).join('');
  box.innerHTML = `<section class="cartao"><div class="topo-cartao"><div><h2>Realizado ano a ano</h2>
    <p class="ajuda">Mesmo mês em cada ano e acumulado de janeiro até o mês escolhido${per}. * = ano com dados incompletos (histórico anterior ainda não carregado), sem comparação. Os anos anteriores ao Microvix entram quando o histórico do uCase for carregado.</p></div>${selGrupoHist()}</div>
    <div class="tabela dia-a-dia"><table class="dia">
    <thead><tr class="grupos"><th class="txt fixa" rowspan="2">Loja</th>${cab(nomeM.replace(/^./, (c) => c.toUpperCase()) + per)}${cab('Acumulado jan a ' + nomeM + per)}</tr>
    <tr class="cols">${sub}${subA}</tr></thead>
    <tbody>${lojas.map((l) => `<tr><td class="txt nome fixa">${esc(l.nome)}</td>${cel(l.cod, mesmoMes, okMes)}${cel(l.cod, acum, completoAte)}</tr>`).join('')}</tbody>
    <tfoot><tr class="total"><td class="txt fixa">Total</td>${cel(null, mesmoMes, okMes)}${cel(null, acum, completoAte)}</tr></tfoot>
    </table></div></section>`;
  box.querySelector('table').dataset.excelNome = 'Metas ano a ano';
  ligarGrupoHist(box);
}

// ---------- Período escolhido (datas livres) ----------
// Realizado entre as datas (por grupo) e meta proporcional: a meta de cada mês × dias do período dentro do mês ÷ dias do mês.
let periodo = null;
const METAS_CACHE = {};
const metaMes = (m) => (METAS_CACHE[m] = METAS_CACHE[m] || Promise.all([lerColecao(m, 'lojas').catch(() => ({})), lerColecao(m, 'vendedores').catch(() => ({}))]));
async function vPeriodo() {
  const box = $('v-periodo'), { ini, fim } = periodo;
  const meses = []; for (let m = ini.slice(0, 7); m <= fim.slice(0, 7); m = somaMes(m, 1)) meses.push(m);
  if (meses.length > 24) { box.innerHTML = '<section class="cartao"><p class="vazio">Escolha um período de até 24 meses.</p></section>'; return; }
  box.innerHTML = '<section class="cartao"><p class="vazio">Carregando o período…</p></section>';
  const [reais, metas] = await Promise.all([Promise.all(meses.map(histMes)), Promise.all(meses.map(metaMes))]);
  if (!periodo || periodo.ini !== ini || periodo.fim !== fim) return;
  const fr = (m) => { const ds = diasDoMes(m); return ds.filter((d) => d >= ini && d <= fim).length / ds.length; };
  const L = {}, V = {};
  meses.forEach((m, i) => {
    const f = fr(m), [ml, mv] = metas[i];
    Object.keys(reais[i]).forEach((k) => { const r = reais[i][k], o = L[k] = L[k] || { cod: k, nome: r.nome, r: [0, 0, 0], m: [0, 0, 0], dias: 0 };
      Object.keys(r.dias || {}).forEach((d) => { if (d < ini || d > fim) return; Object.entries(r.dias[d]).forEach(([vc, a]) => {
        for (let g = 0; g < 3; g++) o.r[g] += a[g] || 0;
        const vk = k + '|' + vc, ov = V[vk] = V[vk] || { loja: k, cod: vc, nome: (r.nomes && r.nomes[vc]) || vc, r: [0, 0, 0], m: [0, 0, 0] };
        for (let g = 0; g < 3; g++) ov.r[g] += a[g] || 0; }); }); });
    Object.keys(ml).forEach((k) => { const o = L[k] = L[k] || { cod: k, nome: ml[k].nome, r: [0, 0, 0], m: [0, 0, 0] }; GRUPOS.forEach(([g], gi) => { o.m[gi] += (ml[k][g] || 0) * f; }); });
    Object.keys(mv).forEach((k) => (mv[k].itens || []).forEach((v) => { const vk = k + '|' + v.cod, ov = V[vk] = V[vk] || { loja: k, cod: v.cod, nome: v.nome, r: [0, 0, 0], m: [0, 0, 0] };
      if (v.nome) ov.nome = v.nome; GRUPOS.forEach(([g], gi) => { ov.m[gi] += (v[g] || 0) * f; }); }));
  });
  const ok = (k) => (DIRETORIA || MINHAS.includes(k)) && noFiltro(k, fLoja);
  const nomeL = (k) => (D.L[k] && D.L[k].nome) || nomeLoja((L[k] && L[k].nome) || 'Loja ' + k);
  const lojas = Object.values(L).filter((o) => ok(o.cod) && (o.r.some(Boolean) || o.m.some(Boolean))).map((o) => Object.assign(o, { nome: nomeL(o.cod) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const T = (a) => a.reduce((x, y) => x + y, 0);
  const cel = (o) => GRUPOS.map((_, g) => `<td class="g">${num0(o.m[g])}</td><td>${num0(o.r[g])}</td><td>${pct(o.m[g] ? o.r[g] / o.m[g] : NaN)}</td>`).join('')
    + `<td class="g"><b>${num0(T(o.m))}</b></td><td><b>${num0(T(o.r))}</b></td><td><b>${pct(T(o.m) ? T(o.r) / T(o.m) : NaN)}</b></td>`;
  const cab = `<tr class="grupos"><th class="txt" rowspan="2">%NOME%</th>${GRUPOS.map(([, n]) => `<th class="g" colspan="3">${n}</th>`).join('')}<th class="g" colspan="3">Total</th></tr>
    <tr class="cols">${[...GRUPOS, 0].map(() => '<th class="g">Meta</th><th>Realizado</th><th>%</th>').join('')}</tr>`;
  const soma = (arr) => ({ m: [0, 1, 2].map((g) => arr.reduce((x, o) => x + o.m[g], 0)), r: [0, 1, 2].map((g) => arr.reduce((x, o) => x + o.r[g], 0)) });
  const dt = (d) => d.split('-').reverse().join('/');
  const vend = D.L[fLoja] ? Object.values(V).filter((v) => v.loja === fLoja && (v.r.some(Boolean) || v.m.some(Boolean))).sort((a, b) => T(b.r) - T(a.r)) : [];
  $('sub').textContent = `${dt(ini)} a ${dt(fim)} · ${fLoja === 'todas' ? (DIRETORIA ? 'todas as lojas' : 'suas lojas') : nomeFiltro(fLoja) || nomeL(fLoja)}`;
  box.innerHTML = `<section class="cartao"><h2>Meta x realizado de ${dt(ini)} a ${dt(fim)}</h2>
    <p class="ajuda">Realizado entre as datas escolhidas. Meta proporcional: a meta de cada mês vezes a parte do mês que está dentro do período (por dias corridos). Ex.: 1 a 15 de dezembro = 15/31 da meta de dezembro.</p>
    <div class="tabela"><table class="dia" data-excel-nome="Metas periodo"><thead>${cab.replace('%NOME%', 'Loja')}</thead>
    <tbody>${lojas.map((o) => `<tr><td class="txt nome">${esc(o.nome)}</td>${cel(o)}</tr>`).join('') || '<tr><td class="txt" colspan="13">Sem dados no período.</td></tr>'}</tbody>
    ${lojas.length > 1 ? `<tfoot><tr class="total"><td class="txt">Total</td>${cel(soma(lojas))}</tr></tfoot>` : ''}</table></div></section>
    ${vend.length ? `<section class="cartao"><h2>Vendedores · ${esc(nomeL(fLoja))}</h2><div class="tabela"><table class="dia" data-excel-nome="Metas periodo vendedores"><thead>${cab.replace('%NOME%', 'Vendedor')}</thead>
    <tbody>${vend.map((v) => `<tr><td class="txt nome">${esc(v.nome)}</td>${cel(v)}</tr>`).join('')}</tbody></table></div></section>` : (fLoja === 'todas' || nomeFiltro(fLoja) ? '<p class="nota">Escolha uma loja para ver os vendedores no período.</p>' : '')}`;
}

// ---------- início ----------
if (['lojas', 'vendedores', 'dia', 'mes', 'ano', 'historico'].includes(location.hash.slice(1))) vista = location.hash.slice(1);
if (!DIRETORIA && vista === 'lojas') vista = 'vendedores';
if (!DIRETORIA && !MINHAS.length) aviso('Nenhuma loja liberada para o seu usuário. Fale com o administrador.');
else {
  aviso('Carregando…');
  try { await carregar(MES_ATUAL); aviso(''); }
  catch (e) { console.error(e); aviso('Não foi possível carregar as metas: ' + (e.code === 'permission-denied' ? 'sem permissão (confira se as regras do Firestore foram publicadas).' : (e.message || e.code))); }
}
