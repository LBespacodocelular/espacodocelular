// Financeiro › Contas a pagar (31/12/2026): anexar os PDFs dos fornecedores (boleto, DANFE, os dois juntos, recibo),
// conferir e mandar.
//   - Lojas do Microvix: planilha de importação de faturas (as 18 colunas do modelo; histórico, conta fluxo, centro de custo
//     e categoria só com o código; fornecedor pelo CNPJ; Código Microvix em branco; forma de pagamento em texto).
//   - Quero Celular SJB (33) e Tijucas (34): pedido em relatorio/cap/fila/{id}; o coletor (ContasPagar.gs › capProcessar,
//     de 10 em 10 min) cria a conta a pagar na Conta Azul e grava a situação em relatorio/cap/lancamentos/{id}.
// O PDF não é guardado: é lido no navegador (pdf.js; escaneado = OCR com tesseract.js) e descartado.
// Dados (coleção relatorio/cap):
//   dados/indice     último histórico, centro de custo, categoria, forma e observação de cada fornecedor (faturas a pagar do Microvix),
//                    conta fluxo mais usada por empresa, CNPJ das empresas e nome das contas de fluxo (coletor capAplicar_/capPlanos_)
//   dados/ca         cadastros da Conta Azul das duas empresas (capCaCadastros)
//   dados/aprendido  { v: { forn: { cnpj: { h, c, k, p, o, f } }, ca: { loja: { cnpj: { cat, cc, conta } } }, nomes: { h: { cod: nome } } } }
//                    o que o financeiro escolheu aqui (vale mais que o índice na próxima sugestão)
//   lancamentos/{id} { json, atualizadoEm }  situação de cada envio (fila, ok, erro, planilha)
import { db, auth } from "./sessao.js?v=35";
import { doc, getDoc, setDoc, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => BRL.format(Math.round((Number(v) || 0) * 100) / 100);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const dm = (s) => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '—';
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const N = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const dig = (s) => String(s || '').replace(/\D/g, '');
const semZeros = (s) => String(s || '').replace(/^0+(?=.)/, '');
const fmtCnpj = (c) => { const d = dig(c); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d; };
const numBR = (s) => Number(String(s || '').replace(/\./g, '').replace(',', '.')) || 0;
const iso = (d) => { const m = String(d || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_W = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const XLSX_LIB = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
const CA = { 33: { nome: 'São João Batista', cnpj: '70264018000186', centro: 'LOJA - SÃO JOÃO BATISTA (SC)' }, 34: { nome: 'Tijucas', cnpj: '70681851000122', centro: 'LOJA - TIJUCAS' } };
const HIST_SEMENTE = { 193: 'COMPRA DE APARELHOS NOVOS' };   // da planilha de importação do financeiro (16/12)

const libs = {};
const script = (src) => libs[src] = libs[src] || new Promise((ok, erro) => {
  const s = document.createElement('script'); s.src = src; s.async = true;
  s.onload = () => ok(); s.onerror = () => { delete libs[src]; erro(new Error('Não foi possível carregar ' + src.split('/').pop() + '. Confira a internet.')); };
  document.head.append(s);
});
async function pdfjs() { await script(PDFJS); window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_W; return window.pdfjsLib; }
const lerJson = async (ref) => { try { const s = await getDoc(ref); if (!s.exists()) return null; const j = s.data().json; return j ? (typeof j === 'string' ? JSON.parse(j) : j) : null; } catch (e) { console.warn(e); return null; } };

// ===================== Leitura do PDF =====================
async function textoPagina(pg) {
  const tc = await pg.getTextContent(); const linhas = [];
  tc.items.forEach((it) => {
    if (!it.str || !it.str.trim()) return;
    const y = Math.round(it.transform[5]); let l = linhas.find((x) => Math.abs(x.y - y) <= 2);
    if (!l) linhas.push(l = { y, it: [] }); l.it.push({ x: it.transform[4], s: it.str, w: it.width || 0 });
  });
  linhas.sort((a, b) => b.y - a.y);
  return linhas.map((l) => { l.it.sort((a, b) => a.x - b.x); let s = '', fim = null; l.it.forEach((i) => { if (fim !== null && i.x - fim > 1.5) s += ' '; s += i.s; fim = i.x + i.w; }); return s; }).join('\n');
}
async function lerArquivo(arq, aviso) {
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: await arq.arrayBuffer() }).promise;
  const paginas = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 12); i++) paginas.push(await textoPagina(await pdf.getPage(i)));
  let texto = paginas.join('\n\n'), ocr = false;
  if (texto.replace(/\s/g, '').length < 80) {   // escaneado: lê a imagem
    ocr = true; aviso('Lendo o texto da imagem…');
    await script(TESS);
    const w = await window.Tesseract.createWorker('por');
    const partes = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 4); i++) {
      const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 2.2 }), cv = document.createElement('canvas');
      cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      partes.push((await w.recognize(cv)).data.text);
    }
    await w.terminate(); texto = partes.join('\n\n');
  }
  return { texto, ocr, paginas: pdf.numPages };
}

const cnpjOk = (c) => {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n) => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += Number(c[i]) * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
};
function vencFator(f) {   // fator de vencimento do boleto (o ciclo recomeçou em 1000 = 22/02/2025)
  f = Number(f); if (!f) return '';
  const velho = Date.UTC(1997, 9, 7) + f * 864e5, novo = Date.UTC(2025, 1, 22) + (f - 1000) * 864e5, h = Date.now();
  return new Date(Math.abs(novo - h) < Math.abs(velho - h) ? novo : velho).toISOString().slice(0, 10);
}
const DINHEIRO = /(\d{1,3}(?:\.\d{3})*,\d{2})/;
const perto = (t, rot, re, dist) => { const m = t.match(new RegExp(rot.source + '[\\s\\S]{0,' + (dist || 60) + '}?' + re.source, 'i')); return m ? m[m.length - 1] : ''; };

