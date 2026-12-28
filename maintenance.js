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

  // ---------- ទំព័របុគ្គលិក ----------
  async function guard() {
    let m;
    try { m = await read(); } catch (e) { return; }   // អានមិនបាន → កុំរាំង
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
      <button type="button" id="mtToggle" disabled>កំពុងផ្ទុក...</button></div>`);
    let on = false;
    const show = m => {
      on = !!m.on;
      $('mtState').textContent = on ? '🔴 កំពុងបើក' : '🟢 បិទ';
      $('mtText').value = m.message || '';
      $('mtToggle').textContent = on ? 'បិទការថែទាំ' : 'បើកការថែទាំ';
      $('mtToggle').disabled = false;
    };
    const load = () => read().then(show).catch(() => setTimeout(load, 3000));
    load();
    $('mtToggle').onclick = async () => {
      if (!on && !confirm('បុគ្គលិកនឹងប្រើប្រព័ន្ធ និងស្កេនមិនបាន។ បើកការថែទាំ?')) return;
      const value = { on: !on, message: $('mtText').value.trim() };
      $('mtToggle').disabled = true;
      const { error } = await supabaseClient.from('app_kv').upsert({ key: KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) { customAlert('រក្សាទុកមិនបាន៖ ' + error.message); $('mtToggle').disabled = false; return; }
      show(value);
    };
  }

  if ($('adminGate')) {
    const tab = $('settingTab');
    if (tab) adminCard(tab);
  } else {
    guard();
    setInterval(guard, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) guard(); });
  }
})();
