// Configuração do Firebase do site (pode ficar pública: a segurança vem das regras do Firestore).
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";

export const firebaseConfig = {
  apiKey: "AIzaSyAdPmjVMooSg_DN548X6wtOmSD45AqUojE",
  authDomain: "espacodocelular.firebaseapp.com",
  projectId: "espacodocelular",
  storageBucket: "espacodocelular.firebasestorage.app",
  messagingSenderId: "22312666524",
  appId: "1:22312666524:web:195f7e3533985d7af37459"
};

// Único administrador (o mesmo e-mail está escrito em firestore.rules).
export const ADMIN_EMAIL = "informatica@espacodocelular.com.br";

export const SDK = "https://www.gstatic.com/firebasejs/13.5.0";

export const app = initializeApp(firebaseConfig);
