// Life OS · Worker do Open Finance (Cloudflare Workers)
// Conversa com a API da Pluggy usando o segredo guardado na Cloudflare e entrega o extrato
// somente para a dona do app (token do Firebase conferido aqui). Somente leitura: nunca move dinheiro.
//
// Variáveis (wrangler.toml → [vars]): FIREBASE_PROJECT_ID, ALLOWED_EMAIL, ALLOWED_ORIGIN, PLUGGY_CLIENT_ID, PLUGGY_ITEM_ID
// Segredos (Cloudflare → Configurações → Variáveis → Secret): PLUGGY_CLIENT_SECRET, VAPID_PRIVATE

import { pushSave, pushTest, pushDaily, pushReady } from './push.js';

const PLUGGY = 'https://api.pluggy.ai';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache = { keys: null, exp: 0 };
let apiKeyCache = { key: null, exp: 0 };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    try {
      if (url.pathname === '/' || url.pathname === '') return json({ ok: true, service: 'life-os-pluggy', aviso: pushReady(env) }, 200, cors);
      if (url.pathname === '/push/save' || url.pathname === '/push/test') {
        if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
        const c = await verifyFirebaseToken(request, env);
        if (!c) return json({ error: 'unauthorized' }, 401, cors);
        if (!pushReady(env)) return json({ error: 'push_not_ready', message: 'Falta configurar o aviso na Cloudflare (VAPID_PRIVATE).' }, 503, cors);
        const r = url.pathname === '/push/save' ? await pushSave(env, await request.json()) : await pushTest(env);
        return json(r, r.error ? 400 : 200, cors);
      }
      if (url.pathname !== '/sync') return json({ error: 'not_found' }, 404, cors);
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, cors);

      const claims = await verifyFirebaseToken(request, env);
      if (!claims) return json({ error: 'unauthorized' }, 401, cors);
      if (!env.PLUGGY_CLIENT_SECRET) return json({ error: 'missing_secret', message: 'PLUGGY_CLIENT_SECRET não configurado na Cloudflare.' }, 500, cors);
      if (!env.PLUGGY_ITEM_ID) return json({ error: 'missing_item', message: 'PLUGGY_ITEM_ID não configurado.' }, 500, cors);

      const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') || '') ? url.searchParams.get('from') : daysAgo(35);
      const data = await syncPluggy(env, from);
      return json(data, 200, cors);
    } catch (e) {
      const status = e && e.status ? 502 : 500;
      return json({ error: status === 502 ? 'pluggy_error' : 'internal_error', message: String(e && e.message || e) }, status, cors);
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(pushDaily(env)); }
};

