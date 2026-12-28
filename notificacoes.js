// Central de notificações (28/12/2026): sininho na barra do topo com todos os avisos do usuário.
// - Os avisos grandes do topo (descontos, PayJoy, devoluções, caixa) ganham um "×": fecha só para este usuário e
//   só nesta sessão (sessionStorage; vale até fechar o navegador ou sair). Não audita nada: o aviso continua no sininho.
// - O sininho lista todos os avisos ativos (fechados ou não), com os mesmos botões e links, e o aviso de vencimento da senha.
// Os avisos continuam sendo montados em sessao.js; aqui só se observa o que está na tela.
import { diasRestantes, PRAZO_DIAS } from "./senha.js?v=1";

const CHAVE = 'notifFechadas';
const AVISA_SENHA = 10;   // dias antes de vencer
const lerFechadas = () => { try { return new Set(JSON.parse(sessionStorage.getItem(CHAVE) || '[]')); } catch (e) { return new Set(); } };
const gravarFechadas = (s) => { try { sessionStorage.setItem(CHAVE, JSON.stringify([...s])); } catch (e) { /* sem sessionStorage: fecha só nesta página */ } };

const CSS = `
.notif-fechada{display:none!important}
.notif-x{margin-left:4px;border:0;background:transparent;color:inherit;font-size:20px;line-height:1;padding:0 6px;cursor:pointer;opacity:.7;border-radius:6px}
.notif-x:hover{opacity:1;background:rgba(0,0,0,.08)}
.notif-sino{position:relative;border:1px solid var(--color-border-line);background:var(--color-panel);color:var(--color-fg);border-radius:999px;width:34px;height:30px;display:inline-grid;place-items:center;cursor:pointer;padding:0}
.notif-sino:hover{background:var(--color-bg)}
.notif-sino svg{width:17px;height:17px}
.notif-sino .barra-badge{position:absolute;top:-6px;right:-8px;margin:0}
.notif-painel{position:fixed;z-index:60;width:min(440px,calc(100vw - 24px));max-height:min(70vh,560px);overflow:auto;background:var(--color-panel);color:var(--color-fg);border:1px solid var(--color-border-line);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:8px}
.notif-painel h3{font-size:14px;margin:6px 8px 8px;display:flex;align-items:center;gap:8px}
.notif-painel h3 small{font-weight:400;color:var(--color-fg-muted);margin-left:auto}
.notif-item{border-radius:10px;padding:10px 12px;margin:0 0 6px;font-size:13px;line-height:1.45;border:1px solid var(--color-border-line);background:var(--color-bg)}
.notif-item .acoes{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin-top:8px}
.notif-item .acoes a{font-weight:600;color:var(--ec-bar)}
.notif-item .acoes .btn{padding:4px 9px;font-size:12px}
.notif-item .acoes .link{font-size:12px}
.notif-item.vermelho{border-left:4px solid #d93025}.notif-item.laranja{border-left:4px solid #e08a00}.notif-item.azul{border-left:4px solid #2f6f9f}
.notif-vazio{padding:18px 10px;text-align:center;color:var(--color-fg-muted);font-size:13px}
`;

const SINO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
const COR = { 'aviso-descontos': 'vermelho', 'aviso-caixa': 'vermelho', 'aviso-payjoy': 'laranja', 'aviso-devolucoes': 'azul' };
const TITULO = { 'aviso-descontos': 'Descontos acima do limite', 'aviso-payjoy': 'PayJoy', 'aviso-devolucoes': 'Devoluções', 'aviso-caixa': 'Caixa das lojas' };

