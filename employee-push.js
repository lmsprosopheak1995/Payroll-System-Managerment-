/* employee-push.js — Web Push សម្រាប់ទំព័របុគ្គលិក (employee.html)
   - window.subscribeEmployeePush() : ចុះឈ្មោះឧបករណ៍នេះ ទទួលដំណឹងទោះបិទកម្មវិធី (រក្សាទុកក្នុង push_subscriptions)
   - ហៅដោយប៊ូតុង «🔔 បើកការជូនដំណឹង…» (enableBrowserNotifications) និងដោយស្វ័យប្រវត្តិម្តងទៀត ពេលចូលគណនី បើបានអនុញ្ញាតរួច
   - iPhone៖ ត្រូវដំឡើងកម្មវិធីលើ Home Screen (iOS 16.4+) ហើយចុចប៊ូតុងនេះ (ត្រូវការ user gesture)
   ត្រូវការ /api/send-push (GET ?publicKey=1) និងតារាង push_subscriptions (push-setup.sql) */
(function () {
  'use strict';

  function b64ToUint8(s) {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  async function publicKey() {
    const r = await fetch('/api/send-push?publicKey=1', { cache: 'no-store' });
    if (!r.ok) throw new Error('server មិនទាន់ដំឡើង Push (api/send-push)');
    const j = await r.json();
    if (!j.publicKey) throw new Error('server មិនទាន់កំណត់ VAPID key');
    return j.publicKey;
  }

  // ព័ត៌មានវិនិច្ឆ័យ (បង្ហាញលើទូរស័ព្ទ ដើម្បីដឹងថាបានដំឡើងត្រឹមត្រូវឬអត់ ដោយមិនចាំបាច់ Console)
  function diagInfo(endpoint) {
    const standalone = !!(window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches));
    let host = '';
    try { host = new URL(endpoint).host; } catch (e) { /* ignore */ }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return { standalone, ios, host, permission: Notification.permission };
  }
  window.pushDiagnose = () => diagInfo('');

  window.subscribeEmployeePush = async function () {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.Notification) {
        return { ok: false, error: 'ឧបករណ៍/កម្មវិធីរុករកមិនគាំទ្រ Push (iPhone៖ ត្រូវដំឡើងកម្មវិធីលើ Home Screen)' };
      }
      if (Notification.permission !== 'granted') return { ok: false, error: 'មិនទាន់អនុញ្ញាតការជូនដំណឹង' };
      const session = typeof getSession === 'function' ? getSession() : null;
      if (!session || !session.id) return { ok: false, error: 'មិនទាន់ចូលគណនី' };

      const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register('./sw.js'));
      await navigator.serviceWorker.ready;
      const key = await publicKey();

      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(key) });
      let j = sub.toJSON();
      if (!j.endpoint || !j.keys) return { ok: false, error: 'subscription មិនពេញលេញ' };

      const row = { employee_id: session.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
        user_agent: String(navigator.userAgent).slice(0, 200) };
      let { error } = await supabaseClient.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' });
      if (error) return { ok: false, error: 'រក្សាទុក subscription មិនបាន៖ ' + error.message };
      return { ok: true, info: diagInfo(j.endpoint) };
    } catch (err) {
      // key ចាស់ខុសពី key បច្ចុប្បន្ន → លុប subscription ចាស់ហើយសាកល្បងម្តងទៀត
      if (err && /applicationServerKey|different/i.test(String(err.message))) {
        try { const reg = await navigator.serviceWorker.getRegistration(); const old = reg && await reg.pushManager.getSubscription(); if (old) await old.unsubscribe(); return await window.subscribeEmployeePush(); } catch (e2) { /* ignore */ }
      }
      return { ok: false, error: (err && err.message) || String(err) };
    }
  };

  // ធ្វើឱ្យ subscription ថ្មីជានិច្ច (endpoint អាចប្តូរ) ពេលចូលគណនី បើបានអនុញ្ញាតរួច
  let tries = 0;
  const t = setInterval(async () => {
    if (++tries > 40) return clearInterval(t);
    if (!window.Notification || Notification.permission !== 'granted') return;
    const s = typeof getSession === 'function' ? getSession() : null;
    if (!s || !s.id) return;
    clearInterval(t);
    const r = await window.subscribeEmployeePush();
    if (!r.ok) console.warn('push resubscribe:', r.error);
  }, 3000);
})();