// ---------- CORS ----------
function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGIN || '').replace(/\/$/, '');
  return {
    'Access-Control-Allow-Origin': origin === allowed ? allowed : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// ---------- Token do Firebase (RS256) ----------
function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlJson(s) { return JSON.parse(new TextDecoder().decode(b64urlToBytes(s))); }

async function getJwks() {
  if (jwksCache.keys && Date.now() < jwksCache.exp) return jwksCache.keys;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new Error('jwks ' + r.status);
  const body = await r.json();
  const m = /max-age=(\d+)/.exec(r.headers.get('Cache-Control') || '');
  jwksCache = { keys: body.keys || [], exp: Date.now() + (m ? +m[1] * 1000 : 3600_000) };
  return jwksCache.keys;
}

async function verifyFirebaseToken(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const m = /^Bearer\s+(.+)$/.exec(auth);
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try { header = b64urlJson(parts[0]); payload = b64urlJson(parts[1]); } catch { return null; }
  if (header.alg !== 'RS256' || !header.kid) return null;

  const keys = await getJwks();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return null;

  const now = Math.floor(Date.now() / 1000);
  const proj = env.FIREBASE_PROJECT_ID;
  if (payload.aud !== proj) return null;
  if (payload.iss !== 'https://securetoken.google.com/' + proj) return null;
  if (!payload.exp || payload.exp < now) return null;
  if (payload.iat && payload.iat > now + 300) return null;
  if (!payload.sub) return null;
  if (env.ALLOWED_EMAIL) {
    if (String(payload.email || '').toLowerCase() !== String(env.ALLOWED_EMAIL).toLowerCase()) return null;
    if (payload.email_verified !== true) return null;
  }
  return payload;
}

// ---------- Pluggy ----------
async function pluggyKey(env) {
  if (apiKeyCache.key && Date.now() < apiKeyCache.exp) return apiKeyCache.key;
  const r = await fetch(PLUGGY + '/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: env.PLUGGY_CLIENT_ID, clientSecret: env.PLUGGY_CLIENT_SECRET })
  });
  if (!r.ok) { const e = new Error('Pluggy /auth ' + r.status); e.status = r.status; throw e; }
  const { apiKey } = await r.json();
  apiKeyCache = { key: apiKey, exp: Date.now() + 90 * 60 * 1000 };
  return apiKey;
}
async function pget(env, path, optional = false) {
  const key = await pluggyKey(env);
  const r = await fetch(path.startsWith('http') ? path : PLUGGY + path, { headers: { 'X-API-KEY': key, 'Accept': 'application/json' } });
  if (r.status === 401) apiKeyCache = { key: null, exp: 0 };
  if (!r.ok) {
    if (optional) return null;
    let det = ''; try { const b = await r.json(); det = (b && (b.message || b.code)) ? ': ' + String(b.message || b.code).slice(0, 200) : ''; } catch (_) {}
    const e = new Error('Pluggy ' + path.split('?')[0] + ' ' + r.status + det); e.status = r.status; throw e;
  }
  return r.json();
}

async function syncPluggy(env, from) {
  const itemId = env.PLUGGY_ITEM_ID;
  const item = await pget(env, `/items/${itemId}`);
  const accRes = await pget(env, `/accounts?itemId=${itemId}`);
  const all = (accRes && accRes.results) || [];
  const bankAccs = all.filter(a => a.type === 'BANK');
  const cards = all.filter(a => a.type === 'CREDIT');
  const invRes = await pget(env, `/investments?itemId=${itemId}`, true); // pode não vir: opcional
  const investments = ((invRes && invRes.results) || []).map(i => ({ id: i.id, name: i.name, type: i.type, subtype: i.subtype, balance: i.balance, date: i.date }));

  const transactions = [];
  for (const acc of bankAccs) {
    for (const t of await listTransactions(env, acc.id, from)) {
      if (t.status === 'PENDING') continue;
      transactions.push(normalize(t, acc));
    }
  }
  transactions.sort((a, b) => b.date.localeCompare(a.date) || String(b.time).localeCompare(String(a.time)));

  return {
    item: {
      status: item.status,
      executionStatus: item.executionStatus,
      lastUpdatedAt: item.lastUpdatedAt || null,
      nextAutoSyncAt: item.nextAutoSyncAt || null,
      consentExpiresAt: item.consentExpiresAt || (item.consent && item.consent.expiresAt) || null,
      connector: item.connector ? { name: item.connector.name, imageUrl: item.connector.imageUrl || null, primaryColor: item.connector.primaryColor || null } : null
    },
    accounts: bankAccs.map(a => ({ id: a.id, name: a.name, number: a.number, subtype: a.subtype, balance: a.balance, currencyCode: a.currencyCode })),
    // cartão com limite 0 (cartão de débito virtual) fica de fora
    cards: cards.filter(c => !(c.creditData && Number(c.creditData.creditLimit) === 0)).map(c => ({ id: c.id, name: c.name, number: c.number, balance: c.balance, limit: c.creditData ? c.creditData.creditLimit : null, available: c.creditData ? c.creditData.availableCreditLimit : null, dueDate: c.creditData ? c.creditData.balanceDueDate : null })),
    // para o app explicar quando o cartão não vem: quantas contas de crédito o banco mandou (com e sem limite)
    cardsSeen: cards.length,
    investments,
    from,
    transactions
  };
}

