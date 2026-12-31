// Perguntar aos gerentes o motivo dos descontos acima do limite (22/12/2026).
// Faturamento > Alerta de descontos: uma linha por loja com itens que VOCÊ ainda não auditou, no dia escolhido.
// "Abrir no WhatsApp" abre wa.me com a mensagem pronta (notas + link de resposta); quem envia é você, pelo seu WhatsApp.
// O link abre o app da web "Motivo dos descontos" (Apps Script separado, sem login): o gerente vê só as notas da loja dele
// naquele dia e escreve o motivo de cada uma.
// Firestore:
//   faturamento/descontos_gerentes                = { json: { lojas: { emp: { nome, fone } } } }   cadastro (quem edita o Faturamento)
//   faturamento/descontos_gerentes/envios/{dia_emp} = { json: { token, dia, emp, loja, gerente, itens: [...], em, por } }
//   faturamento/descontos_gerentes/motivos/{dia_emp} = { json: { itens: { id: { m, em, por } } } }   gravado pelo app da web
import { db, auth } from "./sessao.js?v=35";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

// Endereço do app da web "Motivo dos descontos" (Apps Script > Implantar > App da Web)
const MOTIVO_URL = 'https://script.google.com/macros/s/AKfycbyOVViyrdHmsEGyXg_kUWiq9YhzNKX4QxEpDLOYGCGmhuuNutu9TrfIcXaewWmZHlw2/exec';
const COL = ['faturamento', 'descontos_gerentes'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brl = (v) => BRL.format(v || 0);
const dm = (d) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ext = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const soDig = (t) => String(t || '').replace(/\D/g, '');
const foneWa = (t) => { let d = soDig(t); if (d.length === 10 || d.length === 11) d = '55' + d; return d.length >= 12 ? d : ''; };
const foneTxt = (t) => { let d = soDig(t); if (d.startsWith('55') && d.length > 11) d = d.slice(2); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; };
const nomeLoja = (n) => String(n || '').replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '');
const token = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, (b) => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 56]).join(''); };
const lerJson = async (...c) => { const s = await getDoc(doc(db, ...c)); return s.exists() && s.data().json ? JSON.parse(s.data().json) : null; };

let CAD = null, LOJAS = {}, diaSel = null, editando = false;
const ENV = {}, MOT = {};   // dia_emp -> envio / motivos

async function cadastro() {
  if (CAD) return CAD;
  const [c, l, u] = await Promise.all([lerJson(...COL).catch(() => null), lerJson('faturamento', 'microvix', 'dias', '_lojas').catch(() => null), lerJson('faturamento', 'microvix', 'dias', '_ucase').catch(() => null)]);
  CAD = (c && c.lojas) || {};
  LOJAS = Object.assign({}, (l && l.l) || {}, (u && u.l) || {});
  return CAD;
}
async function lerEstado(dia, emps) {
  await Promise.all(emps.map(async (e) => {
    const k = dia + '_' + e;
    if (!(k in ENV)) ENV[k] = await lerJson(...COL, 'envios', k).catch(() => null);
    MOT[k] = await lerJson(...COL, 'motivos', k).catch(() => null);   // sempre relê: a resposta pode ter chegado
  }));
}

function mensagem(g, loja, dia, itens, link) {
  const ola = g && g.nome && !/^gerente\b/i.test(g.nome) ? `Olá, ${g.nome.split(' ')[0]}! Tudo bem?` : 'Olá! Tudo bem?';   // cadastro só com "Gerente Loja" (28/12): sem nome na saudação
  const n = itens.length;
  const linhas = itens.map((i, k) => `${k + 1}) Nota ${i.nota}${i.hora ? ' · ' + i.hora : ''} · Vendedor: ${i.vendedor || '—'}\n` +
    `Produto: ${i.produto}\nTabela ${brl(i.tabela)} · Vendido ${brl(i.vendido)} · Desconto ${brl(i.desconto)} (${String(i.pct).replace('.', ',')}%)` +
    (i.fp ? `\nPagamento: ${i.fp}` : ''));
  return `${ola}\n\nNo dia ${dm(dia)}, a loja ${nomeLoja(loja)} teve ${n} ${n > 1 ? 'vendas' : 'venda'} de aparelho com desconto acima do limite:\n\n${linhas.join('\n\n')}\n\n` +
    `Informe o motivo ${n > 1 ? 'de cada desconto' : 'do desconto'} no link abaixo:\n${link}\n\n*A falta de preenchimento até o final do dia gerará vale para a loja.*\n\nObrigado!`;
}

