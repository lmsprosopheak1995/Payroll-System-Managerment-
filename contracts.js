// ===========================================================================
// contracts.js — តាមដានកិច្ចសន្យាការងារ (Admin)
// - ផ្ទាំង "កិច្ចសន្យាការងារ" ក្រោមម៉ឺនុយ Payrolls · ស្លាកជូនដំណឹងជិតផុត/ផុតហើយ
// - បន្ថែម / កែ / លុប / បន្តកិច្ចសន្យា · Export Excel(CSV) · ព្រីន
// - 🚪 មិនបន្តកិច្ចសន្យា (បុគ្គលិក/ក្រុមហ៊ុន) + ប៉ាន់ស្មានប្រាក់បំណាច់ ៥% + កំណត់ជា «ឈប់បម្រើការ» ស្វ័យប្រវត្តិ
// - បង្កើតកិច្ចសន្យាបន្ទាប់ស្វ័យប្រវត្តិ ពេលផុតកំណត់ (ផែនការ «បន្ទាប់ពីផុត» ក្នុងកិច្ចសន្យានីមួយៗ) + ព្រមានបើ FDC សរុប > ២ ឆ្នាំ
// - បន្ថែមបុគ្គលិកថ្មី៖ ជ្រើសកិច្ចសន្យា ២/៣/៦/១២ ខែ ឬមិនកំណត់ → បង្កើតក្នុងផ្ទាំងនេះស្វ័យប្រវត្តិ
// - 📄 បង្កើតឯកសារកិច្ចសន្យា (គំរូអត្ថបទ + ទិន្នន័យបុគ្គលិក) ព្រីន/PDF/Word
// - ឯកសារភ្ជាប់ (PDF/រូបភាពស្កេនកិច្ចសន្យា) ក្នុង Storage ឯកជន bucket contract-files · បើកតាម signed URL ៥ នាទី
// - ទិន្នន័យក្នុងតារាង work_contracts (រត់ contracts.sql មុន)
// ត្រូវផ្ទុកក្រោយ script.js
// ===========================================================================
(function () {
  'use strict';

  const WARN_KEY = 'contract_warn_days_v1';
  const BUCKET = 'contract-files';
  const MAX_MB = 10;
  const OK_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  const TYPE_LABELS = { fixed: 'កំណត់រយៈពេល (FDC)', undetermined: 'មិនកំណត់រយៈពេល (UDC)' };
  const STATUS_LABELS = { active: 'កំពុងដំណើរការ', soon: 'ជិតផុតកំណត់', expired: 'ផុតកំណត់ហើយ', renewed: 'បានបន្តរួច', ended: 'បានបញ្ចប់', none: 'គ្មានកិច្ចសន្យា' };
  const STATUS_CLASS = { active: 'active', soon: 'pending', expired: 'inactive', renewed: 'active', ended: 'inactive', none: 'inactive' };

  let contracts = [];
  let loadError = null;
  let warnDays = parseInt(localStorage.getItem(WARN_KEY) || '30', 10) || 30;

  const $ = id => document.getElementById(id);
  const esc = s => escapeHtml(String(s == null ? '' : s));
  const parse = s => new Date(s + 'T00:00:00Z');
  const iso = d => d.toISOString().slice(0, 10);
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
  // ចាប់ផ្តើម + N ខែ − ១ ថ្ងៃ (ឧ. 04/12/2026 + 3 ខែ → 03/03/2027)
  function endFromMonths(start, months) {
    const d = parse(start), day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + months);
    if (d.getUTCDate() !== day) d.setUTCDate(0);
    d.setUTCDate(d.getUTCDate() - 1);
    return iso(d);
  }
  const today = () => todayStr();

  function effStatus(c) {
    if (c.status === 'renewed') return 'renewed';
    if (c.status === 'ended') return 'ended';
    if (c.contract_type === 'undetermined' || !c.end_date) return 'active';
    const left = diffDays(today(), c.end_date);
    if (left < 0) return 'expired';
    if (left <= warnDays) return 'soon';
    return 'active';
  }
  const daysLeft = c => (c.contract_type === 'undetermined' || !c.end_date) ? null : diffDays(today(), c.end_date);

  // ---- data ----
  async function load() {
    const { data, error } = await supabaseClient.from('work_contracts').select('*').order('end_date', { ascending: true, nullsFirst: false });
    if (error) { loadError = error; contracts = []; console.error('load contracts failed', error); }
    else { loadError = null; contracts = data || []; }
    updateBadge();
    if (!loadError) await processAutoNext();
  }

  function currentList() {            // កិច្ចសន្យាបច្ចុប្បន្នរបស់បុគ្គលិកម្នាក់ៗ (ថ្មីបំផុត មិនទាន់ត្រូវបានបន្ត)
    const byEmp = {};
    contracts.filter(c => c.status !== 'renewed').forEach(c => {
      const cur = byEmp[c.employee_id];
      if (!cur || (c.start_date || '') > (cur.start_date || '')) byEmp[c.employee_id] = c;
    });
    return byEmp;
  }

  function alertCount() {
    const cur = currentList();
    return Object.values(cur).filter(c => ['soon', 'expired'].includes(effStatus(c))).length;
  }
  function updateBadge() {
    const nav = document.querySelector('.nav-item[data-tab="contracts"] .lbl');
    if (!nav) return;
    let b = nav.querySelector('.ct-badge');
    const n = alertCount();
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('span'); b.className = 'ct-badge'; b.style.cssText = 'margin-left:6px;background:#dc2626;color:#fff;border-radius:10px;padding:0 6px;font-size:.68rem;'; nav.appendChild(b); }
    b.textContent = n;
  }

  // ---- បង្កើតកិច្ចសន្យាបន្ទាប់ស្វ័យប្រវត្តិ ពេលកិច្ចសន្យាផុត (ដំណើរការពេល admin បើកកម្មវិធី/ផ្ទាំងនេះ) ----
  const END_REASONS = { employee_declines: 'បុគ្គលិកមិនបន្ត', company_declines: 'ក្រុមហ៊ុនមិនបន្ត', other: 'ផ្សេងៗ' };
  let autoBusy = false;
  async function processAutoNext() {
    if (autoBusy || typeof employees === 'undefined' || !employees.length) return;
    autoBusy = true;
    const created = [], deactivated = [];
    try {
      // កិច្ចសន្យាដែលបានសម្រេច «មិនបន្ត» → កំណត់បុគ្គលិកជា «ឈប់បម្រើការ» ក្រោយថ្ងៃធ្វើការចុងក្រោយ
      for (const c of contracts.filter(x => x.status === 'ended' && x.deactivate_emp && x.last_day && x.last_day < today())) {
        const emp = employees.find(e => e.id === c.employee_id);
        if (!emp || emp.status !== 'active') { await q().update({ deactivate_emp: false }).eq('id', c.id); continue; }
        const prev = emp.status;
        emp.status = 'inactive';
        if (typeof renderAll === 'function') renderAll();
        if (typeof upsertEmployee === 'function' && !(await upsertEmployee(emp))) { emp.status = prev; if (typeof renderAll === 'function') renderAll(); continue; }
        await q().update({ deactivate_emp: false, updated_at: new Date().toISOString() }).eq('id', c.id);
        deactivated.push(`${emp.name} (${END_REASONS[c.end_reason] || 'មិនបន្ត'}, ថ្ងៃចុងក្រោយ ${dmy(c.last_day)})`);
      }
      for (let round = 0; round < 6; round++) {
        const due = contracts.filter(c => c.status === 'active' && c.contract_type === 'fixed' && c.end_date && c.end_date < today() &&
          c.auto_next && c.auto_next !== 'none' &&
          !contracts.some(o => o.employee_id === c.employee_id && o.id !== c.id && (o.start_date || '') > (c.start_date || '')));
        if (!due.length) break;
        let did = false;
        for (const c of due) {
          const emp = employees.find(e => e.id === c.employee_id);
          if (!emp || emp.status !== 'active') continue;                    // មិនបង្កើតសម្រាប់អ្នកឈប់
          const start = addDays(c.end_date, 1);
          const udc = c.auto_next === 'udc', months = udc ? null : parseInt(c.auto_next, 10);
          const row = {
            employee_id: c.employee_id, contract_type: udc ? 'undetermined' : 'fixed', start_date: start, months,
            end_date: udc ? null : endFromMonths(start, months), status: 'active', auto_next: 'none', auto_created: true,
            note: `បង្កើតស្វ័យប្រវត្តិ បន្តពីកិច្ចសន្យា ${dmy(c.start_date)} → ${dmy(c.end_date)} (ត្រូវចុះហត្ថលេខា)`, updated_at: new Date().toISOString()
          };
          const ins = await q().insert(row);
          if (ins.error) { console.warn('auto-next insert failed', ins.error); continue; }   // ឧ. ស្ទួន (unique index) → រំលង
          await q().update({ status: 'renewed', updated_at: new Date().toISOString() }).eq('id', c.id);
          created.push(`${emp.name}៖ ${udc ? 'មិនកំណត់រយៈពេល' : months + ' ខែ'} ចាប់ពី ${dmy(start)}`);
          did = true;
        }
        const r = await q().select('*').order('end_date', { ascending: true, nullsFirst: false });
        if (!r.error) contracts = r.data || [];
        if (!did) break;
      }
    } catch (err) { console.error('processAutoNext failed', err); }
    autoBusy = false;
    if (deactivated.length) {
      const r2 = await q().select('*').order('end_date', { ascending: true, nullsFirst: false });
      if (!r2.error) contracts = r2.data || contracts;
      updateBadge();
      if ($('ctBody')) render();
      customAlert('🚪 បានកំណត់បុគ្គលិកជា «ឈប់បម្រើការ» ' + deactivated.length + ' ៖\n' + deactivated.join('\n') + '\n\nសូមទូទាត់ប្រាក់បៀវត្សន៍ចុងក្រោយ និងប្រាក់បំណាច់តាមដៃ។');
    }
    if (created.length) {
      updateBadge();
      if ($('ctBody')) render();
      customAlert('🤖 បានបង្កើតកិច្ចសន្យាបន្ទាប់ស្វ័យប្រវត្តិ ' + created.length + ' ៖\n' + created.join('\n') + '\n\n⚠️ សូមបោះពុម្ពឯកសារ ឱ្យចុះហត្ថលេខា (ប៊ូតុង 📄) — ការមិនចុះកិច្ចសន្យាថ្មី ហើយបន្តធ្វើការ អាចត្រូវចាត់ទុកជាកិច្ចសន្យាមិនកំណត់រយៈពេល។');
    }
  }

  const fdcMonthsTotal = empId => contracts.filter(c => c.employee_id === empId && c.contract_type === 'fixed' && c.start_date && c.end_date)
    .reduce((s2, c) => s2 + (diffDays(c.start_date, c.end_date) + 1) / 30.4375, 0);

  // ---- render ----
  function rowsFor(view, filter, q) {
    const cur = currentList();
    const emps = employees.filter(e => e.status === 'active').filter(e => employeeMatchesSearch(e, q));
    const rows = [];
    if (view === 'all') {
      contracts.forEach(c => { const e = employees.find(x => x.id === c.employee_id); if (e && employeeMatchesSearch(e, q)) rows.push({ e, c, st: effStatus(c) }); });
    } else {
      emps.forEach(e => rows.push({ e, c: cur[e.id] || null, st: cur[e.id] ? effStatus(cur[e.id]) : 'none' }));
    }
    const f = filter === 'all' ? rows : rows.filter(r => (filter === 'alert' ? ['soon', 'expired'].includes(r.st) : r.st === filter));
    return f.sort((a, b) => {
      const ra = a.c && a.c.end_date ? a.c.end_date : '9999', rb = b.c && b.c.end_date ? b.c.end_date : '9999';
      return a.st === 'none' ? -1 : b.st === 'none' ? 1 : ra.localeCompare(rb);
    });
  }

  function render() {
    const body = $('ctBody'); if (!body) return;
    if (loadError) {
      $('ctStats').innerHTML = '';
      body.innerHTML = '';
      $('ctEmpty').style.display = 'block';
      $('ctEmpty').textContent = '⚠️ មិនអាចអានតារាងកិច្ចសន្យាបានទេ៖ ' + (loadError.message || loadError) + ' — សូមរត់ contracts.sql ក្នុង Supabase មុន។';
      return;
    }
    const view = $('ctView').value, filter = $('ctFilter').value, q = ($('ctSearch').value || '').toLowerCase().trim();
    const cur = currentList();
    const activeEmps = employees.filter(e => e.status === 'active');
    const counts = { active: 0, soon: 0, expired: 0, none: 0 };
    activeEmps.forEach(e => { const st = cur[e.id] ? effStatus(cur[e.id]) : 'none'; if (counts[st] != null) counts[st]++; });
    $('ctStats').innerHTML = `
      <div class="stat-card"><div class="num">${counts.active}</div><div class="label">កំពុងដំណើរការ</div></div>
      <div class="stat-card"><div class="num" style="color:#d97706">${counts.soon}</div><div class="label">ជិតផុត (≤ ${warnDays} ថ្ងៃ)</div></div>
      <div class="stat-card"><div class="num" style="color:#dc2626">${counts.expired}</div><div class="label">ផុតកំណត់ហើយ</div></div>
      <div class="stat-card"><div class="num" style="color:#64748b">${counts.none}</div><div class="label">គ្មានកិច្ចសន្យា</div></div>`;
    const rows = rowsFor(view, filter, q);
    $('ctEmpty').style.display = rows.length ? 'none' : 'block';
    $('ctEmpty').textContent = 'គ្មានទិន្នន័យ';
    body.innerHTML = rows.map(({ e, c, st }) => {
      const left = c ? daysLeft(c) : null;
      const leftTxt = c == null ? '-' : left == null ? '∞' : left < 0 ? `ហួស ${-left} ថ្ងៃ` : `${left} ថ្ងៃ`;
      const act = c
        ? `<button data-ct-renew="${c.id}" title="បន្តកិច្ចសន្យា">🔄 បន្ត</button>${c.status === 'active' && c.contract_type === 'fixed' ? ` <button class="secondary" data-ct-end="${c.id}" title="មិនបន្តកិច្ចសន្យា (បុគ្គលិក ឬក្រុមហ៊ុន)">🚪 មិនបន្ត</button>` : ''} <button class="secondary" data-ct-doc="${c.id}" title="បង្កើតឯកសារកិច្ចសន្យា">📄</button> <button class="secondary" data-ct-edit="${c.id}">✏️</button> <button class="danger" data-ct-del="${c.id}">🗑</button>`
        : `<button data-ct-add="${e.id}">➕ បន្ថែម</button>`;
      return `<tr>
        <td>${esc(e.username || '-')}</td><td>${esc(e.name)}</td><td>${esc(e.dept || '-')}</td>
        <td>${c ? esc(TYPE_LABELS[c.contract_type] || c.contract_type) : '-'}</td>
        <td>${c ? esc(c.start_date) : '-'}</td><td>${c ? esc(c.end_date || '-') : '-'}</td>
        <td>${leftTxt}</td>
        <td><span class="badge ${STATUS_CLASS[st]}">${STATUS_LABELS[st]}</span>${c && c.status === 'ended' && c.end_reason ? `<br><small style="font-size:.68rem;">${esc(END_REASONS[c.end_reason] || '')}${c.last_day ? ' · ថ្ងៃចុងក្រោយ ' + esc(dmy(c.last_day)) : ''}</small>` : ''}${c && c.auto_created && !c.signed_date ? '<br><span class="badge pending" title="បង្កើតស្វ័យប្រវត្តិ — ត្រូវបោះពុម្ព និងចុះហត្ថលេខា (បំពេញ «ថ្ងៃចុះហត្ថលេខា» ពេលចុះរួច)">🤖 ត្រូវចុះហត្ថលេខា</span>' : ''}${c && c.contract_type === 'fixed' && fdcMonthsTotal(c.employee_id) > 24.2 ? '<br><span class="badge inactive" title="FDC សរុបលើស ២ ឆ្នាំ ច្បាប់អាចចាត់ទុកជា UDC — សូមពិនិត្យជាមួយ MLVT/ផ្នែកច្បាប់">⚠️ FDC > ២ ឆ្នាំ</span>' : ''}</td>
        <td style="font-size:.72rem;">${c && c.status === 'active' && c.contract_type === 'fixed' ? (c.auto_next && c.auto_next !== 'none' ? '➡ ' + esc(nextLabel(c.auto_next)) : '<span style="color:var(--text-muted)">-</span>') : '-'}</td>
        <td style="max-width:200px;white-space:normal;font-size:.72rem;color:var(--text-muted);">${c ? esc(c.note || '') : ''}</td>
        <td>${c ? `<button class="secondary" data-ct-files="${c.id}" title="ឯកសារកិច្ចសន្យា">📎 ${(Array.isArray(c.files) ? c.files : []).length}</button>` : '-'}</td>
        <td style="white-space:nowrap;">${act}</td></tr>`;
    }).join('');
  }

  // ---- modal ----
  function openForm(opts) {
    $('ctModal')?.remove();
    const c = opts.contract || {};
    const wrap = document.createElement('div');
    wrap.id = 'ctModal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:30px 12px;overflow:auto;';
    const fld = 'padding:7px 10px;border:1px solid var(--border,#cbd5e1);border-radius:8px;background:var(--card-bg,#fff);color:inherit;font:inherit;width:100%;box-sizing:border-box;';
    const empOpts = employees.filter(e => e.status === 'active' || e.id === c.employee_id)
      .map(e => `<option value="${esc(e.id)}" ${e.id === (c.employee_id || opts.employeeId) ? 'selected' : ''}>${esc(e.username || '')} — ${esc(e.name)}</option>`).join('');
    wrap.innerHTML = `
      <div style="background:var(--card-bg,#fff);color:var(--text,#111827);border-radius:14px;width:min(560px,100%);padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.3);">
        <strong style="font-size:1rem;">${esc(opts.title)}</strong>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">
          <label style="grid-column:1/3">បុគ្គលិក<select id="ctEmp" style="${fld}" ${opts.lockEmp ? 'disabled' : ''}>${empOpts}</select></label>
          <label>ប្រភេទកិច្ចសន្យា<select id="ctType" style="${fld}"><option value="fixed">${TYPE_LABELS.fixed}</option><option value="undetermined">${TYPE_LABELS.undetermined}</option></select></label>
          <label>លេខកិច្ចសន្យា<input id="ctNo" style="${fld}" value="${esc(c.contract_no || '')}"></label>
          <label>ចាប់ផ្តើម<input type="date" id="ctStart" style="${fld}" value="${esc(c.start_date || '')}"></label>
          <label>រយៈពេល (ខែ)<input type="number" id="ctMonths" min="1" style="${fld}" value="${c.months || ''}"></label>
          <label>ផុតកំណត់<input type="date" id="ctEnd" style="${fld}" value="${esc(c.end_date || '')}"></label>
          <label>ថ្ងៃចុះហត្ថលេខា<input type="date" id="ctSigned" style="${fld}" value="${esc(c.signed_date || '')}"></label>
          <label style="grid-column:1/3">🤖 បន្ទាប់ពីកិច្ចសន្យានេះផុត<select id="ctNext" style="${fld}">${NEXT_OPTIONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
          <label style="grid-column:1/3">កំណត់ចំណាំ<textarea id="ctNote" rows="2" style="${fld}">${esc(c.note || '')}</textarea></label>
          <label style="grid-column:1/3">📎 ឯកសារភ្ជាប់ (PDF/រូបភាពស្កេន ≤ ${MAX_MB} MB — មិនចាំបាច់)<input type="file" id="ctFiles" multiple accept="application/pdf,image/*" style="${fld}"></label>
        </div>
        <div id="ctErr" style="color:#dc2626;font-size:.8rem;margin-top:8px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button type="button" class="secondary" id="ctCancel">បោះបង់</button>
          <button type="button" id="ctSave">💾 រក្សាទុក</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const g = id => wrap.querySelector('#' + id);
    g('ctType').value = c.contract_type || 'fixed';
    g('ctNext').value = c.auto_next || 'none';
    const syncEnd = () => {
      const t = g('ctType').value;
      g('ctMonths').disabled = g('ctEnd').disabled = g('ctNext').disabled = (t === 'undetermined');
      if (t === 'fixed' && g('ctStart').value && parseInt(g('ctMonths').value, 10) > 0) g('ctEnd').value = endFromMonths(g('ctStart').value, parseInt(g('ctMonths').value, 10));
    };
    ['ctType', 'ctStart', 'ctMonths'].forEach(id => g(id).addEventListener('input', syncEnd));
    g('ctType').addEventListener('change', syncEnd);
    g('ctEnd').addEventListener('change', () => { g('ctMonths').value = ''; });
    syncEnd();
    g('ctCancel').onclick = () => wrap.remove();
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) wrap.remove(); });
    g('ctSave').onclick = async () => {
      const row = {
        employee_id: g('ctEmp').value, contract_type: g('ctType').value, contract_no: g('ctNo').value.trim() || null,
        start_date: g('ctStart').value, months: parseInt(g('ctMonths').value, 10) || null,
        end_date: g('ctType').value === 'undetermined' ? null : (g('ctEnd').value || null),
        signed_date: g('ctSigned').value || null, note: g('ctNote').value.trim() || null, auto_next: (g('ctType').value === 'undetermined') ? 'none' : g('ctNext').value, updated_at: new Date().toISOString()
      };
      if (!row.employee_id || !row.start_date) { g('ctErr').textContent = 'សូមជ្រើសបុគ្គលិក និងថ្ងៃចាប់ផ្តើម'; return; }
      if (row.contract_type === 'fixed' && !row.end_date) { g('ctErr').textContent = 'សូមបញ្ចូលថ្ងៃផុតកំណត់ ឬរយៈពេល (ខែ)'; return; }
      if (row.end_date && row.end_date < row.start_date) { g('ctErr').textContent = 'ថ្ងៃផុតកំណត់មុនថ្ងៃចាប់ផ្តើម'; return; }
      g('ctSave').disabled = true;
      try {
        const id = await opts.onSave(row);
        await load();
        const fl = g('ctFiles').files;
        if (fl.length) {
          try { await uploadFiles(id, fl); await load(); }
          catch (err) { render(); g('ctErr').textContent = 'កិច្ចសន្យារក្សាទុករួច តែឯកសារផ្ញើមិនបាន៖ ' + (err.message || err) + ' — សាកល្បងម្តងទៀតតាមប៊ូតុង 📎 ក្នុងតារាង'; g('ctSave').disabled = false; g('ctSave').textContent = 'បិទ'; g('ctSave').onclick = () => wrap.remove(); return; }
        }
        wrap.remove(); render();
      } catch (err) { g('ctErr').textContent = 'រក្សាទុកមិនបានជោគជ័យ៖ ' + (err.message || err); g('ctSave').disabled = false; }
    };
  }

  const q = () => supabaseClient.from('work_contracts');
  async function must(p) { const { error } = await p; if (error) throw error; }
  async function insertRow(row) { const { data, error } = await q().insert(row).select('id').single(); if (error) throw error; return data.id; }

  function addContract(employeeId) {
    openForm({ title: '➕ បន្ថែមកិច្ចសន្យា', employeeId, onSave: insertRow });
  }
  function editContract(id) {
    const c = contracts.find(x => x.id === id); if (!c) return;
    openForm({ title: '✏️ កែកិច្ចសន្យា', contract: c, lockEmp: true, onSave: async row => { await must(q().update(row).eq('id', id)); return id; } });
  }
  function renewContract(id) {
    const c = contracts.find(x => x.id === id); if (!c) return;
    const start = c.end_date ? addDays(c.end_date, 1) : today();
    const months = c.months || 3;
    openForm({
      title: '🔄 បន្តកិច្ចសន្យា (កិច្ចសន្យាចាស់នឹងត្រូវកត់ជា «បានបន្តរួច»)',
      contract: { employee_id: c.employee_id, contract_type: c.contract_type, start_date: start, months, end_date: c.contract_type === 'fixed' ? endFromMonths(start, months) : null, contract_no: '', note: '' },
      lockEmp: true,
      onSave: async row => { const nid = await insertRow(row); await must(q().update({ status: 'renewed', updated_at: new Date().toISOString() }).eq('id', id)); return nid; }
    });
  }
  async function delContract(id) {
    if (!(await customConfirm('លុបកិច្ចសន្យានេះ?'))) return;
    const old = contracts.find(x => x.id === id);
    const paths = (old && Array.isArray(old.files) ? old.files : []).map(f => f.path);
    const { error } = await q().delete().eq('id', id);
    if (error) { customAlert('លុបមិនបានជោគជ័យ៖ ' + error.message); return; }
    if (paths.length) { try { await supabaseClient.storage.from(BUCKET).remove(paths); } catch (e) { console.warn('remove files failed', e); } }
    await load(); render();
  }

  // ---- ឯកសារភ្ជាប់ ----
  const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

  async function uploadFiles(contractId, fileList) {
    const c = contracts.find(x => x.id === contractId);
    const files = Array.isArray(c && c.files) ? c.files.slice() : [];
    const added = [];
    let i = 0;
    for (const f of Array.from(fileList)) {
      if (!OK_TYPES.includes(f.type)) throw new Error(`"${f.name}" ប្រភេទមិនអនុញ្ញាត (ត្រឹមតែ PDF, JPG, PNG, WEBP)`);
      if (f.size > MAX_MB * 1048576) throw new Error(`"${f.name}" ធំជាង ${MAX_MB} MB`);
      const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
      const path = `${contractId}/${Date.now()}_${i++}.${ext}`;       // ឈ្មោះសុវត្ថិភាព (ឈ្មោះដើមរក្សាក្នុង metadata)
      const { error } = await supabaseClient.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
      if (error) throw error;
      added.push({ path, name: f.name, size: f.size, type: f.type, uploaded_at: new Date().toISOString() });
    }
    const { error } = await q().update({ files: files.concat(added), updated_at: new Date().toISOString() }).eq('id', contractId);
    if (error) {                                                      // លុបឯកសារដែលទើបផ្ញើ បើកត់ត្រាមិនបាន
      await supabaseClient.storage.from(BUCKET).remove(added.map(a => a.path));
      throw error;
    }
  }

  async function openFile(path) {
    const { data, error } = await supabaseClient.storage.from(BUCKET).createSignedUrl(path, 300);
    if (error || !data) { customAlert('បើកឯកសារមិនបាន៖ ' + ((error && error.message) || '')); return; }
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  // ទាញយក (save) ឯកសារ ដោយប្រើឈ្មោះដើម — Content-Disposition: attachment តាម signed URL
  async function downloadFile(f) {
    const { data, error } = await supabaseClient.storage.from(BUCKET).createSignedUrl(f.path, 300, { download: f.name || true });
    if (error || !data) throw new Error((error && error.message) || 'មិនអាចបង្កើតតំណ');
    const a = document.createElement('a');
    a.href = data.signedUrl; a.download = f.name || ''; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }

  function openFilesDialog(contractId) {
    $('ctFilesModal')?.remove();
    const c = contracts.find(x => x.id === contractId); if (!c) return;
    const e = employees.find(x => x.id === c.employee_id);
    const wrap = document.createElement('div');
    wrap.id = 'ctFilesModal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:30px 12px;overflow:auto;';
    const draw = () => {
      const cur = contracts.find(x => x.id === contractId) || c;
      const list = Array.isArray(cur.files) ? cur.files : [];
      wrap.innerHTML = `
      <div style="background:var(--card-bg,#fff);color:var(--text,#111827);border-radius:14px;width:min(560px,100%);padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <strong>📎 ឯកសារកិច្ចសន្យា — ${esc(e ? e.name : '')} (${esc(cur.start_date)})</strong>
          <button type="button" class="secondary" id="cfClose">✕</button>
        </div>
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px;">
          ${list.length ? list.map((f, i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;border:1px solid var(--border,#e2e8f0);border-radius:8px;padding:6px 10px;">
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${f.type === 'application/pdf' ? '📄' : '🖼'} ${esc(f.name)} <span style="color:var(--text-muted,#64748b);font-size:.72rem;">${fmtSize(f.size || 0)} · ${esc((f.uploaded_at || '').slice(0, 10))}</span></span>
              <span style="white-space:nowrap;"><button type="button" data-cf-open="${i}">👁 បើក</button> <button type="button" class="secondary" data-cf-dl="${i}">⬇ ទាញយក</button> <button type="button" class="danger" data-cf-del="${i}">🗑</button></span>
            </div>`).join('') : '<div style="color:var(--text-muted,#64748b);font-size:.85rem;">មិនទាន់មានឯកសារទេ</div>'}
        </div>
        ${list.length > 1 ? '<div style="margin-top:10px;"><button type="button" class="secondary" id="cfDlAll">⬇ ទាញយកទាំងអស់ (' + list.length + ')</button></div>' : ''}
        <div style="margin-top:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="file" id="cfInput" multiple accept="application/pdf,image/*" style="flex:1;min-width:200px;">
          <button type="button" id="cfUpload">⬆ ផ្ញើឯកសារ</button>
        </div>
        <div style="font-size:.72rem;color:var(--text-muted,#64748b);margin-top:6px;">PDF, JPG, PNG, WEBP · ≤ ${MAX_MB} MB ក្នុងមួយឯកសារ · រក្សាទុកជាឯកជន (បើកតាមតំណបណ្តោះអាសន្ន ៥ នាទី)</div>
        <div id="cfErr" style="color:#dc2626;font-size:.8rem;margin-top:6px;"></div>
      </div>`;
      const g = id => wrap.querySelector('#' + id);
      g('cfClose').onclick = () => { wrap.remove(); render(); };
      g('cfUpload').onclick = async () => {
        const fl = g('cfInput').files;
        if (!fl.length) { g('cfErr').textContent = 'សូមជ្រើសឯកសារ'; return; }
        g('cfUpload').disabled = true; g('cfUpload').textContent = 'កំពុងផ្ញើ...';
        try { await uploadFiles(contractId, fl); await load(); draw(); }
        catch (err) { g('cfErr').textContent = 'ផ្ញើមិនបានជោគជ័យ៖ ' + (err.message || err); g('cfUpload').disabled = false; g('cfUpload').textContent = '⬆ ផ្ញើឯកសារ'; }
      };
      wrap.querySelectorAll('[data-cf-open]').forEach(b => b.onclick = () => openFile(list[+b.dataset.cfOpen].path));
      wrap.querySelectorAll('[data-cf-dl]').forEach(b => b.onclick = async () => {
        try { await downloadFile(list[+b.dataset.cfDl]); } catch (err) { g('cfErr').textContent = 'ទាញយកមិនបាន៖ ' + (err.message || err); }
      });
      const dlAll = wrap.querySelector('#cfDlAll');
      if (dlAll) dlAll.onclick = async () => {
        dlAll.disabled = true;
        try { for (const f of list) { await downloadFile(f); await new Promise(r => setTimeout(r, 500)); } }
        catch (err) { g('cfErr').textContent = 'ទាញយកមិនបាន៖ ' + (err.message || err); }
        dlAll.disabled = false;
      };
      wrap.querySelectorAll('[data-cf-del]').forEach(b => b.onclick = async () => {
        const f = list[+b.dataset.cfDel];
        if (!(await customConfirm(`លុបឯកសារ "${f.name}"?`))) return;
        const rm = await supabaseClient.storage.from(BUCKET).remove([f.path]);
        if (rm.error) { g('cfErr').textContent = 'លុបមិនបាន៖ ' + rm.error.message; return; }
        const next = list.filter((_, i) => i !== +b.dataset.cfDel);
        const { error } = await q().update({ files: next, updated_at: new Date().toISOString() }).eq('id', contractId);
        if (error) { g('cfErr').textContent = 'កត់ត្រាមិនបាន៖ ' + error.message; return; }
        await load(); draw();
      });
    };
    draw();
    document.body.appendChild(wrap);
    wrap.addEventListener('mousedown', ev => { if (ev.target === wrap) { wrap.remove(); render(); } });
  }

  // =========================================================================
  // ឯកសារកិច្ចសន្យា — បង្កើតពីទិន្នន័យបុគ្គលិក + កិច្ចសន្យា (ព្រីន / PDF / Word)
  // គំរូអត្ថបទកែបាន និងរក្សាទុកក្នុង Supabase (តារាង work_contract_templates)
  // =========================================================================
  const DEFAULT_TEMPLATE = `# កិច្ចសន្យាការងារ
## ភាគីនៃកិច្ចសន្យា
{{company_kh}}
អាស័យដ្ឋាន៖ {{company_address}}។
ឈ្មោះកម្មករនិយោជិក៖ {{name}}   ភេទ៖ {{gender}}   សញ្ជាតិ៖ {{nationality}}   អត្តលេខ៖ {{emp_id}}   ផ្នែក៖ {{dept}}
អត្តសញ្ញាណប័ណ្ណលេខ៖ {{id_card}}   ចុះថ្ងៃទី......ខែ......ឆ្នាំ......
ប័ណ្ណគ្រួសារ សៀវភៅស្នាក់នៅ ឬឯកសារផ្សេងៗទៀតដែលពាក់ព័ន្ធ៖
ថ្ងៃខែឆ្នាំកំណើត៖ {{dob}}   ទីកន្លែងកំណើត៖ {{birthplace}}   អាស័យដ្ឋានបច្ចុប្បន្ន៖ {{address}}   មានមុខងារជា {{position}}
## ភាគីទាំងពីរបានព្រមព្រៀងគ្នាដូចខាងក្រោម៖
១. ភាគីនិយោជកយល់ព្រមទទួលភាគីនិយោជិក អោយចូលបំពេញការងារក្នុងរោងចក្រដោយប្រើប្រាស់កិច្ចសន្យាការងារមានកំណត់រយៈពេលគិតចាប់ពីថ្ងៃទី {{start}} រហូតដល់ថ្ងៃទី {{end}} ដោយទទួលបានប្រាក់ឈ្នួលចំនួន {{salary_text}} ដុល្លារអាមេរិក ក្នុង០១ខែ។ ប្រាក់ឧបត្ថម្ភទៀងទាត់ចំនួន {{attendance}} ដុល្លារ (ក្នុងករណីសុំច្បាប់បំណាច់ឆ្នាំ ច្បាប់ពិសេស ច្បាប់ឈឺ ប្រាក់ឧបត្ថម្ភទៀងទាត់រក្សានៅដដែល ក្នុងករណីច្បាប់មានធុរៈ ប្រាក់ឧបត្ថម្ភទៀងទាត់គឺគិតសមាមាត្រតាមចំនួនថ្ងៃដែលបានធ្វើការ ក្នុងករណីអវត្តមានគ្មានច្បាប់ រឺមកយឺត ចេញមុនម៉ោង ១៦ នាទី ក្នុង ១ខែ ប្រាក់ឧបត្ថម្ភទៀងទាត់គឺមិនផ្តល់ជូននោះទេ) ប្រាក់សហ៊ុយស្នាក់នៅ និងធ្វើដំណើរ ចំនួន {{house}} ដុល្លារ ប្រាក់ថ្លៃបាយថ្ងៃត្រង់ ចំនួន {{lunch}} រៀលក្នុងមួយថ្ងៃ និងប្រាក់ឈ្នួលកំរៃផ្សេងៗដោយឡែក ទៅតាមច្បាប់ស្តីពីការងារ។ ចំពោះប្រាក់បៀវត្សន៍ នឹងត្រូវបើកមួយខែពីរដង លើកទី១ នៅរៀងរាល់ថ្ងៃទី ២៥ ក្នុងខែនីមួយៗ និងលើកទីពីរ នៅចន្លោះពីថ្ងៃទី ០៨ ដល់ថ្ងៃទី ១០ នៃខែបន្ទាប់។
២. កិច្ចសន្យានេះត្រូវបញ្ចប់នៅពេលដល់កាលកំណត់។ កិច្ចសន្យានេះអាចបន្តជាថ្មីបានលុះត្រាតែមានការឯកភាពពីភាគីទាំងសងខាង (និយោជក និងនិយោជិក)។ ភាគីនិយោជកនឹងផ្តល់ប្រាក់បំណាច់ស្តីពីការផ្តាច់កិច្ចសន្យាការងារនេះយ៉ាងតិចស្មើនឹងប្រាក់ឈ្នួលចំនួន ៥% ជូនកម្មករនិយោជិកតាមច្បាប់ស្តីពីការងារ។
៣. ភាគីណាមួយបញ្ចប់កិច្ចសន្យានេះ មុនកាលកំណត់ ត្រូវទទួលខុសត្រូវសំណងតាមមាត្រា ៧៣ នៃច្បាប់ស្តីពីការងារ។
៤. កម្មករនិយោជិកត្រូវយល់ព្រមគោរពពេលម៉ោងចូលធ្វើការ ព្រឹក ម៉ោង 07:00 - 11:00 និងថ្ងៃត្រង់ម៉ោង 12:00 - 16:00។ នៅពេលដែលភាគីនិយោជក មានការមមាញឹកក្នុងការបញ្ជូនទំនិញ ភាគីនិយោជកសំណូមពរអោយភាគីនិយោជិកជួយធ្វើការបន្ថែមម៉ោង។ ការថែមម៉ោងគឺផ្អែកទៅលើការស្ម័គ្រចិត្ត។ ចំពោះការបន្ថែមម៉ោងនេះត្រូវបានទទួលប្រាក់ឈ្នួលទៅតាមច្បាប់ការងារដែលបានកំណត់។
៥. កម្មករនិយោជិកនឹងទទួលបានប្រាក់ឈ្នួលទៅតាមច្បាប់ការងារកំណត់ នៅពេលដែលភាគីនិយោជកអត់មានការងារអោយកម្មករធ្វើ។
៦. ក្នុងកំឡុងពេលនៃកិច្ចសន្យា កម្មករនិយោជិកត្រូវគោរពបទបញ្ជាផ្ទៃក្នុង ការដឹកនាំ និងចាត់ចែងរបស់និយោជក អនុវត្តឲ្យបានខ្ជាប់ខ្ជួននូវការងារដែលក្រុមហ៊ុនប្រគល់ជូន និងត្រូវប្រកាន់អាកប្បកិរិយាស្លូតបូត សុភាពរាបសារក្នុងការងារ។
៧. ក្នុងករណីកម្មករនិយោជិកប្រព្រឹត្តកំហុសធ្ងន់ធ្ងរ ក្រុមហ៊ុនមានសិទ្ធិបញ្ឈប់ការងារ ហើយការទូទាត់សំណងយោងទៅតាមច្បាប់ស្តីពីការងារ។
៨. កម្មករនិយោជិក មិនត្រូវចូលរួមធ្វើសកម្មភាពឃោសនាអោយគណបក្សនយោបាយ នៅក្នុងរោងចក្រឡើយ។
៩. ក្នុងករណីកម្មករនិយោជិកសុំលាឈប់ពីការងារ ត្រូវបំពេញទំរង់សុំឈប់ ដែលមានការចុះហត្ថលេខាពីប្រធានក្រុម ប្រធានផ្នែក និងបញ្ជូនមកកាន់ផ្នែកជនជានមនុស្ស ដើម្បីរៀបចំទូទាត់ប្រាក់បៀវត្សន៍ និងប្រាក់បំណាច់ផ្សេងៗជូនកម្មករនិយោជិកក្នុងរយៈពេល ៤៨ ម៉ោង។
១០. ក្រុមហ៊ុនសុំរក្សាសិទ្ធិក្នុងការផ្លាស់ប្តូរតួនាទី និងការទទួលខុសត្រូវការងាររបស់កម្មករនិយោជិកទៅតាមតំរូវការផលិតកម្ម និងថ្នាក់គ្រប់គ្រង ដោយមានការពិភាក្សាជាមួយកម្មករនិយោជិកជាមុន។
១១. លក្ខខណ្ឌការងារផ្សេងៗដែលមិនបានបញ្ជាក់ក្នុងកិច្ចសន្យានេះ ត្រូវគ្រប់គ្រងដោយបទបញ្ជាផ្ទៃក្នុង និងច្បាប់ស្តីពីការងារ។ បានអាន និងផ្តិតមេដៃស្គាល់យល់ព្រមអនុវត្តនូវបណ្តាខចែងខាងលើដោយស្ម័គ្រចិត្ត និងគ្មានការបង្ខិតបង្ខំណាមួយពីក្រុមហ៊ុនឡើយ។
១២. នាងខ្ញុំ/ខ្ញុំបាទ ស្ម័គ្រចិត្តចូលបំរើការងារក្នុងរោងចក្រ {{company_kh}} ដែលមានទីតាំងនៅ {{company_address}} ដោយមានការស្ម័គ្រចិត្ត មិនរើសអើង មិនបៀតបៀន និងគ្មានការបង្ខិតបង្ខំណាមួយឡើយ។
យើងខ្ញុំសូមធានាអះអាងថា ការបញ្ជាក់របស់យើងខ្ញុំខាងលើ គឺជាការត្រឹមត្រូវ ពិតប្រាកដមែន បើពុំដូច្នោះទេ យើងខ្ញុំសុខចិត្តទទួលខុសត្រូវចំពោះមុខច្បាប់ជាធរមាន។
---SIGN---`;

  const DOC_FIELDS = [
    ['company_kh', 'ឈ្មោះក្រុមហ៊ុន (ខ្មែរ)', 'ក្រុមហ៊ុន សប្លេនឌីដ អឺប៉ារ៉ែល ម៉ានូហ្វេកឆឺរីង ឯ.ក'],
    ['company_address', 'អាស័យដ្ឋានក្រុមហ៊ុន', 'ផ្លូវទំនប់សណ្តស្ទឹង ភូមិព្រៃសំព័រ សង្កាត់ក្រាំងពង្រ ខណ្ឌដង្កោ រាជធានីភ្នំពេញ'],
    ['gender', 'ភេទ', 'ប្រុស'], ['nationality', 'សញ្ជាតិ', 'ខ្មែរ'],
    ['id_card', 'អត្តសញ្ញាណប័ណ្ណលេខ', ''], ['dob', 'ថ្ងៃខែឆ្នាំកំណើត', ''],
    ['birthplace', 'ទីកន្លែងកំណើត', ''], ['address', 'អាស័យដ្ឋានបច្ចុប្បន្ន', ''],
    ['position', 'មុខងារ', ''], ['salary_text', 'ប្រាក់ឈ្នួល ($/ខែ) ឧ. 210+80', ''],
    ['attendance', 'ប្រាក់ឧបត្ថម្ភទៀងទាត់ ($)', '15'], ['house', 'ប្រាក់ស្នាក់នៅ + ធ្វើដំណើរ ($)', '7'],
    ['lunch', 'ប្រាក់ថ្លៃបាយថ្ងៃត្រង់ (៛/ថ្ងៃ)', '2000'], ['signed', 'កាលបរិច្ឆេទចុះហត្ថលេខា', '']
  ];
  const dmy = s => (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) ? s.slice(8) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : (s || '');

  async function loadTemplate() {
    const { data, error } = await supabaseClient.from('work_contract_templates').select('body').eq('id', 1).maybeSingle();
    return (!error && data && data.body) ? data.body : DEFAULT_TEMPLATE;
  }

  function docVars(c, e, d) {
    return {
      company_kh: d.company_kh, company_address: d.company_address, name: e ? e.name : '', emp_id: e ? (e.username || '') : '', dept: e ? (e.dept || '') : '',
      gender: d.gender, nationality: d.nationality, id_card: d.id_card, dob: dmy(d.dob), birthplace: d.birthplace, address: d.address, position: d.position,
      start: dmy(c.start_date), end: dmy(c.end_date), salary_text: d.salary_text, attendance: d.attendance, house: d.house, lunch: d.lunch,
      signed: dmy(d.signed), months: c.months || ''
    };
  }

  function renderDocHtml(tpl, v, withFont) {
    const fill = line => esc(line).replace(/\{\{(\w+)\}\}/g, (m, k) => (v[k] != null && String(v[k]) !== '') ? esc(v[k]) : '……………………');
    const sign = `<table style="width:100%;margin-top:26px;border-collapse:collapse;"><tr>
        <td style="width:50%;vertical-align:top;text-align:center;">កាលបរិច្ឆេទ ${v.signed ? esc(v.signed) : '……………………'}<br><b>កម្មករនិយោជិក</b><br><br><br><br>${esc(v.name || '')}</td>
        <td style="width:50%;vertical-align:top;text-align:center;"><br><b>តំណាងក្រុមហ៊ុន</b><br><br><br><br>&nbsp;</td></tr></table>`;
    const body = tpl.split('\n').map(line => {
      if (!line.trim()) return '';
      if (line.trim() === '---SIGN---') return sign;
      if (line.startsWith('# ')) return `<h2 style="text-align:center;margin:10px 0 6px;font-size:16px;">${fill(line.slice(2))}</h2>`;
      if (line.startsWith('## ')) return `<p style="margin:10px 0 4px;font-weight:700;">${fill(line.slice(3))}</p>`;
      return `<p style="margin:5px 0;text-align:justify;line-height:1.7;">${fill(line)}</p>`;
    }).join('');
    const font = withFont ? (getComputedStyle(document.body).fontFamily || 'sans-serif') : 'inherit';
    return `<div style="font-family:${font};font-size:13px;color:#111827;">
      <div style="text-align:center;font-weight:700;font-size:16px;">Splendid Apparel Manufacturing Co.,Ltd</div>
      <div style="text-align:center;font-size:12px;margin-bottom:6px;">${esc(v.company_address || '')}</div>${body}</div>`;
  }

  async function openDocDialog(contractId) {
    $('ctDocModal')?.remove();
    const c = contracts.find(x => x.id === contractId); if (!c) return;
    const e = employees.find(x => x.id === c.employee_id) || null;
    let tpl = await loadTemplate();
    const saved = (c.doc_data && typeof c.doc_data === 'object') ? c.doc_data : {};
    const d = {};
    DOC_FIELDS.forEach(([k, , def]) => { d[k] = saved[k] != null ? saved[k] : def; });
    if (saved.id_card == null && e && e.idCard) d.id_card = e.idCard;
    if (saved.position == null && e && e.position) d.position = e.position;
    if (saved.salary_text == null && e && e.salary) d.salary_text = String(e.salary);
    if (saved.signed == null && c.signed_date) d.signed = c.signed_date;

    const wrap = document.createElement('div');
    wrap.id = 'ctDocModal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:20px 10px;overflow:auto;';
    const fld = 'padding:6px 8px;border:1px solid var(--border,#cbd5e1);border-radius:8px;background:var(--card-bg,#fff);color:inherit;font:inherit;width:100%;box-sizing:border-box;';
    wrap.innerHTML = `
      <div style="background:var(--card-bg,#fff);color:var(--text,#111827);border-radius:14px;width:min(900px,100%);padding:16px;box-shadow:0 10px 40px rgba(0,0,0,.3);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong>📄 ឯកសារកិច្ចសន្យា — ${esc(e ? e.name : '')} (${esc(dmy(c.start_date))} → ${esc(dmy(c.end_date) || '∞')})</strong>
          <button type="button" class="secondary" id="cdClose">✕ បិទ</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin:12px 0;">
          ${DOC_FIELDS.map(([k, label]) => `<label style="font-size:.75rem;">${esc(label)}<input data-cd="${k}" style="${fld}" value="${esc(d[k])}"></label>`).join('')}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <button type="button" id="cdSave">💾 រក្សាទុកទិន្នន័យ</button>
          <button type="button" id="cdPrint">🖨 ព្រីន / PDF</button>
          <button type="button" class="secondary" id="cdWord">📝 ទាញយក Word</button>
          <button type="button" class="secondary" id="cdEdit">✏️ កែគំរូអត្ថបទ</button>
        </div>
        <div id="cdMsg" style="font-size:.8rem;margin-bottom:6px;"></div>
        <div id="cdPreview" style="background:#fff;color:#111827;border:1px solid var(--border,#e2e8f0);border-radius:8px;padding:18px;max-height:55vh;overflow:auto;"></div>
        <div id="cdTplBox" style="display:none;">
          <textarea id="cdTpl" rows="16" style="${fld};font-size:.8rem;"></textarea>
          <div style="font-size:.72rem;color:var(--text-muted,#64748b);margin:4px 0;">ប្រើ {{name}} {{emp_id}} {{dept}} {{start}} {{end}} {{salary_text}} {{attendance}} {{house}} {{lunch}} {{gender}} {{nationality}} {{id_card}} {{dob}} {{birthplace}} {{address}} {{position}} {{company_kh}} {{company_address}} {{signed}} · បន្ទាត់ចាប់ផ្តើម "# " = ចំណងជើង, "## " = អក្សរដិត, ---SIGN--- = កន្លែងហត្ថលេខា</div>
          <div style="display:flex;gap:8px;"><button type="button" id="cdTplSave">💾 រក្សាទុកគំរូ</button><button type="button" class="secondary" id="cdTplReset">↩ គំរូលំនាំដើម</button><button type="button" class="secondary" id="cdTplCancel">បោះបង់</button></div>
        </div>
        <div style="font-size:.72rem;color:var(--text-muted,#64748b);margin-top:8px;">⚠️ អត្ថបទគំរូបានចម្លងពីកិច្ចសន្យាស្កេន សូមអាន និងផ្ទៀងផ្ទាត់ជាមួយច្បាប់ដើម/ផ្នែកច្បាប់មុនប្រើ ហើយកែតាមត្រូវការក្នុង "កែគំរូអត្ថបទ"។</div>
      </div>`;
    document.body.appendChild(wrap);
    const g = id => wrap.querySelector('#' + id);
    const readData = () => { const o = {}; wrap.querySelectorAll('[data-cd]').forEach(i => { o[i.dataset.cd] = i.value.trim(); }); return o; };
    const refresh = () => { g('cdPreview').innerHTML = renderDocHtml(tpl, docVars(c, e, readData()), false); };
    wrap.querySelectorAll('[data-cd]').forEach(i => i.addEventListener('input', refresh));
    refresh();
    g('cdClose').onclick = () => wrap.remove();
    g('cdSave').onclick = async () => {
      const { error } = await q().update({ doc_data: readData(), updated_at: new Date().toISOString() }).eq('id', contractId);
      g('cdMsg').style.color = error ? '#dc2626' : '#16a34a';
      g('cdMsg').textContent = error ? 'រក្សាទុកមិនបាន៖ ' + error.message : '✓ បានរក្សាទុកទិន្នន័យ';
      if (!error) { const k = contracts.find(x => x.id === contractId); if (k) k.doc_data = readData(); }
    };
    const fullHtml = () => `<!doctype html><html><head><meta charset="utf-8"><title>កិច្ចសន្យាការងារ</title>
      <style>@page{size:A4 portrait;margin:14mm}body{margin:0}</style></head><body>${renderDocHtml(tpl, docVars(c, e, readData()), true)}</body></html>`;
    g('cdPrint').onclick = () => {
      const f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px;height:1000px;border:0;';
      document.body.appendChild(f);
      const dd = f.contentWindow.document; dd.open(); dd.write(fullHtml()); dd.close();
      setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 400);
    };
    g('cdWord').onclick = () => {
      const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body>${renderDocHtml(tpl, docVars(c, e, readData()), true)}</body></html>`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' }));
      a.download = `contract_${(e && e.username) || 'employee'}_${c.start_date}.doc`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    };
    const showTpl = on => { g('cdTplBox').style.display = on ? 'block' : 'none'; g('cdPreview').style.display = on ? 'none' : 'block'; if (on) g('cdTpl').value = tpl; };
    g('cdEdit').onclick = () => showTpl(true);
    g('cdTplCancel').onclick = () => showTpl(false);
    g('cdTplReset').onclick = () => { g('cdTpl').value = DEFAULT_TEMPLATE; };
    g('cdTplSave').onclick = async () => {
      const body = g('cdTpl').value;
      const { error } = await supabaseClient.from('work_contract_templates').upsert({ id: 1, body, updated_at: new Date().toISOString() });
      g('cdMsg').style.color = error ? '#dc2626' : '#16a34a';
      g('cdMsg').textContent = error ? 'រក្សាទុកគំរូមិនបាន៖ ' + error.message + ' (រត់ contracts.sql ថ្មីមុន)' : '✓ បានរក្សាទុកគំរូ';
      if (!error) { tpl = body; showTpl(false); refresh(); }
    };
    wrap.addEventListener('mousedown', ev => { if (ev.target === wrap) wrap.remove(); });
  }

  // ---- សម្រេច «មិនបន្ត» (បុគ្គលិក ឬក្រុមហ៊ុន) + ប៉ាន់ស្មានប្រាក់បំណាច់ចុងកិច្ចសន្យា ----
  function monthsBetween(startISO, endISO) {
    const out = [];
    let y = +startISO.slice(0, 4), m = +startISO.slice(5, 7);
    const ey = +endISO.slice(0, 4), em = +endISO.slice(5, 7);
    while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
    return out;
  }
  function estimateSettlement(emp, c, lastDay) {
    if (typeof summarizeEmpMonth !== 'function') return null;
    const rows = monthsBetween(c.start_date, lastDay).map(mo => {
      let t = null; try { t = summarizeEmpMonth(emp, mo); } catch (e) { /* ignore */ }
      const total = t ? (+t.total || 0) + (+t.benefitsUSD || 0) : 0;      // TotalPay
      return { mo, total: Math.round(total * 100) / 100 };
    });
    const sum = Math.round(rows.reduce((a, r) => a + r.total, 0) * 100) / 100;
    return { rows, sum, five: Math.round(sum * 5) / 100 };
  }

  function openEndDialog(contractId) {
    $('ctEndModal')?.remove();
    const c = contracts.find(x => x.id === contractId); if (!c) return;
    const e = employees.find(x => x.id === c.employee_id);
    const wrap = document.createElement('div');
    wrap.id = 'ctEndModal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;padding:30px 12px;overflow:auto;';
    const fld = 'padding:7px 10px;border:1px solid var(--border,#cbd5e1);border-radius:8px;background:var(--card-bg,#fff);color:inherit;font:inherit;width:100%;box-sizing:border-box;';
    const defLast = c.end_date || today();
    wrap.innerHTML = `
      <div style="background:var(--card-bg,#fff);color:var(--text,#111827);border-radius:14px;width:min(560px,100%);padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.3);">
        <strong>🚪 មិនបន្តកិច្ចសន្យា — ${esc(e ? e.name : '')} (${esc(dmy(c.start_date))} → ${esc(dmy(c.end_date) || '∞')})</strong>
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin:12px 0;font-size:.85rem;">
          <label style="display:flex;gap:4px;align-items:center;"><input type="radio" name="ctEndWho" value="employee_declines" checked> បុគ្គលិកមិនបន្ត</label>
          <label style="display:flex;gap:4px;align-items:center;"><input type="radio" name="ctEndWho" value="company_declines"> ក្រុមហ៊ុនមិនបន្ត</label>
          <label style="display:flex;gap:4px;align-items:center;"><input type="radio" name="ctEndWho" value="other"> ផ្សេងៗ</label>
        </div>
        <label style="font-size:.8rem;">ថ្ងៃធ្វើការចុងក្រោយ<input type="date" id="ctEndLast" style="${fld}" value="${esc(defLast)}"></label>
        <label style="display:flex;gap:6px;align-items:center;margin:10px 0;font-size:.82rem;"><input type="checkbox" id="ctEndDeact" checked> កំណត់បុគ្គលិកជា «ឈប់បម្រើការ» ដោយស្វ័យប្រវត្តិ ក្រោយថ្ងៃធ្វើការចុងក្រោយ</label>
        <label style="font-size:.8rem;">មូលហេតុ / កំណត់ចំណាំ<textarea id="ctEndNote" rows="2" style="${fld}"></textarea></label>
        <div id="ctEndEst" style="margin-top:10px;border:1px dashed var(--border,#cbd5e1);border-radius:8px;padding:8px 10px;font-size:.78rem;"></div>
        <div id="ctEndErr" style="color:#dc2626;font-size:.8rem;margin-top:6px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button type="button" class="secondary" id="ctEndCancel">បោះបង់</button>
          <button type="button" class="danger" id="ctEndSave">✓ បញ្ជាក់មិនបន្ត</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const g = id => wrap.querySelector('#' + id);
    const money2 = n => '$' + n.toFixed(2);
    const drawEst = () => {
      const last = g('ctEndLast').value || defLast;
      const est = e ? estimateSettlement(e, c, last) : null;
      g('ctEndEst').innerHTML = !est
        ? '<span style="color:var(--text-muted,#64748b)">មិនអាចប៉ាន់ស្មានប្រាក់បំណាច់បាន</span>'
        : `<b>💵 ប៉ាន់ស្មានប្រាក់បំណាច់ចុងកិច្ចសន្យា (៥% នៃប្រាក់ឈ្នួលក្នុងរយៈពេលកិច្ចសន្យា)</b><br>
           ${est.rows.map(r => `${esc(r.mo)}: ${money2(r.total)}`).join(' · ')}<br>
           សរុប TotalPay <b>${money2(est.sum)}</b> → ៥% = <b>${money2(est.five)}</b>
           <div style="color:var(--text-muted,#64748b);margin-top:4px;">ជាការប៉ាន់ស្មានពី TotalPay (រួមអត្ថប្រយោជន៍) តាមខែដែលប្រព័ន្ធមាន មិនមែនការគណនាផ្លូវការទេ។ ត្រូវបូកប្រាក់បៀវត្សចុងក្រោយ និងប្រាក់ច្បាប់ឆ្នាំដែលមិនទាន់ប្រើ (បើមាន) ហើយផ្ទៀងផ្ទាត់ជាមួយគណនេយ្យករ/MLVT ថាតើអនុវត្តលើករណីមិនបន្តនេះឬអត់។</div>`;
    };
    g('ctEndLast').addEventListener('change', drawEst);
    drawEst();
    g('ctEndCancel').onclick = () => wrap.remove();
    wrap.addEventListener('mousedown', ev => { if (ev.target === wrap) wrap.remove(); });
    g('ctEndSave').onclick = async () => {
      const who = (wrap.querySelector('input[name=ctEndWho]:checked') || {}).value || 'other';
      const last = g('ctEndLast').value;
      if (!last) { g('ctEndErr').textContent = 'សូមបញ្ចូលថ្ងៃធ្វើការចុងក្រោយ'; return; }
      const note = [c.note, `មិនបន្ត (${END_REASONS[who]})` + (g('ctEndNote').value.trim() ? ': ' + g('ctEndNote').value.trim() : '')].filter(Boolean).join(' | ');
      g('ctEndSave').disabled = true;
      const { error } = await q().update({ status: 'ended', end_reason: who, last_day: last, auto_next: 'none', deactivate_emp: g('ctEndDeact').checked, note, updated_at: new Date().toISOString() }).eq('id', contractId);
      if (error) { g('ctEndErr').textContent = 'រក្សាទុកមិនបាន៖ ' + error.message; g('ctEndSave').disabled = false; return; }
      wrap.remove();
      await load(); render();
    };
  }

  // ---- export ----
  function matrix() {
    const rows = rowsFor($('ctView').value, $('ctFilter').value, ($('ctSearch').value || '').toLowerCase().trim());
    const head = ['អត្តលេខ', 'ឈ្មោះ', 'ផ្នែក', 'ប្រភេទ', 'លេខកិច្ចសន្យា', 'ចាប់ផ្តើម', 'ផុតកំណត់', 'នៅសល់ (ថ្ងៃ)', 'ស្ថានភាព', 'កំណត់ចំណាំ'];
    return [head].concat(rows.map(({ e, c, st }) => [e.username || '', e.name, e.dept || '', c ? (TYPE_LABELS[c.contract_type] || '') : '', c ? (c.contract_no || '') : '',
      c ? c.start_date : '', c ? (c.end_date || '') : '', c && daysLeft(c) != null ? daysLeft(c) : '', STATUS_LABELS[st], c ? (c.note || '') : '']));
  }
  function exportCsv() {
    const csv = matrix().map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `contracts_${today()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
  function printList() {
    const m = matrix();
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px;height:800px;border:0;';
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    const font = getComputedStyle(document.body).fontFamily || 'sans-serif';
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><title>កិច្ចសន្យាការងារ</title><style>@page{size:A4 landscape;margin:8mm}body{font-family:${font};font-size:11px;margin:0}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:4px 6px}th{background:#e2e8f0}</style></head><body><h3>បញ្ជីកិច្ចសន្យាការងារ — ${esc(today())}</h3><table><thead><tr>${m[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${m.slice(1).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
    d.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 400);
  }

  // =========================================================================
  // បន្ថែមបុគ្គលិកថ្មី → ជ្រើសរយៈពេលកិច្ចសន្យា (២/៣/៦/១២ ខែ ឬមិនកំណត់) → បង្កើតកិច្ចសន្យាស្វ័យប្រវត្តិ
  // =========================================================================
  // ផែនការបន្ទាប់ពីកិច្ចសន្យាផុត៖ none = មិនបង្កើត · ២/៣/៦/១២ ខែ = FDC ថ្មី · udc = មិនកំណត់រយៈពេល
  const NEXT_OPTIONS = [['none', 'មិនបង្កើតស្វ័យប្រវត្តិ'], ['2', 'FDC ២ ខែ'], ['3', 'FDC ៣ ខែ'], ['6', 'FDC ៦ ខែ'], ['12', 'FDC ១២ ខែ'], ['udc', 'មិនកំណត់រយៈពេល (UDC)']];
  const nextLabel = v => (NEXT_OPTIONS.find(o => o[0] === v) || NEXT_OPTIONS[0])[1];
  const NEW_EMP_OPTIONS = [['0', 'គ្មាន (មិនបង្កើតកិច្ចសន្យា)'], ['2', '២ ខែ'], ['3', '៣ ខែ'], ['6', '៦ ខែ'], ['12', '១២ ខែ'], ['udc', 'មិនកំណត់រយៈពេល (UDC)']];
  const NEW_EMP_DEFAULT = '3';

  let addModalOpen = false;

  function newEmpPreview() {
    const box = $('ctNewBox'); if (!box) return;
    const v = $('ctNewMonths').value, start = ($('empStartDate') || {}).value;
    const out = $('ctNewPreview');
    if (v === '0') { out.textContent = ''; return; }
    if (!start) { out.textContent = '⚠️ សូមបញ្ចូល "ថ្ងៃចូលធ្វើការ" ខាងលើ ទើបបង្កើតកិច្ចសន្យាបាន'; out.style.color = '#d97706'; return; }
    out.style.color = 'var(--text-muted,#64748b)';
    out.textContent = v === 'udc' ? `កិច្ចសន្យាមិនកំណត់រយៈពេល ចាប់ពី ${dmy(start)}` : `កិច្ចសន្យា ${v} ខែ៖ ${dmy(start)} → ${dmy(endFromMonths(start, parseInt(v, 10)))}`;
  }

  function injectNewEmpUi() {
    if ($('ctNewBox')) return;
    const sd = $('empStartDate'); if (!sd) return;
    const grp = sd.closest('.form-group');
    const row = grp && grp.parentElement;
    if (!row) return;
    const box = document.createElement('div');
    box.id = 'ctNewBox';
    box.innerHTML = `
      <div class="emp-section">កិច្ចសន្យាការងារ <span style="font-weight:400;font-size:.72rem;color:var(--text-muted,#64748b);">(បង្កើតក្នុងផ្ទាំង «កិច្ចសន្យាការងារ» ស្វ័យប្រវត្តិ)</span></div>
      <div class="form-group" style="margin-top:6px;">
        <label>រយៈពេលកិច្ចសន្យា</label>
        <select id="ctNewMonths">${NEW_EMP_OPTIONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        <small id="ctNewPreview" style="display:block;margin-top:4px;font-size:.72rem;"></small>
      </div>
      <div class="form-group" id="ctNewNextGrp" style="margin-top:6px;">
        <label>🤖 បន្ទាប់ពីផុតកំណត់ (បង្កើតកិច្ចសន្យាបន្ទាប់ស្វ័យប្រវត្តិ)</label>
        <select id="ctNewNext">${NEXT_OPTIONS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
      </div>`;
    row.insertAdjacentElement('afterend', box);
    $('ctNewMonths').value = NEW_EMP_DEFAULT;
    $('ctNewMonths').addEventListener('change', () => { newEmpPreview(); $('ctNewNextGrp').style.display = ($('ctNewMonths').value === 'udc' || $('ctNewMonths').value === '0') ? 'none' : ''; });
    sd.addEventListener('input', newEmpPreview);
    sd.addEventListener('change', newEmpPreview);
    newEmpPreview();

    // បង្ហាញតែពេលបន្ថែមថ្មី (មិនមែនពេលកែ)
    if (typeof closeModal === 'function') {
      const oc = closeModal;
      window.closeModal = function () { addModalOpen = false; return oc.apply(this, arguments); };
    }
    if (typeof openAddModal === 'function') {
      const oa = openAddModal;
      window.openAddModal = function () { addModalOpen = true; oa.apply(this, arguments); box.style.display = ''; $('ctNewMonths').value = NEW_EMP_DEFAULT; $('ctNewNext').value = 'none'; $('ctNewNextGrp').style.display = ''; newEmpPreview(); };
    }
    if (typeof openEditModal === 'function') {
      const oe = openEditModal;
      window.openEditModal = function () { addModalOpen = false; oe.apply(this, arguments); box.style.display = 'none'; };
    }

    // បង្កើតកិច្ចសន្យា បន្ទាប់ពីរក្សាទុកបុគ្គលិកថ្មីជោគជ័យ
    if (typeof upsertEmployee === 'function') {
      const orig = upsertEmployee;
      window.upsertEmployee = async function (emp) {
        const isNew = addModalOpen && (typeof editingId !== 'undefined') && !editingId && box.style.display !== 'none' && emp && emp.status === 'active';
        const choice = $('ctNewMonths') ? $('ctNewMonths').value : '0';
        const nextChoice = $('ctNewNext') ? $('ctNewNext').value : 'none';
        const ok = await orig.apply(this, arguments);
        if (ok && isNew && choice !== '0') autoCreateContract(emp, choice, nextChoice);
        return ok;
      };
    }
  }

  async function autoCreateContract(emp, choice, nextChoice) {
    try {
      const start = emp.startDate || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) { customAlert(`បានរក្សាទុកបុគ្គលិក "${emp.name}" ប៉ុន្តែមិនបានបង្កើតកិច្ចសន្យា ព្រោះមិនទាន់មាន "ថ្ងៃចូលធ្វើការ"។ សូមបន្ថែមក្នុងផ្ទាំង «កិច្ចសន្យាការងារ»។`); return; }
      const months = choice === 'udc' ? null : parseInt(choice, 10);
      const row = {
        employee_id: emp.id, contract_type: choice === 'udc' ? 'undetermined' : 'fixed',
        start_date: start, months, end_date: choice === 'udc' ? null : endFromMonths(start, months),
        status: 'active', auto_next: choice === 'udc' ? 'none' : (nextChoice || 'none'), note: 'បង្កើតស្វ័យប្រវត្តិពេលបន្ថែមបុគ្គលិកថ្មី', updated_at: new Date().toISOString()
      };
      const { error } = await q().insert(row);
      if (error) throw error;
      await load();
      if ($('ctBody')) render();
    } catch (err) {
      console.error('auto contract failed', err);
      customAlert(`បានរក្សាទុកបុគ្គលិក "${emp.name}" ប៉ុន្តែបង្កើតកិច្ចសន្យាស្វ័យប្រវត្តិមិនបាន៖ ${(err && err.message) || err}។ សូមបន្ថែមដោយដៃក្នុងផ្ទាំង «កិច្ចសន្យាការងារ» (ពិនិត្យថាបានរត់ contracts.sql)។`);
    }
  }

  // ---- tab ----
  function buildTab() {
    if ($('contractsTab')) return;
    const div = document.createElement('div');
    div.id = 'contractsTab';
    div.className = 'tab-content';
    div.innerHTML = `
    <div class="attendance-controls">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input type="text" id="ctSearch" placeholder="🔍 ស្វែងរកតាមអត្តលេខ ឬ ឈ្មោះ..." style="min-width:190px;">
        <select id="ctView"><option value="current">កិច្ចសន្យាបច្ចុប្បន្ន</option><option value="all">ប្រវត្តិទាំងអស់</option></select>
        <select id="ctFilter"><option value="all">ស្ថានភាពទាំងអស់</option><option value="alert">⚠️ ជិតផុត + ផុតហើយ</option><option value="soon">ជិតផុត</option><option value="expired">ផុតហើយ</option><option value="active">កំពុងដំណើរការ</option><option value="none">គ្មានកិច្ចសន្យា</option></select>
        <label style="font-size:.8rem;">ជូនដំណឹងមុន <input type="number" id="ctWarn" min="1" max="365" style="width:64px;"> ថ្ងៃ</label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="ctAddBtn">➕ បន្ថែមកិច្ចសន្យា</button>
        <button class="secondary" id="ctCsvBtn">📊 Export CSV</button>
        <button class="secondary" id="ctPrintBtn">🖨 ព្រីន</button>
      </div>
    </div>
    <div class="attendance-stats" id="ctStats"></div>
    <br>
    <div class="table-wrap">
      <table>
        <thead><tr><th>អត្តលេខ</th><th>បុគ្គលិក</th><th>ផ្នែក</th><th>ប្រភេទ</th><th>ចាប់ផ្តើម</th><th>ផុតកំណត់</th><th>នៅសល់</th><th>ស្ថានភាព</th><th>បន្ទាប់ពីផុត</th><th>ចំណាំ</th><th>ឯកសារ</th><th>សកម្មភាព</th></tr></thead>
        <tbody id="ctBody"></tbody>
      </table>
      <div class="empty-state" id="ctEmpty" style="display:none;">គ្មានទិន្នន័យ</div>
    </div>`;
    const anchor = $('hseDeductTab') || $('nssfTab') || $('deductTab');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(div, anchor.nextSibling);
    else document.querySelector('.app-main').appendChild(div);

    if (!document.querySelector('.nav-item[data-tab="contracts"]')) {
      const nav = document.querySelector('.nav-item[data-tab="hseDeduct"]') || document.querySelector('.nav-item[data-tab="nssf"]');
      if (nav) {
        const b = document.createElement('button');
        b.className = 'nav-item'; b.dataset.tab = 'contracts';
        b.innerHTML = '<span class="dot"></span><span class="lbl">កិច្ចសន្យាការងារ</span>';
        b.addEventListener('click', () => showTab('contracts'));
        nav.insertAdjacentElement('afterend', b);
      }
    }
  }

  function init() {
    buildTab();
    injectNewEmpUi();
    $('ctWarn').value = warnDays;
    ['ctView', 'ctFilter'].forEach(id => $(id).addEventListener('change', render));
    $('ctSearch').addEventListener('input', render);
    $('ctWarn').addEventListener('change', () => { warnDays = Math.max(1, parseInt($('ctWarn').value, 10) || 30); localStorage.setItem(WARN_KEY, warnDays); render(); updateBadge(); });
    $('ctAddBtn').addEventListener('click', () => addContract(''));
    $('ctCsvBtn').addEventListener('click', exportCsv);
    $('ctPrintBtn').addEventListener('click', printList);
    $('ctBody').addEventListener('click', ev => {
      const t = ev.target.closest('button'); if (!t) return;
      if (t.dataset.ctAdd) addContract(t.dataset.ctAdd);
      else if (t.dataset.ctEdit) editContract(t.dataset.ctEdit);
      else if (t.dataset.ctRenew) renewContract(t.dataset.ctRenew);
      else if (t.dataset.ctDel) delContract(t.dataset.ctDel);
      else if (t.dataset.ctFiles) openFilesDialog(t.dataset.ctFiles);
      else if (t.dataset.ctDoc) openDocDialog(t.dataset.ctDoc);
      else if (t.dataset.ctEnd) openEndDialog(t.dataset.ctEnd);
    });
    if (typeof showTab === 'function') {
      const orig = showTab;
      window.showTab = function (tab) {
        orig.apply(this, arguments);
        if (tab === 'contracts') load().then(render);
      };
    }
    // ផ្ទុកទិន្នន័យម្តង ពេលចូលគណនីរួច (ដើម្បីបង្ហាញស្លាកជូនដំណឹងលើម៉ឺនុយ)
    let tries = 0;
    const timer = setInterval(() => {
      if (++tries > 60) return clearInterval(timer);
      if (typeof employees !== 'undefined' && employees.length) { clearInterval(timer); load(); }
    }, 2000);
  }

  window.contractsReload = () => load().then(render);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
