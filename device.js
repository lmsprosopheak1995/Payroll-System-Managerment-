/* device.js — សម្គាល់ឧបករណ៍ (x-device-id) និងផ្ទាំងអនុញ្ញាតរបស់ admin */
(function () {
  let id = '';
  try {
    id = localStorage.getItem('device_id') || '';
    if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2); localStorage.setItem('device_id', id); }
  } catch (e) { /* គ្មាន storage */ }
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (id && typeof input === 'string' && input.includes('.supabase.co/rest/')) {
      const headers = new Headers((init && init.headers) || {});
      headers.set('x-device-id', id);
      init = Object.assign({}, init, { headers });
    }
    return realFetch(input, init);
  };

  const tab = document.getElementById('settingTab');
  if (!tab || !document.getElementById('adminGate')) return;
  const ROLES = { employee: 'បុគ្គលិក', admin: 'Admin' };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const kind = ua => [/iPhone|iPad|Android|Windows|Macintosh/, /Edg|Chrome|Firefox|Safari|Electron/].map(r => (String(ua).match(r) || [''])[0]).join(' ');
  tab.insertAdjacentHTML('beforeend', `<details class="portal-card" id="dvCard" style="padding:14px;margin-top:14px"><summary style="font-weight:700;cursor:pointer">📱 ឧបករណ៍ដែលអាច login</summary><div id="dvBody" style="margin-top:10px"></div></details>`);
  const card = document.getElementById('dvCard'), body = document.getElementById('dvBody');
  let list = [];

  async function load() {
    const [d, p] = await Promise.all([
      supabaseClient.from('app_devices').select('*').order('approved').order('last_seen', { ascending: false }),
      supabaseClient.from('app_device_policy').select('*')]);
    if (d.error || p.error) { body.textContent = 'ផ្ទុកមិនបាន (បានរត់ device-login.sql ហើយឬនៅ?)៖ ' + (d.error || p.error).message; return; }
    list = d.data;
    const name = r => (r.role === 'employee' ? (employees.find(e => e.id === r.account) || {}).name : '') || r.account;
    body.innerHTML = Object.entries(ROLES).map(([k, t]) => {
      const on = (p.data.find(x => x.role === k) || {}).enforce;
      return `<label style="display:flex;gap:6px;margin-bottom:6px"><input type="checkbox" data-enf="${k}" ${on ? 'checked' : ''}> ដាក់កំហិត ${t}៖ ឧបករណ៍ថ្មីត្រូវរង់ចាំអនុញ្ញាត</label>`;
    }).join('') + `<div class="table-wrap"><table><thead><tr><th>គណនី</th><th>ឧបករណ៍</th><th>ប្រើចុងក្រោយ</th><th></th></tr></thead><tbody>${list.map((r, i) => `<tr><td>${esc(name(r))}<br><small>${ROLES[r.role]}</small></td>
      <td>${esc(kind(r.ua))}<br><small>${esc(r.device_id.slice(0, 8))}${r.device_id === id ? ' (ឧបករណ៍នេះ)' : ''}</small></td><td>${esc(new Date(r.last_seen).toLocaleString('en-GB'))}</td>
      <td>${r.approved ? '✓ ' : `<button type="button" data-ok="${i}">អនុញ្ញាត</button> `}<button type="button" class="secondary" data-del="${i}">លុប</button></td></tr>`).join('') || '<tr><td colspan="4">មិនទាន់មាន — ឧបករណ៍នឹងលេចឡើងក្រោយ login</td></tr>'}</tbody></table></div>`;
  }
  const done = ({ error }) => { if (error) customAlert('រក្សាទុកមិនបាន៖ ' + error.message); load(); };
  const match = r => ({ role: r.role, account: r.account, device_id: r.device_id });

  body.onchange = async e => {
    const role = e.target.dataset.enf;
    if (!role) return;
    if (role === 'admin' && e.target.checked && !list.some(r => r.role === 'admin' && r.device_id === id && r.approved)) {
      e.target.checked = false;
      return customAlert('សូម Logout រួច Login ម្តងសិន ដើម្បីកត់ឧបករណ៍នេះ');
    }
    done(await supabaseClient.from('app_device_policy').update({ enforce: e.target.checked }).eq('role', role));
  };
  body.onclick = async e => {
    const { ok, del } = e.target.dataset;
    if (ok !== undefined) done(await supabaseClient.from('app_devices').update({ approved: true }).match(match(list[ok])));
    if (del !== undefined && confirm('លុបឧបករណ៍នេះ?')) done(await supabaseClient.from('app_devices').delete().match(match(list[del])));
  };
  card.ontoggle = () => { if (card.open) load(); };
})();
