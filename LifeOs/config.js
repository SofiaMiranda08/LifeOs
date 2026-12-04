// Configuração pública do Life OS. Nada aqui é segredo:
// a proteção dos dados vem do login Google + regras do Firestore (firestore.rules).
window.LIFEOS_CONFIG = {
  // Firebase → Configurações do projeto → Seus apps → App da Web → firebaseConfig
  firebase: {
    apiKey: 'COLE_AQUI',
    authDomain: 'COLE_AQUI.firebaseapp.com',
    projectId: 'COLE_AQUI',
    storageBucket: 'COLE_AQUI.appspot.com',
    messagingSenderId: 'COLE_AQUI',
    appId: 'COLE_AQUI'
  },
  // único e-mail que pode entrar
  allowedEmail: 'sofiaprojetos20@gmail.com',
  // endereço do Worker da Cloudflare (ex.: 'https://life-os.SEU-SUBDOMINIO.workers.dev'). Vazio = Open Finance desligado.
  worker: ''
};
