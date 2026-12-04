// Service worker do Life OS.
// Sempre busca a versão nova na rede (cache: 'no-cache'), e só usa a cópia guardada quando está sem internet.
// Assim o iPhone não fica preso numa versão velha. Troque o número a cada versão (igual ao APP_VERSION do index.html).
const VERSAO = 'lifeos-v2';
const ARQUIVOS = ['./', './index.html', './config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Firebase, Google e o Worker (Pluggy): nunca guardar, sempre direto pela rede
  if (/googleapis\.com|firebaseio\.com|firebaseapp\.com|workers\.dev|pluggy\.ai/.test(url.hostname)) return;
  const mesmoSite = url.origin === self.location.origin;
  const biblioteca = /gstatic\.com|fonts\.googleapis\.com/.test(url.hostname); // Firebase SDK e fontes
  if (!mesmoSite && !biblioteca) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(r => { if (r && (r.ok || r.type === 'opaque')) { const c = r.clone(); caches.open(VERSAO).then(x => x.put(req, c)); } return r; })
      .catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
