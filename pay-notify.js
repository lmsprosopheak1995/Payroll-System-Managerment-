// ===========================================================================
// pay-notify.js — ពេលសម្គាល់ថា «បានបើកប្រាក់ខែ» ក្នុងផ្ទាំងបើកប្រាក់ខែតាមធនាគារ → ផ្ញើដំណឹងទៅបុគ្គលិកនោះ
// - ដំណឹងចូលតារាង announcements (target_type = 'employee') → បុគ្គលិកឃើញក្នុង «ដំណឹង» + ស្លាក + ប្រអប់ browser (បើបើក)
// - ក៏ផ្ញើ Web Push ទៅទូរស័ព្ទ (ទោះបិទកម្មវិធី) តាម /api/send-push (push-setup.sql + VAPID)
// - ខ្លឹមសារទូទៅ មិនបង្ហាញទឹកប្រាក់/លេខគណនី (តារាង announcements បុគ្គលិកអានបានទាំងអស់ តែតម្រងនៅខាង client)
// - មិនផ្ញើស្ទួន (ពិនិត្យតារាងមុន) · មានប្រអប់បើក/បិទ ក្នុងផ្ទាំងបើកប្រាក់ (លំនាំដើម បើក)
// ត្រូវផ្ទុកក្រោយ bank-pay.js (window.onBankPaid ត្រូវបានហៅដោយ bank-pay.js)
// ===========================================================================
(function () {
  'use strict';
  const ON_KEY = 'pay_notify_on_v1';
  const isOn = () => localStorage.getItem(ON_KEY) !== '0';
  const setOn = v => localStorage.setItem(ON_KEY, v ? '1' : '0');
  const dmy = s => (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) ? s.slice(8) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : (s || '');
  const KIND = { advance: 'ប្រាក់ខែទី១ (បុរេប្រទាន)', final: 'ប្រាក់ខែទី២' };

  function message(month, kind, dateISO) {
    const label = KIND[kind] || 'ប្រាក់ខែ';
    return {
      title: `💵 ${label} ខែ ${month} ត្រូវបានបើកហើយ`,
      body: `ក្រុមហ៊ុនបានផ្ទេរ${label} ខែ ${month} ជូនអ្នកហើយ (ថ្ងៃ ${dmy(dateISO)})។\nសូមពិនិត្យគណនីធនាគាររបស់អ្នក ឬមើលព័ត៌មានលម្អិតក្នុងម៉ឺនុយ «ប្រាក់ខែ»។ បើមានបញ្ហា សូមទាក់ទងផ្នែកធនធានមនុស្ស។`
    };
  }

  async function notify({ month, kind, paid_at, employeeIds }) {
    if (!isOn() || !employeeIds || !employeeIds.length) return;
    const local = paid_at ? new Date(paid_at) : new Date();
    const dateISO = isNaN(local) ? todayStr() : local.toLocaleString('sv-SE', { timeZone: 'Asia/Phnom_Penh' }).slice(0, 10);
    const { title, body } = message(month, kind, dateISO);
    try {
      // មិនផ្ញើស្ទួន៖ រកដំណឹងដូចគ្នា (ចំណងជើងដូចគ្នា) សម្រាប់បុគ្គលិកទាំងនេះ
      const ex = await supabaseClient.from('announcements').select('target_value').eq('target_type', 'employee').eq('title', title).in('target_value', employeeIds);
      if (ex.error) throw ex.error;
      const had = new Set((ex.data || []).map(r => r.target_value));
      const rows = employeeIds.filter(id => !had.has(id)).map(id => ({ title, body, target_type: 'employee', target_value: id }));
      if (!rows.length) return;
      const ins = await supabaseClient.from('announcements').insert(rows);
      if (ins.error) throw ins.error;
      if (typeof logAudit === 'function') { try { logAudit('pay_notify', { entity: 'announcements', ref: `${month}|${kind}`, month, new: { count: rows.length, round: kind } }); } catch (e) { /* ignore */ } }
      const push = await sendPush(rows.map(r => r.target_value), title, body, `salary-${month}-${kind}`);
      toast(`🔔 បានផ្ញើដំណឹងទៅបុគ្គលិក ${rows.length} នាក់` + (push ? ` · 📲 Push ទៅទូរស័ព្ទ ${push.sent}` + (push.noSubscription ? ` (${push.noSubscription} នាក់មិនទាន់បើក push)` : '') : ''));
    } catch (err) {
      console.error('pay-notify failed', err);
      if (typeof customAlert === 'function') customAlert('បានសម្គាល់ថាបានបើករួច ប៉ុន្តែផ្ញើដំណឹងទៅបុគ្គលិកមិនបាន៖ ' + ((err && err.message) || err));
    }
  }

  // Web Push ទៅទូរស័ព្ទ (ទោះបិទកម្មវិធី) តាម /api/send-push — បើ API មិនទាន់ដំឡើង ឬមិនទាន់កំណត់ key នឹងរំលង ដោយមិនបង្ហាញកំហុស
  async function sendPush(ids, title, body, tag) {
    try {
      const tok = sessionStorage.getItem('app_session_token') || '';
      const r = await fetch('/api/send-push', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app-session': tok },
        body: JSON.stringify({ employeeIds: ids, title, body, url: './employee.html', tag }) });
      if (!r.ok) { console.warn('send-push status', r.status); return null; }
      return await r.json();
    } catch (e) { console.warn('send-push failed', e); return null; }
  }

  function toast(text) {
    const t = document.createElement('div');
    t.textContent = text;
    t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#065f46;color:#fff;padding:9px 16px;border-radius:10px;z-index:99999;font-size:.85rem;box-shadow:0 6px 24px rgba(0,0,0,.3);';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

  // ---- ប្រអប់បើក/បិទ ក្នុងផ្ទាំងបើកប្រាក់ ----
  function findBankTable() {
    return Array.from(document.querySelectorAll('table')).find(t => {
      const h = (t.querySelector('thead') || t).textContent || '';
      return h.includes('ប្រាក់ខែទី២') && h.includes('អត្តលេខ') && h.includes('ធនាគារ');
    }) || null;
  }
  function injectToggle() {
    const tbl = findBankTable();
    const old = document.getElementById('pnToggle');
    if (!tbl) { if (old) old.remove(); return; }
    if (old) return;
    const box = document.createElement('label');
    box.id = 'pnToggle';
    box.style.cssText = 'display:flex;gap:6px;align-items:center;margin:6px 0;font-size:.8rem;cursor:pointer;';
    box.innerHTML = `<input type="checkbox" ${isOn() ? 'checked' : ''}> 🔔 ផ្ញើដំណឹងទៅបុគ្គលិក ពេលសម្គាល់ថា «បានបើក»`;
    box.querySelector('input').addEventListener('change', e => setOn(e.target.checked));
    tbl.parentNode.insertBefore(box, tbl);
  }

  window.onBankPaid = notify;
  let t = 0;
  const start = () => new MutationObserver(() => { clearTimeout(t); t = setTimeout(injectToggle, 250); }).observe(document.body, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
