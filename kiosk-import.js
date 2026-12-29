/* kiosk-import.js — បញ្ចូលការស្កេន offline ចូលវត្តមាន (admin ពិនិត្យមុន) */
(function () {
  const KEY = 'kiosk_scans_v1';

  // ដាច់ internet → បង្ហាញប៊ូតុងប្តូរទៅស្កេន offline
  const net = () => {
    let bar = document.getElementById('koBar');
    if (navigator.onLine) { if (bar) bar.remove(); return; }
    if (bar) return;
    bar = document.createElement('div');
    bar.id = 'koBar';
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:100001;background:#b45309;color:#fff;border-radius:12px;padding:12px;text-align:center';
    bar.innerHTML = '📴 គ្មាន internet · <a href="kiosk.html" style="color:#fff;font-weight:700">ប្តូរទៅស្កេន offline ➜</a>';
    document.body.appendChild(bar);
  };
  window.addEventListener('offline', net);
  window.addEventListener('online', net);
  net();
  // ទុក kiosk.html ក្នុងឧបករណ៍ជាមុន ដើម្បីបើកបានពេលដាច់ internet
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('kiosk-sw.js', { scope: './kiosk.html' }).catch(() => {});
  const tab = document.getElementById('settingTab');
  if (!tab) return;
  const NAMES = { checkin: 'ចូល', breakOut: 'ចេញសម្រាក', breakIn: 'ចូលវិញ', checkout: 'ចេញ' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  tab.insertAdjacentHTML('beforeend', `<div class="portal-card" style="padding:14px;margin-top:14px"><b>📥 ការស្កេន offline</b>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button type="button" id="koHere">អានពីឧបករណ៍នេះ</button><input type="file" id="koFile" accept=".json"></div><div id="koBody"></div></div>`);
  const $ = id => document.getElementById(id);
  let rows = [], local = false;

  const local2 = at => { const d = new Date(at + 7 * 3600 * 1000).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };
  function slotOf(emp, time) {
    const s = getEmpShift(emp.id), t = timeToMinutes(time);
    return t < (s.start + s.breakOut) / 2 ? 'checkin' : t < (s.breakOut + s.breakIn) / 2 ? 'breakOut' : t < (s.breakIn + s.end) / 2 ? 'breakIn' : 'checkout';
  }

  function preview(scans) {
    const taken = {};
    rows = scans.filter(s => s && s.code && s.at).sort((a, b) => a.at - b.at).map(s => {
      const { date, time } = local2(s.at);
      const emp = employees.find(e => (e.username === s.code || e.id === s.code) && e.status === 'active');
      const r = { date, time, code: s.code, emp, slot: '', why: '' };
      if (!emp) { r.why = 'រកមិនឃើញបុគ្គលិក'; return r; }
      r.slot = slotOf(emp, time);
      const rec = (attendance[date] || {})[emp.id] || {}, k = `${date}|${emp.id}|${r.slot}`;
      r.why = isMonthLocked(date.slice(0, 7)) ? 'ខែបិទ' : rec.status && rec.status !== 'present' ? 'មានច្បាប់/អវត្តមាន' : rec[r.slot] || taken[k] ? 'មានម៉ោងរួច'
        : s.back ? '⚠ ម៉ោងឧបករណ៍ថយក្រោយ' : Math.abs(s.at - Date.now()) > 45 * 864e5 || s.at > Date.now() + 6e5 ? '⚠ ថ្ងៃខុសប្រក្រតី' : '';
      if (!r.why) taken[k] = true;
      return r;
    });
    const n = rows.filter(r => !r.why).length;
    $('koBody').innerHTML = `<div class="table-wrap"><table><thead><tr><th></th><th>ថ្ងៃ</th><th>ម៉ោង</th><th>បុគ្គលិក</th><th>ប្រភេទ</th><th>ចំណាំ</th></tr></thead><tbody>${rows.map((r, i) =>
      `<tr><td><input type="checkbox" data-i="${i}" ${r.why ? '' : 'checked'} ${r.emp && (!r.why || r.why[0] === '⚠') ? '' : 'disabled'}></td><td>${r.date}</td><td>${r.time}</td><td>${esc(r.emp ? r.emp.name : r.code)}</td><td>${NAMES[r.slot] || '-'}</td><td>${r.why}</td></tr>`).join('')}</tbody></table></div>
      <p>${rows.length} ការស្កេន · អាចបញ្ចូល ${n}</p><button type="button" id="koSave">✓ បញ្ចូលចូលវត្តមាន</button>`;
    $('koSave').onclick = save;
  }

  async function save() {
    const picked = [...document.querySelectorAll('#koBody input[data-i]:checked')].map(c => rows[+c.dataset.i]);
    if (!picked.length || !confirm(`បញ្ចូល ${picked.length} ម៉ោង?`)) return;
    $('koSave').disabled = true;
    for (const r of picked) {
      const rec = { checkin: '', checkout: '', breakOut: '', breakIn: '', ...((attendance[r.date] || {})[r.emp.id] || {}), status: 'present' };
      rec[r.slot] = r.time;
      (attendance[r.date] || (attendance[r.date] = {}))[r.emp.id] = rec;
      await upsertAttendanceRecord(r.date, r.emp.id, rec);
    }
    renderAll();
    $('koBody').textContent = `✓ បានបញ្ចូល ${picked.length} ម៉ោង សូមពិនិត្យតារាងវត្តមាន`;
    if (local && confirm('លុបបញ្ជីស្កេនក្នុងឧបករណ៍នេះ? (ធ្វើតែក្រោយពិនិត្យវត្តមានរួច)')) localStorage.removeItem(KEY);
  }

  $('koHere').onclick = () => {
    let q = [];
    try { q = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { /* ទទេ */ }
    local = true;
    if (q.length) preview(q); else $('koBody').textContent = 'គ្មានការស្កេនក្នុងឧបករណ៍នេះ';
  };
  $('koFile').onchange = async e => {
    local = false;
    try { preview(JSON.parse(await e.target.files[0].text())); } catch (err) { customAlert('file មិនត្រឹមត្រូវ'); }
  };
})();