// Um PDF -> peças (DANFE, boletos, recibo) com o que deu para achar.
function interpretar(texto, nossos) {
  const T = texto.replace(/\u00a0/g, ' ');
  const cnpjs = []; (T.match(/\d{2}\.?\d{3}\.?\d{3}\s?\/?\s?\d{4}\s?-?\s?\d{2}/g) || []).forEach((c) => { const d = dig(c); if (cnpjOk(d) && !cnpjs.includes(d)) cnpjs.push(d); });
  const cpfs = (T.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/g) || []).map(dig);
  const dest = cnpjs.find((c) => nossos[c]) || '';
  const pecas = [];
  // DANFE (a chave de acesso traz CNPJ do emitente, série e número)
  if (/DANFE|DOCUMENTO AUXILIAR DA NOTA FISCAL/i.test(T)) {
    const ch = (T.match(/(?:\d{4}\s?){10}\d{4}/g) || []).map(dig).find((c) => c.length === 44 && cnpjOk(c.slice(6, 20)));
    const emit = ch ? ch.slice(6, 20) : (cnpjs.find((c) => c !== dest) || '');
    let numero = ch ? semZeros(ch.slice(25, 34)) : semZeros(dig((T.match(/(?:NF-?e|N[º°]|N\.|N[úu]mero)\s*[:.]?\s*(\d{1,3}(?:\.\d{3}){1,2}|\d{3,9})\b/i) || [])[1]));
    const serie = ch ? semZeros(ch.slice(22, 25)) : semZeros(perto(T, /S[ÉE]RIE\s*:?/, /(\d{1,3})/, 6));
    const emissao = iso(perto(T, /EMISS[ÃA]O\s*:?/, /(\d{2}\/\d{2}\/\d{4})/, 80)) || iso((T.match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]);
    const total = numBR(perto(T, /VALOR TOTAL DA NOTA/, DINHEIRO, 120)) || numBR(perto(T, /VALOR TOTAL\s*:?\s*R?\$?/, DINHEIRO, 30));
    const nome = ((T.match(/RECEBEMOS DE\s+(.+?)\s+OS PRODUTOS/i) || [])[1] || '').trim();
    const dups = []; const ini = T.search(/FATURA|DUPLICATA/i);
    if (ini >= 0) {
      const sec = T.slice(ini, ini + 900).split(/C[ÁA]LCULO DO IMPOSTO/i)[0];
      const re = /(?:(\d{1,3}(?:\/\d{1,3})?)\s+)?(\d{2}\/\d{2}\/\d{4})\s+(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})/g; let m;
      while ((m = re.exec(sec))) dups.push({ n: m[1] || String(dups.length + 1), venc: iso(m[2]), valor: numBR(m[3]) });
    }
    pecas.push({ tipo: 'danfe', forn: emit, nome, dest, doc: numero, serie, emissao, total, dups });
  }
  // Boletos (linha digitável)
  const vistos = new Set();
  const reL = /(\d{5})[.\s]?(\d{5})\s*(\d{5})[.\s]?(\d{6})\s*(\d{5})[.\s]?(\d{6})\s*(\d)\s*(\d{14})/g; let m;
  const docsBol = (T.match(/N[úu]m(?:ero|\.)?\s*(?:do)?\s*Documento\s*:?\s*\n?\s*([A-Z0-9][A-Z0-9.\/-]{0,20})/gi) || []).map((x) => x.replace(/^.*Documento\s*:?\s*/i, '').trim());
  const benef = (() => { const i = T.search(/Benefici[áa]rio|Cedente/i); if (i < 0) return ''; const c = (T.slice(i, i + 400).match(/\d{2}\.?\d{3}\.?\d{3}\s?\/?\s?\d{4}\s?-?\s?\d{2}/) || [''])[0]; return cnpjOk(dig(c)) ? dig(c) : ''; })();
  while ((m = reL.exec(T))) {
    const linha = m.slice(1).join(''); if (vistos.has(linha)) continue; vistos.add(linha);
    const fim = m[8], valor = Number(fim.slice(4)) / 100, venc = vencFator(fim.slice(0, 4));
    const fmt = `${m[1]}.${m[2]} ${m[3]}.${m[4]} ${m[5]}.${m[6]} ${m[7]} ${m[8]}`;
    pecas.push({ tipo: 'boleto', forn: benef && !nossos[benef] ? benef : (cnpjs.find((c) => !nossos[c]) || ''), dest, linha: fmt, valor, venc, doc: docsBol[pecas.filter((p) => p.tipo === 'boleto').length] || docsBol[0] || '' });
  }
  // Conta de consumo (48 dígitos, começa com 8)
  if (!pecas.some((p) => p.tipo === 'boleto')) {
    const c = (T.match(/8\d{10}[\s-]?\d\s*\d{11}[\s-]?\d\s*\d{11}[\s-]?\d\s*\d{11}[\s-]?\d/) || [])[0];
    if (c) { const d = dig(c); const cod = d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
      pecas.push({ tipo: 'boleto', forn: cnpjs.find((x) => !nossos[x]) || '', dest, linha: c.replace(/\s+/g, ' '), valor: Number(cod.slice(4, 15)) / 100, venc: iso(perto(T, /VENCIMENTO\s*:?/, /(\d{2}\/\d{2}\/\d{4})/, 40)), doc: '' }); }
  }
  if (!pecas.length) {   // recibo ou outro documento
    const valor = numBR(perto(T, /(?:VALOR|IMPORT[ÂA]NCIA|QUANTIA)[^\n]{0,20}?R?\$?/, DINHEIRO, 40)) || numBR((T.match(/R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/) || [])[1]);
    const forn = cnpjs.find((c) => !nossos[c]) || cpfs[0] || '';
    pecas.push({ tipo: /RECIBO/i.test(T) ? 'recibo' : 'outro', forn, dest, valor, venc: iso(perto(T, /VENCIMENTO\s*:?/, /(\d{2}\/\d{2}\/\d{4})/, 40)), emissao: iso((T.match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]), doc: semZeros(dig(perto(T, /RECIBO\s*N?[º°o]?\.?\s*:?/, /(\d{1,10})/, 10))) });
  }
  return pecas;
}

// ===================== Peças -> lançamentos =====================
let SEQ = 0;
function juntar(itens) {   // itens = [{ arq, pecas }]
  const L = [];
  const novo = (o) => { const l = Object.assign({ id: 'l' + (++SEQ), arquivos: [], parcelas: [], alertas: [] }, o); L.push(l); return l; };
  itens.forEach(({ arq, pecas }) => pecas.filter((p) => p.tipo === 'danfe').forEach((p) => {
    const l = novo({ tipo: 'DANFE', forn: p.forn, nome: p.nome, dest: p.dest, doc: p.doc, serie: p.serie, emissao: p.emissao, total: p.total, arquivos: [arq] });
    l.parcelas = p.dups.length ? p.dups.map((d) => ({ venc: d.venc, valor: d.valor, linha: '' })) : (p.total ? [{ venc: '', valor: p.total, linha: '' }] : []);
  }));
  itens.forEach(({ arq, pecas }) => pecas.filter((p) => p.tipo === 'boleto').forEach((p) => {
    const cands = L.filter((l) => l.tipo !== 'Recibo' && (!p.dest || !l.dest || l.dest === p.dest));
    let alvo = null, par = null;
    for (const l of cands) {
      if (p.forn && l.forn && l.forn !== p.forn && !l.parcelas.some((x) => Math.abs(x.valor - p.valor) <= 0.05)) continue;
      par = l.parcelas.find((x) => !x.linha && Math.abs(x.valor - p.valor) <= 0.05 && (!x.venc || !p.venc || x.venc === p.venc));
      if (par) { alvo = l; break; }
    }
    if (!alvo) { const base = String(p.doc || '').replace(/[\/-]\d{1,2}$/, ''); alvo = L.find((l) => l.tipo === 'Boleto' && l.forn === p.forn && l.dest === p.dest && base && l.docBase === base); }
    if (alvo && par) { par.linha = p.linha; if (!par.venc) par.venc = p.venc; if (!alvo.arquivos.includes(arq)) alvo.arquivos.push(arq); if (alvo.tipo === 'DANFE') alvo.tipo = 'DANFE + boleto'; return; }
    if (!alvo) alvo = novo({ tipo: 'Boleto', forn: p.forn, dest: p.dest, doc: String(p.doc || '').replace(/[\/-]\d{1,2}$/, ''), docBase: String(p.doc || '').replace(/[\/-]\d{1,2}$/, ''), emissao: '' });
    alvo.parcelas.push({ venc: p.venc, valor: p.valor, linha: p.linha }); if (!alvo.arquivos.includes(arq)) alvo.arquivos.push(arq);
  }));
  itens.forEach(({ arq, pecas }) => pecas.filter((p) => p.tipo === 'recibo' || p.tipo === 'outro').forEach((p) => {
    const l = novo({ tipo: p.tipo === 'recibo' ? 'Recibo' : 'Outro', forn: p.forn, dest: p.dest, doc: p.doc, emissao: p.emissao, arquivos: [arq] });
    l.parcelas = [{ venc: p.venc || '', valor: p.valor || 0, linha: '' }];
    l.alertas.push('Recibo: confira valor e vencimento');
  }));
  L.forEach((l) => { l.parcelas.sort((a, b) => (a.venc || '9').localeCompare(b.venc || '9')); l.total = r2(l.parcelas.reduce((a, x) => a + (Number(x.valor) || 0), 0)); if (!l.emissao) l.emissao = hojeSP(); });
  return L;
}

