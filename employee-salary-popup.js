/* employee-salary-popup.js — ប្រអប់លោតសារប្រាក់ខែ ពេលបុគ្គលិកបើកកម្មវិធី (ឬកំពុងបើក)
   - ដំណឹងដែលចំណងជើងចាប់ផ្តើមដោយ 💵 (admin សម្គាល់ថាបានបើក) ឬ 📅 (រំលឹកថ្ងៃបើកប្រាក់ ស្វ័យប្រវត្តិ)
   - បង្ហាញម្តងប៉ុណ្ណោះក្នុងមួយដំណឹង (កត់ក្នុង localStorage) · មិនបង្ហាញដំណឹងចាស់ជាង ១៤ ថ្ងៃ
   - ហៅដោយ refreshAnnouncements() ក្នុង employee.html (បើកកម្មវិធី + រៀងរាល់ ៦០ វិនាទី) */
(function () {
  'use strict';
  const SEEN_KEY = 'salary_popup_seen_v1';
  const MAX_AGE_MS = 14 * 86400000;
  const isSalary = r => /^(💵|📅)/.test(String(r.title || ''));
  const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) { return []; } };
  const saveSeen = a => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(a.slice(-100))); } catch (e) { /* ignore */ } };
  const keyOf = r => String(r.id != null ? r.id : (r.created_at || r.title));
  let open = false;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function show(r) {
    if (open) return;
    open = true;
    const wrap = document.createElement('div');
    wrap.id = 'salaryPopup';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px;';
    wrap.innerHTML = `
      <div style="background:var(--card,#0f2a3a);color:var(--text,#fff);border:1px solid rgba(255,255,255,.15);border-radius:20px;width:min(360px,100%);padding:22px 20px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5);">
        <div style="font-size:44px;line-height:1;margin-bottom:8px;">${String(r.title || '').startsWith('📅') ? '📅' : '💵'}</div>
        <div style="font-weight:700;font-size:1.02rem;margin-bottom:8px;">${esc(String(r.title || '').replace(/^(💵|📅)\s*/, ''))}</div>
        <div style="font-size:.86rem;opacity:.85;white-space:pre-wrap;line-height:1.55;margin-bottom:16px;">${esc(r.body || '')}</div>
        <div style="display:flex;gap:10px;justify-content:center;">
          <button type="button" id="spClose" style="flex:1;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.25);background:transparent;color:inherit;font:inherit;">បិទ</button>
          <button type="button" id="spGo" style="flex:1;padding:10px;border-radius:12px;border:0;background:linear-gradient(135deg,#14b8a6,#0ea5e9);color:#fff;font:inherit;font-weight:700;">មើលប្រាក់ខែ</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); open = false; };
    wrap.querySelector('#spClose').onclick = close;
    wrap.querySelector('#spGo').onclick = () => { close(); if (typeof switchEmpTab === 'function') switchEmpTab('payroll'); };
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  }

  // ហៅពី refreshAnnouncements(annCache)
  window.maybeShowSalaryPopup = function (list) {
    try {
      const s = seen(), now = Date.now();
      const fresh = (list || []).filter(r => isSalary(r) && !s.includes(keyOf(r)) && (now - new Date(r.created_at).getTime()) < MAX_AGE_MS);
      if (!fresh.length) return;
      saveSeen(s.concat(fresh.map(keyOf)));          // កត់ទាំងអស់ថាឃើញ (បង្ហាញតែថ្មីបំផុត)
      show(fresh[0]);                                 // list តម្រៀបថ្មីបំផុតមុន
    } catch (e) { console.warn('salary popup failed', e); }
  };
})();
