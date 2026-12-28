/* year-close.js — បិទបញ្ជីប្រចាំឆ្នាំ (ផ្អែកលើការ «បិទខែ» ដែលមានស្រាប់) */
(function () {
  const KEY = 'year_close_v1';
  const $ = id => document.getElementById(id);
  const usd = n => (n || 0).toFixed(2);
  const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  let saved = {}, rows = [], box;

  async function load() {
    const { data, error } = await supabaseClient.from('app_kv').select('value').eq('key', KEY).maybeSingle();
    if (error) throw error;
    const v = data && data.value;
    saved = (typeof v === 'string' ? JSON.parse(v) : v) || {};
  }

  function monthRow(month) {
    const r = { month, locked: isMonthLocked(month), n: 0, gross: 0, ded: 0, net: 0 };
    r.has = r.locked || Object.keys(attendance).some(d => d.startsWith(month) && Object.keys(attendance[d]).length);
    if (!r.has) return r;
    employees.forEach(emp => {
      // ខែបិទ ប្រើតួលេខដែលបានកកទុក
      const t = r.locked ? getLockedSnapshot(emp.id, month) : (emp.status === 'active' ? summarizeEmpMonth(emp, month) : null);
      if (!t) return;
      const gross = (t.total || 0) + (t.benefitsUSD || 0);
      r.n++; r.gross += gross; r.net += t.net || 0; r.ded += gross - (t.net || 0);
    });
    return r;
  }

  const totals = () => rows.reduce((a, r) => ({ gross: a.gross + r.gross, ded: a.ded + r.ded, net: a.net + r.net }), { gross: 0, ded: 0, net: 0 });
  const table = withButtons => {
    const t = totals();
    return `<table style="width:100%"><thead><tr><th>ខែ</th><th>ស្ថានភាព</th><th>បុគ្គលិក</th><th>មុនកាត់ ($)</th><th>កាត់ ($)</th><th>សុទ្ធ ($)</th>${withButtons ? '<th></th>' : ''}</tr></thead><tbody>` +
      rows.map(r => `<tr><td>${r.month}</td><td>${r.locked ? '🔒 បិទ' : r.has ? '🔓 មិនទាន់បិទ' : '— គ្មានទិន្នន័យ'}</td><td>${r.n || '-'}</td>
        <td>${usd(r.gross)}</td><td>${usd(r.ded)}</td><td>${usd(r.net)}</td>${withButtons ? `<td>${r.has && !r.locked ? `<button type="button" class="secondary" data-go="${r.month}">ទៅបិទ</button>` : ''}</td>` : ''}</tr>`).join('') +
      `<tr><th colspan="3">សរុបឆ្នាំ</th><th>${usd(t.gross)}</th><th>${usd(t.ded)}</th><th>${usd(t.net)}</th>${withButtons ? '<th></th>' : ''}</tr></tbody></table>`;
  };

  function render() {
    const year = box.querySelector('#ycYear').value;
    rows = Array.from({ length: 12 }, (_, i) => monthRow(`${year}-${String(i + 1).padStart(2, '0')}`));
    const open = rows.filter(r => r.has && !r.locked).length;
    const done = saved[year];
    const why = done ? '' : !rows.some(r => r.has) ? 'គ្មានទិន្នន័យ' : today() <= `${year}-12-31` ? `បិទបានក្រោយថ្ងៃ 31/12/${year}` : open ? `នៅសល់ ${open} ខែមិនទាន់បិទ` : '';
    box.querySelector('#ycBody').innerHTML = table(true);
    box.querySelector('#ycState').textContent = done ? `✓ បានបិទបញ្ជីឆ្នាំ ${year} នៅ ${done.closedAt}` : why;
    box.querySelector('#ycClose').disabled = !!(done || why);
  }

  function download() {
    const year = box.querySelector('#ycYear').value, t = totals();
    const csv = [['ខែ', 'ស្ថានភាព', 'បុគ្គលិក', 'មុនកាត់', 'កាត់', 'សុទ្ធ'],
      ...rows.map(r => [r.month, r.locked ? 'បិទ' : r.has ? 'មិនទាន់បិទ' : '', r.n, usd(r.gross), usd(r.ded), usd(r.net)]),
      ['សរុប', '', '', usd(t.gross), usd(t.ded), usd(t.net)]].map(l => l.join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `year-close-${year}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  async function closeYear() {
    const year = box.querySelector('#ycYear').value;
    if (!confirm(`បិទបញ្ជីឆ្នាំ ${year}?`)) return;
    try {
      await load();
      const next = { ...saved, [year]: { closedAt: today(), totals: totals(), months: rows.filter(r => r.has) } };
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) throw error;
      saved = next; render();
    } catch (e) { customAlert('រក្សាទុកមិនបាន៖ ' + e.message); }
  }

  async function open() {
    try { await load(); } catch (e) { return customAlert('ផ្ទុកទិន្នន័យមិនបាន៖ ' + e.message); }
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:14px';
    box.innerHTML = `<div style="background:var(--card-bg,#fff);border-radius:14px;padding:18px;width:100%;max-width:760px;max-height:90vh;overflow:auto">
      <b>📚 បិទបញ្ជីប្រចាំឆ្នាំ</b> <input type="number" id="ycYear" value="${today().slice(0, 4)}" style="width:90px;margin-left:8px">
      <p id="ycState" style="font-weight:700"></p><div class="table-wrap" id="ycBody"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:12px">
        <button type="button" class="secondary" id="ycCsv">⬇ Excel (CSV)</button><button type="button" id="ycClose">📚 បិទបញ្ជីឆ្នាំ</button><button type="button" class="secondary" id="ycX">ចេញ</button></div></div>`;
    document.body.appendChild(box);
    box.querySelector('#ycYear').onchange = render;
    box.querySelector('#ycCsv').onclick = download;
    box.querySelector('#ycClose').onclick = closeYear;
    box.querySelector('#ycX').onclick = () => box.remove();
    box.querySelector('#ycBody').onclick = e => {
      const m = e.target.dataset.go;
      if (!m) return;
      $('monthlyMonth').value = m;
      $('monthlyMonth').dispatchEvent(new Event('change'));
      box.remove();
      $('monthlyLockBar').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    render();
  }

  const bar = $('monthlyLockBar');
  if (!bar) return;
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'secondary'; btn.style.marginBottom = '16px';
  btn.textContent = '📚 បិទបញ្ជីប្រចាំឆ្នាំ';
  btn.onclick = open;
  bar.after(btn);
})();