// ===================== Tela =====================
const CSS = `
.cp { display:flex; flex-direction:column; gap:18px; }
.cp-top { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:12px; }
.cp-top h2 { margin:0; font-size:22px; }
.cp-top p { margin:4px 0 0; color:var(--color-fg-muted); font-size:14px; }
.cp-steps { list-style:none; margin:0; padding:0; display:flex; gap:6px; font-size:13px; flex-wrap:wrap; }
.cp-steps li { padding:6px 12px; border-radius:99px; background:color-mix(in srgb, var(--color-fg) 8%, transparent); color:var(--color-fg-muted); }
.cp-steps li.on { background:var(--ec-bar); color:var(--color-panel); font-weight:600; }
.cp-steps li.ok { background:color-mix(in srgb, var(--ec-bar) 16%, transparent); color:var(--ec-bar); }
.cp-drop { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; cursor:pointer;
  border:2px dashed color-mix(in srgb, var(--ec-bar) 55%, transparent); background:color-mix(in srgb, var(--ec-bar) 6%, var(--color-panel)); border-radius:14px; padding:36px 20px; transition:background .15s; }
.cp-drop:hover, .cp-drop.sobre { background:color-mix(in srgb, var(--ec-bar) 12%, var(--color-panel)); }
.cp-drop b { font-size:16px; } .cp-drop span { font-size:13px; color:var(--color-fg-muted); }
.cp-drop input { display:none; }
.cp-dicas { display:flex; flex-wrap:wrap; gap:10px; font-size:13px; }
.cp-dicas div { flex:1 1 220px; background:var(--color-panel); border:1px solid var(--color-border-line); border-radius:10px; padding:10px 12px; color:var(--color-fg-muted); }
.cp-dicas b { color:var(--color-fg); }
.cp h3 { margin:0 0 8px; font-size:15px; }
.cp-box { overflow-x:auto; border-radius:10px; }
.cp-t { width:100%; border-collapse:separate; border-spacing:0; overflow:clip; border:1px solid var(--color-border-line); border-radius:10px; background:var(--color-panel); font-size:13px; }
.cp-t th { text-align:left; font-weight:600; font-size:12px; color:var(--color-fg-muted); padding:9px 10px; border-bottom:1px solid var(--color-border-line); background:color-mix(in srgb, var(--color-fg) 3%, var(--color-panel)); white-space:nowrap; }
.cp-t td { padding:9px 10px; border-bottom:1px solid color-mix(in srgb, var(--color-border-line) 70%, transparent); vertical-align:middle; }
.cp-t tbody tr:last-child td { border-bottom:none; }
.cp-t tbody tr.clic { cursor:pointer; } .cp-t tbody tr.clic:hover td { background:color-mix(in srgb, var(--ec-bar) 7%, transparent); }
.cp-t tbody tr.atn td { background:color-mix(in srgb, var(--color-warn) 7%, transparent); }
.cp-t tfoot td { padding:10px; border-top:1px solid var(--color-border-line); font-weight:600; background:color-mix(in srgb, var(--color-fg) 3%, var(--color-panel)); }
.cp-t .r { text-align:right; white-space:nowrap; } .cp-t .sub { color:var(--color-fg-muted); font-size:12px; }
.cp-emp { display:inline-block; padding:2px 8px; border-radius:6px; font-weight:600; background:color-mix(in srgb, var(--color-fg) 7%, transparent); white-space:nowrap; }
.cp-ok { color:var(--color-ok); font-weight:600; } .cp-warn { color:var(--color-warn); font-weight:600; } .cp-bad { color:var(--color-bad); font-weight:600; } .cp-mut { color:var(--color-fg-muted); }
.cp-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; font-size:13px; }
.cp-chip { font:inherit; background:var(--color-panel); color:var(--color-fg); border:1px solid var(--color-border-line); border-radius:99px; padding:6px 12px; cursor:pointer; min-height:32px; }
.cp-chip.on { background:var(--color-fg); color:var(--color-bg); border-color:var(--color-fg); }
.cp-tag { padding:4px 10px; border-radius:6px; font-weight:600; font-size:12px; }
.cp-tag.ok { background:color-mix(in srgb, var(--color-ok) 14%, transparent); color:var(--color-ok); }
.cp-tag.warn { background:color-mix(in srgb, var(--color-warn) 14%, transparent); color:var(--color-warn); }
.cp-acoes { display:flex; flex-wrap:wrap; gap:10px; justify-content:flex-end; align-items:center; }
.cp-btn { font:inherit; font-size:14px; font-weight:600; border-radius:8px; padding:10px 18px; min-height:42px; cursor:pointer; border:1px solid var(--color-border-line); background:var(--color-panel); color:var(--color-fg); }
.cp-btn.pri { background:var(--ec-bar); border-color:var(--ec-bar); color:var(--color-panel); }
.cp-btn.verde { background:var(--color-ok); border-color:var(--color-ok); color:var(--color-panel); }
.cp-btn.perigo { color:var(--color-bad); border-color:color-mix(in srgb, var(--color-bad) 40%, transparent); }
.cp-btn:disabled { opacity:.45; cursor:not-allowed; }
.cp-link { font:inherit; background:none; border:0; color:var(--ec-bar); cursor:pointer; padding:4px; font-weight:600; }
.cp-nota { background:var(--color-panel); border:1px solid var(--color-border-line); border-radius:10px; padding:10px 14px; font-size:13px; color:var(--color-fg-muted); }
.cp-nota b { color:var(--color-fg); }
.cp-kpis { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px; }
.cp-kpis div { background:var(--color-panel); border:1px solid var(--color-border-line); border-radius:10px; padding:12px 14px; }
.cp-kpis b { display:block; font-size:24px; } .cp-kpis span { font-size:13px; color:var(--color-fg-muted); }
dialog.cp-dlg { border:0; padding:0; border-radius:14px; width:min(1180px, 96vw); max-height:94vh; background:var(--color-panel); color:var(--color-fg); box-shadow:0 12px 40px rgba(0,0,0,.25); }
dialog.cp-dlg::backdrop { background:rgba(19,30,45,.45); }
.cp-dlg-in { display:flex; flex-wrap:wrap; max-height:94vh; }
.cp-pdf { flex:1 1 420px; min-width:0; background:color-mix(in srgb, var(--color-fg) 6%, var(--color-panel)); padding:16px; display:flex; flex-direction:column; gap:8px; }
.cp-pdf iframe { flex:1; min-height:560px; width:100%; border:1px solid var(--color-border-line); border-radius:6px; background:#fff; }
.cp-form { flex:1 1 500px; min-width:0; padding:20px 22px; display:flex; flex-direction:column; gap:14px; overflow:auto; max-height:94vh; box-sizing:border-box; }
.cp-form h3 { font-size:18px; margin:0; }
.cp-g2 { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; }
.cp-f { display:flex; flex-direction:column; gap:5px; font-size:12px; color:var(--color-fg-muted); font-weight:600; }
.cp-f input, .cp-f select, .cp-t input { font:inherit; font-size:14px; font-weight:400; color:var(--color-fg); border:1px solid var(--color-border-line); border-radius:8px; padding:8px 10px; background:var(--color-bg); width:100%; box-sizing:border-box; min-height:38px; }
.cp-f small { font-weight:400; color:var(--color-fg-muted); }
.cp-f small.ok { color:var(--color-ok); }
.cp-x { font:inherit; font-size:22px; background:none; border:0; color:var(--color-fg-muted); cursor:pointer; min-width:44px; min-height:44px; }
@container (max-width:640px) { .cp-g2, .cp-kpis { grid-template-columns:1fr; } }
`;

const st = { leitura: [], L: [], filtro: '', enviados: [], ver: 'pend' };
let IDX = {}, CAD = {}, CADCA = {}, APR = {}, NOSSOS = {}, ROOT = null, SES = null;

