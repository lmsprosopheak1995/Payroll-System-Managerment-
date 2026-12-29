/* offline-sync.js — បុគ្គលិក៖ ផ្ញើការស្កេន offline · admin៖ អនុម័ត/បដិសេធ */
(function () {
  const KEY = 'offline_clock_v1';
  const $ = id => document.getElementById(id);
  const json = (s, k, d) => { try { return JSON.parse(s.getItem(k)) || d; } catch (e) { return d; } };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  if (!$('adminGate')) {
    let busy = false;
    async function sync() {
      const me = json(sessionStorage, 'emp_portal_session', null);
      if (!me) return;
      localStorage.setItem('offline_me_v1', JSON.stringify({ id: me.id, name: me.name }));
      const mine = json(localStorage, KEY, []).filter(s => s.emp === me.id);
      if (!mine.length || !navigator.onLine || busy) return;
      busy = true;
      let sent = 0;
      for (const s of mine) {
        const { error } = await supabaseClient.from('offline_scans').insert({ employee_id: me.id, scanned_at: new Date(s.at).toISOString(), code: s.code });
        if (error && error.code !== '23505') break;               // 23505 = ផ្ញើរួចហើយ
        localStorage.setItem(KEY, JSON.stringify(json(localStorage, KEY, []).filter(x => !(x.emp === s.emp && x.at === s.at))));
        sent++;
      }
      busy = false;
      if (sent) (window.customAlert || alert)(`✓ បានផ្ញើការស្កេន offline ${sent} ដង · រង់ចាំ admin អនុម័ត`);
    }
    const bar = () => {
      let b = $('ofBar');
      if (navigator.onLine) { if (b) b.remove(); return; }
      if (b) return;
      b = document.createElement('a');
      b.id = 'ofBar'; b.href = 'offline-clock.html';
      b.textContent = '📴 គ្មាន internet · ស្កេន offline ➜';
      b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:90px;z-index:100001;background:#b45309;color:#fff;border-radius:12px;padding:14px;text-align:center;font-weight:700;text-decoration:none';
      document.body.appendChild(b);
    };
    window.addEventListener('online', () => { bar(); sync(); });
    window.addEventListener('offline', bar);
    setInterval(sync, 20000);
    setTimeout(sync, 4000);
    bar();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('offline-clock-sw.js', { scope: './offline-clock.html' }).catch(() => {});
    return;
  }

  const tab = $('settingTab');
  if (!tab) return;
  const NAMES = { checkin: 'ចូល', breakOut: 'ចេញសម្រាក', breakIn: 'ចូលវិញ', checkout: 'ចេញ' };
  tab.insertAdjacentHTML('beforeend', `<details class="portal-card" id="ofCard" style="padding:14px;margin-top:14px"><summary style="font-weight:700;cursor:pointer">⏳ ស្កេន offline រង់ចាំអនុម័ត</summary><div id="ofBody" style="margin-top:10px"></div></details>`);
  let rows = [];
  const local = iso => { const d = new Date(Date.parse(iso) + 7 * 3600 * 1000).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };
  function slotOf(id, time) {
    const s = getEmpShift(id), t = timeToMinutes(time);
    return t < (s.start + s.breakOut) / 2 ? 'checkin' : t < (s.breakOut + s.breakIn) / 2 ? 'breakOut' : t < (s.breakIn + s.end) / 2 ? 'breakIn' : 'checkout';
  }
  async function load() {
    const { data, error } = await supabaseClient.from('offline_scans').select('*').eq('status', 'pending').order('scanned_at').limit(200);
    if (error) { $('ofBody').textContent = 'ផ្ទុកមិនបាន (បានរត់ offline-scans.sql ហើយឬនៅ?)៖ ' + error.message; return; }
    rows = data.map(r => ({ ...r, ...local(r.scanned_at) })).map(r => ({ ...r, slot: slotOf(r.employee_id, r.time), codeOk: r.code === String(settings.workplaceCode || '').trim() }));
    $('ofBody').innerHTML = `<div class="table-wrap"><table><thead><tr><th>បុគ្គលិក</th><th>ថ្ងៃ · ម៉ោង</th><th>ប្រភេទ</th><th>QR</th><th>ផ្ញើមក</th><th></th></tr></thead><tbody>${rows.map((r, i) =>
      `<tr><td>${esc((employees.find(e => e.id === r.employee_id) || {}).name || r.employee_id)}</td><td>${r.date} · ${r.time}</td><td>${NAMES[r.slot]}</td><td>${r.codeOk ? '✓' : '⚠ មិនត្រូវ'}</td><td>${local(r.received_at).date} ${local(r.received_at).time}</td>
      <td><button type="button" data-yes="${i}">អនុម័ត</button> <button type="button" class="secondary" data-no="${i}">បដិសេធ</button></td></tr>`).join('') || '<tr><td colspan="6">គ្មាន</td></tr>'}</tbody></table></div>`;
  }
  async function mark(r, status) {
    const { error } = await supabaseClient.from('offline_scans').update({ status, decided_at: new Date().toISOString() }).eq('id', r.id);
    if (error) customAlert('រក្សាទុកមិនបាន៖ ' + error.message);
  }
  $('ofBody').onclick = async e => {
    const { yes, no } = e.target.dataset;
    if (yes === undefined && no === undefined) return;
    const r = rows[yes ?? no];
    e.target.disabled = true;
    if (no !== undefined) { if (confirm('បដិសេធការស្កេននេះ?')) await mark(r, 'rejected'); return load(); }
    const old = (attendance[r.date] || {})[r.employee_id] || {};
    if (isMonthLocked(r.date.slice(0, 7))) { customAlert('ខែនេះបិទហើយ'); return load(); }
    if ((old.status && old.status !== 'present') || old[r.slot]) { customAlert('ថ្ងៃនោះមានច្បាប់ ឬមានម៉ោងនេះរួចហើយ សូមកែក្នុងតារាងវត្តមាន'); return load(); }
    if (!r.codeOk && !confirm('QR មិនត្រូវនឹងកូដកន្លែងធ្វើការ។ នៅតែអនុម័ត?')) return load();
    const rec = { checkin: '', checkout: '', breakOut: '', breakIn: '', ...old, status: 'present', [r.slot]: r.time };
    (attendance[r.date] || (attendance[r.date] = {}))[r.employee_id] = rec;
    await upsertAttendanceRecord(r.date, r.employee_id, rec);
    await mark(r, 'approved');
    renderAll();
    load();
  };
  $('ofCard').ontoggle = () => { if ($('ofCard').open) load(); };
})();
