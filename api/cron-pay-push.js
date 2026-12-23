// api/cron-pay-push.js — រំលឹក Push ស្វ័យប្រវត្តិ ពេលដល់ថ្ងៃបើកប្រាក់ខែ (គ្មាន admin ចុច)
//   • ត្រូវបានហៅរៀងរាល់ថ្ងៃដោយ Vercel Cron (vercel.json) ម៉ោង 08:00 ម៉ោងកម្ពុជា
//   • គណនាថ្ងៃបើកប្រាក់ ដូចក្នុងកម្មវិធី៖ ទី១ = ថ្ងៃទី ២៥ · ទី២ = ថ្ងៃទី ១០ ខែបន្ទាប់ — ថយមុនបើជាសៅរ៍/អាទិត្យ/ថ្ងៃបុណ្យ (មិនមែនថ្ងៃដោះដូរ)
//   • បើថ្ងៃនេះជាថ្ងៃបើកប្រាក់ → ផ្ញើ Push ទៅបុគ្គលិកសកម្មទាំងអស់ + កត់ដំណឹងក្នុង announcements (ការពារស្ទួន)
//   Auth៖ header "Authorization: Bearer <CRON_SECRET>" (Vercel ដាក់ឱ្យ ពេលមានអថេរ CRON_SECRET) ឬ admin (x-app-session)
//   សាកល្បង (admin Console)៖ GET /api/cron-pay-push?dry=1   |   ?force=final&only=<employeeId>   |   ?force=advance
const webpush = require('web-push');

