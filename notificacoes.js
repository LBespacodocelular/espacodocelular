// Central de notificações (28/12/2026): sininho na barra do topo com todos os avisos do usuário.
// v2 (28/12): os avisos não aparecem mais como faixa no topo; ficam só no sininho (decisão da diretoria).
// - Os avisos (descontos, PayJoy, devoluções, caixa) continuam sendo montados pela sessao.js, mas ficam escondidos:
//   o sininho lista todos, com os mesmos botões e links, mais o aviso de vencimento da senha.
// Os avisos continuam sendo montados em sessao.js; aqui só se observa o que está na tela.
import { diasRestantes, PRAZO_DIAS } from "./senha.js?v=1";

const AVISA_SENHA = 10;   // dias antes de vencer

const CSS = `
.notif-fechada,[id^="aviso-"][role="status"]{display:none!important}
.notif-sino{position:relative;border:1px solid var(--color-border-line);background:var(--color-panel);color:var(--color-fg);border-radius:999px;width:34px;height:30px;display:inline-grid;place-items:center;cursor:pointer;padding:0}
.notif-sino:hover{background:var(--color-bg)}
.notif-sino svg{width:17px;height:17px}
.notif-sino .barra-badge{position:absolute;top:-6px;right:-8px;margin:0}
.notif-painel{position:fixed;z-index:60;width:min(440px,calc(100vw - 24px));max-height:min(70vh,560px);overflow:auto;background:var(--color-panel);color:var(--color-fg);border:1px solid var(--color-border-line);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:8px}
.notif-painel h3{font-size:14px;margin:6px 8px 8px;display:flex;align-items:center;gap:8px}
.notif-painel h3 small{font-weight:400;color:var(--color-fg-muted);margin-left:auto}
.notif-x{position:sticky;border:0;background:none;color:var(--color-fg-muted);font-size:20px;line-height:1;width:28px;height:28px;border-radius:50%;cursor:pointer;padding:0}
.notif-x:hover{background:var(--color-bg);color:var(--color-fg)}
.notif-item-x{float:right;border:0;background:none;color:var(--color-fg-muted);font-size:18px;line-height:1;width:24px;height:24px;margin:-4px -6px 0 6px;border-radius:50%;cursor:pointer;padding:0}
.notif-item-x:hover{background:var(--color-panel);color:var(--color-fg)}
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
  const extras = [];   // avisos que só existem no sininho (ex.: senha)
  let repassando = false;   // clique repassado ao botão do aviso original: não fecha o painel

  const sino = document.createElement('button'); sino.type = 'button'; sino.className = 'notif-sino'; sino.innerHTML = SINO;
  sino.setAttribute('aria-label', 'Notificações'); sino.title = 'Notificações'; sino.setAttribute('aria-expanded', 'false');
  const selo = document.createElement('span'); selo.className = 'barra-badge';
  usu.prepend(sino);
  const painel = document.createElement('div'); painel.className = 'notif-painel'; painel.hidden = true; painel.setAttribute('role', 'dialog'); painel.setAttribute('aria-label', 'Notificações');
  document.body.append(painel);

  // 30/12: × em cada notificação: esconde só para este usuário/navegador, sem auditar; volta quando o texto do aviso mudar (nova notificação)
  const CH_OC = 'notif-ocultas';
  const lerOc = () => { try { return JSON.parse(localStorage.getItem(CH_OC) || '{}'); } catch (e) { return {}; } };
  const gravarOc = (o) => { try { localStorage.setItem(CH_OC, JSON.stringify(o)); } catch (e) { /* sem armazenamento: só nesta tela */ } OC = o; };
  let OC = lerOc();
  const textoDe = (el) => { const t = [...el.childNodes].find((n) => n.nodeType === 1 && n.tagName === 'SPAN'); return ((t ? t.textContent : el.textContent) || '').replace(/^⚠\s*/, '').trim(); };
  const oculto = (id, txt) => OC[id] === txt;
  const todosAvisos = () => [...document.querySelectorAll('[id^="aviso-"]')].filter((el) => el.isConnected && el.parentElement && el.closest('.notif-painel') === null && el.id !== 'aviso-' && el.getAttribute('role') === 'status');
  const avisos = () => todosAvisos().filter((el) => !oculto(el.id, textoDe(el)));

  function prepararAviso(el) {
    if (el.dataset.notif) return; el.dataset.notif = '1';
    el.classList.add('notif-fechada');   // só no sininho
    new MutationObserver(() => desenhar()).observe(el, { childList: true, subtree: true, characterData: true });
  }

  function itemDeAviso(el) {
    const it = document.createElement('div'); it.className = 'notif-item ' + (COR[el.id] || '');
    const t = [...el.childNodes].find((n) => n.nodeType === 1 && n.tagName === 'SPAN');
    const b = document.createElement('div'); b.innerHTML = `<b>${TITULO[el.id] || 'Aviso'}</b>`;
    const p = document.createElement('div'); p.textContent = (t ? t.textContent : el.textContent).replace(/^⚠\s*/, '');
    const acoes = document.createElement('div'); acoes.className = 'acoes';
    [...el.querySelectorAll('a, button')].forEach((orig) => {
      const c = document.createElement(orig.tagName === 'A' ? 'a' : 'button');
      c.textContent = orig.textContent;
      if (orig.tagName === 'A') { c.href = orig.getAttribute('href'); c.onclick = (ev) => { fechar(); if (orig.onclick && orig.onclick() === false) ev.preventDefault(); }; }
      else { c.type = 'button'; c.className = 'btn'; c.onclick = () => { repassando = true; try { orig.click(); } finally { repassando = false; } }; }
      acoes.append(c);
    });
    const x = document.createElement('button'); x.type = 'button'; x.className = 'notif-item-x'; x.textContent = '×';
    x.title = 'Tirar esta notificação (volta quando chegar uma nova)'; x.setAttribute('aria-label', 'Tirar a notificação ' + (TITULO[el.id] || ''));
    x.onclick = (ev) => { ev.stopPropagation(); const o = lerOc(); o[el.id] = textoDe(el); gravarOc(o); desenhar(); };
    it.append(x, b, p, acoes);
    return it;
  }

  function desenhar() {
    todosAvisos().forEach(prepararAviso);
    const lista = avisos();
    const n = lista.length + extras.length;
    selo.textContent = n; if (n && !selo.isConnected) sino.append(selo); if (!n) selo.remove();
    sino.title = n ? n + (n > 1 ? ' notificações' : ' notificação') : 'Sem notificações';
    if (painel.hidden) return;
    painel.innerHTML = `<h3>Notificações<small>${n ? n + (n > 1 ? ' avisos' : ' aviso') : ''}</small><button type="button" class="notif-x" aria-label="Fechar notificações" title="Fechar">×</button></h3>`;   // 30/12: X para fechar
    painel.querySelector('.notif-x').onclick = (ev) => { ev.stopPropagation(); fechar(); sino.focus(); };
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
