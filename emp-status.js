/* emp-status.js — សម្រាកលំហែ / ព្យួរការងារ / សម្រាកពិសេស
   employees.status នៅជា 'active' ដដែល (នៅជាបុគ្គលិក) · ប្រភេទសម្រាករក្សាក្នុង app_kv */
(function () {
  const KEY = 'emp_leave_status_v1';
  const TYPES = { maternity: 'សម្រាកលំហែ', suspended: 'ព្យួរការងារ', special: 'សម្រាកពិសេស' };
  let data = {};   // { empId: { type, since } }
  const $ = id => document.getElementById(id);
  const parse = v => (typeof v === 'string' ? JSON.parse(v) : v) || {};

  window.empStatus = {
    label: e => TYPES[e.status] || (e.status === 'active' && data[e.id] ? TYPES[data[e.id].type] : ''),
    // តម្រងក្នុងបញ្ជីបុគ្គលិក
    match: (e, f) => {
      const type = TYPES[e.status] ? e.status : (e.status === 'active' && data[e.id] ? data[e.id].type : '');
      return TYPES[f] ? type === f : e.status === f && !type;
    },
    // សម្រាប់ខែ 'YYYY-MM'
    during: (e, month) => (data[e.id] && data[e.id].since.slice(0, 7) <= month ? TYPES[data[e.id].type] : ''),
  };

  async function load() {
    const { data: row, error } = await supabaseClient.from('app_kv').select('value').eq('key', KEY).maybeSingle();
    if (error) throw error;
    data = row ? parse(row.value) : {};
  }
  async function save(id, entry) {
    try {
      await load();   // អានថ្មីមុនសរសេរ
      if (entry) data[id] = entry; else delete data[id];
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value: data, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) throw error;
      renderAll();
    } catch (e) { customAlert('រក្សាទុកស្ថានភាពសម្រាកមិនបាន៖ ' + e.message); }
  }

  // ---------- គណនា ហើយ admin បញ្ជាក់ ----------
  const TAG = '[សម្រាកពិសេស]';
  const r2 = n => Math.round(n * 100) / 100;
  // បើកប្រាក់លំហែ៖ (ប្រាក់ខែ + អត្ថប្រយោជន៍ប្រចាំ) × ៥០% × ៣ ខែ
  const maternityPay = (salary, benefits) => r2((salary + benefits) * 0.5 * 3);
  const oneYear = (start, at) => !!start && `${+start.slice(0, 4) + 1}${start.slice(4)}` <= at;

  async function payItem(emp, id, name, month, amount) {
    if (guardLocked(month, 'បន្ថែមប្រាក់')) return false;
    const item = { id, employeeId: emp.id, type: 'benefit', name, recurrence: 'variable', month, currency: 'USD', amount };
    const i = payrollItems.findIndex(x => x.id === id);
    if (i >= 0) payrollItems[i] = item; else payrollItems.push(item);
    await upsertPayrollItemRow(item);
    logAudit('item_add', { entity: 'payroll_item', ref: id, month, employeeId: emp.id, new: { name, type: 'benefit', currency: 'USD', amount } });
    renderPayrollTab();
    return true;
  }

  // ដកពីច្បាប់ប្រចាំឆ្នាំសិន ថ្ងៃដែលលើសកត់ជាច្បាប់មានប្រាក់ (ត្រូវធ្វើសង)
  async function applySpecial(emp, dates, annualLeft) {
    let annual = Math.max(0, Math.floor(annualLeft)), done = 0, owed = 0;
    for (const date of dates) {
      const type = annual > 0 ? 'annual' : 'paid';
      const row = { employee_id: emp.id, leave_type: type, start_date: date, end_date: date, reason: `${TAG} សម្រាកពិសេស`, status: 'approved', decided_at: new Date().toISOString() };
      const { data, error } = await supabaseClient.from('leave_requests').insert(row).select().maybeSingle();
      if (error) { customAlert(`រក្សាទុកបាន ${done} ថ្ងៃ រួចមានបញ្ហា៖ ${error.message}`); return false; }
      leaveRequests.unshift(data || { id: 'local_' + date, ...row });
      const rec = { status: 'leave', checkin: '', checkout: '', breakOut: '', breakIn: '' };
      (attendance[date] || (attendance[date] = {}))[emp.id] = rec;
      await upsertAttendanceRecord(date, emp.id, rec);
      if (type === 'annual') annual--; else owed++;
      done++;
    }
    renderAll();
    customAlert(`✓ បានកត់ ${done} ថ្ងៃ` + (owed ? ` · ${owed} ថ្ងៃត្រូវធ្វើសងក្នុង ៩០ ថ្ងៃ` : ''));
    return true;
  }

  function review(emp, type, since) {
    const month = since.slice(0, 7);
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px';
    box.innerHTML = `<div style="background:var(--card,#fff);color:var(--text,#111);border-radius:14px;padding:20px;width:100%;max-width:420px;max-height:90vh;overflow:auto">
      <b>${TYPES[type]} · ${emp.name.replace(/</g, '&lt;')}</b><div id="esBody" style="margin:10px 0"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="secondary" id="esNo">រំលង</button><button id="esOk">✓ បញ្ជាក់</button></div></div>`;
    document.body.appendChild(box);
    const q = id => box.querySelector('#' + id);
    q('esNo').onclick = () => box.remove();
    let run;

    if (type === 'maternity') {
      const rate = Number(settings.exchangeRate) || 4000;
      const ben = payrollItems.filter(p => p.employeeId === emp.id && p.type === 'benefit' && p.recurrence !== 'variable')
        .reduce((s, p) => s + (p.currency === 'KHR' ? p.amount / rate : Number(p.amount) || 0), 0);
      const ok = oneYear(emp.startDate, since);
      q('esBody').innerHTML = `<p>($${r2(Number(emp.salary) || 0)} + $${r2(ben)}) × ៥០% × ៣ ខែ</p>
        ${ok ? '' : '<p style="color:#dc2626">⚠ ធ្វើការមិនទាន់គ្រប់ ១ ឆ្នាំ៖ តាមច្បាប់មិនទាន់ដល់លក្ខខណ្ឌ (ដាក់ 0 បើមិនបើក)</p>'}
        <label>ចំនួនបើក ($)</label><input type="number" id="esAmt" min="0" step="0.01" value="${ok ? maternityPay(Number(emp.salary) || 0, ben) : 0}">
        <p style="font-size:.8rem">បើកក្នុងខែ ${month} (មុនសម្រាក)។ ⚠ អត្ថប្រយោជន៍ «រាល់ខែ» នៅបន្តបូក សូមពិនិត្យ កុំឲ្យបើកពីរដង។</p>`;
      run = () => +q('esAmt').value > 0 ? payItem(emp, `auto_maternity_${emp.id}_${since}`, 'ប្រាក់សម្រាកលំហែមាតុភាព (៥០%)', month, r2(+q('esAmt').value)) : true;
    } else if (type === 'special') {
      q('esBody').innerHTML = `<label>ដល់ថ្ងៃ</label><input type="date" id="esTo" min="${since}" value="${since}"><p id="esInfo"></p>`;
      let dates = [], left = 0;
      const info = () => {
        const year = +since.slice(0, 4);
        const taken = new Set(leaveRequests.filter(r => r.employee_id === emp.id && r.status === 'approved' && String(r.reason).startsWith(TAG) && r.start_date.slice(0, 4) === String(year)).map(r => r.start_date));
        const all = leaveCountDates(since, q('esTo').value || since);
        dates = all.filter(d => d.slice(0, 4) === String(year) && !((attendance[d] || {})[emp.id] || {}).checkin &&
          !leaveRequests.some(r => r.employee_id === emp.id && r.status === 'approved' && r.start_date <= d && d <= r.end_date));
        left = Math.max(0, calcLeaveBalanceRow(emp, year, lbRules).remaining);
        const over = taken.size + dates.length > 7;
        q('esInfo').innerHTML = `ថ្ងៃត្រូវកត់៖ <b>${dates.length}</b> · ប្រើរួចឆ្នាំនេះ ${taken.size}/7<br>ច្បាប់ប្រចាំឆ្នាំនៅសល់ ${left}` +
          (over ? '<br><span style="color:#dc2626">⚠ លើស ៧ ថ្ងៃក្នុងមួយឆ្នាំ</span>' : '');
        q('esOk').disabled = over || !dates.length;
      };
      q('esTo').onchange = info; info();
      run = () => {
        if ([...new Set(dates.map(d => d.slice(0, 7)))].some(m => guardLocked(m, 'កត់សម្រាកពិសេស'))) return false;
        return applySpecial(emp, dates, left);
      };
    } else {
      q('esBody').innerHTML = `<label>មូលហេតុ *</label><input type="text" id="esWhy"><label>ដល់ថ្ងៃ</label><input type="date" id="esTo" min="${since}">
        <label>ប្រាក់ត្រូវបើក ($) — លំនាំដើមមិនបើក</label><input type="number" id="esAmt" min="0" step="0.01" value="0">`;
      run = async () => {
        const why = q('esWhy').value.trim();
        if (!why) { customAlert('សូមបញ្ចូលមូលហេតុ'); return false; }
        if (+q('esAmt').value > 0 && !(await payItem(emp, `auto_suspend_${emp.id}_${since}`, 'ប្រាក់ពេលព្យួរការងារ', month, r2(+q('esAmt').value)))) return false;
        await save(emp.id, { type, since, to: q('esTo').value, note: why });
        return true;
      };
    }
    q('esOk').onclick = async () => {
      q('esOk').disabled = true;
      if (await run()) box.remove(); else q('esOk').disabled = false;
    };
  }

  const filter = $('statusFilter');
  Object.entries(TYPES).forEach(([v, t]) => filter.insertBefore(new Option(t, v), filter.querySelector('[value="inactive"]')));

  const sel = $('empStatus');
  if (!sel) return;
  Object.entries(TYPES).forEach(([v, t]) => sel.insertBefore(new Option(t, v), sel.querySelector('[value="inactive"]')));
  sel.closest('.form-group').insertAdjacentHTML('beforeend',
    '<div id="empSinceBox" style="display:none;margin-top:6px"><label>ចាប់ពីថ្ងៃ</label><input type="date" id="empSince"></div>');
  const showSince = () => {
    $('empSinceBox').style.display = TYPES[sel.value] ? '' : 'none';
    if (TYPES[sel.value] && !$('empSince').value) $('empSince').value = todayStr();
  };
  sel.addEventListener('change', showSince);

  const openEdit = window.openEditModal, openAdd = window.openAddModal, saveEmp = window.saveEmployee;
  window.openAddModal = function () { openAdd.apply(this, arguments); $('empSince').value = ''; showSince(); };
  window.openEditModal = function (id) {
    openEdit.apply(this, arguments);
    const e = employees.find(x => x.id === id), s = data[id];
    $('empSince').value = s ? s.since : '';
    if (e && e.status === 'active' && s) sel.value = s.type;
    showSince();
  };
  window.saveEmployee = async function () {
    const type = sel.value, since = $('empSince').value || todayStr(), id = editingId;
    if (TYPES[type]) sel.value = 'active';
    await saveEmp.apply(this, arguments);
    if ($('modalOverlay').classList.contains('open')) { sel.value = type; return; }   // រក្សាទុកមិនជោគជ័យ
    const empId = id || (employees[employees.length - 1] || {}).id;
    if (TYPES[type]) {
      await save(empId, { ...(data[empId] && data[empId].type === type ? data[empId] : {}), type, since });
      const emp = employees.find(x => x.id === empId);
      if (emp) review(emp, type, since);
    }
    else if (data[empId]) await save(empId, null);
  };

  // script.js ភ្ជាប់ប៊ូតុង «រក្សាទុក» ទៅអនុគមន៍ដើមផ្ទាល់ → ត្រូវប្តូរមកប្រើអនុគមន៍ថ្មី
  const btn = $('saveBtn');
  btn.removeEventListener('click', saveEmp);
  btn.addEventListener('click', () => window.saveEmployee());

  // ជួរដែលកំហុសមុនបានរក្សាទុកប្រភេទសម្រាកក្នុង status → ត្រឡប់ជា active វិញ
  async function heal() {
    for (const e of employees.filter(x => TYPES[x.status])) {
      const type = e.status;
      await save(e.id, { type, since: (data[e.id] && data[e.id].since) || todayStr() });
      if (!data[e.id]) continue;                       // កត់មិនបាន → កុំប្តូរ status
      e.status = 'active';
      if (!(await upsertEmployee(e))) e.status = type;
    }
  }

  const boot = () => {
    if (!sessionStorage.getItem('app_session_token') || !employees.length) return setTimeout(boot, 1500);
    load().then(heal).then(renderAll).catch(e => console.warn('emp-status:', e.message));
  };
  boot();
})();