const SWAP_TAG = '[ដោះដូរ]';                  // ត្រូវនឹង HOLIDAY_SWAP_TAG ក្នុង script.js
const pad = n => String(n).padStart(2, '0');
const dmy = s => `${s.slice(8)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

async function sb(path, opts, key) {
  return fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    ...opts, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts && opts.headers) }
  });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const env = process.env;
  const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  const ANON = env.SUPABASE_ANON_KEY || env.SUPABASE_KEY || env.SUPABASE_PUBLIC_KEY;
  const missing = [];
  if (!env.VAPID_PUBLIC_KEY) missing.push('VAPID_PUBLIC_KEY');
  if (!env.VAPID_PRIVATE_KEY) missing.push('VAPID_PRIVATE_KEY');
  if (!env.SUPABASE_URL) missing.push('SUPABASE_URL');
  if (!SERVICE) missing.push('SUPABASE_SERVICE_ROLE_KEY (ឬ SUPABASE_SERVICE_KEY)');
  if (missing.length) return res.status(500).json({ error: 'server_not_configured', missing });

  // ---- Auth: cron secret ឬ admin session ----
  const bearer = String(req.headers.authorization || '');
  const isCron = !!env.CRON_SECRET && bearer === `Bearer ${env.CRON_SECRET}`;
  let isAdmin = false;
  if (!isCron) {
    const token = req.headers['x-app-session'];
    if (!token || !ANON) return res.status(401).json({ error: 'unauthorized' });
    try {
      const chk = await sb('rpc/push_is_admin', { method: 'POST', body: '{}', headers: { 'x-app-session': String(token) } }, ANON);
      isAdmin = chk.ok && (await chk.json()) === true;
    } catch (e) { return res.status(502).json({ error: 'auth_check_failed' }); }
    if (!isAdmin) return res.status(403).json({ error: 'forbidden' });
  }
  const q = req.query || {};
  const testing = isAdmin;                       // dry/force/only ប្រើបានតែ admin
  const dry = testing && (q.dry === '1' || q.dry === 'true');
  const force = testing ? q.force : '';          // 'advance' | 'final'
  const only = testing && q.only ? String(q.only) : '';

  // ---- ថ្ងៃនេះ (ម៉ោងកម្ពុជា UTC+7) ----
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const cur = today.slice(0, 7);
  const prev = (() => { let y = +cur.slice(0, 4), m = +cur.slice(5, 7) - 1; if (!m) { m = 12; y--; } return `${y}-${pad(m)}`; })();

  // ---- ថ្ងៃបុណ្យ (តារាង holidays) ----
  let holidays = {};
  try {
    const hr = await sb('holidays?select=date,name', { method: 'GET' }, SERVICE);
    if (hr.ok) (await hr.json()).forEach(h => { holidays[h.date] = h.name || ''; });
  } catch (e) { /* បើអានមិនបាន ប្រើតែសៅរ៍-អាទិត្យ */ }
  const isOff = iso => {
    const d = new Date(iso + 'T00:00:00Z').getUTCDay();
    return d === 0 || d === 6 || (holidays[iso] !== undefined && !String(holidays[iso]).startsWith(SWAP_TAG));
  };
  const roll = iso => { const d = new Date(iso + 'T00:00:00Z'); for (let i = 0; i < 14 && isOff(d.toISOString().slice(0, 10)); i++) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
  const p1 = roll(`${cur}-25`), p2 = roll(`${cur}-10`);

  // ---- កាលវិភាគដែល admin កំណត់ (app_kv) ----
  const sch = await sb('app_kv?select=value&key=eq.pay_schedule_v1', { method: 'GET' }, SERVICE);
  if (!sch.ok) return res.status(502).json({ error: 'load_schedule_failed' });
  let plan = ((await sch.json())[0] || {}).value || {};
  if (typeof plan === 'string') plan = JSON.parse(plan);
  const nowHM = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(11, 16);
  const next = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7);
  let due = null;
  for (const m of [prev, cur]) for (const w of [1, 2]) {
    const s = (plan[m] && plan[m][w]) || {};
    const date = s.date || roll(w === 1 ? `${m}-25` : `${next(m)}-10`);
    if (date === today && nowHM >= (s.time || '08:00')) due = { kind: w === 1 ? 'advance' : 'final', month: m };
  }
  const kind = force === 'advance' || force === 'final' ? force : (due && due.kind);
  if (!kind) return res.status(200).json({ ok: true, today, p1, p2, action: 'none' });

  const month = !force && due ? due.month : (kind === 'advance' ? cur : prev);
  const label = kind === 'advance' ? 'ប្រាក់ខែទី១ (បុរេប្រទាន)' : 'ប្រាក់ខែទី២';
  const title = `📅 ថ្ងៃនេះជាថ្ងៃបើក${label} ខែ ${month} (${dmy(today)})`;
  const body = kind === 'advance'
    ? `ក្រុមហ៊ុននឹងបើក${label} ក្នុងថ្ងៃនេះ ជូនបុគ្គលិកដែលមានសិទ្ធិ។ សូមពិនិត្យគណនីធនាគារ និងម៉ឺនុយ «ប្រាក់ខែ»។`
    : `ក្រុមហ៊ុននឹងបើក${label} ក្នុងថ្ងៃនេះ។ សូមពិនិត្យគណនីធនាគារ និងម៉ឺនុយ «ប្រាក់ខែ»។`;

  // ---- បុគ្គលិកសកម្ម + subscription ----
  const er = await sb('employees?select=id,status', { method: 'GET' }, SERVICE);
  if (!er.ok) return res.status(502).json({ error: 'load_employees_failed' });
  let ids = (await er.json()).filter(e => e.status === 'active').map(e => e.id);
  if (only) ids = ids.filter(i => i === only);
  if (!ids.length) return res.status(200).json({ ok: true, today, kind, action: 'no_employees' });

  if (dry) return res.status(200).json({ ok: true, dry: true, today, p1, p2, kind, title, recipients: ids.length });

  // ---- ការពារស្ទួន៖ key តែមួយក្នុង app_kv (ហៅរៀងរាល់ 15 នាទីក៏ផ្ញើតែម្តង) ----
  if (!only) {
    const mark = await sb('app_kv', { method: 'POST', body: JSON.stringify({ key: `pay_push_sent_${month}_${kind}`, value: { at: today } }) }, SERVICE);
    if (mark.status === 409) return res.status(200).json({ ok: true, today, kind, action: 'already_sent' });
    if (!mark.ok) return res.status(502).json({ error: 'mark_sent_failed' });
  }

  // ---- កត់ដំណឹងក្នុងកម្មវិធី ----
  await sb('announcements', { method: 'POST', body: JSON.stringify({ title, body, target_type: only ? 'employee' : 'all', target_value: only }) }, SERVICE).catch(() => {});

  // ---- ផ្ញើ Push ----
  const sr = await sb('push_subscriptions?select=id,employee_id,endpoint,p256dh,auth', { method: 'GET' }, SERVICE);
  if (!sr.ok) return res.status(502).json({ error: 'load_subscriptions_failed' });
  const idSet = new Set(ids);
  const subs = (await sr.json()).filter(s => idSet.has(s.employee_id));
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'mailto:admin@example.com', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
  const payload = JSON.stringify({ title: title.slice(0, 120), body: body.slice(0, 400), url: './employee.html', tag: `payday-${kind}-${today}` });
  const dead = [];
  let sent = 0, failed = 0;
  await Promise.all(subs.map(async s => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 43200, urgency: 'normal' }); sent++; }
    catch (err) { failed++; if (err && (err.statusCode === 404 || err.statusCode === 410)) dead.push(s.id); }
  }));
  if (dead.length) await sb(`push_subscriptions?id=in.(${dead.join(',')})`, { method: 'DELETE' }, SERVICE).catch(() => {});

  return res.status(200).json({ ok: true, today, kind, month, recipients: ids.length, devices: subs.length, sent, failed, removed: dead.length });
};
