/* pay-schedule.js — កំណត់ថ្ងៃ/ម៉ោងបើកប្រាក់ខែ (រក្សាទុកក្នុង app_kv) */
(function () {
  const KEY = 'pay_schedule_v1';
  let data = {};   // { 'YYYY-MM': { 1:{date,time}, 2:{date,time} } }
  const get = (m, w) => (data[m] && data[m][w]) || {};
  window.paySchedule = { date: (m, w) => get(m, w).date || '' };

  async function load() {
    const { data: row, error } = await supabaseClient.from('app_kv').select('value').eq('key', KEY).maybeSingle();
    if (!error && row) data = (typeof row.value === 'string' ? JSON.parse(row.value) : row.value) || {};
    return !error;
  }

  async function openDialog() {
    const month = document.getElementById('bpMonthInput').value;
    if (!(await load())) return customAlert('អានកាលវិភាគមិនបាន សូមព្យាយាមម្តងទៀត');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px';
    const field = (w, label) => `<p style="margin:14px 0 4px;font-weight:700">${label}</p>
      <input type="date" id="psD${w}" value="${get(month, w).date || ''}"> <input type="time" id="psT${w}" value="${get(month, w).time || ''}">`;
    box.innerHTML = `<div style="background:var(--card,#fff);color:var(--text,#111);border-radius:14px;padding:20px;width:100%;max-width:380px">
      <b>⏰ កំណត់ពេលបើកប្រាក់ ខែ ${month}</b>
      ${field(1, 'ប្រាក់ខែទី១')}${field(2, 'ប្រាក់ខែទី២ (ខែបន្ទាប់)')}
      <p style="font-size:.8rem;opacity:.7">ថ្ងៃទទេ = ថ្ងៃលំនាំដើម · ម៉ោងទទេ = ផ្ញើពេលព្រឹក</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="secondary" id="psNo">បិទ</button><button id="psOk">រក្សាទុក</button></div></div>`;
    document.body.appendChild(box);
    box.querySelector('#psNo').onclick = () => box.remove();
    box.querySelector('#psOk').onclick = async () => {
      const entry = {};
      [1, 2].forEach(w => { entry[w] = { date: box.querySelector('#psD' + w).value, time: box.querySelector('#psT' + w).value }; });
      const next = { ...data, [month]: entry };
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) return customAlert('រក្សាទុកមិនបាន៖ ' + error.message);
      data = next; box.remove();
      document.getElementById('bpMonthInput').dispatchEvent(new Event('change'));
      customAlert('✓ បានរក្សាទុក');
    };
  }

  new MutationObserver(() => {
    const ref = document.getElementById('bpSumBtn');
    if (!ref || document.getElementById('psBtn')) return;
    const b = document.createElement('button');
    b.id = 'psBtn'; b.className = 'secondary'; b.textContent = '⏰ កំណត់ពេលបើកប្រាក់';
    b.onclick = openDialog;
    ref.after(b);
    load();
  }).observe(document.body, { childList: true, subtree: true });

  const boot = () => { if (sessionStorage.getItem('app_session_token')) load(); else setTimeout(boot, 2000); };
  setTimeout(boot, 1500);
})();
