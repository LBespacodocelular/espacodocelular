// PayJoy › vendas para pagamento (Netplace), 22/12/2026.
// Página própria para quem só precisa das VENDAS PayJoy (permissão "PayJoy Netplace" no Admin; quem vê o Faturamento também abre).
// Uma linha por venda: o mesmo cruzamento da conferência PayJoy (payjoy-cruzar.js) junta a NF-e da PayJoy e a venda interna D1
// do cliente, para a venda contar uma vez só. A conferência das notas (situação, erros, auditoria) NÃO aparece aqui.
// Dados: faturamento/payjoy/meses/{AAAA-MM} (coletor payjoyColetar: h = hora do lançamento, tel = celular do cadastro do cliente)
// e os cadastros _lojas, _vendedores, _produtos (faturamento/microvix/dias). Lojas restritas do usuário valem aqui também.
import { exigir, db } from "./sessao.js?v=31";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { cruzar, JANELA, INICIO } from "./payjoy-cruzar.js?v=11";

await exigir('ver:netplace|faturamento', 'netplace');
document.body.classList.add('mostra-pagina');

const $ = (id) => document.getElementById(id);
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(v || 0);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nomeLoja = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
const fone = (t) => { t = String(t || '').replace(/\D/g, ''); if (t.length > 11 && t.startsWith('55')) t = t.slice(2); return t.length === 11 ? `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}` : t.length === 10 ? `(${t.slice(0, 2)}) ${t.slice(2, 6)}-${t.slice(6)}` : t; };

