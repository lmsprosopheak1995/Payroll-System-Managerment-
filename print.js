/* ==========================================================================
   print.js — ព្រីនតារាងវត្តមាន, តារាងប្រាក់ខែ (Payroll) និង Payslip
   ផ្នែក "core" (openPrintWindow) ប្រើទាំងទំព័រ Admin និងទំព័របុគ្គលិក។
   ========================================================================== */

// ==== ប្រអប់ dialog ផ្ទាល់ខ្លួន (ជំនួស alert/confirm/prompt ដើម native របស់ browser) ====
// ដាក់នៅ print.js ព្រោះឯកសារនេះត្រូវបានផ្ទុកទាំងទំព័រ Admin (index.html) និងទំព័របុគ្គលិក (employee.html)
function ensureCustomDialog() {
  if (document.getElementById('customDialogOverlay')) return;
  const div = document.createElement('div');
  div.className = 'modal-overlay';
  div.id = 'customDialogOverlay';
  div.innerHTML = `
    <div class="modal" style="max-width:380px;">
      <p id="customDialogMessage" style="white-space:pre-wrap;margin:0 0 14px;"></p>
      <input type="text" id="customDialogInput" style="display:none;width:100%;margin-bottom:14px;" />
      <div class="modal-actions" id="customDialogActions"></div>
    </div>
  `;
  document.body.appendChild(div);
}

function closeCustomDialog() {
  const overlay = document.getElementById('customDialogOverlay');
  if (overlay) overlay.classList.remove('open');
}

function customAlert(message) {
  ensureCustomDialog();
  return new Promise((resolve) => {
    document.getElementById('customDialogMessage').textContent = message;
    document.getElementById('customDialogInput').style.display = 'none';
    const actions = document.getElementById('customDialogActions');
    actions.innerHTML = '<button id="cdOkBtn">យល់ព្រម</button>';
    document.getElementById('customDialogOverlay').classList.add('open');
    document.getElementById('cdOkBtn').onclick = () => { closeCustomDialog(); resolve(true); };
  });
}

function customConfirm(message) {
  ensureCustomDialog();
  return new Promise((resolve) => {
    document.getElementById('customDialogMessage').textContent = message;
    document.getElementById('customDialogInput').style.display = 'none';
    const actions = document.getElementById('customDialogActions');
    actions.innerHTML = '<button class="secondary" id="cdCancelBtn">បោះបង់</button><button class="danger" id="cdOkBtn">យល់ព្រម</button>';
    document.getElementById('customDialogOverlay').classList.add('open');
    document.getElementById('cdOkBtn').onclick = () => { closeCustomDialog(); resolve(true); };
    document.getElementById('cdCancelBtn').onclick = () => { closeCustomDialog(); resolve(false); };
  });
}

function customPrompt(message, isPassword) {
  ensureCustomDialog();
  return new Promise((resolve) => {
    document.getElementById('customDialogMessage').textContent = message;
    const input = document.getElementById('customDialogInput');
    input.style.display = '';
    input.type = isPassword ? 'password' : 'text';
    input.value = '';
    const actions = document.getElementById('customDialogActions');
    actions.innerHTML = '<button class="secondary" id="cdCancelBtn">បោះបង់</button><button id="cdOkBtn">យល់ព្រម</button>';
    document.getElementById('customDialogOverlay').classList.add('open');
    const submit = () => { closeCustomDialog(); resolve(input.value); };
    document.getElementById('cdOkBtn').onclick = submit;
    document.getElementById('cdCancelBtn').onclick = () => { closeCustomDialog(); resolve(null); };
    input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    setTimeout(() => input.focus(), 50);
  });
}