function empresas() {   // empresas possíveis: Microvix (portal|empresa) e Conta Azul (ca|33, ca|34)
  const out = [];
  Object.keys(IDX.emp || {}).forEach((k) => { const [p, e] = k.split('|'); out.push({ k, portal: p, emp: e, nome: nomeEmp(IDX.emp[k][0]), cnpj: IDX.emp[k][1], dest: 'mv' }); });
  if (!out.length) Object.keys(CAD.emp || {}).forEach((k) => { const [p, e] = k.split('|'); out.push({ k, portal: p, emp: e, nome: nomeEmp(CAD.emp[k]), cnpj: '', dest: 'mv' }); });
  Object.keys(CA).forEach((l) => out.push({ k: 'ca|' + l, loja: l, nome: 'Quero Celular ' + CA[l].nome, cnpj: CA[l].cnpj, dest: 'ca' }));
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
const nomeEmp = (s) => String(s || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').replace(/\s*\(\d+\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
  .toLowerCase().replace(/(^|[\s(/-])([a-zà-ú])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Sc|Rs|Pr|Adm)\b/g, (x) => x.toUpperCase());
const empDe = (k) => empresas().find((e) => e.k === k) || null;
const catNome = (pt, k) => (CAD.cat || {})[pt + '|' + k] || '';
const ccNome = (pt, k) => (CAD.cc || {})[pt + '|' + k] || '';
const fxNome = (pt, k) => (IDX.nf || {})[pt + '|' + k] || '';
const histNome = (k) => ((APR.nomes || {}).h || {})[k] || HIST_SEMENTE[k] || '';
const fornInfo = (c) => ((APR.forn || {})[c]) || ((IDX.forn || {})[c]) || null;

function sugerir(l) {
  const e = l.empK ? empDe(l.empK) : null;
  const f = fornInfo(l.forn) || {}, fi = (IDX.forn || {})[l.forn] || {};
  if (!l.nome) l.nome = fi.n || f.n || '';
  if (e && e.dest === 'mv') {
    const pk = e.k;
    if (l.h == null) l.h = f.h || ''; if (l.c == null) l.c = f.c || ''; if (l.k == null) l.k = f.k || '';
    if (l.p == null) l.p = N(f.p) || (l.parcelas.some((x) => x.linha) ? 'BOLETO' : '');
    if (l.f == null) { const ap = ((APR.fx || {})[pk]); const cont = (IDX.fx || {})[pk] || {}; l.f = ap || Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0] || ''; }
  }
  if (e && e.dest === 'ca') {
    const a = (((APR.ca || {})[e.loja] || {})[l.forn]) || {}, C = CADCA[e.loja] || { cat: [], cc: [], contas: [] };
    if (l.caCat == null) { let id = a.cat || ''; if (!id && f.k && f.pt) { const nm = N(catNome(f.pt, f.k)); const x = C.cat.find((c) => N(c[1]) === nm) || C.cat.find((c) => nm && N(c[1]).includes(nm)); id = x ? x[0] : ''; } l.caCat = id; }
    if (l.caCc == null) { const x = C.cc.find((c) => N(c[1]) === N(CA[e.loja].centro)); l.caCc = a.cc || (x ? x[0] : ''); }
    if (l.caConta == null) l.caConta = a.conta || '';
  }
  if (l.obs == null) l.obs = ((f.o ? f.o + ' ' : (l.tipo.startsWith('DANFE') ? 'NF ' : l.tipo === 'Recibo' ? 'RECIBO ' : '')) + (l.doc || '')).trim();
}
function checar(l) {
  const e = l.empK ? empDe(l.empK) : null, faltas = [];
  if (!e) faltas.push('empresa');
  if (!dig(l.forn)) faltas.push('CNPJ do fornecedor');
  if (!String(l.nome || '').trim()) faltas.push('nome do fornecedor');
  if (!l.parcelas.length || l.parcelas.some((x) => !(Number(x.valor) > 0) || !x.venc)) faltas.push('valor ou vencimento');
  if (e && e.dest === 'mv') { if (!l.doc) faltas.push('nº do documento'); ['h', 'f', 'c', 'k', 'p'].forEach((k) => { if (!l[k]) faltas.push({ h: 'histórico', f: 'conta fluxo', c: 'centro de custo', k: 'categoria', p: 'forma de pagamento' }[k]); }); }
  if (e && e.dest === 'ca') { if (!l.caCat) faltas.push('categoria'); if (!l.caConta) faltas.push('conta financeira'); }
  l.faltas = faltas;
  // já lançado?
  l.dup = '';
  const docs = ((IDX.forn || {})[dig(l.forn)] || {}).docs || [];
  if (e && e.dest === 'mv' && l.doc && docs.some((d) => d.split('|')[0] === semZeros(l.doc))) l.dup = 'Já existe no Microvix';
  const env = st.enviados.find((x) => dig(x.forn && x.forn.cnpj) === dig(l.forn) && x.doc && semZeros(x.doc) === semZeros(l.doc) && x.status !== 'erro');
  if (env) l.dup = 'Já enviado em ' + dm(String(env.em || '').slice(0, 10)) + (env.por ? ' por ' + String(env.por).split('@')[0] : '');
  l.pronto = !faltas.length && !l.dup;
  if (l.sel == null) l.sel = l.pronto;
  if (!l.pronto) l.sel = false;
}

export async function iniciarContasPagar(ses) {
  ROOT = document.getElementById('cp-root'); if (!ROOT) return;
  SES = ses;
  if (!document.getElementById('cp-css')) { const s = document.createElement('style'); s.id = 'cp-css'; s.textContent = CSS; document.head.append(s); }
  const [idx, cad, ca, apr] = await Promise.all([lerJson(doc(db, 'relatorio', 'cap', 'dados', 'indice')), lerJson(doc(db, 'relatorio', 'microvix', 'dias', '_cad')),
    lerJson(doc(db, 'relatorio', 'cap', 'dados', 'ca')), getDoc(doc(db, 'relatorio', 'cap', 'dados', 'aprendido')).then((s) => (s.exists() && s.data().v) || {}).catch(() => ({}))]);
  IDX = idx || {}; CAD = cad || {}; CADCA = ca || {}; APR = apr || {};
  NOSSOS = {}; empresas().forEach((e) => { if (e.cnpj) NOSSOS[e.cnpj] = e.k; });
  await carregarEnviados();
  render();
  setInterval(() => { if (st.enviados.some((x) => x.status === 'fila') && !document.hidden) carregarEnviados().then(render); }, 20000);
}
async function carregarEnviados() {
  try {
    const desde = new Date(Date.now() - 45 * 864e5);
    const q = await getDocs(query(collection(db, 'relatorio', 'cap', 'lancamentos'), where('atualizadoEm', '>=', desde)));
    st.enviados = q.docs.map((d) => { try { const j = JSON.parse(d.data().json || '{}'); j.id = d.id; return j; } catch (e) { return null; } }).filter(Boolean)
      .sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')));
  } catch (e) { console.warn(e); }
}

function render() {
  const temL = st.L.length > 0;
  const passo = !temL ? 1 : 2;
  const emps = [...new Set(st.L.map((l) => l.empK || ''))];
  const vis = st.L.filter((l) => !st.filtro || l.empK === st.filtro);
  const prontos = st.L.filter((l) => l.pronto).length, atn = st.L.length - prontos;
  const sel = st.L.filter((l) => l.sel), selMv = sel.filter((l) => (empDe(l.empK) || {}).dest === 'mv'), selCa = sel.filter((l) => (empDe(l.empK) || {}).dest === 'ca');
  ROOT.innerHTML = `<div class="cp">
    <div class="cp-top"><div><h2>Importar contas a pagar</h2><p>Anexe os PDFs do fornecedor. O painel lê, separa por empresa e lança na Conta Azul ou gera a planilha do Microvix.</p></div>
      <ol class="cp-steps"><li class="${passo === 1 ? 'on' : 'ok'}">1 Anexar${passo > 1 ? ' ✓' : ''}</li><li class="${passo === 2 ? 'on' : ''}">2 Conferir</li><li>3 Enviar</li></ol></div>
    <label class="cp-drop" id="cp-drop">
      <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="color:var(--ec-bar)"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 17v-6"/><path d="M9.5 13.5 12 11l2.5 2.5"/></svg>
      <b>Arraste os PDFs aqui ou clique para escolher</b><span>Boleto, DANFE, os dois juntos ou recibo. Pode mandar vários de uma vez.</span>
      <input type="file" accept="application/pdf,.pdf" multiple id="cp-arq"></label>
    ${!temL && !st.leitura.length ? `<div class="cp-dicas"><div><b>Empresa pelo CNPJ.</b> O CNPJ do destinatário diz se vai para a loja do Microvix ou para a Quero Celular (Conta Azul).</div>
      <div><b>Boleto + nota juntam sozinhos.</b> Mesmo fornecedor e mesmo valor de parcela viram um lançamento só.</div>
      <div><b>Sem duplicar.</b> Se o documento já está no Microvix ou já foi enviado daqui, ele avisa.</div></div>` : ''}
    ${st.leitura.length ? `<section><h3>Arquivos (${st.leitura.length})</h3><div class="cp-box"><table class="cp-t" data-excel="nao"><thead><tr><th style="width:42%">Arquivo</th><th style="width:22%">Encontrado</th><th style="width:16%">Empresa</th><th style="width:20%">Leitura</th></tr></thead><tbody>
      ${st.leitura.map((a) => `<tr><td>${esc(a.nome)}</td><td>${esc(a.achou || '—')}</td><td>${esc(a.emp || '—')}</td><td>${a.st === 'ok' ? '<span class="cp-ok">✓ Lido</span>' : a.st === 'erro' ? '<span class="cp-bad">✕ ' + esc(a.erro) + '</span>' : '<span class="cp-mut">' + esc(a.st) + '</span>'}</td></tr>`).join('')}
      </tbody></table></div></section>` : ''}
    ${temL ? `<section style="display:flex;flex-direction:column;gap:12px">
      <div class="cp-top" style="align-items:center"><h3 style="margin:0">Conferir antes de enviar</h3><span class="cp-mut" style="font-size:13px">Clique numa linha para abrir o PDF e corrigir.</span></div>
      <div class="cp-bar"><span class="cp-mut">Empresa:</span>
        <button class="cp-chip ${!st.filtro ? 'on' : ''}" data-f="">Todas (${st.L.length})</button>
        ${emps.map((k) => `<button class="cp-chip ${st.filtro === k ? 'on' : ''}" data-f="${esc(k)}">${esc(k ? (empDe(k) || {}).nome : 'Sem empresa')} (${st.L.filter((l) => (l.empK || '') === k).length})</button>`).join('')}
        <span style="flex:1"></span><span class="cp-tag ok">${prontos} pronto${prontos === 1 ? '' : 's'}</span>${atn ? `<span class="cp-tag warn">${atn} precisa${atn === 1 ? '' : 'm'} de atenção</span>` : ''}</div>
      <div class="cp-box"><table class="cp-t" data-excel="nao" style="min-width:1000px"><thead><tr>
        <th style="width:3%"><input type="checkbox" id="cp-todos" aria-label="Selecionar todos os prontos" ${vis.length && vis.filter((l) => l.pronto).every((l) => l.sel) ? 'checked' : ''}></th>
        <th style="width:13%">Empresa</th><th style="width:19%">Fornecedor</th><th style="width:12%">Documento</th><th style="width:11%">Vencimento</th><th style="width:9%" class="r">Valor</th>
        <th style="width:15%">Classificação</th><th style="width:8%">Destino</th><th style="width:10%">Situação</th></tr></thead><tbody>
        ${vis.map((l) => linhaHtml(l)).join('')}
      </tbody><tfoot><tr><td></td><td>${sel.length} selecionado${sel.length === 1 ? '' : 's'}</td><td></td><td></td><td></td><td class="r">${brl(sel.reduce((a, l) => a + l.total, 0))}</td><td></td><td></td><td></td></tr></tfoot></table></div>
      <div class="cp-nota"><b>Sugestões:</b> histórico, centro de custo, categoria e forma de pagamento vêm da última conta desse fornecedor no Microvix (ou do que vocês escolheram aqui); a conta fluxo, da mais usada pela empresa. Fornecedor novo fica em branco para escolher uma vez.</div>
      <div class="cp-acoes"><button class="cp-btn perigo" id="cp-limpar">Limpar tudo</button><span style="flex:1"></span>
        <button class="cp-btn verde" id="cp-xlsx" ${selMv.length ? '' : 'disabled'}>Baixar planilha para o Microvix (${selMv.length})</button>
        <button class="cp-btn pri" id="cp-ca" ${selCa.length ? '' : 'disabled'}>Enviar ${selCa.length} para a Conta Azul</button></div>
    </section>` : ''}
    ${enviadosHtml()}
  </div>`;
  ligar();
}
function classif(l) {
  const e = l.empK ? empDe(l.empK) : null; if (!e) return '<span class="cp-mut">—</span>';
  if (e.dest === 'ca') { const C = CADCA[e.loja] || { cat: [], cc: [] }; const c = (C.cat.find((x) => x[0] === l.caCat) || [])[1], cc = (C.cc.find((x) => x[0] === l.caCc) || [])[1];
    return `<div>${esc(c || 'sem categoria')}</div><div class="sub">${esc(cc || 'sem centro de custo')}</div>`; }
  return `<div>${esc(catNome(e.portal, l.k) || (l.k ? 'Categoria ' + l.k : 'sem categoria'))}</div><div class="sub">${esc(ccNome(e.portal, l.c) || (l.c ? 'Centro ' + l.c : 'sem centro'))}${l.h ? ' · hist. ' + esc(l.h) : ''}</div>`;
}
function linhaHtml(l) {
  const e = l.empK ? empDe(l.empK) : null;
  const venc = l.parcelas.length > 1 ? l.parcelas.map((x) => dm(x.venc)).join(', ') : dataBR(l.parcelas[0] && l.parcelas[0].venc);
  const sit = l.dup ? `<span class="cp-warn">${esc(l.dup)}</span>` : l.pronto ? '<span class="cp-ok">✓ Pronto</span>' : `<span class="cp-warn">! Falta ${esc(l.faltas[0])}${l.faltas.length > 1 ? ' +' + (l.faltas.length - 1) : ''}</span>`;
  return `<tr class="clic ${l.pronto ? '' : 'atn'}" data-l="${l.id}">
    <td><input type="checkbox" data-sel="${l.id}" aria-label="Selecionar" ${l.sel ? 'checked' : ''} ${l.pronto ? '' : 'disabled'}></td>
    <td>${e ? `<span class="cp-emp">${esc(e.nome)}</span>` : '<span class="cp-warn">Escolher</span>'}</td>
    <td><div style="font-weight:600">${esc(l.nome || 'Fornecedor não identificado')}</div><div class="sub">${esc(fmtCnpj(l.forn) || 'sem CNPJ')}</div></td>
    <td>${esc(l.doc ? (l.tipo.startsWith('DANFE') ? 'NF ' : '') + l.doc + (l.serie ? '/' + l.serie : '') : '—')}<div class="sub">${esc(l.tipo)}${l.parcelas.length > 1 ? ' · ' + l.parcelas.length + ' parcelas' : ''}</div></td>
    <td>${venc}</td><td class="r">${brl(l.total)}</td><td>${classif(l)}</td>
    <td>${e ? (e.dest === 'ca' ? 'Conta Azul' : 'Microvix') : '—'}</td><td>${sit}</td></tr>`;
}
const SIT = { fila: ['cp-mut', 'Na fila da Conta Azul'], ok: ['cp-ok', '✓ Criado na Conta Azul'], erro: ['cp-bad', 'Erro'], planilha: ['cp-ok', 'Planilha gerada'] };
function enviadosHtml() {
  if (!st.enviados.length) return '';
  const lista = st.enviados.filter((x) => st.ver === 'todos' || x.status === 'fila' || x.status === 'erro' || (x.status === 'planilha' && !importado(x)));
  return `<section style="display:flex;flex-direction:column;gap:10px"><div class="cp-top" style="align-items:center"><h3 style="margin:0">Enviados daqui (últimos 45 dias)</h3>
    <div class="cp-bar"><button class="cp-chip ${st.ver === 'pend' ? 'on' : ''}" data-ver="pend">Pendentes</button><button class="cp-chip ${st.ver === 'todos' ? 'on' : ''}" data-ver="todos">Todos (${st.enviados.length})</button></div></div>
    ${lista.length ? `<div class="cp-box"><table class="cp-t" style="min-width:860px"><thead><tr><th style="width:11%">Enviado em</th><th style="width:15%">Empresa</th><th style="width:22%">Fornecedor</th><th style="width:12%">Documento</th><th style="width:10%" class="r">Valor</th><th style="width:30%">Situação</th></tr></thead><tbody>
    ${lista.map((x) => { const imp = x.status === 'planilha' && importado(x); const s = imp ? ['cp-ok', '✓ Importado no Microvix'] : SIT[x.status] || ['cp-mut', x.status];
      return `<tr><td>${esc(dataBR(String(x.em || '').slice(0, 10)))}<div class="sub">${esc(String(x.por || '').split('@')[0])}</div></td><td>${esc(x.empNome || '')}</td><td>${esc((x.forn || {}).nome || '')}<div class="sub">${esc(fmtCnpj((x.forn || {}).cnpj))}</div></td>
        <td>${esc(x.doc || '—')}</td><td class="r">${brl(x.total)}</td><td><span class="${s[0]}">${esc(s[1])}</span>${x.status === 'erro' ? '<div class="sub">' + esc(x.erro || '') + '</div>' : ''}${x.status === 'planilha' && !imp ? '<div class="sub">Aparece como importado quando a fatura chegar ao Microvix (até o dia seguinte).</div>' : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<p class="cp-mut" style="margin:0;font-size:13px">Nada pendente.</p>'}</section>`;
}
const importado = (x) => { const d = ((IDX.forn || {})[dig((x.forn || {}).cnpj)] || {}).docs || []; return x.doc && d.some((k) => k.split('|')[0] === semZeros(x.doc)); };

function ligar() {
  const drop = ROOT.querySelector('#cp-drop'), inp = ROOT.querySelector('#cp-arq');
  inp.onchange = () => { if (inp.files.length) receber([...inp.files]); };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('sobre'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('sobre'); }));
  drop.addEventListener('drop', (e) => { const f = [...(e.dataTransfer.files || [])].filter((x) => /pdf$/i.test(x.name) || x.type === 'application/pdf'); if (f.length) receber(f); });
  ROOT.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { st.filtro = b.dataset.f; render(); });
  ROOT.querySelectorAll('[data-ver]').forEach((b) => b.onclick = () => { st.ver = b.dataset.ver; render(); });
  ROOT.querySelectorAll('[data-sel]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => { const l = st.L.find((x) => x.id === c.dataset.sel); l.sel = c.checked; render(); }; });
  const todos = ROOT.querySelector('#cp-todos'); if (todos) todos.onchange = () => { st.L.filter((l) => l.pronto && (!st.filtro || l.empK === st.filtro)).forEach((l) => { l.sel = todos.checked; }); render(); };
  ROOT.querySelectorAll('tr[data-l]').forEach((tr) => tr.onclick = () => abrir(st.L.find((x) => x.id === tr.dataset.l)));
  const lim = ROOT.querySelector('#cp-limpar'); if (lim) lim.onclick = () => { if (confirm('Tirar todos os PDFs desta tela? Nada foi enviado ainda.')) { st.L = []; st.leitura = []; st.filtro = ''; render(); } };
  const bx = ROOT.querySelector('#cp-xlsx'); if (bx) bx.onclick = () => planilha().catch((e) => alert(e.message || e));
  const bc = ROOT.querySelector('#cp-ca'); if (bc) bc.onclick = () => enviarCa().catch((e) => alert(e.message || e));
}

async function receber(arquivos) {
  const novos = arquivos.map((f) => ({ arq: f, nome: f.name, st: 'Na fila…' }));
  st.leitura.push(...novos); render();
  const itens = [];
  for (const a of novos) {
    a.st = 'Lendo…'; render();
    try {
      const r = await lerArquivo(a.arq, (t) => { a.st = t; render(); });
      const pecas = interpretar(r.texto, NOSSOS);
      a.pecas = pecas; a.st = 'ok';
      const tipos = { danfe: 'DANFE', boleto: 'boleto', recibo: 'Recibo', outro: 'Documento' };
      const cont = {}; pecas.forEach((p) => { cont[p.tipo] = (cont[p.tipo] || 0) + 1; });
      a.achou = Object.keys(cont).map((k) => (cont[k] > 1 ? cont[k] + ' ' : '') + tipos[k] + (cont[k] > 1 && k === 'boleto' ? 's' : '')).join(' + ') + (r.ocr ? ' (escaneado)' : '');
      const d = (pecas.find((p) => p.dest) || {}).dest; a.emp = d ? (empDe(NOSSOS[d]) || {}).nome || '' : 'não achei';
      itens.push({ arq: { nome: a.nome, url: URL.createObjectURL(a.arq) }, pecas });
    } catch (e) { console.error(e); a.st = 'erro'; a.erro = String(e.message || e).slice(0, 80); }
    render();
  }
  const L = juntar(itens);
  L.forEach((l) => { l.forn = dig(l.forn); l.empK = l.dest ? NOSSOS[l.dest] || '' : ''; sugerir(l); checar(l); });
  st.L.push(...L);
  st.L.forEach(checar);
  render();
}

// ===================== Detalhe (abrir e corrigir) =====================
function opcoes(lista, val, vazio) { return `<option value="">${esc(vazio || 'Escolher…')}</option>` + lista.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join(''); }
function abrir(l) {
  let dlg = document.getElementById('cp-dlg');
  if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'cp-dlg'; dlg.className = 'cp-dlg'; document.body.append(dlg); dlg.addEventListener('close', () => { dlg.innerHTML = ''; }); }
  const c = JSON.parse(JSON.stringify(Object.assign({}, l, { arquivos: [] }))); c.arquivos = l.arquivos;
  let arqI = 0;
  const desenhar = () => {
    const e = c.empK ? empDe(c.empK) : null;
    const emps = empresas().map((x) => [x.k, x.nome + (x.dest === 'ca' ? ' (Conta Azul)' : '')]);
    const pt = e && e.portal;
    const lista = (obj, pfx) => Object.keys(obj || {}).filter((k) => k.startsWith(pfx + '|')).map((k) => [k.split('|')[1], k.split('|')[1] + ' — ' + obj[k]]).sort((a, b) => Number(a[0]) - Number(b[0]));
    const hist = Object.assign({}, HIST_SEMENTE, (APR.nomes || {}).h || {});
    const formas = [...new Set(['BOLETO', 'CREDIARIO', 'PIX', 'TRANSFERENCIA', 'DINHEIRO', 'CARTAO'].concat(Object.values(IDX.forn || {}).map((f) => N(f.p)).filter(Boolean)))].sort();
    const C = e && e.dest === 'ca' ? (CADCA[e.loja] || { cat: [], cc: [], contas: [] }) : null;
    const f = fornInfo(c.forn);
    dlg.innerHTML = `<div class="cp-dlg-in">
      <div class="cp-pdf"><div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;align-items:center"><b>${esc(c.arquivos[arqI] ? c.arquivos[arqI].nome : 'Sem arquivo')}</b>
        ${c.arquivos.length > 1 ? `<span>${c.arquivos.map((a, i) => `<button class="cp-link" data-arq="${i}" ${i === arqI ? 'style="text-decoration:underline"' : ''}>PDF ${i + 1}</button>`).join(' ')}</span>` : ''}</div>
        ${c.arquivos[arqI] ? `<iframe src="${c.arquivos[arqI].url}" title="PDF do documento"></iframe>` : ''}
        <span class="cp-mut" style="font-size:12px">O PDF fica só nesta tela para comparar. Ele não é guardado.</span></div>
      <form class="cp-form" method="dialog">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div><h3>${esc(c.nome || 'Fornecedor não identificado')}</h3>
          <p style="margin:4px 0 0;font-size:13px" class="${c.faltas && c.faltas.length ? 'cp-warn' : 'cp-ok'}">${c.faltas && c.faltas.length ? '! Falta: ' + esc(c.faltas.join(', ')) : '✓ Tudo preenchido'}</p></div>
          <button type="button" class="cp-x" data-fechar aria-label="Fechar">×</button></div>
        <div class="cp-g2">
          <label class="cp-f">Empresa (pelo CNPJ do destinatário)<select data-c="empK">${opcoes(emps, c.empK, 'Escolher a empresa…')}</select></label>
          <label class="cp-f">Destino<input value="${e ? (e.dest === 'ca' ? 'Conta Azul' : 'Planilha do Microvix') : '—'}" disabled></label>
          <label class="cp-f">Fornecedor<input data-c="nome" value="${esc(c.nome || '')}"></label>
          <label class="cp-f">CNPJ / CPF do fornecedor<input data-c="forn" value="${esc(fmtCnpj(c.forn))}">${f ? '<small class="ok">Fornecedor conhecido: sugestões preenchidas</small>' : '<small>Fornecedor novo: escolha uma vez e o painel lembra</small>'}</label>
          <label class="cp-f">Nº do documento<input data-c="doc" value="${esc(c.doc || '')}"></label>
          <label class="cp-f">Série<input data-c="serie" value="${esc(c.serie || '')}"></label>
          <label class="cp-f">Emissão<input type="date" data-c="emissao" value="${esc(c.emissao || '')}"></label>
          <label class="cp-f">Observação<input data-c="obs" value="${esc(c.obs || '')}"></label>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px"><div style="display:flex;justify-content:space-between;align-items:center"><span class="cp-f" style="flex-direction:row">Parcelas</span><button type="button" class="cp-link" data-mais>+ Parcela</button></div>
          <table class="cp-t" data-excel="nao"><thead><tr><th style="width:8%">Nº</th><th style="width:26%">Vencimento</th><th style="width:22%">Valor</th><th style="width:38%">Linha digitável</th><th style="width:6%"></th></tr></thead><tbody>
          ${c.parcelas.map((p, i) => `<tr><td>${i + 1}/${c.parcelas.length}</td><td><input type="date" data-p="${i}" data-k="venc" value="${esc(p.venc || '')}" aria-label="Vencimento da parcela ${i + 1}"></td>
            <td><input inputmode="decimal" data-p="${i}" data-k="valor" value="${p.valor ? String(r2(p.valor).toFixed(2)).replace('.', ',') : ''}" aria-label="Valor da parcela ${i + 1}"></td>
            <td class="sub" style="font-size:11px;word-break:break-all">${esc(p.linha || '—')}</td><td><button type="button" class="cp-link" data-menos="${i}" aria-label="Tirar parcela ${i + 1}">✕</button></td></tr>`).join('')}
          </tbody></table></div>
        ${e && e.dest === 'mv' ? `<div class="cp-g2">
          <label class="cp-f">Histórico contábil (código)<input data-c="h" list="cp-hist" value="${esc(c.h || '')}"><small>${esc(histNome(c.h) || (c.h ? 'Digite também o nome uma vez: ex. 193 COMPRA DE APARELHOS NOVOS' : ''))}</small></label>
          <label class="cp-f">Conta fluxo<select data-c="f">${opcoes(lista(IDX.nf, pt), c.f)}</select></label>
          <label class="cp-f">Centro de custo<select data-c="c">${opcoes(lista(CAD.cc, pt), c.c)}</select></label>
          <label class="cp-f">Categoria financeira<select data-c="k">${opcoes(lista(CAD.cat, pt), c.k)}</select></label>
          <label class="cp-f">Forma de pagamento (texto)<input data-c="p" list="cp-formas" value="${esc(c.p || '')}"></label></div>
          <datalist id="cp-hist">${Object.keys(hist).map((k) => `<option value="${esc(k)}">${esc(hist[k])}</option>`).join('')}</datalist>
          <datalist id="cp-formas">${formas.map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist>` : ''}
        ${C ? `<div class="cp-g2">
          <label class="cp-f">Categoria (Conta Azul)<select data-c="caCat">${opcoes(C.cat.map((x) => [x[0], x[1]]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')), c.caCat)}</select></label>
          <label class="cp-f">Centro de custo (Conta Azul)<select data-c="caCc">${opcoes(C.cc.map((x) => [x[0], x[1]]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')), c.caCc, 'Sem centro de custo')}</select></label>
          <label class="cp-f">Conta financeira<select data-c="caConta">${opcoes(C.contas.map((x) => [x[0], x[1]]), c.caConta)}</select></label></div>
          ${!C.cat.length ? '<p class="cp-warn" style="margin:0;font-size:13px">Os cadastros da Conta Azul ainda não chegaram ao painel (atualizam todo dia às 6h20).</p>' : ''}` : ''}
        <div style="flex:1"></div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:flex-end;border-top:1px solid var(--color-border-line);padding:14px 0 2px;position:sticky;bottom:-20px;background:var(--color-panel);margin-bottom:-6px">
          <button type="button" class="cp-btn perigo" data-desc>Descartar este lançamento</button>
          <button type="button" class="cp-btn pri" data-salvar>Salvar</button></div>
      </form></div>`;
    dlg.querySelector('[data-fechar]').onclick = () => dlg.close();
    dlg.querySelectorAll('[data-arq]').forEach((b) => b.onclick = () => { ler(); arqI = Number(b.dataset.arq); desenhar(); });
    dlg.querySelector('[data-c="empK"]').onchange = (ev) => { ler(); c.empK = ev.target.value; ['h', 'f', 'c', 'k', 'p', 'caCat', 'caCc', 'caConta'].forEach((k) => { c[k] = null; }); sugerir(c); checar(c); desenhar(); };
    dlg.querySelector('[data-mais]').onclick = () => { ler(); c.parcelas.push({ venc: '', valor: 0, linha: '' }); desenhar(); };
    dlg.querySelectorAll('[data-menos]').forEach((b) => b.onclick = () => { ler(); c.parcelas.splice(Number(b.dataset.menos), 1); desenhar(); });
    dlg.querySelector('[data-desc]').onclick = () => { if (confirm('Tirar este lançamento da lista?')) { st.L = st.L.filter((x) => x.id !== l.id); dlg.close(); render(); } };
    dlg.querySelector('[data-salvar]').onclick = () => {
      ler();
      c.forn = dig(c.forn);
      const m = String(c.h || '').match(/^\s*(\d+)\s*[-–—:]?\s*(.*)$/); if (m) { c.h = m[1]; if (m[2] && m[2].trim().length > 2) { APR.nomes = APR.nomes || {}; APR.nomes.h = APR.nomes.h || {}; APR.nomes.h[m[1]] = m[2].trim().toUpperCase(); c.novoHist = [m[1], m[2].trim().toUpperCase()]; } }
      c.p = N(c.p);
      c.total = r2(c.parcelas.reduce((a, x) => a + (Number(x.valor) || 0), 0));
      const pos = st.L.findIndex((x) => x.id === l.id); c.sel = null; checar(c); st.L[pos] = c; dlg.close(); render();
    };
  };
  const ler = () => {
    dlg.querySelectorAll('[data-c]').forEach((i) => { if (!i.disabled) c[i.dataset.c] = i.value; });
    dlg.querySelectorAll('[data-p]').forEach((i) => { const p = c.parcelas[Number(i.dataset.p)]; if (!p) return; p[i.dataset.k] = i.dataset.k === 'valor' ? numBR(i.value) : i.value; });
  };
  checar(c); desenhar(); dlg.showModal();
}

// ===================== Saídas =====================
const quem = () => (auth.currentUser && auth.currentUser.email) || '';
const novoId = (l) => (dig(l.forn) || 'sem') + '_' + (dig(l.doc) || 'sd') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function aprender(ls) {
  const v = { forn: {}, ca: {}, fx: {}, nomes: { h: {} } };
  ls.forEach((l) => {
    const e = empDe(l.empK); if (!e || !l.forn) return;
    if (e.dest === 'mv') { v.forn[l.forn] = { n: l.nome || '', h: l.h, c: l.c, k: l.k, p: l.p, o: String(l.obs || '').replace(/[0-9][0-9.\/-]*/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60), pt: e.portal }; v.fx[e.k] = l.f; }
    if (e.dest === 'ca') { (v.ca[e.loja] = v.ca[e.loja] || {})[l.forn] = { cat: l.caCat, cc: l.caCc || '', conta: l.caConta }; }
    if (l.novoHist) v.nomes.h[l.novoHist[0]] = l.novoHist[1];
  });
  try { await setDoc(doc(db, 'relatorio', 'cap', 'dados', 'aprendido'), { v }, { merge: true });
    ['forn', 'fx'].forEach((k) => { APR[k] = Object.assign(APR[k] || {}, v[k]); }); APR.ca = APR.ca || {}; Object.keys(v.ca).forEach((lj) => { APR.ca[lj] = Object.assign(APR.ca[lj] || {}, v.ca[lj]); });
  } catch (e) { console.warn('aprendido', e); }
}
function registro(l, status) {
  const e = empDe(l.empK);
  return { id: l.idEnvio, status, em: new Date().toISOString(), por: quem(), dest: e.dest, loja: e.loja || null, portal: e.portal || null, empresa: e.emp || null, empNome: e.nome,
    forn: { cnpj: l.forn, nome: l.nome || '' }, doc: l.doc || '', serie: l.serie || '', emissao: l.emissao || '', obs: l.obs || '', total: l.total, tipo: l.tipo,
    arquivos: l.arquivos.map((a) => a.nome), parcelas: l.parcelas.map((p) => ({ venc: p.venc, valor: r2(p.valor), linha: dig(p.linha) })),
    h: l.h || null, f: l.f || null, c: l.c || null, k: l.k || null, p: l.p || null, caCat: l.caCat || null, caCc: l.caCc || null, caConta: l.caConta || null };
}
async function planilha() {
  const ls = st.L.filter((l) => l.sel && (empDe(l.empK) || {}).dest === 'mv');
  if (!ls.length) return;
  await script(XLSX_LIB); const X = window.XLSX;
  const COLS = ['Empresa', 'Fornecedor', 'Número documento', 'Série documento', 'Emissão', 'Vencimento', 'Lançamento', 'Número da parcela', 'Total de parcelas', 'Valor da fatura',
    'Observação', 'Histórico contábil', 'Conta Fluxo', 'Fatura origem importação', 'Centro de custo', 'Código Microvix', 'Forma de Pagamento', 'Categoria Financeira'];
  const porPortal = {}; ls.forEach((l) => { const e = empDe(l.empK); (porPortal[e.portal] = porPortal[e.portal] || []).push(l); });
  const dt = (s) => { if (!s) return ''; const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d, 12)); };
  const nomePortal = { 25227: 'lojas' };
  for (const pt of Object.keys(porPortal)) {
    const linhas = [];
    porPortal[pt].forEach((l) => { const e = empDe(l.empK); l.parcelas.forEach((p, i) => linhas.push([Number(e.emp), fmtCnpj(l.forn), String(l.doc), String(l.serie || ''), dt(l.emissao), dt(p.venc), dt(l.emissao),
      i + 1, l.parcelas.length, r2(p.valor), String(l.obs || '').toUpperCase(), num(l.h), num(l.f), '', num(l.c), '', N(l.p), num(l.k)])); });
    const ws = X.utils.aoa_to_sheet([COLS].concat(linhas), { cellDates: true });
    const rg = X.utils.decode_range(ws['!ref']);
    for (let r = 1; r <= rg.e.r; r++) { [4, 5, 6].forEach((cI) => { const a = ws[X.utils.encode_cell({ r, c: cI })]; if (a && a.v instanceof Date) { a.t = 'd'; a.z = 'dd/mm/yyyy'; } }); const v = ws[X.utils.encode_cell({ r, c: 9 })]; if (v) v.z = '#,##0.00'; }
    ws['!cols'] = COLS.map((c, i) => ({ wch: [8, 20, 14, 8, 11, 11, 11, 8, 8, 12, 34, 10, 10, 10, 10, 10, 16, 10][i] }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Faturas');
    X.writeFile(wb, `faturas-microvix-${nomePortal[pt] || 'portal-' + pt}-${hojeSP()}.xlsx`);
  }
  await aprender(ls);
  for (const l of ls) { l.idEnvio = novoId(l); const r = registro(l, 'planilha'); try { await setDoc(doc(db, 'relatorio', 'cap', 'lancamentos', l.idEnvio), { json: JSON.stringify(r), atualizadoEm: new Date() }); st.enviados.unshift(r); } catch (e) { console.warn(e); } }
  st.L = st.L.filter((l) => !ls.includes(l));
  render();
  alert(ls.length + ' lançamento(s) na planilha. Importe o arquivo no Microvix (faturas a pagar).');
}
const num = (v) => { const d = String(v == null ? '' : v).trim(); return /^\d+$/.test(d) ? Number(d) : d; };
async function enviarCa() {
  const ls = st.L.filter((l) => l.sel && (empDe(l.empK) || {}).dest === 'ca');
  if (!ls.length) return;
  const tot = ls.reduce((a, l) => a + l.total, 0);
  if (!confirm(`Criar ${ls.length} conta(s) a pagar na Conta Azul, total ${brl(tot)}? O envio acontece em até 10 minutos.`)) return;
  await aprender(ls);
  let ok = 0;
  for (const l of ls) {
    l.idEnvio = novoId(l); const r = registro(l, 'fila');
    try {
      await setDoc(doc(db, 'relatorio', 'cap', 'lancamentos', l.idEnvio), { json: JSON.stringify(r), atualizadoEm: new Date() });
      await setDoc(doc(db, 'relatorio', 'cap', 'fila', l.idEnvio), { json: JSON.stringify(r), atualizadoEm: new Date() });
      st.enviados.unshift(r); ok++; l.enviado = true;
    } catch (e) { console.error(e); alert('Não foi possível enviar ' + (l.nome || l.doc) + ': ' + (e.code === 'permission-denied' ? 'sem permissão de edição no Financeiro.' : e.message)); }
  }
  st.L = st.L.filter((l) => !l.enviado);
  st.ver = 'pend'; render();
  if (ok) setTimeout(() => { const s = ROOT.querySelector('.cp > section:last-child'); if (s) s.scrollIntoView({ behavior: 'smooth' }); }, 50);
}
