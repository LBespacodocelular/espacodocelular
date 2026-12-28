// Conferência › Documentos (28/12/2026; página própria conferencia.html desde a v58): os PDFs escaneados das lojas (pasta LOJAS/loja/mês/dia/CONTRATOS)
// lidos por OCR pelo script "Painel Espaço do Celular - Conferência" × o que está no Microvix.
// Dados:
//   relatorio/conferencia/dias/{AAAA-MM-DD}_{empresa}  { json: { dia, loja, arquivos: { id: { nome, caminho, paginas, lidoEm, campos, texto } } } }
//     campos = { tipos, vendas[{nota,serie,data,nome,cpf,total,desconto,itens,pagamentos[{forma,valor}],vendedor,imeis}],
//                prazo[{contrato,data,compra,compraDesconto,contratoValor,parcelas,parcela,nome,cpf}], ccb[], payjoy[], maquininha[], imeis[], financeiras[] }
//   faturamento/microvix/dias/{dia}   itens [empresa, ident, nota, série, cliente, vendedor, produto, qtd, total, ...] e planos [empresa, ident, plano, forma, valor, parcelas]
//   relatorio/microvix/dias/caixa_25227_{empresa}   f: { id: [dia, dinheiro, sangria, suprimentos, conferido, total, crédito, débito, pix, link, crediário, vale, a prazo, convênio, giftcard, usuário, obs, hora] }
//   relatorio/conferencia_marcas/meses/{AAAA-MM}  { v: { "dia_empresa|arquivo": { q: e-mail, em } } }   (marcação "Conferido", vale para todos)
import { db, auth } from "./sessao.js?v=30";
import { doc, getDoc, setDoc, collection, query, where, getDocs, documentId } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => v == null || isNaN(v) ? '—' : BRL.format(Math.round(v * 100) / 100);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fimMes = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
const N = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const HOJE = hojeSP();
const DESDE = '2026-09-01';
const JANELA_CANC = 7;   // cancelamento e devolução/estorno: até 7 dias antes ou depois (28/12)
const JANELA = 3;   // dias para trás e para frente ao procurar a nota no Microvix ou o documento da venda (28/12)
const PORTAL = '25227';
const TOL = 0.05;
const FIN = /AIVA|PAYJOY|PAY JOY|ACREDITACRED|RENOV|DIMO|ADELANTOS|CELCOIN|CREDIARIO/;
const ehDevolucao = (l) => l[12] === 'DS' && l[14] === 'N' && l[15] === 'N';
const ehCancelada = (l) => (l[12] === 'S' || l[12] === 'N') && (l[14] === 'S' || l[15] === 'S');
const ehVenda = (l) => l[12] === 'S' && (l[13] === '' || l[13] === 'A' || l[13] === 'V') && l[14] === 'N' && l[15] === 'N' && l[16] === 'S';
const num = (s) => String(Number(String(s || '').replace(/\D/g, '')) || '');

const lerJson = async (ref) => { const s = await getDoc(ref); if (!s.exists()) return null; const j = s.data().json; return j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; };
const talvez = (p) => p.catch(() => undefined);   // undefined = sem permissão; null = não existe
const CACHE = {};
const cache = (k, f) => (CACHE[k] = CACHE[k] || f());
const diaMv = (dia) => cache('mv' + dia, () => talvez(lerJson(doc(db, 'faturamento', 'microvix', 'dias', dia))));
const caixaLoja = (e) => cache('cx' + e, () => talvez(lerJson(doc(db, 'relatorio', 'microvix', 'dias', 'caixa_' + PORTAL + '_' + e))));

// Primeiro e último nome iguais (o OCR troca acentos e às vezes corta o meio do nome).
// Nomes (28/12, regras do financeiro): maiúsculas/minúsculas e acentos não contam; até 3 letras de diferença no nome todo
// (erro de digitação ou do OCR) valem; nome composto vale quando o nome mais curto está contido no mais longo, na ordem,
// com o mesmo primeiro nome ("Luis Otavio Balestrin" × "Luis Balestrin"), também com até 3 letras de diferença no total.
const LIGA = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
const limpaNome = (s) => String(s || '').replace(/^.*(?:RAZ[AÃ]O SOCIAL|NOME|CLIENTE)\s*:?\s*/i, '').replace(/^[\s\/:.-]+/, '').trim();   // tira rótulos que o OCR junta ao nome ("/ Razão Social: Fulano")
const partesNome = (s) => N(s).split(' ').filter((p) => p.length > 1 && !LIGA.has(p));
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const at = [i]; for (let j = 1; j <= b.length; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); ant = at; }
  return ant[b.length];
}
const mesmoNome = (a, b) => {
  const x = partesNome(limpaNome(a)), y = partesNome(limpaNome(b)); if (!x.length || !y.length) return true;
  if (lev(x.join(' '), y.join(' ')) <= 3) return true;
  const [c, l] = x.length <= y.length ? [x, y] : [y, x];
  let j = 0, dif = 0;
  for (let i = 0; i < c.length; i++) {
    let achou = false;
    for (; j < l.length; j++) { const d = lev(c[i], l[j]); if (d <= 2 && d < Math.max(2, c[i].length / 2)) { dif += d; achou = true; j++; break; } if (i === 0) return false; }   // primeiro nome tem que bater com o primeiro
    if (!achou) return false;
  }
  return dif <= 3;
};
const consumidorFinal = (v) => !v.cpf || /CONSUMIDOR|NAO IDENTIFICADO|NAO INFORMADO/.test(N(v.nome));