const PRINT_CSS = `
@page { size: A4 portrait; margin: 12mm; }
* { box-sizing: border-box; }
body { font-family: 'Kantumruy Pro','Noto Sans Khmer','Khmer OS',system-ui,sans-serif; color:#111827; font-size:12px; line-height:1.65; margin:0; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
h1 { font-size:18px; margin:0; text-align:center; }
.sub { color:#4b5563; font-size:12px; text-align:center; margin:2px 0 10px; }
.info { display:flex; flex-wrap:wrap; gap:2px 28px; font-size:12px; margin:8px 0 4px; }
table { width:100%; border-collapse:collapse; margin-top:8px; }
th, td { border:1px solid #9ca3af; padding:4px 6px; text-align:center; font-size:11px; }
th { background:#eef2ff; font-weight:700; }
td.l, th.l { text-align:left; }
td.r, th.r { text-align:right; }
tr { page-break-inside: avoid; }
thead { display: table-header-group; }
tr.total td { font-weight:700; background:#f3f4f6; }
tr.sun td { background:#fef3c7 !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
tr.hol td { background:#ffe4e6 !important; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
tr.sun td.dn { color:#92400e; font-weight:700; }
tr.hol td.dn { color:#be123c; font-weight:700; }
.legend { margin-top:8px; font-size:10px; color:#374151; display:flex; gap:16px; align-items:center; }
.legend i { display:inline-block; width:12px; height:12px; vertical-align:-2px; margin-right:4px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.legend i.sun { background:#fef3c7; border:1px solid #f59e0b; }
.legend i.hol { background:#ffe4e6; border:1px solid #f43f5e; }
.sum { margin-top:10px; font-size:12px; }
.sum strong { font-size:13px; }
.sign { display:flex; justify-content:space-around; gap:20px; margin-top:44px; text-align:center; font-size:12px; }
.sign div { width:30%; border-top:1px solid #111827; padding-top:4px; }
.page { page-break-after: always; }
.page:last-child { page-break-after: auto; }
.ps-header { text-align:center; border-bottom:2px solid #111827; padding-bottom:8px; margin-bottom:6px; }
.ps-total-row td { font-weight:700; background:#f3f4f6; }
.ps-wrap { max-width:680px; margin:0 auto; }
.ps-wrap th, .ps-wrap td { text-align:left; font-size:12px; padding:5px 8px; }
.toolbar { position:fixed; top:8px; right:8px; }
.toolbar button { font-family:inherit; padding:8px 14px; font-size:13px; cursor:pointer; }
@media print { .toolbar { display:none; } }
`;

