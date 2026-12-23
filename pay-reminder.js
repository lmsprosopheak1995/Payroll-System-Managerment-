// ===========================================================================
// pay-reminder.js — (១) រំលឹកថ្ងៃទូទាត់ប្រាក់ខែ (២) ផ្ទៀងផ្ទាត់ផ្ទាំង «បើកប្រាក់ខែតាមធនាគារ» ជាមួយរបាយការណ៍លើកទី២ (pay-report)
// មិនកែ bank-pay.js — អានតារាងក្នុងផ្ទាំងនោះពី DOM ហើយប្រៀបធៀបជាមួយ payReportRows()
// ត្រូវផ្ទុកក្រោយ pay-report.js
// ===========================================================================
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => escapeHtml(String(s == null ? '' : s));
  const money = n => '$' + fmtUSD2(n);
  const parse = s => new Date(s + 'T00:00:00Z');
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const dmy = s => (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) ? s.slice(8) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : (s || '');
  const prevMonth = m => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1; if (!mo) { mo = 12; y--; } return `${y}-${String(mo).padStart(2, '0')}`; };
  const num = t => { const m = String(t || '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };

  // ---------------------------------------------------------------------
  // (១) រំលឹកថ្ងៃទូទាត់
  // ---------------------------------------------------------------------
  const DISMISS_KEY = 'pay_reminder_dismissed_v1';
  const dismissed = () => { try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}'); } catch (e) { return {}; } };
  const dismiss = key => { const d = dismissed(); d[key] = todayStr(); localStorage.setItem(DISMISS_KEY, JSON.stringify(d)); };

  // ស្ថានភាព «បានបើករួច» (រៀនពីតារាងក្នុងផ្ទាំងបើកប្រាក់ ពេលបើកវា ឬចុចដោយដៃ) — បិទការរំលឹកលើកនោះ
  const PAID_KEY = 'pay_reminder_paid_v1';
  const paidFlags = () => { try { return JSON.parse(localStorage.getItem(PAID_KEY) || '{}'); } catch (e) { return {}; } };
  const setPaid = (key, v) => { const f = paidFlags(); if (v) f[key] = todayStr(); else delete f[key]; localStorage.setItem(PAID_KEY, JSON.stringify(f)); };

  function dueItems() {
    const today = todayStr(), cur = today.slice(0, 7), prev = prevMonth(cur), items = [];
    if (typeof advanceDateOf === 'function') {
      const d1 = window.paySchedule?.date(cur, 1) || advanceDateOf(cur), left = diffDays(today, d1);
      if (left <= 3 && left >= -2) items.push({ key: `${cur}:p1`, label: `ប្រាក់ខែទី១ (បុរេប្រទាន) ខែ ${cur}`, date: d1, left, month: cur, which: 1 });
    }
    if (typeof payReportSecondDate === 'function') {
      const d2 = payReportSecondDate(prev), left = diffDays(today, d2);
      if (today >= `${cur}-08` && left >= -2) items.push({ key: `${prev}:p2`, label: `ប្រាក់ខែទី២ ខែ ${prev}`, date: d2, left, month: prev, which: 2 });
    }
    return items;
  }

  function openBankPanel() {
    const b = Array.from(document.querySelectorAll('button')).find(x => (x.textContent || '').includes('បើកប្រាក់ខែតាមធនាគារ'));
    if (b) { if (typeof showTab === 'function') { const t = document.querySelector('.nav-item[data-tab="monthly"]'); if (t) t.click(); } setTimeout(() => b.click(), 150); }
    else customAlert('រកប៊ូតុង «បើកប្រាក់ខែតាមធនាគារ» មិនឃើញ — សូមបើកផ្ទាំង «ប្រាក់ខែប្រចាំខែ» ជាមុន');
  }

  function renderReminder() {
    let box = $('pcReminder');
    if (typeof employees === 'undefined' || !employees.length || typeof payReportRows !== 'function') { if (box) box.style.display = 'none'; return; }
    const dis = dismissed();
    const paid = paidFlags();
    const items = dueItems().filter(i => dis[i.key] !== todayStr() && !paid[i.key]);     // លាក់បានតែថ្ងៃនោះ → ថ្ងៃស្អែករំលឹកម្តងទៀត
    if (!box) {
      const host = document.querySelector('.app-main') || document.body;
      box = document.createElement('div');
      box.id = 'pcReminder';
      host.insertBefore(box, host.firstChild);
    }
    if (!items.length) { box.style.display = 'none'; return; }
    box.style.cssText = 'display:block;margin:8px 0;';
    box.innerHTML = items.map(i => {
      let rows = []; try { rows = payReportRows(i.month); } catch (e) { /* ignore */ }
      const amt = rows.reduce((s, r) => s + (i.which === 1 ? r.pay1 : r.pay2), 0);
      const n = rows.filter(r => (i.which === 1 ? r.pay1 : r.pay2) > 0).length;
      const when = i.left > 0 ? `នៅសល់ ${i.left} ថ្ងៃ` : i.left === 0 ? '⚠️ ថ្ងៃនេះ!' : `🔴 ហួស ${-i.left} ថ្ងៃ`;
      return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:${i.left < 0 ? '#fee2e2' : '#fef3c7'};border:1px solid ${i.left < 0 ? '#fca5a5' : '#fcd34d'};color:#7c2d12;border-radius:10px;padding:8px 12px;margin-bottom:6px;font-size:.85rem;">
        <span>🔔 <b>ថ្ងៃទូទាត់ ${esc(i.label)}</b> — ${esc(dmy(i.date))} (${when}) · ${n} នាក់ · ប្រហែល <b>${money(amt)}</b></span>
        <span style="flex:1"></span>
        <button type="button" data-pc-open="${i.key}">🏦 បើកផ្ទាំងបើកប្រាក់</button>
        <button type="button" class="secondary" data-pc-paid="${i.key}" title="បានបើករួចហើយ — លែងរំលឹកលើកនេះ">✓ បានបើករួច</button>
        <button type="button" class="secondary" data-pc-hide="${i.key}">លាក់ថ្ងៃនេះ</button></div>`;
    }).join('');
    box.querySelectorAll('[data-pc-open]').forEach(b => b.onclick = openBankPanel);
    box.querySelectorAll('[data-pc-paid]').forEach(b => b.onclick = () => { setPaid(b.dataset.pcPaid, true); renderReminder(); });
    box.querySelectorAll('[data-pc-hide]').forEach(b => b.onclick = () => { dismiss(b.dataset.pcHide); renderReminder(); });
  }

  // ---------------------------------------------------------------------
  // (២) ផ្ទៀងផ្ទាត់ផ្ទាំងបើកប្រាក់ខែតាមធនាគារ
  // ---------------------------------------------------------------------
  function findBankTable() {
    return Array.from(document.querySelectorAll('table')).find(t => {
      const h = (t.querySelector('thead') || t).textContent || '';
      return h.includes('ប្រាក់ខែទី២') && h.includes('អត្តលេខ') && h.includes('ធនាគារ');
    }) || null;
  }

  function reconcile() {
    const tbl = findBankTable();
    const old = $('pcReconBox');
    if (!tbl) { if (old) old.remove(); return; }
    if (typeof payReportRows !== 'function') return;
    const heads = Array.from(tbl.querySelectorAll('thead th')).map(th => (th.textContent || '').trim());
    const iId = heads.findIndex(h => h.includes('អត្តលេខ'));
    const iP1 = heads.findIndex(h => h.includes('ប្រាក់ខែទី១'));
    const iP2 = heads.findIndex(h => h.includes('ប្រាក់ខែទី២'));
    if (iId < 0 || iP2 < 0) return;
    // ខែប្រាក់ខែ៖ ពី input[type=month] ក្នុងផ្ទាំងដូចគ្នា (លំនាំដើម ពីចំណងជើង "2026-11")
    // រកប្រអប់ (modal) ពិតរបស់តារាងនេះ៖ ឡើងលើពី table រហូតដល់ container ដំបូងដែលមានចំណងជើង «បើកប្រាក់ខែតាមធនាគារ» + input[month]
    // (កុំយក input[month] ដំបូងក្នុងទំព័រ — វាជារបស់ទំព័រប្រាក់ខែប្រចាំខែ ហើយអាចជាខែផ្សេង)
    let scope = tbl;
    while (scope && scope !== document.body && !((scope.textContent || '').includes('បើកប្រាក់ខែតាមធនាគារ') && scope.querySelector('input[type="month"]'))) scope = scope.parentElement;
    if (!scope || scope === document.body) return;
    // ខែពីចំណងជើង «បើកប្រាក់ខែតាមធនាគារ 2026-11» មុន (ច្បាស់បំផុត) រួចទើបប្រអប់ខែក្នុង modal
    let month = null;
    const tm = (scope.textContent || '').match(/បើកប្រាក់ខែតាមធនាគារ\s*(20\d\d-\d\d)/);
    if (tm) month = tm[1];
    if (!month) { const mi = scope.querySelector('input[type="month"]'); if (mi && /^\d{4}-\d{2}$/.test(mi.value)) month = mi.value; }
    if (!month) return;

    let calc = []; try { calc = payReportRows(month); } catch (e) { return; }
    // ទឹកប្រាក់ដែល bank-pay.js គិត៖ ទី១ = adv.amount (បើ eligible) · ទី២ = t.net (មិនដកទី១ប៉ាន់ស្មាន ពេលទី១មិនទាន់ដល់ថ្ងៃ)
    const r2c = n => Math.round((n || 0) * 100) / 100;
    calc.forEach(r => {
      r.bank1 = (r.adv && r.adv.eligible !== false) ? Math.max(0, r2c(r.adv.amount)) : 0;
      r.bank2 = r2c(r.t && r.t.net);
    });
    const byId = {}; calc.forEach(r => { byId[(r.e.username || '').trim()] = r; });
    const issues = [];
    let sumShown2 = 0, sumCalc2 = 0, sumShown1 = 0, sumCalc1 = 0, n = 0;
    let need1 = 0, paid1 = 0, need2 = 0, paid2 = 0;                    // សម្រាប់រៀនស្ថានភាព «បានបើក»
    tbl.querySelectorAll('tbody tr').forEach(tr => {
      const tds = tr.querySelectorAll('td'); if (tds.length <= iP2) return;
      const id = (tds[iId].textContent || '').trim(); if (!id) return;
      const r = byId[id]; n++;
      const shown2 = num(tds[iP2].textContent), shown1 = iP1 >= 0 ? num(tds[iP1].textContent) : NaN;
      if (!isNaN(shown2) && shown2 > 0) { need2++; if ((tds[iP2].textContent || '').includes('បានបើក')) paid2++; }
      if (!isNaN(shown1) && shown1 > 0) { need1++; if ((tds[iP1].textContent || '').includes('បានបើក')) paid1++; }
      if (!r) { issues.push(`${id}: មិនមានក្នុងរបាយការណ៍លើកទី២`); return; }
      if (!isNaN(shown2)) { sumShown2 += shown2; sumCalc2 += r.bank2; if (Math.abs(shown2 - r.bank2) > 0.01) issues.push(`${id} ${r.e.name}: ផ្ទាំង ${money(shown2)} ≠ របាយការណ៍ ${money(r.bank2)}`); }
      if (!isNaN(shown1)) { sumShown1 += shown1; sumCalc1 += r.bank1; if (Math.abs(shown1 - r.bank1) > 0.01) issues.push(`${id} ${r.e.name}: ទី១ ផ្ទាំង ${money(shown1)} ≠ របាយការណ៍ ${money(r.bank1)}`); }
    });
    const inTable = new Set(Array.from(tbl.querySelectorAll('tbody tr')).map(tr => ((tr.querySelector('td:nth-child(' + (iId + 1) + ')') || {}).textContent || '').trim()));
    calc.filter(r => r.e.status === 'active' && r.bank2 > 0 && !inTable.has((r.e.username || '').trim()))
      .forEach(r => issues.push(`${r.e.username} ${r.e.name}: មាន ${money(r.bank2)} ក្នុងរបាយការណ៍ តែមិនមានក្នុងផ្ទាំងនេះ`));

    // រៀនស្ថានភាព៖ បើអ្នកដែលត្រូវបើកទាំងអស់ «បានបើក» → បិទការរំលឹក; បើមានអ្នកមិនទាន់បើក → បើកការរំលឹកវិញ
    let changed = false;
    [[1, need1, paid1], [2, need2, paid2]].forEach(([w, need, paid]) => {
      if (!need) return;
      const key = `${month}:p${w}`, was = !!paidFlags()[key], now = paid === need;
      if (was !== now) { setPaid(key, now); changed = true; }
    });
    if (changed) renderReminder();

    const ok = !issues.length;
    const html = ok
      ? `✅ <b>ផ្ទៀងផ្ទាត់ត្រូវ</b> (ខែ ${esc(month)} · ${n} នាក់)៖ ប្រាក់ខែទី២ សរុប ${money(sumCalc2)}${iP1 >= 0 ? ` · ទី១ សរុប ${money(sumCalc1)}` : ''} ត្រូវនឹងរបាយការណ៍លើកទី២`
      : `⚠️ <b>ផ្ទៀងផ្ទាត់ខុស ${issues.length}</b> (ខែ ${esc(month)})៖ ទី២ ផ្ទាំង ${money(sumShown2)} · របាយការណ៍ ${money(sumCalc2)}<br>${issues.slice(0, 8).map(esc).join('<br>')}${issues.length > 8 ? '<br>…' : ''}`;
    let box = old;
    if (!box) { box = document.createElement('div'); box.id = 'pcReconBox'; tbl.parentNode.insertBefore(box, tbl); }
    const sig = html;
    if (box.dataset.sig === sig) return;                  // មិនគូរឡើងវិញបើមិនប្តូរ (ការពារ loop MutationObserver)
    box.dataset.sig = sig;
    box.style.cssText = `margin:8px 0;padding:8px 12px;border-radius:8px;font-size:.8rem;line-height:1.5;background:${ok ? '#dcfce7' : '#fee2e2'};border:1px solid ${ok ? '#86efac' : '#fca5a5'};color:${ok ? '#166534' : '#991b1b'};`;
    box.innerHTML = html;
  }

  function init() {
    renderReminder();
    setInterval(renderReminder, 60000);
    let t = 0;
    new MutationObserver(() => { clearTimeout(t); t = setTimeout(reconcile, 250); }).observe(document.body, { childList: true, subtree: true });
    // រង់ចាំ employees ផ្ទុក (ក្រោយចូលគណនី) ហើយរំលឹក
    let tries = 0; const w = setInterval(() => { renderReminder(); if (++tries > 40 || (typeof employees !== 'undefined' && employees.length)) clearInterval(w); }, 2000);
  }
  window.payReminderCheck = () => { renderReminder(); reconcile(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
