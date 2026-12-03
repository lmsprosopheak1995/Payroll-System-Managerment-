// ===========================================================================
// កាត់ប្រាក់ស្នាក់នៅ / ប្រាក់មុខងារ តាមថ្ងៃច្បាប់ (Admin) — module ដាច់ដោយឡែក
// ក្បួន៖ ច្បាប់ ១ ថ្ងៃ កាត់ $6 (កន្លះថ្ងៃ $3) ពី "ប្រាក់បន្ថែមលើស្នាក់នៅ" ចុះដល់ $0
//        បើអស់ហើយ ត្រូវកាត់ ពី "ព្រីមពេញខែ" ជំនួស។ ថ្ងៃបុណ្យជាតិ (PH) មិនកាត់។
//        កាត់ផ្ទាល់ក្នុងអត្ថប្រយោជន៍ (ធាតុអត្ថប្រយោជន៍ចំនួនអវិជ្ជមាន) ដូច្នេះ TotalPay ថយ ដូច Payslip ក្រដាស
//        កាត់លើ៖ បំណាច់ឆ្នាំ · អវត្តមាន · ច្បាប់ឈឺ (កែប្រភេទបានក្នុងទំព័រ)
// វាបង្កើត "ធាតុប្រាក់កាត់" (payroll_items) ក្នុងខែ ដូច ប.ស.ស/យឺត-ច្បាប់ — មិនប៉ះការគណនាចាស់
// ត្រូវផ្ទុកក្រោយ script.js (ប្រើ employees, attendance, leaveRequests, payrollItems ...)
// ===========================================================================
(function () {
  'use strict';

  const RULES_KEY = 'leave_allowance_rules_v1';
  const DEFAULTS = {
    perDay: 6,                                     // $ ក្នុងមួយថ្ងៃច្បាប់ពេញ
    types: { annual: true, sick: true, paid: false, unpaid: false, maternity: false, other: false },
    absent: true,                                  // អវត្តមាន កាត់ដែរ
    substDeduct: true,                             // ច្បាប់ដែលមានស្លាក [ជំនួសថ្ងៃឈប់] ក៏កាត់ដែរ (តាម Payslip ក្រដាស៖ កន្លះថ្ងៃ 05/11 កាត់ $3)
    houseNames: ['ប្រាក់បន្ថែមលើស្នាក់នៅ', 'HouseAllowance'],
    premiumKey: 'ពេញខែ'                           // ឈ្មោះធាតុអត្ថប្រយោជន៍ដែលមានពាក្យនេះ (ព្រីមពេញខែ / ក្រមពេញខែ)
  };
  const TYPE_LABELS = { annual: 'សម្រាកបំណាច់ឆ្នាំ', sick: 'សម្រាកឈឺ', paid: 'សម្រាកមានប្រាក់ឈ្នួល', unpaid: 'សម្រាកគ្មានប្រាក់ឈ្នួល', maternity: 'សម្រាកសម្រាលកូន', other: 'ផ្សេងៗ' };

  let rules = loadRules();
  const $ = id => document.getElementById(id);
  const r2 = n => Math.round((n || 0) * 100) / 100;
  const money = n => '$' + fmtUSD2(n);
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
  const hseId = (e, m) => `auto_hse_${e}_${m}`;
  const prmId = (e, m) => `auto_prm_${e}_${m}`;
  const fncId = (e, m) => `auto_fnc_${e}_${m}`;   // ចាស់ (ដកចេញពេលអាប់ដេត)
  const isOwn = p => /^auto_(hse|prm|fnc)_/.test(String(p.id || ''));

  function loadRules() {
    try {
      const o = JSON.parse(localStorage.getItem(RULES_KEY) || 'null');
      if (o) return { ...DEFAULTS, ...o, types: { ...DEFAULTS.types, ...(o.types || {}) } };
    } catch (e) { /* ignore */ }
    return { ...DEFAULTS, types: { ...DEFAULTS.types } };
  }
  function saveRules() { try { localStorage.setItem(RULES_KEY, JSON.stringify(rules)); } catch (e) { /* ignore */ } }

  function isLocked(month, what) {
    if (typeof isMonthLocked === 'function' && isMonthLocked(month)) { if (typeof guardLocked === 'function') guardLocked(month, what); return true; }
    return false;
  }

  // ---- គណនាថ្ងៃច្បាប់ដែលត្រូវកាត់ (តាមរបៀបដូច calcDeductionRow ក្នុង script.js) ----
  function calc(emp, month) {
    const stdH = settings.standardHours > 0 ? settings.standardHours : 8;
    const approved = leaveRequests.filter(r => r.employee_id === emp.id && r.status === 'approved');
    let days = 0;
    const dates = [];
    daysInMonth(month).forEach(date => {
      const isPH = holidays[date] !== undefined && !isSwapHoliday(date);      // ថ្ងៃបុណ្យជាតិ → មិនកាត់
      const pl = partialLeaveInfo(emp.id, date);                              // ច្បាប់កន្លះថ្ងៃ / តាមម៉ោង
      pl.items.forEach(({ r: rq, h }) => {
        const subst = (rq.reason || '').includes(SUBST_TAG);                  // ជំនួសថ្ងៃឈប់ → មិនកាត់
        if (isPH || (subst && !rules.substDeduct) || !rules.types[rq.leave_type]) return;
        const w = h / stdH;
        days += w;
        dates.push(`${date.slice(8)} (${TYPE_LABELS[rq.leave_type] || rq.leave_type} ${leaveUnitLabel(rq)})`);
      });
      const rec = attendance[date] && attendance[date][emp.id];
      if (!rec || isPH) return;
      if (rec.status === 'absent' && rules.absent) {
        days += 1; dates.push(`${date.slice(8)} (អវត្តមាន)`);
      } else if (rec.status === 'leave') {
        const req = approved.find(r => r.start_date <= date && date <= r.end_date);
        const type = req && TYPE_LABELS[req.leave_type] ? req.leave_type : 'other';
        const subst = !!(req && (req.reason || '').includes(SUBST_TAG));
        if ((!subst || rules.substDeduct) && rules.types[type]) { days += 1; dates.push(`${date.slice(8)} (${TYPE_LABELS[type]})`); }
      }
    });
    days = r2(days);

    // ប្រាក់អត្ថប្រយោជន៍ដែលអាចកាត់បាន ក្នុងខែនោះ
    // អត្ថប្រយោជន៍ដើម (មិនរាប់ធាតុកាត់ដែលម៉ូឌុលនេះបង្កើត)
    const items = (typeof getPayrollItemsForEmpMonthRaw === 'function' ? getPayrollItemsForEmpMonthRaw : getPayrollItemsForEmpMonth)(emp.id, month).filter(p => p.type === 'benefit' && !isOwn(p));
    const houseAvail = r2(items.filter(p => rules.houseNames.map(norm).includes(norm(p.name))).reduce((s, p) => s + payrollItemToUSD(p), 0));
    const premAvail = r2(items.filter(p => String(p.name || '').includes(rules.premiumKey)).reduce((s, p) => s + payrollItemToUSD(p), 0));
    const total = r2(days * rules.perDay);
    const houseDed = r2(Math.min(houseAvail, total));
    const premDed = r2(Math.min(premAvail, total - houseDed));
    const uncovered = r2(total - houseDed - premDed);                          // លើសពីប្រាក់ស្នាក់នៅ + ព្រីមពេញខែ (មិនកាត់បន្ថែម)
    return { days, dates, houseAvail, premAvail, total, houseDed, premDed, uncovered };
  }

  // ---- បន្ថែម / ដក ធាតុប្រាក់កាត់ ----
  async function setItem(id, item) {
    const idx = payrollItems.findIndex(x => x.id === id);
    if (!item) { if (idx !== -1) { payrollItems.splice(idx, 1); await deletePayrollItemRow(id); } return; }
    if (idx !== -1) payrollItems[idx] = item; else payrollItems.push(item);
    await upsertPayrollItemRow(item);
  }

  async function applyOne(empId, month, silent) {
    const emp = employees.find(e => e.id === empId);
    if (!emp || isLocked(month, 'កាត់ប្រាក់ស្នាក់នៅ/ព្រីមពេញខែ')) return;
    const r = calc(emp, month);
    // ធាតុអត្ថប្រយោជន៍ចំនួនអវិជ្ជមាន → ដកចេញពី TotalPay ផ្ទាល់ (ដូច Payslip៖ ស្នាក់នៅ $15 → $12)
    const base = { employeeId: empId, type: 'benefit', recurrence: 'variable', month, currency: 'USD' };
    await setItem(hseId(empId, month), r.houseDed > 0 ? { ...base, id: hseId(empId, month), name: `កាត់ប្រាក់ស្នាក់នៅ ${month} (ច្បាប់ ${r.days} ថ្ងៃ)`, amount: -r.houseDed } : null);
    await setItem(prmId(empId, month), r.premDed > 0 ? { ...base, id: prmId(empId, month), name: `កាត់ព្រីមពេញខែ ${month} (ច្បាប់ ${r.days} ថ្ងៃ)`, amount: -r.premDed } : null);
    await setItem(fncId(empId, month), null);   // សម្អាតកំណែចាស់
    if (!silent) { render(); if (typeof renderPayrollTab === 'function') renderPayrollTab(); }
  }

  async function removeOne(empId, month) {
    if (isLocked(month, 'ដកប្រាក់កាត់ស្នាក់នៅ/មុខងារ')) return;
    await setItem(hseId(empId, month), null);
    await setItem(prmId(empId, month), null);
    await setItem(fncId(empId, month), null);
    render();
    if (typeof renderPayrollTab === 'function') renderPayrollTab();
  }

  async function applyAll() {
    const month = $('hseMonth').value || todayStr().slice(0, 7);
    if (isLocked(month, 'កាត់ប្រាក់ស្នាក់នៅ/មុខងារ')) return;
    const targets = employees.filter(e => e.status === 'active').filter(e => calc(e, month).total > 0);
    if (!targets.length) { customAlert('មិនមានអ្នកត្រូវកាត់ទេ'); return; }
    if (!(await customConfirm(`កាត់ប្រាក់ស្នាក់នៅ/ព្រីមពេញខែ សម្រាប់បុគ្គលិក ${targets.length} នាក់ ក្នុងខែ ${month}? (ធាតុដែលមានស្រាប់នឹងត្រូវអាប់ដេត)`))) return;
    for (const e of targets) await applyOne(e.id, month, true);
    render();
    if (typeof renderPayrollTab === 'function') renderPayrollTab();
  }

  // ---- UI ----
  function render() {
    try { renderInner(); }
    catch (err) {
      console.error('leave-allowance render failed', err);
      const em = $('hseEmpty'); if (em) { em.style.display = 'block'; em.textContent = '⚠️ មានកំហុសក្នុងការគណនា៖ ' + (err && err.message ? err.message : err); }
      if ($('hseBody')) $('hseBody').innerHTML = '';
    }
  }

  function renderInner() {
    const body = $('hseBody'); if (!body) return;
    const month = $('hseMonth').value || todayStr().slice(0, 7);
    const q = ($('hseSearch').value || '').toLowerCase().trim();
    const rows = employees.filter(e => e.status === 'active').filter(e => employeeMatchesSearch(e, q))
      .map(e => ({ e, r: calc(e, month), hs: payrollItems.find(p => p.id === hseId(e.id, month)), pm: payrollItems.find(p => p.id === prmId(e.id, month)) || payrollItems.find(p => p.id === fncId(e.id, month)) }))
      .filter(x => q || x.r.days > 0 || x.hs || x.pm);
    const sum = rows.reduce((a, x) => ({ days: a.days + x.r.days, h: a.h + x.r.houseDed, f: a.f + x.r.premDed }), { days: 0, h: 0, f: 0 });
    $('hseStats').innerHTML = `
      <div class="stat-card"><div class="num">${rows.length}</div><div class="label">បុគ្គលិកក្នុងបញ្ជី</div></div>
      <div class="stat-card"><div class="num">${r2(sum.days)}</div><div class="label">ថ្ងៃច្បាប់/អវត្តមានសរុប (ដែលត្រូវកាត់)</div></div>
      <div class="stat-card"><div class="num">${money(sum.h)}</div><div class="label">កាត់ប្រាក់ស្នាក់នៅសរុប</div></div>
      <div class="stat-card"><div class="num">${money(sum.f)}</div><div class="label">កាត់ព្រីមពេញខែសរុប</div></div>`;
    $('hseEmpty').style.display = rows.length ? 'none' : 'block';
    if (!rows.length) {
      const nReq = leaveRequests.filter(r => r.status === 'approved' && (r.start_date || '').slice(0, 7) <= month && (r.end_date || '').slice(0, 7) >= month).length;
      $('hseEmpty').textContent = `គ្មានអ្នកត្រូវកាត់ក្នុងខែ ${month} (បុគ្គលិកសកម្ម ${employees.filter(e => e.status === 'active').length} នាក់ · សំណើច្បាប់ដែលបានអនុម័តក្នុងខែ ${nReq})`;
    }
    body.innerHTML = rows.map(({ e, r, hs, pm }) => {
      const same = (it, v) => (!it && v <= 0) || (it && it.type === 'benefit' && Math.abs(it.amount + v) < 0.005);
      let action;
      if (r.total <= 0) action = (hs || pm) ? `<button class="danger" data-hse-rm="${e.id}">🗑 ដកចេញ</button>` : '-';
      else if (same(hs, r.houseDed) && same(pm, r.premDed)) action = `<span class="badge active">✓ បានបន្ថែមហើយ</span> <button class="danger" data-hse-rm="${e.id}">🗑</button>`;
      else action = `<button data-hse-ap="${e.id}">${hs || pm ? '🔄 អាប់ដេត' : '➕ កាត់ក្នុងអត្ថប្រយោជន៍'}</button>`;
      return `<tr>
        <td>${escapeHtml(e.username || '-')}</td><td>${escapeHtml(e.name)}</td>
        <td>${r.days ? `<span class="badge pending">${r.days}</span>` : '-'}</td>
        <td style="max-width:240px;white-space:normal;font-size:.7rem;color:var(--text-muted);">${escapeHtml(r.dates.join(', ')) || '-'}</td>
        <td>${money(r.houseAvail)}</td><td>${r.houseDed ? '−' + money(r.houseDed) : '-'}</td>
        <td>${money(r.premAvail)}</td><td>${r.premDed ? '−' + money(r.premDed) : '-'}${r.uncovered > 0 ? `<br><span class="badge inactive" title="លើសពីប្រាក់ស្នាក់នៅ + ព្រីមពេញខែ">លើស ${money(r.uncovered)}</span>` : ''}</td>
        <td><strong>${money(r.houseDed + r.funcDed)}</strong></td>
        <td>${action}</td></tr>`;
    }).join('');
  }

  function readControls() {
    rules.perDay = parseFloat($('hsePerDay').value) || 0;
    rules.absent = !!$('hseAbsent').checked;
    rules.substDeduct = !!$('hseSubst').checked;
    document.querySelectorAll('.hse-type').forEach(c => { rules.types[c.value] = c.checked; });
    saveRules();
  }
  function fillControls() {
    $('hsePerDay').value = rules.perDay;
    $('hseAbsent').checked = !!rules.absent;
    $('hseSubst').checked = !!rules.substDeduct;
    document.querySelectorAll('.hse-type').forEach(c => { c.checked = !!rules.types[c.value]; });
  }

  function buildTab() {
    if ($('hseDeductTab')) return;
    const div = document.createElement('div');
    div.id = 'hseDeductTab';
    div.className = 'tab-content';
    div.innerHTML = `
    <div class="attendance-controls">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input type="month" id="hseMonth">
        <input type="text" id="hseSearch" placeholder="🔍 ស្វែងរកតាមអត្តលេខ ឬ ឈ្មោះ..." style="min-width:190px;">
      </div>
      <div><button id="hseApplyAllBtn">➕ កាត់ទាំងអស់ក្នុងអត្ថប្រយោជន៍</button></div>
    </div>
    <div class="scan-result-card" style="margin-bottom:16px;">
      <h3 style="font-size:.85rem;margin:0 0 10px;">⚙️ ក្បួនកាត់ប្រាក់ស្នាក់នៅ / ព្រីមពេញខែ ពេលសុំច្បាប់</h3>
      <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end;">
        <div class="form-group" style="margin:0;"><label>កាត់ក្នុងមួយថ្ងៃ ($) · កន្លះថ្ងៃ = ពាក់កណ្តាល</label><input type="number" id="hsePerDay" min="0" step="0.5" style="width:150px;"></div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:.8rem;">
          ${Object.keys(TYPE_LABELS).map(k => `<label style="display:flex;gap:4px;align-items:center;"><input type="checkbox" class="hse-type" value="${k}"> ${TYPE_LABELS[k]}</label>`).join('')}
          <label style="display:flex;gap:4px;align-items:center;"><input type="checkbox" id="hseAbsent"> អវត្តមាន</label>
          <label style="display:flex;gap:4px;align-items:center;" title="ច្បាប់ដែលមានស្លាក [ជំនួសថ្ងៃឈប់]"><input type="checkbox" id="hseSubst"> រួមទាំងថ្ងៃ «ជំនួសថ្ងៃឈប់»</label>
        </div>
      </div>
      <div class="scan-hint" style="margin-top:10px;">កាត់ពី «ប្រាក់បន្ថែមលើស្នាក់នៅ» មុន (ចុះដល់ $0) បើអស់ហើយ ទើបកាត់ពី «ព្រីមពេញខែ» ជំនួស។ ថ្ងៃបុណ្យជាតិ (PH) មិនកាត់។ ការកាត់ចេញជាបន្ទាត់ក្នុងអត្ថប្រយោជន៍ (ចំនួនអវិជ្ជមាន ពណ៌ក្រហម) ដូច្នេះ TotalPay ថយ ដូច Payslip ក្រដាស — មិនប្តូរធាតុថេរទេ។</div>
    </div>
    <div class="attendance-stats" id="hseStats"></div>
    <br>
    <div class="table-wrap">
      <table>
        <thead><tr><th>អត្តលេខ</th><th>បុគ្គលិក</th><th>ថ្ងៃកាត់</th><th>ព័ត៌មានថ្ងៃ</th><th>ស្នាក់នៅ ($)</th><th>កាត់ស្នាក់នៅ</th><th>ព្រីមពេញខែ ($)</th><th>កាត់ព្រីម</th><th>សរុបកាត់</th><th>សកម្មភាព</th></tr></thead>
        <tbody id="hseBody"></tbody>
      </table>
      <div class="empty-state" id="hseEmpty" style="display:none;">គ្មានអ្នកត្រូវកាត់ក្នុងខែនេះ</div>
    </div>`;
    const anchor = $('nssfTab') || $('deductTab');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(div, anchor.nextSibling);
    else document.querySelector('.app-main').appendChild(div);

    // ប៊ូតុងម៉ឺនុយ (ក្រោម ប.ស.ស)
    if (!document.querySelector('.nav-item[data-tab="hseDeduct"]')) {
      const nav = document.querySelector('.nav-item[data-tab="nssf"]') || document.querySelector('.nav-item[data-tab="deduct"]');
      if (nav) {
        const b = document.createElement('button');
        b.className = 'nav-item'; b.dataset.tab = 'hseDeduct';
        b.innerHTML = '<span class="dot"></span><span class="lbl">កាត់ស្នាក់នៅ/មុខងារ (ច្បាប់)</span>';
        b.addEventListener('click', () => { showTab('hseDeduct'); });
        nav.insertAdjacentElement('afterend', b);
      }
    }
  }

  function init() {
    buildTab();
    fillControls();
    $('hseMonth').value = todayStr().slice(0, 7);
    ['hsePerDay'].forEach(id => $(id).addEventListener('input', () => { readControls(); render(); }));
    ['hseAbsent', 'hseSubst'].forEach(id => $(id).addEventListener('change', () => { readControls(); render(); }));
    document.querySelectorAll('.hse-type').forEach(c => c.addEventListener('change', () => { readControls(); render(); }));
    $('hseMonth').addEventListener('change', render);
    $('hseSearch').addEventListener('input', render);
    $('hseApplyAllBtn').addEventListener('click', applyAll);
    $('hseBody').addEventListener('click', ev => {
      const month = $('hseMonth').value || todayStr().slice(0, 7);
      const ap = ev.target.closest('[data-hse-ap]'), rm = ev.target.closest('[data-hse-rm]');
      if (ap) applyOne(ap.dataset.hseAp, month);
      if (rm) removeOne(rm.dataset.hseRm, month);
    });
    if (typeof showTab === 'function') {
      const orig = showTab;
      window.showTab = function (tab) { orig.apply(this, arguments); if (tab === 'hseDeduct') { fillControls(); render(); } };
    }
  }

  window.hseLeaveCalc = calc;   // សម្រាប់ពិនិត្យ/របាយការណ៍
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