async function listTransactions(env, accountId, from) {
  const out = [];
  // API v2 da Pluggy: filtro de data é dateFrom; a paginação vem em "next" como query string pronta (?accountId=...&after=...)
  let url = `/v2/transactions?accountId=${encodeURIComponent(accountId)}&dateFrom=${from}`;
  for (let i = 0; i < 20 && url; i++) {
    const res = await pget(env, url);
    out.push(...((res && res.results) || []));
    const next = res && res.next;
    if (!next) break;
    const s = String(next);
    url = s.startsWith('http') || s.startsWith('/') ? s : s.startsWith('?') ? '/v2/transactions' + s : `/v2/transactions?accountId=${encodeURIComponent(accountId)}&dateFrom=${from}&after=${encodeURIComponent(s)}`;
  }
  return out;
}

// ---------- normalização ----------
const TZ = 'America/Sao_Paulo';
function localDate(iso) {
  if (!iso) return '';
  if (/T00:00:00(\.000)?Z$/.test(iso)) return iso.slice(0, 10); // só data
  const d = new Date(iso);
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = t => p.find(x => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
// hora local (HH:MM). Vazio quando o banco manda só a data (meia-noite).
function localTime(iso) {
  const s = String(iso || '');
  if (!/T\d{2}:\d{2}/.test(s) || /T00:00:00(\.000)?Z$/.test(s)) return '';
  const d = new Date(s); if (isNaN(d)) return '';
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return hm === '00:00' ? '' : hm;
}
// 'CPF' | 'CNPJ' | '' (o número em si nunca sai do Worker)
function docType(o) {
  const d = o && o.documentNumber; if (!d) return '';
  const ty = String(d.type || '').toUpperCase(); if (ty === 'CPF' || ty === 'CNPJ') return ty;
  const n = String(d.value || '').replace(/\D/g, '');
  return n.length === 11 ? 'CPF' : n.length === 14 ? 'CNPJ' : '';
}
function cleanName(s) {
  return String(s || '')
    .replace(/^\s*(pix|transfer[eê]ncia|ted|doc)\s*(enviad[oa]|recebid[oa]|realizad[oa])?\s*[-–:]?\s*/i, '')
    .replace(/\s+/g, ' ').trim();
}
function normalize(t, acc) {
  const amount = Number(t.amount) || 0;
  const v = t.type === 'DEBIT' ? -Math.abs(amount) : t.type === 'CREDIT' ? Math.abs(amount) : amount;
  const desc = String(t.description || t.descriptionRaw || '');
  const isPix = t.operationType === 'PIX' || /\bpix\b/i.test(desc);
  let hist;
  if (/aplica/i.test(desc)) hist = 'Aplicação';
  else if (/resgate/i.test(desc)) hist = 'Resgate';
  else if (isPix) hist = v < 0 ? 'Pix enviado' : 'Pix recebido';
  else hist = v < 0 ? 'Saída' : 'Entrada';
  const pd = t.paymentData || {};
  const other = v < 0 ? pd.receiver : pd.payer;
  const merchant = (t.merchant && (t.merchant.name || t.merchant.businessName)) || '';
  // nunca usa o número do CPF/CNPJ como nome
  let name = (other && other.name) || merchant || cleanName(desc) || desc;
  name = String(name).trim();
  return { h: 'p' + t.id, date: localDate(t.date), time: localTime(t.date), hist, name, desc, v: Math.round(v * 100) / 100, cat: t.category || null, acc: acc.id, doc: docType(other), merchant: String(merchant).trim(), raw: String(t.description || '') };
}

function daysAgo(n) {
  const d = new Date(Date.now() - n * 864e5);
  return localDate(d.toISOString());
}
