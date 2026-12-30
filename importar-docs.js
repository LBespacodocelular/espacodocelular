// Conferência › Importar PDFs (28/12/2026): enquanto a pasta LOJAS do OneDrive não está ligada ao script de conferência,
// quem confere envia os PDFs pelo site. Pode escolher arquivos soltos ou uma pasta inteira (o caminho LOJAS/loja/mês/dia/...
// diz a loja e o dia). Cada arquivo vai para relatorio/conferencia_fila/arquivos/{sha256}: dados no documento e o conteúdo em
// base64 em .../partes/{0,1,...}. O script "Painel Espaço do Celular - Conferência" (conferenciaFila, a cada 10 min)
// faz o OCR, grava em relatorio/conferencia/dias e apaga as partes. O mesmo arquivo (mesmo conteúdo) não entra duas vezes.
import { db, auth } from "./sessao.js?v=34";
import { doc, getDoc, setDoc, collection, query, where, orderBy, limit, getDocs, getCountFromServer, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataBR = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
const N = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/ESPACO DO CELULAR|[^A-Z0-9]/g, '');
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const PORTAL = '25227';
const PARTE = 699 * 1024;              // bytes por parte (múltiplo de 3: base64 sem '=' no meio; ~930 KB, abaixo do limite de 1 MB do documento)
const MAX_ARQ = 15 * 1024 * 1024;
const MAX_FILA = 400;                  // acima disso, pede para esperar (o script lê ~40 arquivos a cada 10 min)
const COL = ['relatorio', 'conferencia_fila', 'arquivos'];
// Nomes de pasta que não batem com o cadastro do Microvix (mesma tabela do script).
const PASTAS = { BLUMENAU: '28', BLUMENAUSHOP: '23', BLUMENAUSHOPP: '23', BLUMENAUSHOPPING: '23', AVENTUREIRO: '5', JVAVENTUREIRO: '5', FLORIPA01: '10', FLORIPA1: '10', FLORIPASHOPP: '11', CURITIBA: '22', CONTINENTESHOPPING: '21', CAXIAS: '20', QUALITY: '24' };

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const sha = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function iniciarImportarDocs(ses) {
  const root = document.getElementById('ip-root'); if (!root) return;
  const email = (auth && auth.currentUser && auth.currentUser.email) || (ses && ses.user && ses.user.email) || '';
  const podeLoja = (window.lojasDoUsuario && window.lojasDoUsuario.ok) || (() => true);   // lojas restritas do usuário
  let cad = { emp: {} };
  try { const s = await getDoc(doc(db, 'relatorio', 'microvix', 'dias', '_cad')); if (s.exists()) { const j = s.data().json; cad = (typeof j === 'string' ? JSON.parse(j) : j) || cad; } } catch (e) { /* sem cadastro */ }
  const lojas = Object.keys(cad.emp || {}).filter((k) => k.startsWith(PORTAL + '|')).map((k) => ({ e: k.split('|')[1], nome: String(cad.emp[k]).replace(/^ESPA[ÇC]O DO CELULAR\s+/i, '').replace(/\s+(SC|RS|PR)$/i, '') }))
    .filter((l) => !/ADM|DEPOSITO|FRANQUEADORA|CONECT|INOVARE/i.test(l.nome)).sort((a, b) => a.nome.localeCompare(b.nome));
  const lojasSel = lojas.filter((l) => podeLoja(l.e));
  const nomeLoja = (e) => (lojas.find((l) => l.e === String(e)) || { nome: e ? 'Loja ' + e : '' }).nome;
  const lojaDaPasta = (nome) => {
    const n = N(String(nome).replace(/\(.*?\)/g, '')); if (!n) return '';
    if (PASTAS[n]) return PASTAS[n];
    const ls = lojas.filter((l) => N(l.nome) === n); if (ls.length === 1) return ls[0].e;
    const p = lojas.filter((l) => N(l.nome).startsWith(n) || n.startsWith(N(l.nome))); return p.length === 1 ? p[0].e : '';
  };
  // Caminho LOJAS/loja/mês/dia/... (ou começando na pasta da loja) -> { loja, dia }
  const lerCaminho = (c) => {
    let ps = String(c || '').split('/').filter(Boolean); ps.pop();
    const i = ps.findIndex((p) => N(p) === 'LOJAS'); if (i >= 0) ps = ps.slice(i + 1);
    for (let k = 0; k < Math.min(3, ps.length); k++) {
      const loja = lojaDaPasta(ps[k]); if (!loja) continue;
      const mes = ((ps[k + 1] || '').match(/^(\d{1,2})/) || [])[1], dm = ((ps[k + 2] || '').match(/^(\d{1,2})\D(\d{1,2})/) || []);
      if (!mes || !dm[1]) return { loja, dia: '' };
      const hj = hojeSP(); let ano = +hj.slice(0, 4); if (+mes > +hj.slice(5, 7)) ano--;
      return { loja, dia: ano + '-' + String(mes).padStart(2, '0') + '-' + String(dm[1]).padStart(2, '0') };
    }
    return { loja: '', dia: '' };
  };

  const st = { itens: [], enviando: false, loja: '', dia: '', de: '', ate: '' };
  root.innerHTML = `
    <div class="ec-card">
      <h3 class="ec-h2">Enviar PDFs para a conferência</h3>
      <p class="ec-sub">Escolha os arquivos ou uma pasta inteira (a pasta <b>LOJAS</b> ou a pasta de uma loja). Pelo caminho <b>LOJAS › loja › mês › dia</b> o site já sabe a loja e o dia; para arquivos soltos, escolha abaixo (ou deixe em branco para ler do comprovante). Arquivo repetido não é enviado de novo. A leitura (OCR) roda a cada 10 minutos e o resultado aparece em <a href="#documentos">Documentos</a>.</p>
      <div class="db-filtros fx-filtros" style="margin-top:8px">
        <label class="cd-btn ip-pick">Escolher arquivos<input type="file" id="ip-arqs" accept="application/pdf,.pdf" multiple hidden></label>
        <label class="cd-btn ip-pick">Escolher pasta<input type="file" id="ip-pasta" webkitdirectory multiple hidden></label>
        <label class="db-f">Loja (arquivos soltos)<select class="dash-select" id="ip-loja"><option value="">Pelo caminho / comprovante</option>${lojasSel.map((l) => `<option value="${l.e}">${esc(l.nome)}</option>`).join('')}</select></label>
        <label class="db-f">Dia (arquivos soltos)<input type="date" id="ip-dia" max="${hojeSP()}"></label>
        <label class="db-f">Só os dias de<input type="date" id="ip-de"></label>
        <label class="db-f">até<input type="date" id="ip-ate"></label>
      </div>
      <div id="ip-lista"></div>
    </div>
    <div class="ec-card" style="margin-top:var(--cds-gap-md)"><div class="ec-tablehead"><div><h3 class="ec-h2">Últimos envios</h3><p class="ec-sub" id="ip-resumo"></p></div><div class="ec-tablebtns"><button type="button" class="cd-btn" id="ip-atual">Atualizar</button></div></div>
      <div id="ip-fila"><p class="ec-sub">Carregando…</p></div></div>`;
  const $ = (id) => root.querySelector('#' + id);

  function onde(it) {
    const p = lerCaminho(it.caminho);
    return { loja: p.loja || st.loja, dia: p.dia || st.dia, pelo: p.loja ? 'pasta' : (st.loja ? 'escolhido' : 'comprovante') };
  }
  function desenharLista() {
    const its = st.itens.filter((it) => { const o = onde(it); return (!st.de || !o.dia || o.dia >= st.de) && (!st.ate || !o.dia || o.dia <= st.ate); });
    const env = its.filter((it) => it.sit === 'novo' || it.sit === 'erro');
    $('ip-lista').innerHTML = !st.itens.length ? '' : `
      <p style="margin:12px 0 6px"><b>${its.length}</b> PDF(s) selecionado(s)${its.length < st.itens.length ? ` (de ${st.itens.length}; fora do período escolhido ficam de fora)` : ''} ·
        ${its.filter((i) => i.sit === 'ok').length} enviado(s) · ${its.filter((i) => i.sit === 'dup').length} já enviado(s) antes · ${its.filter((i) => i.sit === 'grande').length} grande(s) demais
        <button type="button" class="cd-btn" id="ip-enviar" ${st.enviando || !env.length ? 'disabled' : ''} style="margin-left:8px">${st.enviando ? 'Enviando…' : `Enviar ${env.length} arquivo(s)`}</button></p>
      <div class="ec-tablewrap" style="min-height:0;max-height:360px"><table class="ec-table"><thead><tr><th>Arquivo</th><th>Loja</th><th>Dia</th><th>Tamanho</th><th>Situação</th></tr></thead><tbody>
      ${its.slice(0, 1000).map((it) => { const o = onde(it); return `<tr><td>${esc(it.caminho || it.nome)}</td><td>${o.loja ? esc(nomeLoja(o.loja)) : '<span class="fx-mu">do comprovante</span>'}</td><td class="nw">${o.dia ? dataBR(o.dia) : '<span class="fx-mu">do comprovante</span>'}</td>
        <td class="ec-num">${(it.file.size / 1048576).toFixed(1)} MB</td><td>${({ novo: 'a enviar', env: 'enviando…', ok: '<span style="color:var(--color-ok)">enviado</span>', dup: '<span class="fx-mu">já enviado antes</span>', grande: '<span style="color:var(--color-bad)">maior que 15 MB</span>', fora: '<span style="color:var(--color-bad)">loja sem permissão</span>', erro: '<span style="color:var(--color-bad)">' + esc(it.erro || 'erro') + '</span>' })[it.sit]}</td></tr>`; }).join('')}
      </tbody></table></div>`;
    const b = $('ip-enviar'); if (b) b.addEventListener('click', enviar);
  }
  function escolher(files) {
    st.itens = [...files].filter((f) => /\.pdf$/i.test(f.name)).map((f) => ({ file: f, nome: f.name, caminho: f.webkitRelativePath || f.name, sit: f.size > MAX_ARQ ? 'grande' : 'novo' }));
    st.itens.forEach((it) => { const o = lerCaminho(it.caminho); if (o.loja && !podeLoja(o.loja)) it.sit = 'fora'; });
    desenharLista();
  }
  async function enviar() {
    if (st.enviando) return;
    let pend = 0;
    try { pend = (await getCountFromServer(query(collection(db, ...COL), where('status', '==', 'fila')))).data().count; } catch (e) { /* segue */ }
    const lista = st.itens.filter((it) => (it.sit === 'novo' || it.sit === 'erro') && (() => { const o = onde(it); return (!st.de || !o.dia || o.dia >= st.de) && (!st.ate || !o.dia || o.dia <= st.ate); })());
    if (pend + lista.length > MAX_FILA && !confirm(`Já há ${pend} arquivo(s) esperando a leitura e você vai enviar mais ${lista.length}. A leitura faz ~240 por hora (e no máximo ~700 por dia). Enviar mesmo assim?`)) return;
    st.enviando = true; desenharLista();
    for (const it of lista) {
      it.sit = 'env'; desenharLista();
      try {
        const buf = await it.file.arrayBuffer(), id = await sha(buf), ref = doc(db, ...COL, id);
        const ex = await getDoc(ref);
        if (ex.exists() && ex.data().status !== 'erro') { it.sit = 'dup'; continue; }
        const bytes = new Uint8Array(buf), n = Math.ceil(bytes.length / PARTE), o = onde(it);
        for (let i = 0; i < n; i++) await setDoc(doc(db, ...COL, id, 'partes', String(i)), { b: b64(bytes.subarray(i * PARTE, (i + 1) * PARTE)) });
        await setDoc(ref, { nome: it.nome.slice(0, 150), caminho: it.caminho.slice(0, 300), tamanho: bytes.length, partes: n, loja: o.loja || '', dia: o.dia || '', por: email, em: serverTimestamp(), status: 'fila', tentativas: 0, erro: '' }, { merge: true });
        it.sit = 'ok';
      } catch (e) { console.error(e); it.sit = 'erro'; it.erro = /permission/i.test(String(e)) ? 'sem permissão (regras do Firestore)' : 'falhou, tente de novo'; }
    }
    st.enviando = false; desenharLista(); verFila();
  }
  async function verFila() {
    try {
      const [snap, cnt] = await Promise.all([getDocs(query(collection(db, ...COL), orderBy('em', 'desc'), limit(200))), getCountFromServer(query(collection(db, ...COL), where('status', '==', 'fila'))).catch(() => null)]);
      const rs = []; snap.forEach((s) => rs.push(Object.assign({ id: s.id }, s.data())));
      const quando = (t) => t && t.toDate ? t.toDate().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      $('ip-resumo').textContent = cnt ? `${cnt.data().count} arquivo(s) esperando a leitura (a leitura roda a cada 10 minutos, ~40 arquivos por vez).` : '';
      $('ip-fila').innerHTML = !rs.length ? '<p class="ec-sub">Nenhum envio ainda.</p>' : `<div class="ec-tablewrap" style="min-height:0;max-height:420px"><table class="ec-table"><thead><tr><th>Enviado</th><th>Por</th><th>Arquivo</th><th>Loja</th><th>Dia</th><th>Situação</th></tr></thead><tbody>
        ${rs.map((r) => { const d = r.destino ? r.destino.split('_') : []; const lj = d[1] || r.loja, dia = d[0] || r.dia;
          return `<tr><td class="nw">${quando(r.em)}</td><td>${esc(String(r.por || '').split('@')[0])}</td><td>${esc(r.caminho || r.nome)}</td><td>${lj ? esc(nomeLoja(lj)) : '—'}</td><td class="nw">${dia ? dataBR(dia) : '—'}</td>
          <td>${r.status === 'feito' ? `<span style="color:var(--color-ok)">lido</span>${r.tipos ? ' <span class="fx-mu">(' + esc(r.tipos) + ')</span>' : ''}` : r.status === 'erro' ? `<span style="color:var(--color-bad)">erro: ${esc(r.erro || '')}</span> <span class="fx-mu">(envie de novo escolhendo loja e dia)</span>` : `<span style="color:var(--color-warn)">na fila${r.tentativas ? ' (tentativa ' + r.tentativas + ')' : ''}</span>`}</td></tr>`; }).join('')}
        </tbody></table></div>`;
    } catch (e) { console.error(e); $('ip-fila').innerHTML = '<p class="ec-sub">Não foi possível ler os envios (confira as regras do Firestore: relatorio/conferencia_fila/arquivos).</p>'; }
  }

  $('ip-arqs').addEventListener('change', (ev) => escolher(ev.target.files));
  $('ip-pasta').addEventListener('change', (ev) => escolher(ev.target.files));
  $('ip-loja').addEventListener('change', (ev) => { st.loja = ev.target.value; desenharLista(); });
  $('ip-dia').addEventListener('change', (ev) => { st.dia = ev.target.value; desenharLista(); });
  $('ip-de').addEventListener('change', (ev) => { st.de = ev.target.value; desenharLista(); });
  $('ip-ate').addEventListener('change', (ev) => { st.ate = ev.target.value; desenharLista(); });
  $('ip-atual').addEventListener('click', verFila);
  verFila();
}
