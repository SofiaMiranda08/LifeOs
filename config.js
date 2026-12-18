// Configuração pública do Life OS. Nada aqui é segredo:
// a proteção dos dados vem do login Google + regras do Firestore (firestore.rules).
window.LIFEOS_CONFIG = {
  // Firebase → Configurações do projeto → Seus apps → App da Web → firebaseConfig
  firebase: {
    apiKey: 'AIzaSyAfGhQlb3L4tag63COrTXpPulH8xB06T0c',
    authDomain: 'life-os-sofia.firebaseapp.com',
    projectId: 'life-os-sofia',
    storageBucket: 'life-os-sofia.firebasestorage.app',
    messagingSenderId: '244785595599',
    appId: '1:244785595599:web:e076216111d28cfb1823ba'
  },
  // único e-mail que pode entrar
  allowedEmail: 'sofiaprojetos20@gmail.com',
  // endereço do Worker da Cloudflare (ex.: 'https://life-os.SEU-SUBDOMINIO.workers.dev'). Vazio = Open Finance desligado.
  worker: 'https://lifeos.sofiaprojetos20.workers.dev',
  // chave pública do aviso do 5º dia útil (a privada fica só na Cloudflare)
  vapid: 'BE8NZ68aRX6Kl663FGasdExFw6DMTtu55S8uT67R9celDv_v9t7eZSfTs36x3_40roCIb1MPMdStzhcGO9F-ayA'
};