// Nome do cliente escrito nas informações complementares da NF-e PayJoy (só quando não há venda interna no nome do cliente).
// Pega o primeiro trecho de palavras (2 ou mais) que não é rótulo nem número: "NOME: Fulano de Tal CPF ... IMEI ..." → "Fulano de Tal".
const ROTULOS = /^(NOME|CLIENTE|CPF|RG|DATA|NASC|NASCIMENTO|CEP|TELEFONE|FONE|CEL|CELULAR|IMEI|RUA|AV|AVENIDA|BAIRRO|NUMERO|N|FATURAS?|GERADAS?|PARCELAS?|VENCIMENTO|VALOR|TOTAL|PAYJOY|ENTRADA|DOCUMENTO|ORIGEM|PEDIDO|REF|CONTRATO|PLANO|VENDA|INTERNA|ENDERECO|EMAIL)$/;
const semAcento = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const MIN = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
function nomeObs(obs) {
  const o = String(obs || ''); if (/DOCUMENTO\s+ORIGEM/i.test(o)) return '';
  const partes = o.split(/(\d[\d\s.\-/()]*|[:;,|\n])/);   // números e pontuação quebram o trecho
  for (const p of partes) {
    const ws = (p.match(/[A-Za-zÀ-ÿ']+/g) || []);
    let atual = [];
    const fecha = () => { while (atual.length && MIN.has(semAcento(atual[atual.length - 1]))) atual.pop(); const ok = atual.filter((w) => !MIN.has(semAcento(w))).length >= 2 ? atual.join(' ') : ''; atual = []; return ok; };
    for (const w of ws) {
      if (ROTULOS.test(semAcento(w))) { const r = fecha(); if (r) return titulo(r); continue; }
      if (!atual.length && MIN.has(semAcento(w))) continue;
      atual.push(w);
    }
    const r = fecha(); if (r) return titulo(r);
  }
  return '';
}
const titulo = (n) => n.toLowerCase().split(' ').map((w) => MIN.has(semAcento(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const foneObs = (obs) => { const m = String(obs || '').match(/(?:TELEFONE|FONE|CEL(?:ULAR)?)\D{0,3}([\d\s().\-]{10,16})/i); return m ? fone(m[1]) : ''; };

async function lerJson(...caminho) { const s = await getDoc(doc(db, ...caminho)); return s.exists() ? JSON.parse(s.data().json) : null; }
const cacheMes = {};
// 29/12: o mês fica em 4 documentos ({AAAA-MM}, -2, -3, -4), porque um só passou do limite de 1 MB do Firestore
const juntarPartes = (ps) => { const ok = ps.filter(Boolean); return ok.length ? { v: Object.assign({}, ...ok.map((p) => p.v || {})), gerado: ok.map((p) => p.gerado || '').sort().pop() } : null; };
const mes = (m) => (cacheMes[m] = cacheMes[m] || Promise.all(['', '-2', '-3', '-4'].map((p) => lerJson('faturamento', 'payjoy', 'meses', m + p).catch(() => null))).then(juntarPartes));
const [P, V, L] = await Promise.all(['_produtos', '_vendedores', '_lojas'].map((id) => lerJson('faturamento', 'microvix', 'dias', id).catch(() => null)));
const cad = { p: (P && P.p) || {}, v: (V && V.v) || {}, l: (L && L.l) || {} };
const LOK = (e) => !window.lojasDoUsuario || window.lojasDoUsuario.ok(e);

// filtro de loja: lojas liberadas + regionais
const lojasVis = Object.keys(cad.l).filter(LOK).sort((a, b) => nomeLoja(cad.l[a]).localeCompare(nomeLoja(cad.l[b]), 'pt-BR'));
$('f-loja').innerHTML = '<option value="todas">Todas as lojas</option>' + (window.regionais ? window.regionais.opcoes(lojasVis) : '') + lojasVis.map((k) => `<option value="${esc(k)}">${esc(nomeLoja(cad.l[k]))}</option>`).join('');
const noFiltro = (e, f) => window.regionais ? window.regionais.noFiltro(e, f) : (f === 'todas' || String(e) === String(f));

function periodo() {
  const op = $('f-per').value, h = hojeSP(); $('f-datas').hidden = op !== 'periodo';
  if (op === 'ant') { const d = new Date(h.slice(0, 8) + '01T12:00:00Z'); d.setUTCDate(0); const f = d.toISOString().slice(0, 10); return [f.slice(0, 8) + '01', f]; }
  if (op === 'periodo') { let a = $('f-ini').value || h.slice(0, 8) + '01', b = $('f-fim').value || h; if (a > b) [a, b] = [b, a]; return [a, b]; }
  return [h.slice(0, 8) + '01', h];
}

let vis = [], rotulo = '';
async function render() {
  const [ini, fim] = periodo(), f = $('f-loja').value;
  $('np-aviso').hidden = false; $('np-aviso').textContent = 'Carregando…';
  const meses = new Set(); for (let d = ext(ini, -3 * JANELA); d <= ext(fim, JANELA); d = ext(d, 1)) meses.add(d.slice(0, 7));
  const docs = await Promise.all([...meses].map(mes));
  const regs = []; docs.forEach((d) => { if (d && d.v) Object.values(d.v).forEach((r) => { if (LOK(r.e)) regs.push(r); }); });
  const linhas = cruzar(regs.filter((r) => r.d >= ext(ini, -3 * JANELA) && r.d <= ext(fim, JANELA))).filter((l) => l.d >= ini && l.d <= fim && noFiltro(l.e, f));
  const vendN = (r) => r ? (cad.v[r.e + '|' + r.vend] || cad.v[r.vend] || r.vend || '') : '';
  const prodN = (r) => r ? (r.prod || []).map((p) => (cad.p[p[0]] ? cad.p[p[0]][0] : p[0]) + (p[1] > 1 ? ' ×' + p[1] : '')).join(', ') : '';
  vis = linhas.map((l) => {
    const i = l.int && !l.int.pj ? l.int : null, n = l.nf, base = l.int || l.nf;
    return { d: l.d, h: (i && i.h) || (n && n.h) || (l.int && l.int.h) || '', loja: nomeLoja(cad.l[l.e] || ('Loja ' + l.e)),
      cli: i ? i.cli : (n ? nomeObs(n.obs) : ''), tel: i ? fone(i.tel) : (n ? foneObs(n.obs) : ''),   // cadastro da venda interna; sem ela, só o NOME tirado das informações da NF-e
      v: base.v || 0, pl: (n && n.pl) || (l.int && l.int.pl) || 0, vend: vendN(base), prod: prodN(base),
      nf: n ? n.doc + '/' + n.s : '', int: l.int ? l.int.doc + '/' + l.int.s : '' };
  }).sort((a, b) => a.d.localeCompare(b.d) || String(a.h).localeCompare(String(b.h)) || a.loja.localeCompare(b.loja));
  const soma = (k) => vis.reduce((a, x) => a + (x[k] || 0), 0), semTel = vis.filter((x) => x.cli && !x.tel).length;
  rotulo = (ini === fim ? dm(ini) : dm(ini) + ' a ' + dm(fim)) + '/' + fim.slice(0, 4) + (f === 'todas' ? '' : ' · ' + (window.regionais && window.regionais.nome(f) || nomeLoja(cad.l[f] || f)));
  $('sub').textContent = 'Uma linha por venda PayJoy, com cliente, celular, loja e hora da compra · ' + rotulo;
  $('kpis').innerHTML = `
    <div class="kpi"><div class="r">Vendas PayJoy</div><div class="v">${vis.length}</div><div class="d">${rotulo}</div></div>
    <div class="kpi"><div class="r">Valor das vendas</div><div class="v">${brl(soma('v'))}</div><div class="d">valor da venda dos aparelhos</div></div>
    <div class="kpi"><div class="r">Financiado PayJoy</div><div class="v">${brl(soma('pl'))}</div><div class="d">valor no plano PayJoy</div></div>`;
  $('ajuda').innerHTML = `Cada venda aparece uma vez (a NF-e da PayJoy e a venda interna do cliente são a mesma venda). <b>Cliente e celular</b>: cadastro do cliente no Microvix, pela venda interna. Sem a venda interna no nome do cliente, o nome (e o telefone, se houver) é tirado das informações complementares da NF-e PayJoy; sem nome legível, fica em branco (—). <b>Hora</b>: hora do lançamento da venda. Vendas canceladas não entram. Lista a partir de ${dm(INICIO)}/${INICIO.slice(0, 4)}.` + (semTel ? ` ${semTel} venda${semTel > 1 ? 's' : ''} sem celular no cadastro.` : '');
  $('linhas').innerHTML = vis.map((x) => `<tr><td class="nw">${dm(x.d)}</td><td class="nw">${esc(x.h) || '—'}</td><td class="nw">${esc(x.loja)}</td>
    <td>${esc(x.cli) || '—'}</td><td class="nw">${esc(x.tel) || '—'}</td>
    <td class="num">${brl(x.v)}</td><td class="num">${brl(x.pl)}</td><td class="nw">${esc(x.vend)}</td><td class="prod">${esc(x.prod)}</td><td class="nw">${esc(x.nf) || '—'}</td><td class="nw">${esc(x.int) || '—'}</td></tr>`).join('')
    || '<tr><td colspan="11">Nenhuma venda PayJoy neste filtro.</td></tr>';
  $('total').innerHTML = vis.length ? `<tr><td colspan="5">Total (${vis.length} venda${vis.length > 1 ? 's' : ''})</td><td class="num">${brl(soma('v'))}</td><td class="num">${brl(soma('pl'))}</td><td colspan="4"></td></tr>` : '';
  $('np-aviso').hidden = true; $('np-conteudo').hidden = false;
}

$('f-per').onchange = render; $('f-loja').onchange = render; $('f-ini').onchange = render; $('f-fim').onchange = render;
$('np-excel').onclick = async () => {
  if (!window.excel) { alert('O gerador de Excel ainda está carregando. Tente de novo.'); return; }
  const colunas = [{ t: 'Dia', f: 'data' }, { t: 'Hora' }, { t: 'Loja' }, { t: 'Cliente' }, { t: 'Celular' }, { t: 'Valor da venda', f: 'brl' }, { t: 'Financiado PayJoy', f: 'brl' }, { t: 'Vendedor' }, { t: 'Produto' }, { t: 'NF-e PayJoy' }, { t: 'Venda interna' }];
  await window.excel.baixar('PayJoy Netplace ' + rotulo.replace(/\//g, '-'), [{ nome: 'Vendas PayJoy', colunas, linhas: vis.map((x) => [x.d, x.h, x.loja, x.cli, x.tel, x.v, x.pl, x.vend, x.prod, x.nf, x.int]) }]);
};
render();
