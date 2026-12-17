// api/send-push.js — Vercel Serverless Function (Node.js)
// GET  /api/send-push?publicKey=1   → { publicKey }   (VAPID public key សម្រាប់ browser subscribe)
// POST /api/send-push               → ផ្ញើ Web Push ទៅបុគ្គលិក (admin ប៉ុណ្ណោះ)
//   header: x-app-session: <token admin>   body: { employeeIds: [...], title, body, url?, tag? }
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (ឧ. mailto:you@example.com)
//   SUPABASE_URL, SUPABASE_ANON_KEY
//   SUPABASE_SERVICE_ROLE_KEY (ឬឈ្មោះចាស់ SUPABASE_SERVICE_KEY)   ← សម្ងាត់! ប្រើតែនៅ server នេះប៉ុណ្ណោះ មិនដាក់ក្នុង browser/GitHub
const webpush = require('web-push');

const MAX_RECIPIENTS = 200;
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

async function sb(path, opts, key) {
  return fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts && opts.headers) }
  });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    if (req.query && req.query.publicKey) return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY || '' });
    return res.status(404).json({ error: 'not_found' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const env = process.env;
  // ទទួលឈ្មោះអថេរជំនួស (ឧ. គម្រោងមាន SUPABASE_SERVICE_KEY ស្រាប់ សម្រាប់ bot Telegram)
  const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  const SUPABASE_ANON_KEY = env.SUPABASE_ANON_KEY || env.SUPABASE_KEY || env.SUPABASE_PUBLIC_KEY;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, SUPABASE_URL } = env;
  // បង្ហាញតែ "ឈ្មោះ" អថេរដែលខ្វះ (មិនបង្ហាញតម្លៃ) ដើម្បីងាយរកមូលហេតុ
  const missing = [];
  if (!VAPID_PUBLIC_KEY) missing.push('VAPID_PUBLIC_KEY');
  if (!VAPID_PRIVATE_KEY) missing.push('VAPID_PRIVATE_KEY');
  if (!SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SUPABASE_ANON_KEY) missing.push('SUPABASE_ANON_KEY');
  if (!SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY (ឬ SUPABASE_SERVICE_KEY)');
  if (missing.length) return res.status(500).json({ error: 'server_not_configured', missing });

  // ១) ផ្ទៀងផ្ទាត់ថាអ្នកហៅជា admin (ប្រើ session token ដូចកម្មវិធី admin)
  const token = req.headers['x-app-session'];
  if (!token) return res.status(401).json({ error: 'no_session' });
  try {
    const chk = await sb('rpc/push_is_admin', { method: 'POST', body: '{}', headers: { 'x-app-session': String(token) } }, SUPABASE_ANON_KEY);
    const ok = chk.ok && (await chk.json()) === true;
    if (!ok) return res.status(403).json({ error: 'forbidden' });
  } catch (e) {
    return res.status(502).json({ error: 'auth_check_failed' });
  }

  // ២) ពិនិត្យទិន្នន័យ
  const b = req.body || {};
  const ids = Array.isArray(b.employeeIds) ? [...new Set(b.employeeIds.map(x => String(x)))].filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ error: 'no_recipients' });
  if (ids.length > MAX_RECIPIENTS) return res.status(400).json({ error: 'too_many_recipients' });
  const payload = JSON.stringify({
    title: clip(b.title || 'ដំណឹងថ្មី', 120), body: clip(b.body, 400),
    url: clip(b.url || './employee.html', 300), tag: clip(b.tag || 'announcement', 80)
  });

  // ៣) អាន subscription របស់បុគ្គលិកទាំងនេះ (service role)
  const list = ids.map(i => '"' + i.replace(/["\\]/g, '') + '"').join(',');
  const r = await sb(`push_subscriptions?select=id,employee_id,endpoint,p256dh,auth&employee_id=in.(${encodeURIComponent(list)})`, { method: 'GET' }, SUPABASE_SERVICE_ROLE_KEY);
  if (!r.ok) return res.status(502).json({ error: 'load_subscriptions_failed' });
  const subs = await r.json();

  webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:admin@example.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

  // ៤) ផ្ញើ
  const dead = [];
  const results = [];          // សម្រាប់ debug: ម៉ាស៊ីន push + status (មិនបង្ហាញ endpoint ពេញ)
  let sent = 0, failed = 0;
  const hostOf = u => { try { return new URL(u).host; } catch (e) { return '?'; } };
  await Promise.all(subs.map(async s => {
    try {
      const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' });
      sent++;
      results.push({ id: s.id, host: hostOf(s.endpoint), ok: true, status: r && r.statusCode });
    } catch (err) {
      failed++;
      results.push({ id: s.id, host: hostOf(s.endpoint), ok: false, status: err && err.statusCode, msg: clip(err && (err.body || err.message), 120) });
      if (err && (err.statusCode === 404 || err.statusCode === 410)) dead.push(s.id);   // subscription ផុតកំណត់ → លុប
    }
  }));
  if (dead.length) {
    await sb(`push_subscriptions?id=in.(${dead.map(encodeURIComponent).join(',')})`, { method: 'DELETE' }, SUPABASE_SERVICE_ROLE_KEY).catch(() => {});
  }
  const withSub = new Set(subs.map(s => s.employee_id));
  const out = { sent, failed, removed: dead.length, recipients: ids.length, noSubscription: ids.filter(i => !withSub.has(i)).length };
  if (b.debug === true) out.results = results;          // បន្ថែម "debug": true ក្នុង body ដើម្បីមើលលម្អិតតាមឧបករណ៍
  return res.status(200).json(out);
};