function printEsc(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// បើកបង្អួចថ្មី ដាក់ខ្លឹមសារ ហើយហៅប្រអប់ព្រីន បន្ទាប់ពីអក្សរផ្ទុករួច
function openPrintWindow(title, bodyHtml, landscape) {
  const w = window.open('', '_blank');
  if (!w) {
    customAlert('កម្មវិធីរុករកបានរារាំងបង្អួច Popup — សូមអនុញ្ញាត Popup សម្រាប់គេហទំព័រនេះ រួចព្យាយាមម្តងទៀត');
    return;
  }
  const css = PRINT_CSS.replace('size: A4 portrait', landscape ? 'size: A4 landscape' : 'size: A4 portrait');
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${printEsc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Kantumruy+Pro:wght@400;500;600;700&family=Noto+Sans+Khmer:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css}</style></head><body>
<div class="toolbar"><button onclick="window.print()">🖨 ព្រីន</button></div>
${bodyHtml}
<script>
window.addEventListener('load', function () {
  var ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  ready.then(function () { setTimeout(function () { window.print(); }, 350); });
});
<\/script></body></html>`);
  w.document.close();
}

// ---------------------------------------------------------------------------
// Admin: សង្ខេបប្រចាំខែរបស់បុគ្គលិកម្នាក់ (ដូចទំព័របុគ្គលិក)
// ---------------------------------------------------------------------------
function summarizeEmpMonth(emp, month) {
  // ខែដែលបានបិទ៖ ប្រើលេខ Snapshot ដែលបានរក្សាទុកពេលបិទខែ (មិនប្តូរតាមប្រាក់ខែ/អត្រា/វត្តមានថ្មី)
  const snap = (typeof getLockedSnapshot === 'function') ? getLockedSnapshot(emp.id, month) : null;
  if (snap) return snap;
  const t = { workDays: 0, leaveDays: 0, absentDays: 0, lateDays: 0, doubleDays: 0,
    normalHours: 0, otHours: 0, normalPay: 0, otPay: 0, workPay: 0, leavePay: 0, leaveHours: 0, foodRiel: 0, foodOtRiel: 0, total: 0, riel: 0 };
  const rowsAdj = [];
  daysInMonth(month).forEach(date => {
    const rec = (attendance[date] && attendance[date][emp.id]) || {};
    const r = computeRow(emp, rec, date);
    rowsAdj.push({ date, r });
    if (r.status === 'present') t.workDays++;
    if (r.status === 'present' && r.mult > 1) t.doubleDays++;
    if (r.status === 'leave') t.leaveDays++;
    if (r.status === 'absent') t.absentDays++;
    if (r.late) t.lateDays++;
    t.normalHours += r.normalHours; t.otHours += r.otHours;
    t.normalPay += r.normalPay; t.otPay += r.otPay;
    t.workPay += r.workPay || 0; t.leavePay += r.leavePay || 0; t.leaveHours += r.leaveHours || 0;   // ប្រាក់ច្បាប់ (LeavePay) បង្ហាញដាច់ដោយឡែក
    t.foodRiel += r.foodPayRiel; t.foodOtRiel += r.foodOtPayRiel;
    t.total += r.total; t.riel += r.riel;
  });
  // ប្រាក់ខែថេរ៖ ពិដាន + ខែ ២៥/២៧ ថ្ងៃ (monthRegularAdjust នៅក្នុង script.js)
  const baseAdj = (typeof monthRegularAdjust === 'function') ? monthRegularAdjust(emp.salary, emp.startDate, month, rowsAdj) : 0;
  if (baseAdj) { t.normalPay += baseAdj; t.workPay += baseAdj; t.total += baseAdj; t.riel += Math.round(baseAdj * (settings.exchangeRate || 0)); }
  t.baseAdjust = baseAdj;
  const items = getPayrollItemsForEmpMonth(emp.id, month);
  t.benefitItems = items.filter(p => p.type === 'benefit');
  t.deductionItems = items.filter(p => p.type === 'deduction');
  t.benefitsUSD = t.benefitItems.reduce((s, p) => s + payrollItemToUSD(p), 0);
  t.deductionsUSD = t.deductionItems.reduce((s, p) => s + payrollItemToUSD(p), 0);
  t.net = t.total + t.benefitsUSD - t.deductionsUSD;
  t.netRiel = t.net * (settings.exchangeRate || 0);
  return t;
}

// ---------------------------------------------------------------------------
// 1) ព្រីនតារាងវត្តមាន
// ---------------------------------------------------------------------------
function attendancePrintPage(emp, month) {
  const sh = getEmpShift(emp.id);
  const f4 = typeof fmtUSD4 === 'function' ? fmtUSD4 : (x => (Math.round((x || 0) * 10000) / 10000).toFixed(4));
  const fm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const tot = { late: 0, work: 0, normal: 0, workPay: 0, ot: 0, otPay: 0, leaveH: 0, leavePay: 0, food: 0, foodOt: 0, total: 0, riel: 0 };
  // ឈ្មោះស្ថានភាពដូចតារាងលើអេក្រង់ (ឧ. សម្រាកមានប្រាក់ឈ្នូល / សម្រាកបំណាច់ឆ្នាំ)
  const statusLabel = (date, r) => {
    let key = r.status;
    if (typeof attStatusSelectValue === 'function') key = attStatusSelectValue(date, emp.id, r.status);
    const L = (typeof ATT_OPTION_LABELS !== 'undefined') ? ATT_OPTION_LABELS : null;
    if (L && L[key] && key !== 'leave_custom') return L[key];
    return STATUS_LABELS[r.status] || '-';
  };
  const cell = (cls, v, zero) => `<td class="${cls}${zero ? ' z' : ''}">${v}</td>`;
  const rows = daysInMonth(month).map(date => {
    const rec = (attendance[date] && attendance[date][emp.id]) || {};
    const r = computeRow(emp, rec, date);
    const workPay = r.workPay || 0, leaveHours = r.leaveHours || 0, leavePay = r.leavePay || 0;
    if (r.late) tot.late++;
    if (r.status === 'present') tot.work++;
    tot.normal += r.normalHours; tot.workPay += workPay; tot.ot += r.otHours; tot.otPay += r.otPay;
    tot.leaveH += leaveHours; tot.leavePay += leavePay;
    tot.food += r.foodPayRiel; tot.foodOt += r.foodOtPayRiel; tot.total += r.total; tot.riel += r.riel;
    const dayCls = r.mult > 1 ? (holidays[date] !== undefined ? 'hol' : 'sun') : '';
    return `<tr class="${dayCls}">
      <td>${date.slice(8)}</td>
      <td class="dn">${printEsc(weekdayLabel(date))}</td>
      <td class="c-work">${printEsc(r.checkin || '-')}</td><td class="c-work">${printEsc(r.breakOut || '-')}</td>
      <td class="c-work">${printEsc(r.breakIn || '-')}</td><td class="c-work">${printEsc(r.checkout || '-')}</td>
      <td class="c-work">${r.late ? 'យឺត' : '-'}</td>
      <td class="c-work">${printEsc(statusLabel(date, r))}</td>
      ${cell('c-nor g-s', r.normalHours ? fmtHours(r.normalHours) : '-', !r.normalHours)}
      ${cell('c-nor', '$' + f4(workPay), !workPay)}
      ${cell('c-ot g-s', r.otHours ? fmtHours(r.otHours) : '-', !r.otHours)}
      ${cell('c-ot', '$' + f4(r.otPay), !r.otPay)}
      ${cell('c-lv g-s' + (leaveHours ? ' has' : ''), leaveHours ? fmtHours(leaveHours) : '-', !leaveHours)}
      ${cell('c-lv' + (leavePay ? ' has' : ''), '$' + f4(leavePay), !leavePay)}
      ${cell('c-fd g-s', r.foodPayRiel ? fmtRiel(r.foodPayRiel) + ' ៛' : '-', !r.foodPayRiel)}
      ${cell('c-fd', r.foodOtPayRiel ? fmtRiel(r.foodOtPayRiel) + ' ៛' : '-', !r.foodOtPayRiel)}
      <td class="c-tt g-s"><strong>$${f4(r.total)}</strong></td>
      <td class="c-tt">${fmtRiel(r.riel)} ៛</td></tr>`;
  }).join('');

  const t = summarizeEmpMonth(emp, month);
  return `<div class="page">
    <h1>តារាងវត្តមានការងារ</h1>
    <div class="sub">ខែ ${printEsc(month)}</div>
    <div class="info">
      <div><strong>ឈ្មោះ៖</strong> ${printEsc(emp.name)}</div>
      <div><strong>អត្តលេខ៖</strong> ${printEsc(emp.username || '-')}</div>
      <div><strong>តួនាទី៖</strong> ${printEsc(emp.position || '-')}</div>
      <div><strong>ផ្នែក៖</strong> ${printEsc(emp.dept || '-')}</div>
      <div><strong>វេន៖</strong> ${printEsc(sh.name)} (${fm(sh.start)}–${fm(sh.end)})</div>
    </div>
    <style>
      table.att th, table.att td { font-size: 9.5px; padding: 3px 2px; }
      table.att th.c-work { background: #e0e7ff !important; border-bottom: 3px solid #6366f1; }
      table.att th.c-nor  { background: #d1fae5 !important; border-bottom: 3px solid #10b981; }
      table.att th.c-ot   { background: #ffedd5 !important; border-bottom: 3px solid #f97316; }
      table.att th.c-lv   { background: #ede9fe !important; border-bottom: 3px solid #a855f7; color: #6d28d9; }
      table.att th.c-fd   { background: #fef9c3 !important; border-bottom: 3px solid #eab308; }
      table.att th.c-tt   { background: #e0f2fe !important; border-bottom: 3px solid #0ea5e9; }
      table.att td.c-work { background: #f5f6ff !important; }
      table.att td.c-nor  { background: #f0fdf7 !important; }
      table.att td.c-ot   { background: #fff7ed !important; }
      table.att td.c-lv   { background: #f5f0ff !important; }
      table.att td.c-fd   { background: #fefce8 !important; }
      table.att td.c-tt   { background: #f0f9ff !important; }
      table.att td.c-lv.has { background: #e9d5ff !important; color: #6d28d9; font-weight: 700; }
      table.att td.z { color: #9ca3af; }
      table.att .g-s { border-left: 2px solid #64748b; }
      table.att td.c-tt strong { color: #0369a1; }
      table.att tfoot td { font-weight: 700; background: #f3f4f6 !important; }
    </style>
    <table class="att">
      <thead>
        <tr>
          <th rowspan="2">ថ្ងៃទី</th><th rowspan="2">ថ្ងៃ</th><th colspan="4" class="c-work">ម៉ោងធ្វើការ</th>
          <th rowspan="2" class="c-work">យឺត</th><th rowspan="2" class="c-work">ស្ថានភាព</th>
          <th rowspan="2" class="c-nor g-s">ធម្មតា (ម៉ោង)</th><th rowspan="2" class="c-nor">ប្រាក់ខែ</th>
          <th rowspan="2" class="c-ot g-s">ថែមម៉ោង (ម៉ោង)</th><th rowspan="2" class="c-ot">ប្រាក់ថែមម៉ោង</th>
          <th colspan="2" class="c-lv g-s">ច្បាប់ Leave</th>
          <th rowspan="2" class="c-fd g-s">បាយថ្ងៃត្រង់</th><th rowspan="2" class="c-fd">បាយថែមម៉ោង</th>
          <th rowspan="2" class="c-tt g-s">សរុប ($)</th><th rowspan="2" class="c-tt">សរុប (៛)</th>
        </tr>
        <tr>
          <th class="c-work">ចូល</th><th class="c-work">ចេញ</th><th class="c-work">ចូល</th><th class="c-work">ចេញ</th>
          <th class="c-lv g-s">ម៉ោង Hour</th><th class="c-lv">ប្រាក់ Pay</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot><tr>
        <td colspan="6">សរុប</td><td>${tot.late || '-'}</td><td>${tot.work} ថ្ងៃ</td>
        <td>${fmtHours(tot.normal)}</td><td>$${f4(tot.workPay)}</td>
        <td>${fmtHours(tot.ot)}</td><td>$${f4(tot.otPay)}</td>
        <td>${tot.leaveH ? fmtHours(tot.leaveH) : '-'}</td><td>$${f4(tot.leavePay)}</td>
        <td>${fmtRiel(tot.food)} ៛</td><td>${fmtRiel(tot.foodOt)} ៛</td>
        <td>$${f4(tot.total)}</td><td>${fmtRiel(tot.riel)} ៛</td>
      </tr></tfoot>
    </table>
    <div class="legend"><span><i class="sun"></i>ថ្ងៃអាទិត្យ</span><span><i class="hol"></i>ថ្ងៃបុណ្យ</span></div>
    <div class="sum">
      <table style="width:60%;margin-left:auto;">
        <tr><td>សរុបតាមវត្តមាន</td><td class="r">$${fmtUSD(t.total)}</td></tr>
        ${(t.benefitItems || []).map(p => { const u = payrollItemToUSD(p), sg = u < 0 ? '−' : '+'; return `<tr><td>${sg} ${printEsc(p.name)}</td><td class="r">${sg}$${fmtUSD(Math.abs(u))}</td></tr>`; }).join('')}
        ${(t.deductionItems || []).map(p => `<tr><td>− ${printEsc(p.name)}</td><td class="r">−$${fmtUSD(payrollItemToUSD(p))}</td></tr>`).join('')}
        <tr class="total"><td>ប្រាក់ខែសុទ្ធ</td><td class="r"><strong>$${fmtUSD(t.net)}</strong> (${fmtRiel(t.netRiel)} ៛)</td></tr>
      </table>
    </div>
    <div class="sign"><div>បុគ្គលិក</div><div>អ្នកគ្រប់គ្រង</div><div>អ្នកទទួលបន្ទុកបុគ្គលិក</div></div>
    <div style="margin-top:10px;font-size:10px;color:#6b7280;">បោះពុម្ពនៅថ្ងៃទី ${todayStr()}</div>
  </div>`;
}

function printAttendance() {
  const emp = employees.find(e => e.id === currentAttendanceEmployeeId());
  if (!emp) { customAlert('សូមជ្រើសរើសបុគ្គលិកជាមុនសិន'); return; }
  const month = currentAttendanceMonth();
  openPrintWindow(`វត្តមាន ${emp.name} ${month}`, attendancePrintPage(emp, month), true);
}

// ---------------------------------------------------------------------------
// 2) ព្រីនតារាងប្រាក់ខែ (Payroll) របស់បុគ្គលិកទាំងអស់
// ---------------------------------------------------------------------------
function printPayrollSheet() {
  const month = currentPayrollMonth();
  const list = (typeof payrollEmployeesForMonth === 'function' ? payrollEmployeesForMonth(month) : employees.filter(e => e.status === 'active'))
    .sort((a, b) => (a.dept || '').localeCompare(b.dept || '') || (a.name || '').localeCompare(b.name || ''));
  if (!list.length) { customAlert('មិនមានបុគ្គលិកសកម្មទេ'); return; }
  const g = { work: 0, ot: 0, total: 0, ben: 0, ded: 0, net: 0, netRiel: 0 };
  const rows = list.map((e, i) => {
    const t = summarizeEmpMonth(e, month);
    g.work += t.workDays; g.ot += t.otHours; g.total += t.total;
    g.ben += t.benefitsUSD; g.ded += t.deductionsUSD; g.net += t.net; g.netRiel += t.netRiel;
    return `<tr>
      <td>${i + 1}</td><td>${printEsc(e.username || '-')}</td><td class="l">${printEsc(e.name)}</td>
      <td>${printEsc(e.dept || '-')}</td><td>${t.workDays}</td><td>${t.otHours ? fmtHours(t.otHours) : '-'}</td>
      <td class="r">$${fmtUSD(t.total)}</td><td class="r">+$${fmtUSD(t.benefitsUSD)}</td>
      <td class="r">−$${fmtUSD(t.deductionsUSD)}</td><td class="r"><strong>$${fmtUSD(t.net)}</strong></td>
      <td class="r">${fmtRiel(t.netRiel)} ៛</td><td style="min-width:70px;"></td></tr>`;
  }).join('');
  const html = `<div class="page">
    <h1>តារាងប្រាក់ខែបុគ្គលិក (Payroll)</h1>
    <div class="sub">ខែ ${printEsc(month)} · អត្រាប្តូរប្រាក់ $1 = ${fmtRiel(settings.exchangeRate)} ៛</div>
    <table>
      <thead><tr>
        <th>#</th><th>អត្តលេខ</th><th>ឈ្មោះ</th><th>ផ្នែក</th><th>ថ្ងៃធ្វើការ</th><th>ម៉ោងថែម</th>
        <th>តាមវត្តមាន ($)</th><th>អត្ថប្រយោជន៍ ($)</th><th>ប្រាក់កាត់ ($)</th><th>ប្រាក់ខែសុទ្ធ ($)</th><th>ប្រាក់ខែសុទ្ធ (៛)</th><th>ហត្ថលេខា</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr class="total">
        <td colspan="4">សរុប (${list.length} នាក់)</td><td>${g.work}</td><td>${fmtHours(g.ot)}</td>
        <td class="r">$${fmtUSD(g.total)}</td><td class="r">+$${fmtUSD(g.ben)}</td><td class="r">−$${fmtUSD(g.ded)}</td>
        <td class="r">$${fmtUSD(g.net)}</td><td class="r">${fmtRiel(g.netRiel)} ៛</td><td></td>
      </tr></tfoot>
    </table>
    <div class="sign"><div>អ្នករៀបចំ</div><div>គណនេយ្យករ</div><div>នាយកអនុម័ត</div></div>
    <div style="margin-top:10px;font-size:10px;color:#6b7280;">បោះពុម្ពនៅថ្ងៃទី ${todayStr()}</div>
  </div>`;
  openPrintWindow('Payroll ' + month, html, true);
}

// ---------------------------------------------------------------------------
// 3) ព្រីន Payslip (បុគ្គលិកម្នាក់ ឬទាំងអស់)
// ---------------------------------------------------------------------------
function isStatutoryItemPrint(p) { return /^(ប\.ស\.ស|ពន្ធលើប្រាក់បៀវត្សរ៍)/.test((p && p.name) || ''); }
function payslipPageHtml(emp, month) {
  const t = summarizeEmpMonth(emp, month);
  const I = t.info || { name: emp.name, username: emp.username, position: emp.position, salary: emp.salary };
  const R = 'style="text-align:right;"';
  return `<div class="page ps-wrap">
    <div class="ps-header">
      <div style="font-size:18px;font-weight:700;">បង្កាន់ដៃប្រាក់ខែ / PAYROLL SLIP</div>
      <div style="font-size:12px;color:#6b7280;margin-top:4px;">ខែ ${printEsc(month)}</div>
    </div>
    <table>
      <tr><td style="width:35%;"><strong>ឈ្មោះបុគ្គលិក</strong></td><td>${printEsc(I.name)}</td></tr>
      <tr><td><strong>អត្តលេខ</strong></td><td>${printEsc(I.username || '-')}</td></tr>
      <tr><td><strong>តួនាទី</strong></td><td>${printEsc(I.position || '-')}</td></tr>
      <tr><td><strong>ប្រាក់ខែមូលដ្ឋាន</strong></td><td>$${fmtUSD(parseFloat(I.salary) || 0)}</td></tr>
    </table>
    <table>
      <tr><th>ព័ត៌មាន</th><th ${R}>ចំនួន</th></tr>
      <tr><td>ថ្ងៃធ្វើការ</td><td ${R}>${t.workDays} ថ្ងៃ</td></tr>
      <tr><td>ថ្ងៃច្បាប់</td><td ${R}>${t.leaveDays} ថ្ងៃ</td></tr>
      <tr><td>ថ្ងៃអវត្តមាន</td><td ${R}>${t.absentDays} ថ្ងៃ</td></tr>
      <tr><td>ថ្ងៃមកយឺត</td><td ${R}>${t.lateDays} ថ្ងៃ</td></tr>
      <tr><td>ម៉ោងធម្មតា / ប្រាក់</td><td ${R}>${fmtHours(t.normalHours)} ម៉ោង — $${fmtUSD(t.workPay != null ? t.workPay : t.normalPay)}</td></tr>
      ${t.leavePay ? `<tr><td>សម្រាកមានប្រាក់ឈ្នួល (LeavePay)</td><td ${R}>$${fmtUSD(t.leavePay)}</td></tr>` : ''}
      <tr><td>ម៉ោងថែម / ប្រាក់</td><td ${R}>${fmtHours(t.otHours)} ម៉ោង — $${fmtUSD(t.otPay)}</td></tr>
      <tr><td>ប្រាក់បាយថ្ងៃធម្មតា</td><td ${R}>${fmtRiel(t.foodRiel)} ៛</td></tr>
      <tr><td>ប្រាក់បាយថែមម៉ោង</td><td ${R}>${fmtRiel(t.foodOtRiel)} ៛</td></tr>
      ${t.doubleDays ? `<tr><td>ធ្វើការថ្ងៃអាទិត្យ/បុណ្យ (ឈ្នូល ×${HOLIDAY_MULTIPLIER})</td><td ${R}>${t.doubleDays} ថ្ងៃ</td></tr>` : ''}
      <tr class="ps-total-row"><td>សរុបតាមវត្តមាន</td><td ${R}>$${fmtUSD(t.total)} / ${fmtRiel(t.riel)} ៛</td></tr>
    </table>
    <table>
      <tr><th>អត្ថប្រយោជន៍ / ប្រាក់កាត់</th><th ${R}>ចំនួន</th></tr>
      ${t.benefitItems.map(p => { const u = payrollItemToUSD(p); return `<tr><td>${u < 0 ? '−' : '+'} ${printEsc(p.name)}</td><td ${R}>${u < 0 ? '−$' + fmtUSD(-u) : fmtItemAmount(p)}</td></tr>`; }).join('')}
      ${t.deductionItems.filter(p => !isStatutoryItemPrint(p)).map(p => `<tr><td>− ${printEsc(p.name)}</td><td ${R}>${fmtItemAmount(p)}</td></tr>`).join('')}
      ${t.deductionItems.some(isStatutoryItemPrint) ? `<tr><td colspan="2" style="font-weight:700;background:#f3f4f6;">ការកាត់តាមច្បាប់ (ប.ស.ស / ពន្ធ)</td></tr>` + t.deductionItems.filter(isStatutoryItemPrint).map(p => `<tr><td>− ${printEsc(p.name)}</td><td ${R}>${fmtItemAmount(p)}</td></tr>`).join('') : ''}
      ${(t.benefitItems.length + t.deductionItems.length) === 0 ? '<tr><td colspan="2" style="text-align:center;">មិនមាន</td></tr>' : ''}
      <tr class="ps-total-row"><td>ប្រាក់ខែសុទ្ធ</td><td ${R}>$${fmtUSD(t.net)} / ${fmtRiel(t.netRiel)} ៛</td></tr>
    </table>
    <div class="sign"><div>បុគ្គលិកទទួល</div><div>អ្នកគ្រប់គ្រង</div></div>
    <div style="margin-top:14px;font-size:11px;color:#6b7280;">បង្កើតនៅថ្ងៃទី ${todayStr()}</div>
  </div>`;
}

function printPayslipFor(emp, month) {
  openPrintWindow(`Payslip ${emp.name} ${month}`, payslipPageHtml(emp, month), false);
}

function printPayslip() {
  const emp = employees.find(e => e.id === currentPayrollEmployeeId());
  if (!emp) { customAlert('សូមជ្រើសរើសបុគ្គលិកជាមុនសិន'); return; }
  printPayslipFor(emp, currentPayrollMonth());
}

function printAllPayslips() {
  const month = currentPayrollMonth();
  const list = (typeof payrollEmployeesForMonth === 'function' ? payrollEmployeesForMonth(month) : employees.filter(e => e.status === 'active'))
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  if (!list.length) { customAlert('មិនមានបុគ្គលិកសកម្មទេ'); return; }
  openPrintWindow(`Payslip ទាំងអស់ ${month}`, list.map(e => payslipPageHtml(e, month)).join(''), false);
}

function initPrint() {
  document.getElementById('attendancePrintBtn').addEventListener('click', printAttendance);
  document.getElementById('payrollPrintSheetBtn').addEventListener('click', printPayrollSheet);
  document.getElementById('payrollPrintSlipBtn').addEventListener('click', printPayslip);
  document.getElementById('payrollPrintAllBtn').addEventListener('click', printAllPayslips);
}
