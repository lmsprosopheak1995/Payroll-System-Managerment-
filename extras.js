/* extras.js — ប្រវត្តិរបស់ខ្ញុំ · Event · Poster */
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const dmy = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '';
  const today = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const q = (table, f) => f(supabaseClient.from(table)).then(r => r.data || [], () => []);
  const events = () => supabaseClient.from('app_events').select('*').order('event_date');

  // ---------------------------------------------------------- បុគ្គលិក
  if (!$('adminGate')) {
    const me = () => { try { return JSON.parse(sessionStorage.getItem('emp_portal_session')); } catch (e) { return null; } };
    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = '📜';
    btn.title = 'ប្រវត្តិរបស់ខ្ញុំ និង Event';
    btn.style.cssText = 'position:fixed;right:14px;bottom:160px;z-index:9000;width:52px;height:52px;border-radius:50%;border:0;background:#0d9488;color:#fff;font-size:1.4rem;box-shadow:0 6px 18px rgba(0,0,0,.35);display:none';
    document.body.appendChild(btn);
    // មានផ្ទាំងថ្មី → ដាក់ក្នុងជួរប៊ូតុងខាងលើ ក្បែរ ⓘ
    const place = () => {
      const bell = $('ehBell');
      if (bell) {
        const row = bell.parentElement;
        if (btn.parentElement !== row) {
          btn.className = 'eh-ibtn';
          btn.style.cssText = 'font-size:1.15rem';
          row.appendChild(btn);
          const css = document.createElement('style');   // ៥ ប៊ូតុង ត្រូវតូចបន្តិច កុំឲ្យបាំងឈ្មោះ
          css.textContent = '@media (max-width:430px){.eh-ibtn{width:38px!important;min-width:38px!important;height:40px!important}}';
          document.head.appendChild(css);
          row.style.gap = '6px';
        }
      }
      btn.style.display = me() ? '' : 'none';
    };
    setInterval(place, 1000);

    async function history(id) {
      const mine = t => t.select('*').eq('employee_id', id);
      const [emp, att, leave, ot, news] = await Promise.all([
        q('employees', t => t.select('start_date').eq('id', id)),
        q('attendance', t => mine(t).order('date', { ascending: false }).limit(200)),
        q('leave_requests', t => mine(t).limit(100)),
        q('overtime_requests', t => mine(t).limit(100)),
        q('announcements', t => t.select('*').order('created_at', { ascending: false }).limit(60))]);
      const st = { approved: 'អនុម័ត', rejected: 'បដិសេធ', pending: 'រង់ចាំ', present: 'មកធ្វើការ', absent: 'អវត្តមាន', leave: 'ច្បាប់' };
      return [
        ...emp.filter(e => e.start_date).map(e => ({ date: e.start_date, type: 'ការងារ', text: 'ចូលធ្វើការ' })),
        ...att.map(a => ({ date: a.date, type: 'វត្តមាន', text: `${st[a.status] || a.status} ${a.checkin || ''}${a.checkout ? '–' + a.checkout : ''}` })),
        ...leave.map(l => ({ date: l.start_date, type: 'ច្បាប់', text: `${l.reason || l.leave_type} → ${dmy(l.end_date)} (${st[l.status] || l.status})` })),
        ...ot.map(o => ({ date: o.work_date, type: 'ថែមម៉ោង', text: `${o.start_time || ''}–${o.end_time || ''} (${st[o.status] || o.status})` })),
        ...news.filter(n => n.target_type === 'all' || n.target_value === id).map(n => ({ date: n.created_at, type: 'ដំណឹង', text: n.title })),
      ].filter(x => x.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }

    btn.onclick = async () => {
      const s = me();
      if (!s) return;
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;z-index:100002;background:#0f172a;color:#fff;overflow:auto;padding:14px';
      box.innerHTML = `<div style="max-width:520px;margin:auto"><button type="button" id="hxX">← ត្រឡប់</button>
        <h3>🎉 Event ខាងមុខ</h3><div id="hxEv">...</div><h3>📜 ប្រវត្តិរបស់ខ្ញុំ</h3>
        <input id="hxQ" placeholder="🔎 ស្វែងរក (ថ្ងៃ ប្រភេទ ពាក្យ)" style="width:100%;padding:10px;border-radius:10px;border:0"><div id="hxList">កំពុងផ្ទុក...</div></div>`;
      document.body.appendChild(box);
      const el = i => box.querySelector('#' + i);
      el('hxX').onclick = () => box.remove();
      const card = h => `<div style="background:#1e293b;border-radius:10px;padding:10px;margin-top:8px">${h}</div>`;
      events().then(({ data, error }) => {
        const next = (data || []).filter(e => e.event_date >= today());
        el('hxEv').innerHTML = error ? 'ផ្ទុកមិនបាន' : next.map(e => card(`<b>${esc(e.title)}</b><br>${dmy(e.event_date)} ${esc(e.event_time)} · ${esc(e.place)}<br><small>${esc(e.detail)}</small>`)).join('') || 'មិនទាន់មាន';
      });
      const rows = await history(s.id);
      const show = () => {
        const k = el('hxQ').value.trim().toLowerCase();
        el('hxList').innerHTML = rows.filter(r => `${dmy(r.date)} ${r.type} ${r.text}`.toLowerCase().includes(k)).slice(0, 150)
          .map(r => card(`<small>${dmy(r.date)} · ${r.type}</small><br>${esc(r.text)}`)).join('') || '<p>រកមិនឃើញ</p>';
      };
      el('hxQ').oninput = show;
      show();
    };
    return;
  }

  // ---------------------------------------------------------- Admin
  const tab = $('settingTab');
  if (!tab) return;
  tab.insertAdjacentHTML('beforeend', `<details class="portal-card" id="evCard" style="padding:14px;margin-top:14px"><summary style="font-weight:700;cursor:pointer">🎉 Event និង Poster</summary>
    <div style="display:grid;gap:8px;max-width:460px;margin-top:10px">
      <input id="evTitle" placeholder="ចំណងជើង *" maxlength="80"><input type="date" id="evDate"><input type="time" id="evTime">
      <input id="evPlace" placeholder="ទីកន្លែង" maxlength="80"><textarea id="evDetail" placeholder="ព័ត៌មានលម្អិត" maxlength="300"></textarea>
      <label>រូបលើ Poster (មិនបង្ខំ) <input type="file" id="evPhoto" accept="image/*"></label>
      <select id="evTheme"><option value="#1e1b4b,#7c3aed">ពណ៌ស្វាយ</option><option value="#064e3b,#0d9488">ពណ៌បៃតង</option><option value="#7f1d1d,#d97706">ពណ៌ក្រហម-មាស</option></select>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="evSave">📣 រក្សាទុក និងជូនដំណឹង</button><button type="button" class="secondary" id="evPoster">🖼️ ទាញយក Poster</button></div>
    </div><div id="evList" style="margin-top:10px"></div></details>`);
  const val = i => $(i).value.trim();

  async function list() {
    const { data, error } = await events();
    $('evList').innerHTML = error ? esc('ផ្ទុកមិនបាន (បានរត់ events.sql ហើយឬនៅ?)៖ ' + error.message)
      : data.map(e => `<p>${dmy(e.event_date)} · <b>${esc(e.title)}</b> <button type="button" class="secondary" data-del="${e.id}">លុប</button></p>`).join('') || 'មិនទាន់មាន';
  }
  $('evCard').ontoggle = () => { if ($('evCard').open) list(); };
  $('evList').onclick = async e => {
    const id = e.target.dataset.del;
    if (!id || !confirm('លុប event នេះ?')) return;
    const { error } = await supabaseClient.from('app_events').delete().eq('id', id);
    if (error) customAlert(error.message);
    list();
  };
  $('evSave').onclick = async () => {
    const ev = { title: val('evTitle'), event_date: val('evDate'), event_time: val('evTime'), place: val('evPlace'), detail: val('evDetail') };
    if (!ev.title || !ev.event_date) return customAlert('សូមបំពេញចំណងជើង និងថ្ងៃ');
    if (!confirm('រក្សាទុក ហើយជូនដំណឹងបុគ្គលិកទាំងអស់?')) return;
    $('evSave').disabled = true;
    const { error } = await supabaseClient.from('app_events').insert(ev);
    if (error) { $('evSave').disabled = false; return customAlert('រក្សាទុកមិនបាន៖ ' + error.message); }
    const title = `🎉 ${ev.title} (${dmy(ev.event_date)})`, body = `${ev.event_time} ${ev.place} ${ev.detail}`.trim();
    const note = await supabaseClient.from('announcements').insert({ title, body, target_type: 'all', target_value: '' });
    let push = false;
    try {
      const r = await fetch('/api/send-push', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app-session': sessionStorage.getItem('app_session_token') || '' },
        body: JSON.stringify({ employeeIds: employees.filter(e => e.status === 'active').map(e => e.id), title, body, url: './employee.html', tag: 'event-' + ev.event_date }) });
      push = r.ok;
    } catch (e) { push = false; }
    customAlert('✓ បានរក្សាទុក' + (note.error ? ' · ដំណឹងក្នុងកម្មវិធីមិនបាន' : '') + (push ? '' : ' · push មិនបាន'));
    $('evSave').disabled = false;
    list();
  };

  $('evPoster').onclick = async () => {
    if (!val('evTitle')) return customAlert('សូមបំពេញចំណងជើង');
    const c = document.createElement('canvas');
    c.width = 1080; c.height = 1350;
    const g = c.getContext('2d'), [a, b] = val('evTheme').split(',');
    const fill = g.createLinearGradient(0, 0, 400, 1350);
    fill.addColorStop(0, a); fill.addColorStop(1, b);
    g.fillStyle = fill; g.fillRect(0, 0, 1080, 1350);
    for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(255,215,130,.7)'; g.beginPath(); g.arc(Math.random() * 1080, Math.random() * 1350, Math.random() * 6 + 2, 0, 7); g.fill(); }
    let y = 130;
    const file = $('evPhoto').files[0];
    if (file) {
      try {
        const img = await createImageBitmap(file), k = Math.max(920 / img.width, 520 / img.height);
        g.drawImage(img, (img.width - 920 / k) / 2, (img.height - 520 / k) / 2, 920 / k, 520 / k, 80, 80, 920, 520);
        y = 710;
      } catch (e) { customAlert('អានរូបមិនបាន'); }
    }
    g.textAlign = 'center'; g.fillStyle = '#fff';
    const text = (t, size, bold) => {
      if (!t) return;
      g.font = `${bold ? 700 : 400} ${size}px 'Kantumruy Pro','Khmer OS Battambang',sans-serif`;
      const parts = window.Intl && Intl.Segmenter ? [...new Intl.Segmenter('km', { granularity: 'word' }).segment(t)].map(s => s.segment) : t.split(/(\s+)/);
      let line = '';
      for (const p of parts) {
        if (g.measureText(line + p).width > 940 && line) { g.fillText(line, 540, y); y += size * 1.7; line = p; } else line += p;
      }
      g.fillText(line, 540, y); y += size * 2;
    };
    await document.fonts.ready;
    text(val('evTitle'), 76, true);
    text([dmy(val('evDate')), val('evTime')].filter(Boolean).join(' · '), 48, true);
    text(val('evPlace') && '📍 ' + val('evPlace'), 42);
    text(val('evDetail'), 36);
    const link = document.createElement('a');
    link.href = c.toDataURL('image/png'); link.download = 'poster.png'; link.click();
  };
})();
