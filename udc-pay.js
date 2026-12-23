/* udc-pay.js — ប្រាក់បំណាច់អតីតភាព UDC (ឆមាសละ ៧.៥ ថ្ងៃ) */
(function () {
  const KEY = 'udc_seniority_v1';
  const DAYS = 7.5;
  let store = {}, list = [], rows = [], ok = false;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const money = n => '$' + (n || 0).toFixed(2);
  const nowISO = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

  // មធ្យមប្រចាំខែ ÷ ថ្ងៃធ្វើការ × 7.5 (បង្គត់តែចុងក្រោយ)
  function calc(wages, divisor) {
    const used = wages.filter(w => w > 0);
    const avg = used.length ? used.reduce((a, b) => a + b, 0) / used.length : 0;
    return { n: used.length, avg, amount: Math.round(avg / divisor * DAYS * 100) / 100 };
  }

  const period = () => `${$('udcYear').value}-H${$('udcHalf').value}`;
  const months = () => [1, 2, 3, 4, 5, 6].map(i => `${$('udcYear').value}-${String(i + ($('udcHalf').value === '2' ? 6 : 0)).padStart(2, '0')}`);

  async function fetchStore() {
    const { data, error } = await supabaseClient.from('app_kv').select('value').eq('key', KEY).maybeSingle();
    if (error) throw error;
    return (data && (typeof data.value === 'string' ? JSON.parse(data.value) : data.value)) || {};
  }
  // អានថ្មីមុនសរសេរ ដើម្បីកុំសរសេរជាន់ទិន្នន័យពីឧបករណ៍ផ្សេង
  async function update(empId, change) {
    try {
      const next = await fetchStore();
      const p = next[period()] || (next[period()] = {});
      change(p[empId] || (p[empId] = {}));
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) throw error;
      store = next;
    } catch (e) { customAlert('រក្សាទុកមិនបាន៖ ' + e.message); }
    render();
  }

  function wageOf(emp, m) {
    const t = (typeof getLockedSnapshot === 'function' && getLockedSnapshot(emp.id, m)) || summarizeEmpMonth(emp, m);
    return (t.total || 0) + (t.benefitsUSD || 0);
  }

  function render() {
    if (!ok) return;
    const ms = months(), end = ms[5], div = +$('udcDiv').value, saved = store[period()] || {};
    rows = employees.map(emp => {
      const c = list.find(x => x.employee_id === emp.id && x.start_date && x.start_date.slice(0, 7) <= end &&
        (x.status !== 'ended' || (x.end_date || '').slice(0, 7) >= end));
      if (!c || emp.status !== 'active') return null;
      const s = saved[emp.id] || {};
      const wages = ms.map(m => {
        if (s.manual && s.manual[m] !== undefined) return s.manual[m];
        if (m < c.start_date.slice(0, 7) || m > nowISO().slice(0, 7)) return 0;
        return wageOf(emp, m);
      });
      return { emp, s, wages, ...calc(wages, div) };
    }).filter(Boolean);
    $('udcHead').innerHTML = `<tr><th>បុគ្គលិក</th>${ms.map(m => `<th>ខែ ${+m.slice(5)}</th>`).join('')}<th>មធ្យម</th><th>ប្រាក់អតីតភាព</th><th></th></tr>`;
    $('udcBody').innerHTML = rows.map(r => `<tr><td>${esc(r.emp.name)}</td>${r.wages.map((w, i) => r.s.paidAt
      ? `<td>${money(w)}</td>`
      : `<td><input type="number" min="0" step="0.01" style="width:82px" value="${w.toFixed(2)}" data-emp="${esc(r.emp.id)}" data-m="${ms[i]}"></td>`).join('')}
      <td>${money(r.avg)} <small>(${r.n} ខែ)</small></td><td><b>${money(r.s.paidAt ? r.s.amount : r.amount)}</b></td>
      <td>${r.s.paidAt ? '✓ បានបើក ' + esc(r.s.paidAt) : `<button data-pay="${esc(r.emp.id)}">✓ សម្គាល់ថាបានបើក</button>`}</td></tr>`).join('')
      || '<tr><td colspan="10">មិនមានបុគ្គលិកកិច្ចសន្យា UDC សម្រាប់ឆមាសនេះ</td></tr>';
  }

  function onChange(e) {
    const { emp, m } = e.target.dataset;
    if (!emp) return;
    const v = e.target.value;
    update(emp, s => {
      s.manual = s.manual || {};
      if (v === '') delete s.manual[m]; else s.manual[m] = Math.max(0, +v);
    });
  }
  function onClick(e) {
    const id = e.target.dataset.pay;
    if (!id) return;
    const r = rows.find(x => String(x.emp.id) === id);
    if (months()[5] > nowISO().slice(0, 7)) return customAlert('ឆមាសនេះមិនទាន់ដល់ខែបើក');
    if (!r.amount || !confirm(`សម្គាល់ថាបានបើក ${money(r.amount)} ជូន ${r.emp.name}?`)) return;
    update(id, s => {
      s.manual = Object.fromEntries(months().map((m, i) => [m, r.wages[i]]));   // កកលេខពេលបើក
      s.amount = r.amount; s.paidAt = nowISO();
    });
  }

  function print() {
    const w = window.open('', '_blank');
    if (!w) return customAlert('សូមអនុញ្ញាត pop-up');
    w.document.write(`<meta charset="utf-8"><style>body{font-family:'Khmer OS Battambang',sans-serif}table{width:100%;border-collapse:collapse}td,th{border:1px solid #000;padding:6px;text-align:right}td:first-child{text-align:left}</style>
      <h3>ប្រាក់បំណាច់អតីតភាព ឆមាសទី${$('udcHalf').value} ឆ្នាំ ${$('udcYear').value}</h3>
      <table><tr><th>ឈ្មោះ</th><th>ប្រាក់ខែមធ្យម</th><th>ថ្ងៃ</th><th>ប្រាក់អតីតភាព</th><th>ហត្ថលេខា</th></tr>
      ${rows.map(r => `<tr><td>${esc(r.emp.name)}</td><td>${money(r.avg)}</td><td>${DAYS}</td><td>${money(r.s.paidAt ? r.s.amount : r.amount)}</td><td></td></tr>`).join('')}</table>`);
    w.document.close(); w.print();
  }

  async function open() {
    const tab = $('fdcTab');
    if (!tab) return;
    if (!$('udcCard')) {
      const y = +nowISO().slice(0, 4), h = nowISO().slice(5, 7) > '06' ? 2 : 1;
      tab.insertAdjacentHTML('beforeend', `<div class="portal-card" id="udcCard" style="padding:14px;margin-top:14px">
        <h3 style="margin:0 0 8px">🏅 ប្រាក់បំណាច់អតីតភាព UDC</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select id="udcHalf"><option value="1">ឆមាសទី១</option><option value="2">ឆមាសទី២</option></select>
          <input type="number" id="udcYear" value="${y}" style="width:90px">
          <label>ថ្ងៃធ្វើការ/ខែ <select id="udcDiv"><option>26</option><option>24</option><option>22</option></select></label>
          <button type="button" id="udcPrint">🖨 បោះពុម្ព</button></div>
        <p class="scan-hint">ប្រាក់ខែកែបាន (ដាក់ 0 = មិនរាប់ខែនោះ)។ ខែមិនទាន់បិទ ជាលេខប៉ាន់ស្មាន។</p>
        <div class="table-wrap"><table><thead id="udcHead"></thead><tbody id="udcBody"></tbody></table></div></div>`);
      $('udcHalf').value = h;
      ['udcHalf', 'udcYear', 'udcDiv'].forEach(i => { $(i).onchange = render; });
      $('udcPrint').onclick = print;
      $('udcBody').onchange = onChange;
      $('udcBody').onclick = onClick;
    }
    try {
      const { data, error } = await supabaseClient.from('work_contracts').select('*').eq('contract_type', 'undetermined');
      if (error) throw error;
      list = data || []; store = await fetchStore(); ok = true; render();
    } catch (e) { ok = false; $('udcBody').innerHTML = `<tr><td>ផ្ទុកទិន្នន័យមិនបាន៖ ${esc(e.message)}</td></tr>`; }
  }

  const prevShow = window.showTab;
  if (typeof prevShow === 'function') window.showTab = function (tab) {
    const r = prevShow.apply(this, arguments);
    if (tab === 'fdc') open();
    return r;
  };
  window.udcPay = { calc };
})();
