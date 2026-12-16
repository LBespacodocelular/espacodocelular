// Lê a planilha de saldos do Santander (.xlsx, aba "Saldos": data em B1, contas na coluna A e saldos na B).
// Leitor próprio de .xlsx (zip + XML), sem biblioteca externa. Nada sai do navegador até clicar em Publicar.

async function abrirZip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let fim = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error('o arquivo não é uma planilha .xlsx.');
  const n = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const ent = {}, dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true);
    const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    ent[dec.decode(u8.subarray(p + 46, p + 46 + ln))] = { metodo, tam, off };
    p += 46 + ln + le + lc;
  }
  return async (nome) => {
    const e = ent[nome]; if (!e) return null;
    const ini = e.off + 30 + v.getUint16(e.off + 26, true) + v.getUint16(e.off + 28, true);
    const dados = u8.slice(ini, ini + e.tam);
    if (e.metodo === 0) return dec.decode(dados);
    const s = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(s).text();
  };
}

const xml = (t) => new DOMParser().parseFromString(t, 'application/xml');
const tags = (no, nome) => Array.from(no.getElementsByTagName(nome));
const r2 = (x) => Math.round(x * 100) / 100;
const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;

// Converte o valor de uma célula em data AAAA-MM-DD (número de série do Excel ou texto dd/mm/aaaa).
function data(v) {
  if (typeof v === 'number' && v > 30000 && v < 80000) return iso(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000));
  const m = String(v || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim()) ? String(v).trim() : '';
}
function numero(v) {
  if (typeof v === 'number') return v;
  let s = String(v || '').replace(/R\$|\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// Devolve { erros, avisos, saldos: [{conta, saldo, data}], data, total }.
export async function lerSaldosXlsx(buf) {
  const erros = [], avisos = [];
  let ler;
  try { ler = await abrirZip(buf); } catch (e) { return { erros: ['Não consegui abrir: ' + e.message], avisos, saldos: [] }; }
  const wb = xml(await ler('xl/workbook.xml') || '');
  const aba = tags(wb, 'sheet').find((s) => s.getAttribute('name').trim().toLowerCase() === 'saldos');
  if (!aba) return { erros: ['A planilha precisa ter a aba "Saldos".'], avisos, saldos: [] };
  const rid = aba.getAttribute('r:id') || aba.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const rel = tags(xml(await ler('xl/_rels/workbook.xml.rels') || ''), 'Relationship').find((r) => r.getAttribute('Id') === rid);
  let alvo = rel ? rel.getAttribute('Target') : 'worksheets/sheet1.xml';
  alvo = alvo.startsWith('/') ? alvo.slice(1) : 'xl/' + alvo;
  const ss = tags(xml(await ler('xl/sharedStrings.xml') || '<sst/>'), 'si').map((si) => tags(si, 't').map((t) => t.textContent).join(''));
  const cel = {};
  tags(xml(await ler(alvo) || ''), 'c').forEach((c) => {
    const ref = c.getAttribute('r'), t = c.getAttribute('t'), vn = c.getElementsByTagName('v')[0];
    let v = vn ? vn.textContent : null;
    if (t === 's') v = ss[Number(v)];
    else if (t === 'inlineStr') v = tags(c, 't').map((x) => x.textContent).join('');
    else if (t === 'str' || t === 'b' || t === 'e') v = v;
    else if (v !== null && v !== '') v = Number(v);
    cel[ref] = v;
  });
  const dia = data(cel.B1);
  if (!dia) erros.push('Preencha a data dos saldos na célula B1 (ex.: 16/12/2026).');
  const saldos = [], vistas = new Set();
  for (let lin = 3; lin < 500; lin++) {
    const conta = String(cel['A' + lin] ?? '').trim();
    if (!conta) continue;
    if (/^total$/i.test(conta)) break;
    if (/^preencha/i.test(conta)) break;
    if (/^conta$/i.test(conta)) continue; // cabeçalho
    const v = numero(cel['B' + lin]);
    if (v === null) { erros.push(`${conta}: saldo vazio.`); continue; }
    if (Number.isNaN(v)) { erros.push(`${conta}: saldo "${cel['B' + lin]}" não é um número.`); continue; }
    if (vistas.has(conta.toLowerCase())) { erros.push(`${conta}: conta repetida.`); continue; }
    vistas.add(conta.toLowerCase());
    if (v < 0) avisos.push(`${conta}: saldo negativo.`);
    saldos.push({ conta, saldo: String(r2(v)), data: dia });
  }
  if (!saldos.length) erros.push('Nenhuma conta encontrada (contas na coluna A a partir da linha 3, saldos na coluna B).');
  const total = r2(saldos.reduce((s, x) => s + Number(x.saldo), 0));
  return { erros, avisos, saldos, data: dia, total };
}
