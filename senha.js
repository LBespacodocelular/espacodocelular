// Regras de senha do site (decididas em 17/12/2026):
// - mínimo de 8 caracteres, com pelo menos 1 letra minúscula, 1 maiúscula, 1 número e 1 caractere especial
//   (a mesma regra está na Política de senha do Firebase Authentication, que vale também na página de "criar/redefinir senha" do e-mail);
// - validade de 45 dias, contados da última troca (data guardada pelo próprio Firebase: passwordUpdatedAt);
// - a nova senha não pode repetir nenhuma das últimas 5.
// Quem já tinha senha não precisa trocar agora: o prazo conta da última troca, e o histórico começa no próximo login.
//
// Histórico: usuarios/{uid}/seguranca/senha = { salt, hashes: [{ h, em }], ultimaTroca }.
// Só o próprio usuário lê e grava (regra do Firestore). Guarda apenas um resumo PBKDF2-SHA256 com sal próprio,
// nunca a senha. A checagem também pega quem trocou pelo link do e-mail e voltou a uma senha antiga: no login seguinte
// o site compara a senha digitada com o histórico e, se repetir, pede uma nova.
import { firebaseConfig } from "./firebase-config.js?v=5";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

export const PRAZO_DIAS = 45;
export const HISTORICO = 5;
const DIA = 86400000;
const ITERACOES = 310000;
// Caracteres especiais aceitos pelo Firebase Authentication (- + = e espaço não contam).
export const LISTA_ESPECIAIS = '^ $ * . [ ] { } ( ) ? " ! @ # % & / \\ , > < \' : ; | _ ~ `';
const ESPECIAIS = /[\^$*.\[\]{}()?"!@#%&/\\,><':;|_~`]/;

// Lista do que falta na senha (vazia = senha aceita).
export function faltas(s) {
  const f = [];
  s = String(s || '');
  if (s.length < 8) f.push('pelo menos 8 caracteres');
  if (!/[a-z]/.test(s)) f.push('uma letra minúscula');
  if (!/[A-Z]/.test(s)) f.push('uma letra maiúscula');
  if (!/[0-9]/.test(s)) f.push('um número');
  if (!ESPECIAIS.test(s)) f.push('um caractere especial (ex.: ! @ # $ % & * ?)');
  return f;
}

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function resumo(senha, salt) {
  const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: ITERACOES }, chave, 256);
  return b64(bits);
}
const novoSal = () => b64(crypto.getRandomValues(new Uint8Array(16)));

// Data da última troca de senha, direto do Firebase Authentication (ms desde 1970), ou null se não conseguir ler.
export async function dataTroca(user) {
  try {
    const token = await user.getIdToken();
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(firebaseConfig.apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }) });
    if (!r.ok) return null;
    const j = await r.json();
    const t = j.users && j.users[0] && Number(j.users[0].passwordUpdatedAt);
    return t || null;
  } catch (e) { return null; }
}

// Dias que faltam para vencer (negativo = vencida); null se não der para saber.
export async function diasRestantes(user) {
  const t = await dataTroca(user);
  return t ? Math.floor((t + PRAZO_DIAS * DIA - Date.now()) / DIA) : null;
}

const refHist = (db, uid) => doc(db, 'usuarios', uid, 'seguranca', 'senha');

// Chamado logo depois do login, com a senha que a pessoa digitou.
// Devolve 'vencida', 'repetida' ou '' (tudo certo). Em caso de falha técnica, não bloqueia o acesso.
export async function conferirNoLogin(db, user, senha) {
  try {
    const troca = await dataTroca(user);
    const ref = refHist(db, user.uid), s = await getDoc(ref);
    if (!s.exists()) {                                            // primeiro login com a regra nova: guarda a senha atual como ponto de partida
      const salt = novoSal();
      await setDoc(ref, { salt, hashes: [{ h: await resumo(senha, salt), em: troca || Date.now() }], ultimaTroca: troca || 0 });
    } else {
      const d = s.data(), salt = d.salt, h = await resumo(senha, salt);
      const hashes = Array.isArray(d.hashes) ? d.hashes : [];
      if (troca && troca !== d.ultimaTroca) {                     // senha trocada fora do site (link do e-mail)
        const usada = hashes.some((x) => x.h === h);
        if (usada) return marcar('repetida');
        hashes.push({ h, em: troca });
        await setDoc(ref, { salt, hashes: hashes.slice(-HISTORICO), ultimaTroca: troca });
      }
    }
    if (troca && Date.now() - troca > PRAZO_DIAS * DIA) return marcar('vencida');
    sessionStorage.removeItem('senha-forcar');
    return '';
  } catch (e) { console.warn('Conferência de senha:', e); return ''; }
}
function marcar(motivo) { try { sessionStorage.setItem('senha-forcar', motivo); } catch (e) { /* ok */ } return motivo; }

// Para as páginas internas: precisa trocar a senha antes de continuar?
export async function precisaTrocar(user) {
  let m = ''; try { m = sessionStorage.getItem('senha-forcar') || ''; } catch (e) { /* ok */ }
  if (m) return m;
  const t = await dataTroca(user);
  return t && Date.now() - t > PRAZO_DIAS * DIA ? marcar('vencida') : '';
}

// Troca a senha dentro do site. atual = senha atual (pode ser vazia logo após o login, quando o Firebase dispensa).
// Lança Error com mensagem em português quando algo impede a troca.
export async function trocarSenha(db, user, atual, nova) {
  const f = faltas(nova);
  if (f.length) throw new Error('A nova senha precisa ter ' + f.join(', ') + '.');
  if (atual) {
    if (atual === nova) throw new Error('A nova senha precisa ser diferente da atual.');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, atual));
  }
  const ref = refHist(db, user.uid), s = await getDoc(ref);
  const d = s.exists() ? s.data() : {}, salt = d.salt || novoSal();
  let hashes = Array.isArray(d.hashes) ? d.hashes : [];
  if (atual && !hashes.length) hashes = [{ h: await resumo(atual, salt), em: d.ultimaTroca || Date.now() }];
  const h = await resumo(nova, salt);
  if (hashes.slice(-HISTORICO).some((x) => x.h === h)) throw new Error(`A nova senha não pode ser igual a nenhuma das suas últimas ${HISTORICO} senhas.`);
  await updatePassword(user, nova);
  const troca = (await dataTroca(user)) || Date.now();
  hashes.push({ h, em: troca });
  await setDoc(ref, { salt, hashes: hashes.slice(-HISTORICO), ultimaTroca: troca });
  try { sessionStorage.removeItem('senha-forcar'); } catch (e) { /* ok */ }
}