export function iniciarNotificacoes(barra, usu, user) {
  if (iniciarNotificacoes.ok) return; iniciarNotificacoes.ok = true;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const fechadas = lerFechadas();
  const extras = [];   // avisos que só existem no sininho (ex.: senha)
  let repassando = false;   // clique repassado ao botão do aviso original: não fecha o painel

  const sino = document.createElement('button'); sino.type = 'button'; sino.className = 'notif-sino'; sino.innerHTML = SINO;
  sino.setAttribute('aria-label', 'Notificações'); sino.title = 'Notificações'; sino.setAttribute('aria-expanded', 'false');
  const selo = document.createElement('span'); selo.className = 'barra-badge';
  usu.prepend(sino);
  const painel = document.createElement('div'); painel.className = 'notif-painel'; painel.hidden = true; painel.setAttribute('role', 'dialog'); painel.setAttribute('aria-label', 'Notificações');
  document.body.append(painel);

  const avisos = () => [...document.querySelectorAll('[id^="aviso-"]')].filter((el) => el.isConnected && el.parentElement && el.closest('.notif-painel') === null && el.id !== 'aviso-' && el.getAttribute('role') === 'status');

  function prepararAviso(el) {
    if (el.dataset.notif) return; el.dataset.notif = '1';
    const x = document.createElement('button'); x.type = 'button'; x.className = 'notif-x'; x.textContent = '×';
    x.title = 'Tirar do topo nesta sessão (continua no sininho)'; x.setAttribute('aria-label', 'Fechar aviso');
    x.onclick = () => { fechadas.add(el.id); gravarFechadas(fechadas); el.classList.add('notif-fechada'); desenhar(); };
    el.append(x);
    if (fechadas.has(el.id)) el.classList.add('notif-fechada');
    new MutationObserver(() => desenhar()).observe(el, { childList: true, subtree: true, characterData: true });
  }

  function itemDeAviso(el) {
    const it = document.createElement('div'); it.className = 'notif-item ' + (COR[el.id] || '');
    const t = [...el.childNodes].find((n) => n.nodeType === 1 && n.tagName === 'SPAN');
    const b = document.createElement('div'); b.innerHTML = `<b>${TITULO[el.id] || 'Aviso'}</b>`;
    const p = document.createElement('div'); p.textContent = (t ? t.textContent : el.textContent).replace(/^⚠\s*/, '');
    const acoes = document.createElement('div'); acoes.className = 'acoes';
    [...el.querySelectorAll('a, button:not(.notif-x)')].forEach((orig) => {
      const c = document.createElement(orig.tagName === 'A' ? 'a' : 'button');
      c.textContent = orig.textContent;
      if (orig.tagName === 'A') { c.href = orig.getAttribute('href'); c.onclick = (ev) => { fechar(); if (orig.onclick && orig.onclick() === false) ev.preventDefault(); }; }
      else { c.type = 'button'; c.className = 'btn'; c.onclick = () => { repassando = true; try { orig.click(); } finally { repassando = false; } }; }
      acoes.append(c);
    });
    if (el.classList.contains('notif-fechada')) {
      const v = document.createElement('button'); v.type = 'button'; v.className = 'link'; v.textContent = 'Mostrar no topo de novo';
      v.onclick = () => { fechadas.delete(el.id); gravarFechadas(fechadas); el.classList.remove('notif-fechada'); desenhar(); };
      acoes.append(v);
    }
    it.append(b, p, acoes);
    return it;
  }

  function desenhar() {
    const lista = avisos();
    lista.forEach(prepararAviso);
    const n = lista.length + extras.length;
    selo.textContent = n; if (n && !selo.isConnected) sino.append(selo); if (!n) selo.remove();
    sino.title = n ? n + (n > 1 ? ' notificações' : ' notificação') : 'Sem notificações';
    if (painel.hidden) return;
    painel.innerHTML = `<h3>Notificações<small>${n ? n + (n > 1 ? ' avisos' : ' aviso') : ''}</small></h3>`;
    if (!n) { painel.insertAdjacentHTML('beforeend', '<div class="notif-vazio">Nenhuma notificação por enquanto.</div>'); return; }
    extras.forEach((e) => painel.append(e()));
    lista.forEach((el) => painel.append(itemDeAviso(el)));
    posicionar();
  }
  function posicionar() {
    const r = sino.getBoundingClientRect(), w = painel.offsetWidth || 440;
    painel.style.top = (r.bottom + 8) + 'px';
    painel.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.right - w)) + 'px';
  }
  function abrir() { painel.hidden = false; sino.setAttribute('aria-expanded', 'true'); desenhar(); posicionar(); }
  function fechar() { painel.hidden = true; sino.setAttribute('aria-expanded', 'false'); }
  sino.onclick = (ev) => { ev.stopPropagation(); painel.hidden ? abrir() : fechar(); };
  document.addEventListener('click', (ev) => { if (repassando) return; const cam = ev.composedPath ? ev.composedPath() : [ev.target]; if (!painel.hidden && !cam.includes(painel) && !cam.includes(sino)) fechar(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !painel.hidden) { fechar(); sino.focus(); } });
  addEventListener('resize', () => { if (!painel.hidden) posicionar(); });
  addEventListener('scroll', () => { if (!painel.hidden) posicionar(); }, { passive: true });

  // Os avisos entram depois (leituras do Firestore): observa o que é colocado logo abaixo da barra.
  if (barra.parentElement) new MutationObserver(() => desenhar()).observe(barra.parentElement, { childList: true });
  desenhar();

  // Aviso de vencimento da senha (só no sininho)
  if (user) diasRestantes(user).then((d) => {
    if (d == null || d > AVISA_SENHA) return;
    extras.push(() => {
      const it = document.createElement('div'); it.className = 'notif-item ' + (d <= 3 ? 'vermelho' : 'laranja');
      it.innerHTML = `<b>Senha</b><div>${d <= 0 ? 'Sua senha venceu. No próximo acesso o site vai pedir uma nova.' : `Sua senha vence em ${d} ${d === 1 ? 'dia' : 'dias'} (validade de ${PRAZO_DIAS} dias). Troque antes para não ser interrompido.`}</div><div class="acoes"><a href="./#trocar-senha">Trocar senha agora</a></div>`;
      return it;
    });
    desenhar();
  }).catch(() => {});
}
