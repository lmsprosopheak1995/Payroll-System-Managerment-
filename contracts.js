// ===========================================================================
// contracts.js — តាមដានកិច្ចសន្យាការងារ (Admin)
// - ផ្ទាំង "កិច្ចសន្យាការងារ" ក្រោមម៉ឺនុយ Payrolls · ស្លាកជូនដំណឹងជិតផុត/ផុតហើយ
// - បន្ថែម / កែ / លុប / បន្តកិច្ចសន្យា · Export Excel(CSV) · ព្រីន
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
        ? `<button data-ct-renew="${c.id}" title="បន្តកិច្ចសន្យា">🔄 បន្ត</button> <button class="secondary" data-ct-edit="${c.id}">✏️</button> <button class="danger" data-ct-del="${c.id}">🗑</button>`
        : `<button data-ct-add="${e.id}">➕ បន្ថែម</button>`;
      return `<tr>
        <td>${esc(e.username || '-')}</td><td>${esc(e.name)}</td><td>${esc(e.dept || '-')}</td>
        <td>${c ? esc(TYPE_LABELS[c.contract_type] || c.contract_type) : '-'}</td>
        <td>${c ? esc(c.start_date) : '-'}</td><td>${c ? esc(c.end_date || '-') : '-'}</td>
        <td>${leftTxt}</td>
        <td><span class="badge ${STATUS_CLASS[st]}">${STATUS_LABELS[st]}</span></td>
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
    const syncEnd = () => {
      const t = g('ctType').value;
      g('ctMonths').disabled = g('ctEnd').disabled = (t === 'undetermined');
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
        signed_date: g('ctSigned').value || null, note: g('ctNote').value.trim() || null, updated_at: new Date().toISOString()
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
        <thead><tr><th>អត្តលេខ</th><th>បុគ្គលិក</th><th>ផ្នែក</th><th>ប្រភេទ</th><th>ចាប់ផ្តើម</th><th>ផុតកំណត់</th><th>នៅសល់</th><th>ស្ថានភាព</th><th>ចំណាំ</th><th>ឯកសារ</th><th>សកម្មភាព</th></tr></thead>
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