export async function iniciarConferenciaDocs(ses) {
  const root = document.getElementById('cd-root'); if (!root) return;
  const email = (auth && auth.currentUser && auth.currentUser.email) || (ses && ses.user && ses.user.email) || '';
  const st = { per: 'tudo', ini: '', fim: '', loja: '', sit: 'todas', abertos: new Set(), lojas: new Set() };
  const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const cad = (await talvez(lerJson(doc(db, 'relatorio', 'microvix', 'dias', '_cad')))) || { emp: {} };
  const prods = ((await talvez(lerJson(doc(db, 'faturamento', 'microvix', 'dias', '_produtos')))) || {}).p || {};
  const nomeLoja = (e) => String((cad.emp || {})[PORTAL + '|' + e] || ('Loja ' + e)).replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').replace(/\s+(SC|RS|PR)$/i, '');
  let MARC = {};

  function periodo() {
    if (st.per === 'mesant') { const m = ext(HOJE.slice(0, 8) + '01', -1).slice(0, 7); return [m + '-01', fimMes(m)]; }
    if (st.per === 'ult7') return [ext(HOJE, -6), HOJE];
    if (st.per === 'ontem') return [ext(HOJE, -1), ext(HOJE, -1)];
    if (st.per === 'datas') { let a = st.ini || DESDE, b = st.fim || HOJE; if (a > b) [a, b] = [b, a]; return [a, b]; }
    if (st.per === 'mes') return [HOJE.slice(0, 8) + '01', HOJE];
    return [DESDE, HOJE];   // todos os dias
  }

  async function lerMarcas(ini, fim) {
    MARC = {};
    const meses = []; for (let m = ini.slice(0, 7); m <= fim.slice(0, 7); m = ext(m + '-28', 5).slice(0, 7)) meses.push(m);
    await Promise.all(meses.map(async (m) => { try { const s = await getDoc(doc(db, 'relatorio', 'conferencia_marcas', 'meses', m)); if (s.exists()) Object.assign(MARC, s.data().v || {}); } catch (e) { /* sem marcações */ } }));
  }
  async function marcar(chave, ok) {
    const m = chave.slice(0, 7), ref = doc(db, 'relatorio', 'conferencia_marcas', 'meses', m);
    try {
      const s = await getDoc(ref); const v = s.exists() ? (s.data().v || {}) : {};
      if (ok) v[chave] = { q: email, em: new Date().toISOString() }; else delete v[chave];
      await setDoc(ref, { v });
      if (ok) MARC[chave] = v[chave]; else delete MARC[chave];
    } catch (e) { console.error(e); alert('Não foi possível gravar a marcação. Confira as regras do Firestore (relatorio/conferencia_marcas/meses).'); }
  }

  // Confere um dia/loja: cada venda lida × Microvix; vendas a prazo do Microvix sem documento; fechamento de caixa × Microvix.
  function conferir(cd, mv, cx, viz) {
    viz = viz || { mvs: [], notas: new Set() };
    const e = String(cd.loja), itens = mv ? (mv.itens || []).filter((l) => String(l[0]) === e && ehVenda(l)) : null;
    const planos = mv ? (mv.planos || []).filter((p) => String(p[0]) === e) : [];
    const porNota = {}; (itens || []).forEach((l) => { const k = num(l[2]); (porNota[k] = porNota[k] || []).push(l); });
    const plIdent = {}; planos.forEach((p) => { (plIdent[p[1]] = plIdent[p[1]] || []).push(p); });
    // Cancelamentos e estornos (28/12): o PDF pode existir e a venda não (cancelada) ou ter sido devolvida/estornada depois.
    const brutos = [mv, ...(viz.canc || viz.mvs).map((o) => o.mv)].filter(Boolean).flatMap((m) => (m.itens || []).filter((l) => String(l[0]) === e));
    const cancelada = (k, serie) => brutos.some((l) => num(l[2]) === k && ehCancelada(l) && (!serie || N(l[3]) === N(serie)));
    const devol = brutos.filter(ehDevolucao), cliOk = (c) => c && !/^0*$/.test(String(c));
    const estornada = (ls) => ls.some((l) => cliOk(l[4]) && devol.some((d) => String(d[4]) === String(l[4]) && String(d[6]) === String(l[6])));
    const estornados = new Set(); (itens || []).forEach((l) => { if (estornada([l])) estornados.add(l[1]); });
    const notasLidas = new Set(), arquivos = [];
    Object.keys(cd.arquivos || {}).forEach((id) => {
      const a = cd.arquivos[id], c = a.campos || {}, docsNome = [...(c.prazo || []), ...(c.ccb || []), ...(c.payjoy || [])];
      const temContrato = (c.prazo || []).length + (c.ccb || []).length + (c.payjoy || []).length > 0;
      const vendas = (c.vendas || []).map((v) => {
        const alertas = [], k = num(v.nota); notasLidas.add(k);
        let ls = porNota[k] || [], plI = plIdent, outroDia = '';
        if (!ls.length) for (const o of viz.mvs) {   // nota de outro dia (até 3 dias antes ou depois)
          const ls2 = (o.mv.itens || []).filter((l) => String(l[0]) === e && ehVenda(l) && num(l[2]) === k);
          if (ls2.length) { ls = ls2; outroDia = o.dia; plI = {}; (o.mv.planos || []).filter((p) => String(p[0]) === e).forEach((p) => { (plI[p[1]] = plI[p[1]] || []).push(p); }); break; }
        }
        if (!ls.length) {   // nota que existe mas não entra no faturamento (ex.: NF-e da PayJoy, que não soma com a venda D1 do cliente)
          const fora = brutos.filter((l) => num(l[2]) === k && N(l[3]) === N(v.serie) && !ehCancelada(l) && !ehDevolucao(l));
          if (fora.length) { ls = fora; const m = [mv, ...(viz.canc || viz.mvs).map((o) => o.mv)].filter(Boolean).find((x) => (x.itens || []).includes(fora[0])); if (m && m !== mv) { plI = {}; (m.planos || []).filter((p) => String(p[0]) === e).forEach((p) => { (plI[p[1]] = plI[p[1]] || []).push(p); }); } }
        }
        const mesmaSerie = ls.filter((l) => N(l[3]) === N(v.serie)); if (mesmaSerie.length) ls = mesmaSerie;
        const totMv = ls.reduce((s, l) => s + Math.abs(Number(l[8]) || 0), 0);
        const idents = [...new Set(ls.map((l) => l[1]))], pl = idents.flatMap((i) => plI[i] || []);
        if (outroDia) alertas.push(['info', `Nota lançada no Microvix em ${dataBR(outroDia)}`]);
        const finMv = pl.filter((p) => FIN.test(N(p[2]) + ' ' + N(p[3])));
        const fone = ls.length ? ls.some((l) => /TELEFONIA|SMARTPHONE|TABLET/.test(N((prods[l[6]] || [])[1]))) : /SMARTPHONE|IPHONE|GALAXY|REDMI|MOTO G|MOTO E/.test(N(v.itens));   // pelo grupo do produto no Microvix ("capa para celular" não é aparelho)
        if (itens === null) alertas.push(['info', 'Sem acesso às vendas do Microvix']);
        else if (!ls.length && cancelada(k, v.serie)) alertas.push(['info', `Venda cancelada no Microvix (até ${JANELA_CANC} dias; documento sem venda: ok)`]);
        else if (!ls.length) alertas.push(['ruim', `Nota não encontrada no Microvix nesta loja (de ${JANELA} dias antes a ${JANELA} depois)`]);
        else if (estornada(ls)) alertas.push(['info', `Venda devolvida/estornada no Microvix (até ${JANELA_CANC} dias; ok)`]);
        else if (v.total != null && Math.abs(totMv - v.total) > TOL) alertas.push(['ruim', `Valor: documento ${brl(v.total)} × Microvix ${brl(totMv)}`]);
        if (v.nfe) {   // NF-e (ex.: venda para a PayJoy): o financiado é o valor da nota; confere com a financeira dessa nota no Microvix
          const fin = finMv.reduce((s, x) => s + (Number(x[4]) || 0), 0);
          if (finMv.length && v.total != null && Math.abs(fin - v.total) > 1) alertas.push(['ruim', `Financiado: NF-e ${brl(v.total)} × ${[...new Set(finMv.map((p) => p[2]))].join(', ')} no Microvix ${brl(fin)}`]);
          return { v, totMv, pl, alertas, codCli: '' };
        }
        if (consumidorFinal(v)) alertas.push(['aviso', 'Consumidor final / sem CPF']);
        docsNome.forEach((d) => { if (d.nome && v.nome && !mesmoNome(d.nome, v.nome)) alertas.push(['ruim', `Nome diferente no contrato: ${limpaNome(d.nome)}`]); if (d.cpf && v.cpf && d.cpf !== v.cpf) alertas.push(['ruim', 'CPF diferente no contrato']); });
        if (fone && !(v.imeis || []).length && !(c.imeis || []).length) alertas.push(['aviso', 'Aparelho sem IMEI no documento']);
        return { v, totMv, pl, alertas, codCli: ls.length ? String(ls[0][4] || '') : '' };
      });
      const alertas = vendas.flatMap((x) => x.alertas);
      if (!(c.vendas || []).length && temContrato) alertas.push(['aviso', 'Contrato sem o comprovante da venda no mesmo arquivo']);
      if (!(c.tipos || []).length) alertas.push(['aviso', 'Nada reconhecido no arquivo (confira a leitura)']);
      const chave = cd.dia + '_' + e + '|' + id;
      arquivos.push({ id, a, c, vendas, alertas, chave, marc: MARC[chave], temContrato });
    });
    // Financiamento por cliente (28/12): o contrato da financeira pode juntar duas ou mais vendas do mesmo cliente.
    // Para cada financeira (Aiva, Acreditacred, PayJoy...), compara o total financiado nos contratos do cliente
    // (compra a prazo; na CCB sem compra a prazo, o "Valor do Empréstimo") com o total dessa financeira em todas as
    // vendas do cliente na loja e dia no Microvix (pelo código do cliente das notas lidas).
    const FINS = ['ACREDITACRED', 'PAYJOY', 'AIVA', 'RENOV', 'DIMO', 'ADELANTOS'];
    const finDe = (s) => { const n = N(s).replace(/\s+/g, ''); return FINS.find((f) => n.includes(f)) || 'OUTRA'; };
    const finDoArquivo = (x) => { const pelo = finDe(x.a.nome || ''); return pelo !== 'OUTRA' ? pelo : finDe((x.c.financeiras || []).join(' ')); };   // pelo nome do arquivo; senão, pelo texto
    const clientes = [];
    const achaCliente = (cpf, nome) => {
      let k = clientes.find((x) => (cpf && x.cpfs.has(cpf)) || (nome && [...x.nomes].some((n) => mesmoNome(n, nome)) && !(cpf && x.cpfs.size && !x.cpfs.has(cpf))));
      if (!k) { k = { cpfs: new Set(), nomes: new Set(), cods: new Set(), arqs: new Set(), contratos: new Map(), presentes: new Set() }; clientes.push(k); }
      if (cpf) k.cpfs.add(cpf); if (nome) k.nomes.add(nome); return k;
    };
    const nomeBom = (p) => p.cpf || (p.nome && partesNome(limpaNome(p.nome)).length >= 2 && limpaNome(p.nome).length < 60);
    arquivos.forEach((x) => {
      let k0 = null; const fArq = finDoArquivo(x);
      x.vendas.forEach((y) => { if (y.v.nfe || (consumidorFinal(y.v) && !y.v.nome)) return; const k = achaCliente(y.v.cpf, y.v.nome); k.arqs.add(x.id); if (y.codCli) k.cods.add(y.codCli); k0 = k0 || k; });
      const dono = (p) => (nomeBom(p) ? achaCliente(p.cpf, limpaNome(p.nome)) : k0);
      (x.c.prazo || []).forEach((p) => { const k = dono(p); if (!k) return; k.arqs.add(x.id); k.presentes.add(fArq); const v = p.compraDesconto || p.compra; if (v) k.contratos.set(p.contrato || ('v' + v), { v, f: fArq }); });
      (x.c.ccb || []).forEach((p) => { const k = dono(p); if (!k) return; k.arqs.add(x.id); k.presentes.add(fArq);
        if (!(x.c.prazo || []).length && p.valor) k.contratos.set('ccb' + (p.numero || p.valor), { v: p.valor, f: fArq }); });
      (x.c.payjoy || []).forEach(() => { if (k0) { k0.arqs.add(x.id); k0.presentes.add('PAYJOY'); } });
    });
    const identCli = {}, notasCli = {}, finCli = {};
    (itens || []).forEach((l) => { const cc = String(l[4] || ''); identCli[l[1]] = cc; if (cc) (notasCli[cc] = notasCli[cc] || new Set()).add(num(l[2]) + '/' + l[3]); });
    planos.forEach((p) => { const cc = identCli[p[1]]; if (cc && !estornados.has(p[1]) && FIN.test(N(p[2]) + ' ' + N(p[3]))) (finCli[cc] = finCli[cc] || []).push(p); });   // estornadas fora
    const financiamentos = clientes.filter((k) => k.contratos.size || [...k.cods].some((cc) => finCli[cc])).map((k) => {
      const fin = [...k.cods].flatMap((cc) => finCli[cc] || []), mvPor = {}, ctPor = {};
      fin.forEach((p) => { const f = finDe(p[2]); mvPor[f] = (mvPor[f] || 0) + (Number(p[4]) || 0); });
      [...k.contratos.values()].forEach((c) => { ctPor[c.f] = (ctPor[c.f] || 0) + c.v; });
      const mvFin = Object.values(mvPor).reduce((s, v) => s + v, 0), contrato = Object.values(ctPor).reduce((s, v) => s + v, 0);
      const notas = [...new Set([...k.cods].flatMap((cc) => [...(notasCli[cc] || [])]))];
      const alertas = [];
      if (itens !== null) {
        Object.keys(mvPor).forEach((f) => {
          if (!k.presentes.has(f) && !(f === 'OUTRA' && k.presentes.size)) alertas.push(['ruim', `Falta o contrato da financeira (${f.charAt(0) + f.slice(1).toLowerCase()})`]);
          else if (ctPor[f] == null) alertas.push(['aviso', `Valor do contrato ${f.charAt(0) + f.slice(1).toLowerCase()} não lido; confira à mão (Microvix ${brl(mvPor[f])})`]);
          else if (Math.abs(ctPor[f] - mvPor[f]) > 1) alertas.push(['ruim', `Financiado ${f.charAt(0) + f.slice(1).toLowerCase()}: contratos ${brl(ctPor[f])} × Microvix ${brl(mvPor[f])}`]);
        });
        Object.keys(ctPor).forEach((f) => { if (mvPor[f] == null && k.cods.size) alertas.push(['aviso', `Contrato ${f.charAt(0) + f.slice(1).toLowerCase()} sem essa financeira no Microvix`]); });
      }
      alertas.forEach((al) => arquivos.filter((x) => k.arqs.has(x.id)).forEach((x) => x.alertas.push(al)));
      return { nome: [...k.nomes][0] || '—', notas, contratos: k.contratos.size, contrato, mvFin, planos: [...new Set(fin.map((p) => p[2]))].join(', '), alertas };
    });
    // Vendas a prazo do Microvix (financeira) sem nenhum documento lido
    const semDoc = [];
    if (itens) Object.keys(porNota).forEach((k) => {
      if (notasLidas.has(k) || viz.notas.has(k)) return;   // documento lido no dia ou até 3 dias antes/depois
      const ls = porNota[k], idents = [...new Set(ls.map((l) => l[1]))];
      if (idents.every((i) => estornados.has(i))) return;   // venda devolvida/estornada: não precisa de documento
      const fin = idents.flatMap((i) => plIdent[i] || []).filter((p) => FIN.test(N(p[2]) + ' ' + N(p[3])));
      if (fin.length) semDoc.push({ chave: cd.dia + '_' + e + '|sd:' + k + '/' + ls[0][3], nota: k + '/' + ls[0][3], total: ls.reduce((s, l) => s + Math.abs(Number(l[8]) || 0), 0), plano: [...new Set(fin.map((p) => p[2]))].join(', '), valor: fin.reduce((s, p) => s + (Number(p[4]) || 0), 0) });
    });
    // Fechamento de caixa do dia × formas de pagamento do Microvix
    let caixa = null;
    if (cx && cx.f) {
      const fs = Object.values(cx.f).filter((r) => r[0] === cd.dia);
      if (fs.length) {
        const s = (i) => fs.reduce((t, r) => t + (Number(r[i]) || 0), 0), completo = fs.every((r) => r.length >= 9);
        const grupo = (p) => { const n = N(p[2]), f = N(p[3]); if (FIN.test(n)) return 'fin'; if (/PIX/.test(n) || f === 'PIX') return 'pix'; if (f === 'DINHEIRO') return 'din'; if (/VALE/.test(n + ' ' + f)) return 'vale'; return 'cartao'; };
        const identsVenda = new Set((itens || []).map((l) => l[1])), mvG = { pix: 0, din: 0, cartao: 0, fin: 0, vale: 0 };
        planos.filter((p) => identsVenda.has(p[1])).forEach((p) => { mvG[grupo(p)] += Number(p[4]) || 0; });
        caixa = { n: fs.length, completo, total: s(5), cartao: s(6) + s(7), pix: s(8), din: s(1), sangria: s(2), conferido: fs.every((r) => r[4]), usuario: fs.map((r) => r[15]).filter(Boolean).join(', '), mv: itens ? mvG : null };
      }
    }
    return { arquivos, semDoc, caixa, financiamentos };
  }

  async function render() {
    const [ini0, fim] = periodo(), ini = ini0 < DESDE ? DESDE : ini0;
    root.innerHTML = '<div class="ec-card"><p class="ec-sub">Carregando conferência de documentos…</p></div>';
    let snaps;
    try { snaps = await getDocs(query(collection(db, 'relatorio', 'conferencia', 'dias'), where(documentId(), '>=', ext(ini, -JANELA)), where(documentId(), '<=', ext(fim, JANELA) + '_~'))); }
    catch (e) { console.error(e); root.innerHTML = '<div class="ec-card"><p class="ec-sub">Não foi possível ler os documentos (relatorio/conferencia/dias). Confira a permissão do Financeiro.</p></div>'; return; }
    await lerMarcas(ini, fim);
    const ok = (window.lojasDoUsuario && window.lojasDoUsuario.ok) || (() => true);   // lojas restritas do usuário
    const todosCds = []; snaps.forEach((s) => { const j = s.data().json; const c = j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; if (c && ok(c.loja)) todosCds.push(c); });
    const cds = todosCds.filter((c) => c.dia >= ini && c.dia <= fim);
    // Notas lidas nos documentos de cada loja e dia (para achar a venda até 3 dias antes ou depois)
    const notasDe = {}; todosCds.forEach((c) => { const s = (notasDe[c.loja + '|' + c.dia] = notasDe[c.loja + '|' + c.dia] || new Set()); Object.values(c.arquivos || {}).forEach((a) => ((a.campos || {}).vendas || []).forEach((v) => s.add(num(v.nota)))); });
    const lojasOp = [...new Set(cds.map((c) => String(c.loja)))].sort((a, b) => nomeLoja(a).localeCompare(nomeLoja(b)));
    const sel = cds.filter((c) => !st.loja || String(c.loja) === st.loja).sort((a, b) => b.dia.localeCompare(a.dia) || nomeLoja(a.loja).localeCompare(nomeLoja(b.loja)));
    const res = await Promise.all(sel.map(async (cd) => {
      const ds = [], dc = []; for (let i = 1; i <= JANELA_CANC; i++) { dc.push(ext(cd.dia, -i), ext(cd.dia, i)); if (i <= JANELA) ds.push(ext(cd.dia, -i), ext(cd.dia, i)); }
      const [mv, cx, ...vs] = await Promise.all([diaMv(cd.dia), caixaLoja(cd.loja), ...dc.map((d) => (d <= HOJE ? diaMv(d) : Promise.resolve(null)))]);
      const canc = dc.map((d, i) => ({ dia: d, mv: vs[i] })).filter((o) => o.mv);
      const viz = { mvs: canc.filter((o) => ds.includes(o.dia)), canc, notas: new Set(ds.flatMap((d) => [...(notasDe[cd.loja + '|' + d] || [])])) };
      const r = conferir(cd, mv, cx, viz);
      r.semDocAud = r.semDoc.filter((s) => MARC[s.chave]); r.semDoc = r.semDoc.filter((s) => !MARC[s.chave]);
      return { cd, r, semMv: mv === undefined };
    }));
    const todos = res.flatMap((x) => x.r.arquivos), div = todos.filter((a) => a.alertas.some((t) => t[0] === 'ruim')), conf = todos.filter((a) => a.marc);
    const semDocN = res.reduce((s, x) => s + x.r.semDoc.length, 0), pags = todos.reduce((s, a) => s + (a.a.paginas || 0), 0);
    const passa = (a) => st.sit === 'todas' || (st.sit === 'div' && a.alertas.some((t) => t[0] === 'ruim')) || (st.sit === 'ok' && !a.alertas.some((t) => t[0] === 'ruim')) || (st.sit === 'pend' && !a.marc) || (st.sit === 'conf' && a.marc);
    const card = (r, v, n, cor) => `<div class="ec-card db-kpi"><p class="ec-kpi-label">${r}</p><p class="ec-kpi-value"${cor ? ` style="color:${cor}"` : ''}>${v}</p><p class="ec-kpi-note">${n}</p></div>`;
    const cor = { ruim: 'var(--color-bad)', aviso: 'var(--color-warn)', info: 'var(--color-fg-muted)' };
    const selo = (t) => `<span class="cd-selo" style="border-color:${cor[t[0]]};color:${cor[t[0]]}">${esc(t[1])}</span>`;

    const blocoDia = ({ cd, r, semMv }) => {
      const arqs = r.arquivos.filter(passa); if (!arqs.length && st.sit !== 'todas') return '';
      const cx = r.caixa, k = cd.dia + '_' + cd.loja, aberto = st.abertos.has(k);
      const nDiv = r.arquivos.filter((a) => a.alertas.some((t) => t[0] === 'ruim')).length;
      const linhaCx = !cx ? '<span class="fx-mu">Sem fechamento de caixa no Microvix para o dia.</span>'
        : `Fechamento${cx.n > 1 ? 's (' + cx.n + ')' : ''}: total ${brl(cx.total)}${cx.completo ? ` · cartão ${brl(cx.cartao)} · PIX ${brl(cx.pix)} · dinheiro ${brl(cx.din)} · sangria ${brl(cx.sangria)}` : ' · <span class="fx-mu">detalhe por forma ainda carregando</span>'} · ${cx.conferido ? '<b style="color:var(--color-ok)">conferido no Microvix</b>' : '<b style="color:var(--color-warn)">não conferido no Microvix</b>'}`
          + (cx.completo && cx.mv ? `<br><span class="fx-mu">Microvix (vendas do dia): cartão ${brl(cx.mv.cartao)} · PIX ${brl(cx.mv.pix)} · dinheiro ${brl(cx.mv.din)} · financeiras ${brl(cx.mv.fin)}</span>`
            + ([['cartao', 'Cartão'], ['pix', 'PIX']].filter(([g]) => Math.abs(cx.mv[g] - cx[g]) > 1).map(([g, n]) => ' ' + selo(['aviso', `${n}: fechamento ${brl(cx[g])} × vendas ${brl(cx.mv[g])}`])).join('')) : '');
      const linhasArq = arqs.map((x) => {
        const vs = x.vendas.map((y) => `<div class="cd-venda"><b>Nota ${esc(y.v.nota)}/${esc(y.v.serie)}</b> · ${esc(y.v.nome || 'sem nome')}${y.v.cpf ? ' · CPF ' + esc(y.v.cpf.replace(/^(\d{3})\d{6}(\d{2})$/, '$1.***.***-$2')) : ''} · documento ${brl(y.v.total)}${y.pl.length || y.totMv ? ` · Microvix ${brl(y.totMv)}` : ''}
          ${(y.v.pagamentos || []).length ? `<br><span class="fx-mu">Pagamento no documento: ${y.v.pagamentos.map((p) => esc(p.forma) + (p.valor != null ? ' ' + brl(p.valor) : '')).join(' · ')}</span>` : ''}
          ${y.pl.length ? `<br><span class="fx-mu">Pagamento no Microvix: ${y.pl.map((p) => esc(p[2]) + ' ' + brl(p[4])).join(' · ')}</span>` : ''}
          ${(y.v.imeis || []).length ? `<br><span class="fx-mu">IMEI: ${y.v.imeis.map(esc).join(', ')}</span>` : ''}</div>`).join('');
        const contratos = [...(x.c.prazo || []).map((p) => `Compra a prazo ${esc(p.contrato || '')}: ${esc(p.nome || '')} · compra ${brl(p.compraDesconto || p.compra)} · contrato ${brl(p.contratoValor)}${p.parcelas ? ` · ${p.parcelas}x ${brl(p.parcela)}` : ''}`),
          ...(x.c.ccb || []).map((p) => `CCB ${esc(p.numero || '')}: ${esc(p.nome || '')} · ${brl(p.valor)}${p.aparelho ? ' · ' + esc(p.aparelho) : ''}`),
          ...(x.c.payjoy || []).map((p) => `PayJoy ${esc(p.id || '')}: ${esc(p.nome || '')} · inicial ${brl(p.inicial)} · total ${brl(p.total)}`),
          ...(x.c.maquininha || []).length ? [`Maquininha: ${x.c.maquininha.map((m) => m.tipo + ' ' + brl(m.valor)).join(' · ')}`] : []].map((t) => `<div class="fx-mu">${t}</div>`).join('');
        return `<tr><td><b>${esc(x.a.nome)}</b><br><span class="fx-mu">${x.a.paginas || '?'} pág. · ${esc((x.c.tipos || []).join(', ') || '—')}${(x.c.financeiras || []).length ? ' · ' + esc(x.c.financeiras.join(', ')) : ''}</span></td>
          <td>${vs || '<span class="fx-mu">Sem comprovante de venda lido</span>'}${contratos}
            <details class="cd-ocr"><summary>Texto lido (OCR)</summary><pre>${esc(x.a.texto || '')}</pre></details></td>
          <td>${x.alertas.length ? x.alertas.map(selo).join(' ') : '<span style="color:var(--color-ok);font-weight:600">Tudo certo</span>'}</td>
          <td class="nw">${x.marc ? `<span style="color:var(--color-ok)">✓ ${esc(String(x.marc.q || '').split('@')[0])}</span><br><button type="button" class="cd-btn" data-cdm="${esc(x.chave)}" data-ok="0">desfazer</button>` : `<button type="button" class="cd-btn" data-cdm="${esc(x.chave)}" data-ok="1">Conferido</button>`}</td></tr>`;
      }).join('');
      const semDoc = (r.semDoc.length || r.semDocAud.length) ? `<div class="cd-semdoc"><b style="color:${r.semDoc.length ? 'var(--color-bad)' : 'var(--color-ok)'}">Vendas a prazo no Microvix sem documento lido</b> <span class="fx-mu">(procurado nos PDFs do dia e de até ${JANELA} dias antes/depois)</span>
          ${r.semDoc.map((s) => `<div class="cd-sd">Nota ${esc(s.nota)} · ${esc(s.plano)} ${brl(s.valor)} <span class="fx-mu">(venda ${brl(s.total)})</span> <button type="button" class="cd-btn" data-cdm="${esc(s.chave)}" data-ok="1">Auditar</button></div>`).join('')}
          ${r.semDocAud.map((s) => `<div class="cd-sd fx-mu">Nota ${esc(s.nota)} · ${esc(s.plano)} ${brl(s.valor)} · <span style="color:var(--color-ok)">✓ auditada por ${esc(String(MARC[s.chave].q || '').split('@')[0])}</span> <button type="button" class="cd-btn" data-cdm="${esc(s.chave)}" data-ok="0">desfazer</button></div>`).join('')}</div>` : '';
      const fins = r.financiamentos.length ? `<p style="margin:10px 0 4px"><b>Financiamento por cliente</b> <span class="fx-mu">(contratos da financeira × total de financeira das vendas do cliente no Microvix)</span></p>
        <div class="ec-tablewrap" style="min-height:0;max-height:none;margin-top:0"><table class="ec-table"><thead><tr><th>Cliente</th><th>Notas no Microvix</th><th>Financeira no Microvix</th><th class="ec-num">Microvix</th><th class="ec-num">Contratos</th><th>Situação</th></tr></thead><tbody>
        ${r.financiamentos.map((f) => `<tr><td>${esc(f.nome)}</td><td>${esc(f.notas.join(', ') || '—')}</td><td>${esc(f.planos || '—')}</td><td class="ec-num">${brl(f.mvFin)}</td><td class="ec-num">${f.contratos ? brl(f.contrato) + (f.contratos > 1 ? ` (${f.contratos})` : '') : '—'}</td><td>${f.alertas.length ? f.alertas.map(selo).join(' ') : '<span style="color:var(--color-ok);font-weight:600">ok</span>'}</td></tr>`).join('')}
        </tbody></table></div>` : '';
      return `<div class="cd-dia"><button type="button" class="cd-cab" data-cdk="${k}" aria-expanded="${aberto}"><span><b>${dataBR(cd.dia)}</b> <span class="fx-mu">${SEMANA[new Date(cd.dia + 'T12:00:00Z').getUTCDay()]}</span> — ${r.arquivos.length} arquivo(s)</span>
          <span>${nDiv ? `<b style="color:var(--color-bad)">${nDiv} com divergência</b>` : '<b style="color:var(--color-ok)">sem divergência</b>'}${r.semDoc.length ? ` · <b style="color:var(--color-bad)">${r.semDoc.length} sem documento</b>` : ''} · ${r.arquivos.filter((a) => a.marc).length}/${r.arquivos.length} conferidos</span></button>
        <div ${aberto ? '' : 'hidden'}>
          <p class="ec-sub" style="margin:8px 0">${linhaCx}${semMv ? '<br><span class="fx-mu">Sem permissão para ler as vendas do Microvix (falta a regra do Firestore).</span>' : ''}</p>${semDoc}${fins}
          <div class="ec-tablewrap" style="min-height:0;max-height:none"><table class="ec-table"><thead><tr><th>Arquivo</th><th>O que foi lido</th><th>Conferência</th><th></th></tr></thead><tbody>${linhasArq || '<tr><td colspan="4" class="fx-mu">Nenhum arquivo neste filtro.</td></tr>'}</tbody></table></div>
        </div></div>`;
    };
    // Como nas pastas: uma linha por loja; ao abrir a loja, os dias (mais recentes primeiro); ao abrir o dia, os arquivos.
    const porLoja = {};
    res.forEach((x) => { const e = String(x.cd.loja); (porLoja[e] = porLoja[e] || []).push(x); });
    const nDivDe = (x) => x.r.arquivos.filter((a) => a.alertas.some((t) => t[0] === 'ruim')).length;
    const blocos = Object.keys(porLoja).sort((a, b) => nomeLoja(a).localeCompare(nomeLoja(b), 'pt-BR')).map((e) => {
      const dias = porLoja[e].filter((x) => st.sit === 'todas' || x.r.arquivos.some(passa));
      if (!dias.length) return '';
      const arqs = dias.reduce((s, x) => s + x.r.arquivos.length, 0), div = dias.reduce((s, x) => s + nDivDe(x), 0);
      const sem = dias.reduce((s, x) => s + x.r.semDoc.length, 0), conf = dias.reduce((s, x) => s + x.r.arquivos.filter((a) => a.marc).length, 0);
      const aberta = st.lojas.has(e) || Object.keys(porLoja).length === 1;
      return `<div class="ec-card cd-loja"><button type="button" class="cd-cab cd-cab-loja" data-cdl="${e}" aria-expanded="${aberta}">
          <span><b>${esc(nomeLoja(e))}</b> <span class="fx-mu">· ${dias.length} dia(s) · ${arqs} arquivo(s)</span></span>
          <span>${div ? `<b style="color:var(--color-bad)">${div} com divergência</b>` : '<b style="color:var(--color-ok)">sem divergência</b>'}${sem ? ` · <b style="color:var(--color-bad)">${sem} sem documento</b>` : ''} · ${conf}/${arqs} conferidos</span></button>
        <div class="cd-dias" ${aberta ? '' : 'hidden'}>${dias.sort((a, b) => b.cd.dia.localeCompare(a.cd.dia)).map(blocoDia).join('')}</div></div>`;
    }).join('');

    root.innerHTML = `
      <div class="ec-card"><div class="db-filtros fx-filtros">
        <label class="db-f">Período<select class="dash-select" id="cd-per">${[['tudo', 'Todos os dias'], ['mes', 'Mês atual'], ['ontem', 'Ontem'], ['ult7', 'Últimos 7 dias'], ['mesant', 'Mês anterior'], ['datas', 'Escolher datas…']].map(([k, n]) => `<option value="${k}" ${st.per === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <span ${st.per === 'datas' ? '' : 'hidden'}><label class="db-f">De<input type="date" id="cd-ini" min="${DESDE}" value="${ini}"></label> <label class="db-f">Até<input type="date" id="cd-fim" value="${fim}"></label></span>
        <label class="db-f">Loja<select class="dash-select" id="cd-loja"><option value="">Todas as lojas</option>${lojasOp.map((e) => `<option value="${e}" ${st.loja === e ? 'selected' : ''}>${esc(nomeLoja(e))}</option>`).join('')}</select></label>
        <div class="fx-seg">${[['todas', 'Todos'], ['div', 'Com divergência'], ['ok', 'Sem divergência'], ['pend', 'A conferir'], ['conf', 'Conferidos']].map(([k, n]) => `<button type="button" data-cds="${k}" aria-pressed="${st.sit === k}">${n}</button>`).join('')}</div>
        <span class="fx-mu" style="align-self:center">${dataBR(ini)} a ${dataBR(fim)}</span>
      </div></div>
      <div class="ec-kpis fx-kpis" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">
        ${card('Arquivos lidos', todos.length.toLocaleString('pt-BR'), `${Object.keys(porLoja).length} loja(s) · ${res.length} dia(s) de loja`)}
        ${card('Com divergência', div.length.toLocaleString('pt-BR'), 'valor, nota, nome, CPF ou contrato', div.length ? 'var(--color-bad)' : '')}
        ${card('Venda a prazo sem documento', semDocN.toLocaleString('pt-BR'), `financeira no Microvix e nenhum PDF lido com a nota (±${JANELA} dias); sem as auditadas`, semDocN ? 'var(--color-bad)' : '')}
        ${card('Conferidos', `${conf.length}/${todos.length}`, 'marcados por quem confere', todos.length && conf.length === todos.length ? 'var(--color-ok)' : '')}
      </div>
      ${blocos || `<div class="ec-card"><p class="ec-sub">${cds.length ? 'Nenhum documento neste filtro.' : 'Nenhum documento lido neste período. A leitura automática dos PDFs começa quando a pasta LOJAS do OneDrive estiver ligada ao script de conferência (aguardando o TI). Enquanto isso, envie os PDFs pela aba <a href="#importar">Importar PDFs</a>.'}</p></div>`}
      <p class="fx-mu" style="margin-top:8px">Os PDFs enviados são lidos por OCR (Google) a cada 10 minutos. "Tudo certo" = nota achada no Microvix com o mesmo valor, nomes e CPF iguais nos documentos, IMEI lido no aparelho e contrato presente quando a venda tem financeira. Nomes: maiúsculas, acentos e até 3 letras de diferença não contam; nome composto vale se o mais curto estiver contido no mais longo. Financiado: total dos contratos do cliente × total de financeira de todas as vendas dele no dia. Venda cancelada ou devolvida/estornada no Microvix (até 7 dias antes ou depois) conta como ok (o PDF pode existir sem a venda). A marcação "Conferido" vale para todos.</p>`;

    root.querySelector('#cd-per').addEventListener('change', (ev) => { st.per = ev.target.value; render(); });
    root.querySelector('#cd-loja').addEventListener('change', (ev) => { st.loja = ev.target.value; render(); });
    ['ini', 'fim'].forEach((n) => { const i = root.querySelector('#cd-' + n); if (i) i.addEventListener('change', (ev) => { st[n] = ev.target.value; render(); }); });
    root.querySelectorAll('[data-cds]').forEach((b) => b.addEventListener('click', () => { st.sit = b.dataset.cds; render(); }));
    root.querySelectorAll('[data-cdl]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.cdl, div = b.nextElementSibling, abre = div.hidden; div.hidden = !abre; b.setAttribute('aria-expanded', String(abre));
      if (abre) st.lojas.add(k); else st.lojas.delete(k);
    }));
    root.querySelectorAll('[data-cdk]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.cdk, div = b.nextElementSibling, abre = div.hidden; div.hidden = !abre; b.setAttribute('aria-expanded', String(abre));
      if (abre) st.abertos.add(k); else st.abertos.delete(k);
    }));
    root.querySelectorAll('[data-cdm]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; await marcar(b.dataset.cdm, b.dataset.ok === '1'); render(); }));
  }
  render();
  return render;
}
