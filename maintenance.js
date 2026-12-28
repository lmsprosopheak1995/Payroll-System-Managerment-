/* maintenance.js — របៀបថែទាំ៖ admin បើក/បិទក្នុង Setting · ទំព័របុគ្គលិកបង្ហាញសារ */
(function () {
  const KEY = 'maintenance_v1';
  const DEF = 'ប្រព័ន្ធកំពុងថែទាំ សូមត្រឡប់មកវិញពេលក្រោយ';
  const $ = id => document.getElementById(id);

  async function read() {
    const { data, error } = await supabaseClient.from('app_kv').select('value').eq('key', KEY).maybeSingle();
    if (error) throw error;
    const v = data && data.value;
    return (typeof v === 'string' ? JSON.parse(v) : v) || { on: false };
  }

  // មុខងារដែលអាចថែទាំដាច់ដោយឡែក
  const tab = t => `[data-go="${t}"]`;
  const FEATURES = {
    scan: ['ស្កេន QR', '#empScanToggleBtn,#ehScanBtn,#ehSlide'],
    clock: ['កត់ត្រាវត្តមាន', tab('clock')],
    correction: ['ស្នើកែវត្តមាន', tab('correction')],
    leave: ['សុំច្បាប់', tab('leave')],
    ot: ['ធ្វើការថែមម៉ោង', tab('ot')],
    attendance: ['ប្រតិទិនវត្តមាន', tab('attendance')],
    payroll: ['ប្រាក់ខែ', tab('payroll')],
    loan: ['ប្រាក់កម្ចី', tab('loan')],
    feedback: ['មតិកែលម្អ', tab('feedback')],
  };
  let locked = [];

  function lockFeatures(features) {
    locked = Object.keys(FEATURES).filter(k => features[k]);
    let st = $('mtCss');
    if (!st) { st = document.createElement('style'); st.id = 'mtCss'; document.head.appendChild(st); }
    st.textContent = locked.length ? `${locked.map(k => FEATURES[k][1]).join(',')}{opacity:.4!important;filter:grayscale(1)}` : '';
    const on = document.querySelector('.bnav-item.active');
    if (on && locked.includes(on.dataset.go) && window.switchEmpTab) window.switchEmpTab('home');
  }
  const lockedAt = el => el && el.closest && locked.find(k => el.closest(FEATURES[k][1]));
  const tell = k => (window.customAlert || alert)(`🛠️ «${FEATURES[k][0]}» កំពុងថែទាំ សូមប្រើពេលក្រោយ`);

  function watch() {
    ['click', 'pointerdown', 'touchstart', 'mousedown'].forEach(type => document.addEventListener(type, e => {
      const k = lockedAt(e.target);
      if (!k) return;
      e.stopImmediatePropagation();
      if (type !== 'touchstart') e.preventDefault();
      // ប៊ូតុងអូស (slide) មិនមាន click → ប្រាប់ពេលចុច
      if (type === 'click' || (type === 'pointerdown' && e.target.closest('#ehSlide'))) tell(k);
    }, { capture: true, passive: false }));
    const go = window.switchEmpTab;
    if (go) window.switchEmpTab = function (t) { return locked.includes(t) ? tell(t) : go.apply(this, arguments); };
  }

  // ---------- ទំព័របុគ្គលិក ----------
  async function guard() {
    let m;
    try { m = await read(); } catch (e) { return; }   // អានមិនបាន → កុំរាំង
    lockFeatures(m.features || {});
    let box = $('mtBox');
    if (!m.on) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'mtBox';
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0f172a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;gap:14px';
      box.innerHTML = '<div style="font-size:4rem">🛠️</div><h2 style="margin:0">កំពុងថែទាំប្រព័ន្ធ</h2><p id="mtMsg" style="max-width:420px;margin:0;line-height:1.8"></p>';
      document.body.appendChild(box);
    }
    $('mtMsg').textContent = m.message || DEF;
  }

  // ---------- ផ្ទាំងបញ្ជារបស់ admin ----------
  function adminCard(tab) {
    tab.insertAdjacentHTML('afterbegin', `<div class="portal-card" style="padding:14px;margin-bottom:14px">
      <h3 style="margin:0 0 8px">🛠️ របៀបថែទាំ <span id="mtState" style="font-size:.8rem"></span></h3>
      <input type="text" id="mtText" maxlength="200" placeholder="${DEF}" style="width:100%;margin-bottom:8px">
      <button type="button" id="mtToggle" disabled>កំពុងផ្ទុក...</button>
      <p style="font-weight:700;margin:14px 0 6px">ថែទាំតែមុខងារ (ធីកហើយចុចរក្សាទុក)</p>
      <div style="display:flex;flex-wrap:wrap;gap:8px 18px;margin-bottom:8px">${Object.entries(FEATURES).map(([k, f]) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-mt="${k}"> ${f[0]}</label>`).join('')}</div>
      <button type="button" class="secondary" id="mtSave" disabled>រក្សាទុកមុខងារ</button></div>`);
    let on = false, current = { on: false };
    const show = m => {
      current = m; on = !!m.on;
      document.querySelectorAll('[data-mt]').forEach(c => { c.checked = !!(m.features || {})[c.dataset.mt]; });
      $('mtSave').disabled = false;
      $('mtState').textContent = on ? '🔴 កំពុងបើក' : '🟢 បិទ';
      $('mtText').value = m.message || '';
      $('mtToggle').textContent = on ? 'បិទការថែទាំ' : 'បើកការថែទាំ';
      $('mtToggle').disabled = false;
    };
    const load = () => read().then(show).catch(() => setTimeout(load, 3000));
    load();
    const picked = () => Object.fromEntries([...document.querySelectorAll('[data-mt]')].filter(c => c.checked).map(c => [c.dataset.mt, true]));
    async function write(value) {
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) { customAlert('រក្សាទុកមិនបាន៖ ' + error.message); return false; }
      show(value);
      return true;
    }
    $('mtToggle').onclick = async () => {
      if (!on && !confirm('បុគ្គលិកនឹងប្រើប្រព័ន្ធ និងស្កេនមិនបាន។ បើកការថែទាំ?')) return;
      $('mtToggle').disabled = true;
      if (!(await write({ ...current, on: !on, message: $('mtText').value.trim() }))) $('mtToggle').disabled = false;
    };
    $('mtSave').onclick = async () => {
      $('mtSave').disabled = true;
      if (await write({ ...current, features: picked() })) customAlert('✓ បានរក្សាទុក');
      $('mtSave').disabled = false;
    };
  }

  if ($('adminGate')) {
    const tab = $('settingTab');
    if (tab) adminCard(tab);
  } else {
    watch();
    guard();
    setInterval(guard, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) guard(); });
  }
})();
