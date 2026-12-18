// Life OS · aviso do 5º dia útil (Web Push)
// O app manda para cá, já prontos, os avisos dos próximos meses (dia + texto) e a inscrição de notificação do iPhone.
// Todo dia às 08:00 (Brasília) o Worker confere se hoje é dia de algum aviso e envia.
// Segredo (Cloudflare → Variáveis → Secret): VAPID_PRIVATE. Variável pública: VAPID_PUBLIC. KV: PUSH.

const enc = new TextEncoder();
const b64u = b => { let s = ''; new Uint8Array(b).forEach(x => s += String.fromCharCode(x)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const r = atob(s); const o = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; };
const cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0); const o = new Uint8Array(n); let p = 0; a.forEach(x => { o.set(x, p); p += x.length; }); return o; };

async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}

// Criptografia aes128gcm (RFC 8291)
async function encrypt(sub, text) {
  const uaPub = unb64u(sub.keys.p256dh); const auth = unb64u(sub.keys.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

async function vapidAuth(env, endpoint) {
  const pub = unb64u(env.VAPID_PUBLIC);
  const jwk = { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://sofiamiranda08.github.io/LifeOs/' })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

export async function sendPush(env, sub, msg) {
  const body = await encrypt(sub, JSON.stringify(msg));
  const r = await fetch(sub.endpoint, { method: 'POST', headers: { 'Authorization': await vapidAuth(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'TTL': '86400', 'Urgency': 'high' }, body });
  return r.status;
}

export function pushReady(env) { return !!(env.PUSH && env.VAPID_PUBLIC && env.VAPID_PRIVATE); }

const okSub = s => s && typeof s.endpoint === 'string' && /^https:\/\//.test(s.endpoint) && s.keys && s.keys.p256dh && s.keys.auth;
const okAviso = a => a && /^\d{4}-\d{2}-\d{2}$/.test(a.dia) && typeof a.titulo === 'string' && typeof a.texto === 'string';

export async function pushSave(env, body) {
  if (!okSub(body.sub)) return { error: 'bad_sub' };
  const avisos = (Array.isArray(body.avisos) ? body.avisos : []).filter(okAviso).slice(0, 6).map(a => ({ dia: a.dia, titulo: a.titulo.slice(0, 80), texto: a.texto.slice(0, 400) }));
  const old = JSON.parse((await env.PUSH.get('u')) || '{}');
  await env.PUSH.put('u', JSON.stringify({ sub: body.sub, avisos, enviados: (old.enviados || []).slice(-12), at: new Date().toISOString() }));
  return { ok: true, avisos: avisos.length };
}

export async function pushTest(env) {
  const d = JSON.parse((await env.PUSH.get('u')) || '{}');
  if (!okSub(d.sub)) return { error: 'no_sub' };
  const a = (d.avisos || [])[0];
  const st = await sendPush(env, d.sub, { title: 'Life OS: teste do aviso', body: a ? `Próximo aviso em ${a.dia.split('-').reverse().join('/')}: ${a.texto}` : 'Os avisos estão funcionando.', url: './#financeiro' });
  return { ok: st >= 200 && st < 300, status: st };
}

function hojeBrasilia() { return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); }

export async function pushDaily(env) {
  if (!pushReady(env)) return;
  const d = JSON.parse((await env.PUSH.get('u')) || '{}');
  if (!okSub(d.sub)) return;
  const hoje = hojeBrasilia(); const enviados = d.enviados || [];
  const a = (d.avisos || []).find(x => x.dia === hoje);
  if (!a || enviados.includes(hoje)) return;
  const st = await sendPush(env, d.sub, { title: a.titulo, body: a.texto, url: './#financeiro' });
  if (st === 404 || st === 410) { delete d.sub; }
  else if (st >= 200 && st < 300) enviados.push(hoje);
  await env.PUSH.put('u', JSON.stringify({ ...d, enviados: enviados.slice(-12) }));
}