async function render() {
  const root = $('gd-root'); if (!root) return;
  const P = window.alertaPend; if (!P) return;
  await cadastro();
  const ontem = ext(hojeSP(), -1);
  const dias = [...new Set(P.itens.map((i) => i.dia))].sort().reverse();
  if (!diaSel || !P.dias.includes(diaSel)) diaSel = dias.includes(ontem) ? ontem : (dias[0] || null);
  const ver = P.dias.includes(ontem) ? '' : ` <button type="button" class="chip" id="gd-ontem">Carregar ontem (${dm(ontem)})</button>`;
  const seletor = dias.length > 1 ? ` <label class="mu">Dia <select id="gd-dia">${dias.map((d) => `<option value="${d}" ${d === diaSel ? 'selected' : ''}>${dm(d)}</option>`).join('')}</select></label>` : '';
  const itens = P.itens.filter((i) => i.dia === diaSel);
  const porLoja = {}; itens.forEach((i) => { (porLoja[i.emp] = porLoja[i.emp] || { loja: i.loja, itens: [] }).itens.push(i); });
  const emps = Object.keys(porLoja).sort((a, b) => porLoja[a].loja.localeCompare(porLoja[b].loja, 'pt-BR'));
  if (diaSel) await lerEstado(diaSel, emps);
  const linhas = emps.map((e) => {
    const L = porLoja[e], g = CAD[e] || {}, k = diaSel + '_' + e, en = ENV[k], mo = (MOT[k] && MOT[k].itens) || {};
    const resp = L.itens.filter((i) => mo[i.id]).length, novos = en ? L.itens.filter((i) => !en.itens.some((x) => x.id === i.id)).length : 0;
    const st = !en ? '<span class="mu">não enviado</span>'
      : `enviado ${new Date(en.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` + (novos ? ` <span class="baixo">· ${novos} nova(s) depois do envio</span>` : '') +
        `<br><b class="${resp === L.itens.length ? '' : 'baixo'}">${resp} de ${L.itens.length} respondida(s)</b>`;
    const motivos = L.itens.filter((i) => mo[i.id]).map((i) => `<li>Nota ${esc(i.nota)} (${esc(i.vendedor)}, ${String(i.pct).replace('.', ',')}%): <b>${esc(mo[i.id].m)}</b> <span class="mu">${esc(mo[i.id].por || '')}</span></li>`).join('');
    return `<tr><td><b>${esc(nomeLoja(L.loja))}</b>${motivos ? `<details><summary class="mu">ver motivos</summary><ul style="margin:4px 0 0 16px;padding:0">${motivos}</ul></details>` : ''}</td>
      <td>${g.nome ? esc(g.nome) : '<span class="baixo">sem gerente</span>'}<br><span class="mu">${g.fone ? esc(foneTxt(g.fone)) : 'sem WhatsApp'}</span></td>
      <td class="num">${L.itens.length}<br><span class="mu">${brl(L.itens.reduce((a, i) => a + i.desconto, 0))}</span></td><td>${st}</td>
      <td class="nw"><button type="button" class="btn" data-gd-wa="${esc(e)}" ${foneWa(g.fone) ? '' : 'disabled title="Cadastre o WhatsApp do gerente"'}>Abrir no WhatsApp</button>
        <button type="button" class="chip" data-gd-copiar="${esc(e)}">Copiar mensagem</button></td></tr>`;
  }).join('');
  root.innerHTML = `<p style="margin:0 0 8px;font-size:14px">${diaSel ? `<b>${dm(diaSel)}</b> · ${emps.length} loja(s), ${itens.length} venda(s) para perguntar` : 'Nenhum desconto acima do limite para perguntar no período carregado.'}${seletor}${ver}
      <button type="button" class="chip" id="gd-editar">${editando ? 'Fechar cadastro de gerentes' : 'Cadastro de gerentes'}</button> <span class="mu" id="gd-msg"></span></p>` +
    (emps.length ? `<div class="tabela"><table class="al" data-excel="nao"><tr><th>Loja</th><th>Gerente</th><th class="num">Vendas</th><th>Situação</th><th></th></tr>${linhas}</table></div>` : '') +
    (editando ? editor() : '');
  ligar(porLoja);
}

function editor() {
  const emps = [...new Set([...Object.keys(LOJAS), ...Object.keys(CAD)])].sort((a, b) => nomeLoja(LOJAS[a] || a).localeCompare(nomeLoja(LOJAS[b] || b), 'pt-BR'));
  return `<div style="margin-top:12px"><p class="ajuda">Nome e WhatsApp (com DDD) do gerente de cada loja. Só quem edita o Faturamento consegue salvar.</p>
    <div class="tabela"><table class="al" data-excel="nao"><tr><th>Loja</th><th>Gerente</th><th>WhatsApp</th></tr>${emps.map((e) => `<tr><td>${esc(nomeLoja(LOJAS[e] || 'Loja ' + e))}</td>
      <td><input data-gd-nome="${esc(e)}" value="${esc((CAD[e] || {}).nome || '')}" placeholder="Nome" style="width:100%"></td>
      <td><input data-gd-fone="${esc(e)}" value="${esc(foneTxt((CAD[e] || {}).fone || ''))}" placeholder="(47) 99999-9999" inputmode="tel"></td></tr>`).join('')}</table></div>
    <p><button type="button" class="btn" id="gd-salvar">Salvar gerentes</button></p></div>`;
}

function ligar(porLoja) {
  const msg = (t) => { const m = $('gd-msg'); if (m) m.textContent = t; };
  const o = $('gd-ontem'); if (o) o.onclick = () => { $('f-periodo').value = 'ontem'; $('f-periodo').dispatchEvent(new Event('change')); };
  const s = $('gd-dia'); if (s) s.onchange = () => { diaSel = s.value; render(); };
  $('gd-editar').onclick = () => { editando = !editando; render(); };
  const sv = $('gd-salvar');
  if (sv) sv.onclick = async () => {
    const novo = {};
    document.querySelectorAll('[data-gd-nome]').forEach((i) => { const e = i.dataset.gdNome, f = soDig(document.querySelector(`[data-gd-fone="${CSS.escape(e)}"]`).value), n = i.value.trim();
      if (n || f) novo[e] = { nome: n.slice(0, 60), fone: f.slice(0, 13) }; });
    const bad = Object.entries(novo).filter(([, g]) => g.fone && !foneWa(g.fone));
    if (bad.length) { msg(`WhatsApp inválido em ${bad.length} loja(s): use DDD + número.`); return; }
    try { await setDoc(doc(db, ...COL), { json: JSON.stringify({ lojas: novo }), em: serverTimestamp(), por: (auth.currentUser || {}).email || '' }); CAD = novo; editando = false; render(); }
    catch (e) { msg('Não foi possível salvar: só quem edita o Faturamento altera o cadastro.'); }
  };
  // Prepara (ou reaproveita) o envio da loja: o mesmo link continua valendo; vendas novas do dia entram na lista.
  const preparar = (e) => {
    const L = porLoja[e], k = diaSel + '_' + e, ant = ENV[k], g = CAD[e] || {};
    const itens = [...(ant ? ant.itens.filter((x) => !L.itens.some((i) => i.id === x.id)) : []), ...L.itens];
    const en = { token: ant ? ant.token : token(), dia: diaSel, emp: e, loja: nomeLoja(L.loja), gerente: g.nome || '', itens, em: new Date().toISOString(), por: (auth.currentUser || {}).email || '' };
    const link = MOTIVO_URL + '?t=' + encodeURIComponent(k + '_' + en.token);
    return { k, en, texto: mensagem(g, L.loja, diaSel, L.itens, link) };
  };
  const gravar = async (k, en) => {
    try { await setDoc(doc(db, ...COL, 'envios', k), { json: JSON.stringify(en), em: serverTimestamp() }); ENV[k] = en; render(); }
    catch (err) { console.error(err); msg('Atenção: o envio não foi registrado e o link pode não abrir. Tente de novo.'); }
  };
  document.querySelectorAll('[data-gd-wa]').forEach((b) => { b.onclick = () => {
    const e = b.dataset.gdWa, { k, en, texto } = preparar(e);
    window.open('https://wa.me/' + foneWa((CAD[e] || {}).fone) + '?text=' + encodeURIComponent(texto), '_blank', 'noopener');
    gravar(k, en);
  }; });
  document.querySelectorAll('[data-gd-copiar]').forEach((b) => { b.onclick = async () => {
    const { k, en, texto } = preparar(b.dataset.gdCopiar);
    try { await navigator.clipboard.writeText(texto); msg('Mensagem copiada.'); } catch (err) { msg('Não foi possível copiar.'); return; }
    gravar(k, en);
  }; });
}

addEventListener('alerta-desenhado', () => { render().catch((e) => { console.error(e); const r = $('gd-root'); if (r) r.textContent = 'Não foi possível carregar o quadro dos gerentes.'; }); });
if (window.alertaPend) dispatchEvent(new Event('alerta-desenhado'));
