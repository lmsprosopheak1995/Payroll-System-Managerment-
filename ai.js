/* ==========================================================================
   ai.js — មុខងារ AI ស្រង់វត្តមានការងារ៖ អានរូបថត/PDF តារាងវត្តមាន → ស្រង់ម៉ោងចូល-ចេញ → ពិនិត្យ → បញ្ចូលក្នុងតារាងវត្តមាន
   (ក៏មាន៖ ស្កេនអត្តសញ្ញាណប័ណ្ណ ក្នុងទម្រង់បុគ្គលិក និង callAiApi សម្រាប់ workers.js)
   ត្រូវការ Google Gemini API Key (ដាក់ក្នុង Tab "AI ស្រង់វត្តមានការងារ" → ការកំណត់)។
   Key ត្រូវបានរក្សាទុកនៅលើម៉ាស៊ីននេះប៉ុណ្ណោះ (localStorage) មិនផ្ញើទៅ Supabase ទេ។
   (ឯកសារនេះត្រូវផ្ទុកបន្ទាប់ពី features.js និងមុន script.js)
   ========================================================================== */

const AI_SETTINGS_KEY = 'ai_assistant_settings_v1';
const AI_MODEL = 'gemini-3.6-flash';
const AI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

let aiBusy = false;

// ------------------------------------------------------------- settings ----
function getAiSettings() {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    return raw ? JSON.parse(raw) : { apiKey: '' };
  } catch (e) { return { apiKey: '' }; }
}
function saveAiSettings(s) {
  try { localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
}
function aiApiKey() { return (getAiSettings().apiKey || '').trim(); }

function saveAiApiKeyFromForm() {
  const input = byId('aiApiKeyInput');
  const key = (input.value || '').trim();
  if (!key) { customAlert('សូមបញ្ចូល API Key សិន'); return; }
  saveAiSettings({ apiKey: key });
  input.value = '';
  renderAiKeyStatus();
  customAlert('រក្សាទុក API Key ជោគជ័យ');
}
function clearAiApiKey() {
  saveAiSettings({ apiKey: '' });
  renderAiKeyStatus();
}
function renderAiKeyStatus() {
  const box = byId('aiKeyStatus');
  if (!box) return;
  const has = !!aiApiKey();
  box.innerHTML = has
    ? `<span style="color:var(--success);font-weight:700;">✓ បានភ្ជាប់ API Key រួចហើយ</span> <button type="button" class="secondary" style="padding:4px 10px;font-size:0.72rem;margin-left:8px;" onclick="clearAiApiKey()">លុប Key</button>`
    : `<span style="color:var(--danger);font-weight:700;">✕ មិនទាន់បានភ្ជាប់ API Key ទេ</span>`;
  ['aiAttExtractBtn', 'aiScanBtnModal', 'aiScanSumBtn', 'aiScanAskBtn'].forEach(id => {
    const el = byId(id);
    if (el) el.disabled = !has;
  });
}

// --------------------------------------------------------------- API call --
// បម្លែង { role, content } (Anthropic-style) ទៅជា Gemini "contents" format
function toGeminiContents(messages) {
  return messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
}

async function callAiApi({ system, messages, maxTokens }) {
  const key = aiApiKey();
  if (!key) { customAlert('សូមភ្ជាប់ Google Gemini API Key ជាមុនសិន (Tab "AI ស្រង់វត្តមានការងារ")'); return null; }
  try {
    const url = `${AI_API_BASE}${AI_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
    const body = {
      contents: toGeminiContents(messages),
      generationConfig: { maxOutputTokens: maxTokens || 1024 },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error('AI API error', data);
      customAlert('AI មានបញ្ហា៖ ' + (data?.error?.message || res.statusText));
      return null;
    }
    const cand = (data.candidates || [])[0];
    const text = cand?.content?.parts?.map(p => p.text || '').join('') || '';
    if (!text && cand?.finishReason && cand.finishReason !== 'STOP') {
      customAlert('AI មិនបានឆ្លើយតបពេញលេញទេ (' + cand.finishReason + ')');
    }
    return text;
  } catch (e) {
    console.error('AI fetch failed', e);
    customAlert('មិនអាចភ្ជាប់ទៅ AI service បានទេ៖ ' + e.message);
    return null;
  }
}

// ============================================ ស្រង់វត្តមានពីការស្កេន QR (ក្នុងប្រព័ន្ធ) ====
let aiScanData = [];

function aiScanCollect(month) {
  const today = todayStr();
  const dates = daysInMonth(month);
  return activeEmployeesList().map(e => {
    const o = { id: e.id, label: employeeLabel(e), dept: e.dept || '', work: 0, late: [], incomplete: [], unmarked: [], leave: 0, absent: [], ot: 0 };
    dates.forEach(d => {
      if (d > today) return;
      if (e.startDate && d < e.startDate) return;
      const rec = (attendance[d] && attendance[d][e.id]) || {};
      const r = computeRow(e, rec, d);
      if (r.status === 'present') {
        o.work++;
        if (r.late) o.late.push(d.slice(8));
        if (d < today && (!r.checkin || !r.checkout)) o.incomplete.push(d.slice(8));
        o.ot += r.otHours || 0;
      } else if (r.status === 'leave') o.leave++;
      else if (r.status === 'absent') o.absent.push(d.slice(8));
      else if (typeof dayMultiplier === 'function' && dayMultiplier(d) <= 1) o.unmarked.push(d.slice(8));
    });
    o.ot = +o.ot.toFixed(1);
    return o;
  });
}

function aiScanMonth() { const el = byId('aiScanMonth'); return (el && el.value) || todayStr().slice(0, 7); }

function aiScanLoad() {
  const month = aiScanMonth();
  aiScanData = aiScanCollect(month);
  const box = byId('aiScanTable');
  if (!box) return;
  const days = a => a.length ? `<div style="font-size:.66rem;color:var(--text-muted);">ថ្ងៃ ${a.join(', ')}</div>` : '';
  const cell = (n, a, bad) => n ? `<b style="color:${bad ? 'var(--danger)' : 'inherit'}">${n}</b>${days(a)}` : '-';
  const tot = k => aiScanData.reduce((s, o) => s + (Array.isArray(o[k]) ? o[k].length : o[k]), 0);
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>បុគ្គលិក</th><th>មកធ្វើការ</th><th>យឺត</th><th>ស្កេនមិនគ្រប់</th><th>មិនទាន់កត់</th><th>អវត្តមាន</th><th>ច្បាប់</th><th>OT (ម៉ោង)</th></tr></thead>
    <tbody>${aiScanData.map(o => `<tr>
      <td>${escapeHtml(o.label)}</td><td>${o.work}</td>
      <td>${cell(o.late.length, o.late, true)}</td><td>${cell(o.incomplete.length, o.incomplete, true)}</td>
      <td>${cell(o.unmarked.length, o.unmarked, false)}</td><td>${cell(o.absent.length, o.absent, true)}</td>
      <td>${o.leave || '-'}</td><td>${o.ot || '-'}</td></tr>`).join('')}</tbody>
    <tfoot><tr style="font-weight:700;"><td>សរុប (${aiScanData.length} នាក់)</td><td>${tot('work')}</td><td>${tot('late')}</td><td>${tot('incomplete')}</td><td>${tot('unmarked')}</td><td>${tot('absent')}</td><td>${tot('leave')}</td><td>${+tot('ot').toFixed(1)}</td></tr></tfoot>
  </table></div>`;
  ['aiScanSumBtn', 'aiScanAskBtn'].forEach(id => { const b = byId(id); if (b) b.disabled = !aiApiKey(); });
}

async function aiScanAsk(question) {
  if (aiBusy) return;
  if (!aiApiKey()) { customAlert('សូមភ្ជាប់ Google Gemini API Key ជាមុនសិន'); return; }
  if (!aiScanData.length) aiScanLoad();
  const month = aiScanMonth();
  const out = byId('aiScanAnswer');
  aiBusy = true;
  if (out) out.innerHTML = '<div class="scan-hint">កំពុងវិភាគ…</div>';
  const slim = aiScanData.map(o => ({ name: o.label, dept: o.dept, workDays: o.work, lateDays: o.late, incompleteScanDays: o.incomplete, unmarkedDays: o.unmarked, absentDays: o.absent, leaveDays: o.leave, otHours: o.ot }));
  const system = 'អ្នកជាជំនួយការ HR ជាភាសាខ្មែរ។ ឆ្លើយខ្លី ច្បាស់ ផ្អែកលើទិន្នន័យវត្តមាន (JSON) ដែលបានផ្តល់ប៉ុណ្ណោះ កុំប្រឌិតលេខ បើទិន្នន័យមិនគ្រប់សូមប្រាប់ត្រង់ៗ។ ' +
    'និយមន័យ៖ lateDays/incompleteScanDays/unmarkedDays/absentDays ជាបញ្ជីថ្ងៃក្នុងខែ; incompleteScanDays = មកធ្វើការតែខ្វះម៉ោងចូល ឬចេញ; unmarkedDays = ថ្ងៃធ្វើការដែលមិនទាន់មានស្ថានភាព។';
  const prompt = `ទិន្នន័យវត្តមានពីការស្កេន QR ខែ ${month} (JSON):\n${JSON.stringify(slim)}\n\n` +
    (question || 'សូមសង្ខេបជា bullet point មិនលើស ៨ ចំណុច៖ និន្នាការទូទៅ បុគ្គលិកដែលមិនប្រក្រតី (យឺតញឹកញាប់ ស្កេនមិនគ្រប់ អវត្តមានច្រើន OT ខ្ពស់) និងអនុសាសន៍ខ្លីៗ។');
  const reply = await callAiApi({ system, messages: [{ role: 'user', content: prompt }], maxTokens: 1000 });
  if (out) out.innerHTML = reply ? `<div class="ai-insight-box">${escapeHtml(reply).replace(/\n/g, '<br>')}</div>` : '<div class="scan-hint" style="color:var(--danger);">មិនអាចវិភាគបានទេ</div>';
  aiBusy = false;
}

// =================================================== AI ស្រង់វត្តមានការងារ ====
// ដំណើរការ៖ ជ្រើសរូបថត/PDF → AI ស្រង់ (ថ្ងៃ, អត្តលេខ/ឈ្មោះ, ម៉ោង ៤ ដង) → តារាងពិនិត្យ/កែ → បញ្ចូលក្នុង attendance
let aiAttRows = [];   // { include, date, empId, rawId, rawName, checkin, breakOut, breakIn, checkout }
let aiAttFiles = [];  // File[]

function aiNorm(s) { return String(s || '').replace(/[\s\u200b.\-_]/g, '').toLowerCase(); }

// ម៉ោង → "HH:MM" (24h) ឬ '' បើអានមិនបាន
function aiNormTime(v) {
  if (v == null) return '';
  let s = String(v).trim().toLowerCase();
  if (!s) return '';
  const pm = /pm|ល្ងាច/.test(s), am = /am|ព្រឹក/.test(s);
  const m = s.match(/(\d{1,2})\s*[:.hH]\s*(\d{2})/) || s.match(/^(\d{1,2})(\d{2})$/);
  if (!m) return '';
  let h = +m[1]; const mi = +m[2];
  if (mi > 59 || h > 24) return '';
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h === 24) h = 0;
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}

// ថ្ងៃ → "YYYY-MM-DD" ឬ '' ; fallbackYear ប្រើពេលគ្មានឆ្នាំ
function aiNormDate(v, fallbackYear) {
  const s = String(v || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000;
    return `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`; // dd/mm/yyyy
  }
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})$/);
  if (m && fallbackYear) return `${fallbackYear}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  return '';
}

function aiMatchEmployee(rawId, rawName) {
  const list = activeEmployeesList();
  const id = aiNorm(rawId), name = aiNorm(rawName);
  if (id) {
    const hit = list.find(e => aiNorm(e.username) === id || aiNorm(e.id) === id);
    if (hit) return hit.id;
  }
  if (name) {
    const exact = list.filter(e => aiNorm(e.name) === name);
    if (exact.length === 1) return exact[0].id;
    const part = list.filter(e => { const n = aiNorm(e.name); return n && (n.includes(name) || name.includes(n)); });
    if (part.length === 1) return part[0].id;
  }
  return '';
}

function aiAttHasExisting(date, empId) {
  const r = attendance[date] && attendance[date][empId];
  return !!(r && (r.status || r.checkin || r.checkout));
}

// បង្រួមរូបធំ ដើម្បីផ្ញើលឿន; PDF ផ្ញើដូចដើម
function aiPrepareFile(file) {
  return new Promise(async (resolve, reject) => {
    try {
      if (!file.type.startsWith('image/') || file.type === 'image/gif') {
        return resolve({ mime: file.type || 'application/pdf', data: await fileToBase64(file) });
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 2200, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve({ mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.9).split(',')[1] });
      };
      img.onerror = async () => { URL.revokeObjectURL(url); resolve({ mime: file.type, data: await fileToBase64(file) }); };
      img.src = url;
    } catch (e) { reject(e); }
  });
}

function aiAttPickFiles(fileList) {
  aiAttFiles = Array.from(fileList || []);
  const el = byId('aiAttFileInfo');
  if (el) el.textContent = aiAttFiles.length ? `បានជ្រើស ${aiAttFiles.length} ឯកសារ៖ ` + aiAttFiles.map(f => f.name).join(', ') : '';
  const drop = byId('aiAttDrop');
  if (drop) drop.textContent = aiAttFiles.length ? `✅ ${aiAttFiles.length} ឯកសារ — ចុចដើម្បីប្តូរ` : '📁 ចុចជ្រើសឯកសារ ឬអូសមកដាក់ទីនេះ';
}

async function aiAttExtract() {
  if (aiBusy) return;
  if (!aiApiKey()) { customAlert('សូមភ្ជាប់ Google Gemini API Key ជាមុនសិន'); return; }
  if (!aiAttFiles.length) { customAlert('សូមជ្រើសរូបថត ឬ PDF តារាងវត្តមានជាមុនសិន'); return; }

  const defDate = (byId('aiAttDate') && byId('aiAttDate').value) || todayStr();
  const status = byId('aiAttStatus');
  const btn = byId('aiAttExtractBtn');
  aiBusy = true; if (btn) btn.disabled = true;
  const setStatus = (t, color) => { if (status) { status.textContent = t; status.style.color = color || 'var(--text-muted)'; } };

  const roster = activeEmployeesList().map(e => `${e.username || ''} | ${e.name}`).join('\n');
  const prompt =
    'នេះជារូបថត/ឯកសារតារាងវត្តមានការងារ (អាចជាតារាងពីម៉ាស៊ីនស្កេនមេដៃ/ផ្ទៃមុខ, ក្រដាសចុះហត្ថលេខា ឬ Excel)។ ' +
    'សូមស្រង់ជួរនីមួយៗរបស់បុគ្គលិកម្នាក់ៗក្នុងមួយថ្ងៃ ហើយឆ្លើយតបជា JSON ប៉ុណ្ណោះ ក្នុងទម្រង់៖\n' +
    '{"records":[{"date":"YYYY-MM-DD ឬទទេ","employeeId":"អត្តលេខ ឬទទេ","name":"ឈ្មោះ ឬទទេ","checkin":"HH:MM","breakOut":"HH:MM","breakIn":"HH:MM","checkout":"HH:MM"}]}\n' +
    'ច្បាប់៖\n' +
    '- ម៉ោងទាំងអស់ជា 24 ម៉ោង "HH:MM"។ បើអានមិនច្បាស់ ឬគ្មាន ដាក់ទទេ "" — កុំទាយ កុំប្រឌិត។\n' +
    '- បើមានម៉ោងស្កេនច្រើនដងក្នុងមួយថ្ងៃ គ្មានស្លាក ៖ ដងទី១=checkin, ដងចុងក្រោយ=checkout; បើមាន ៤ ដង ដងទី២=breakOut ដងទី៣=breakIn; បើមាន ២ ដងគត់ មានតែ checkin និង checkout។\n' +
    '- ថ្ងៃទី៖ ប្រើទម្រង់ YYYY-MM-DD; បើឯកសារគ្មានថ្ងៃទេ ដាក់ទទេ។ ឆ្នាំ/ខែ ដែលមិនបានសរសេរ សន្មតថា ' + defDate.slice(0, 7) + '។\n' +
    '- លេខខ្មែរ (០-៩) ត្រូវបម្លែងជាលេខអារ៉ាប់។\n' +
    '- មួយជួរក្នុងឯកសារ = មួយ record។ រំលងជួរក្បាលតារាង ជួរសរុប និងជួរទទេ។\n' +
    'បញ្ជីបុគ្គលិកក្នុងប្រព័ន្ធ (អត្តលេខ | ឈ្មោះ) ជាជំនួយសម្រាប់ផ្គូផ្គងឈ្មោះ៖\n' + roster;

  try {
    const all = [];
    for (let i = 0; i < aiAttFiles.length; i++) {
      setStatus(`⏳ កំពុងអានឯកសារទី ${i + 1}/${aiAttFiles.length}…`);
      const f = await aiPrepareFile(aiAttFiles[i]);
      const url = `${AI_API_BASE}${AI_MODEL}:generateContent?key=${encodeURIComponent(aiApiKey())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ inline_data: { mime_type: f.mime, data: f.data } }, { text: prompt }] }],
          generationConfig: { maxOutputTokens: 8192, temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || res.statusText);
      const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
      const match = text.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('AI មិនបានឆ្លើយជា JSON ត្រឹមត្រូវ (ឯកសារទី ' + (i + 1) + ')');
      let parsed; try { parsed = JSON.parse(match[0]); } catch (e) { throw new Error('អាន JSON មិនបាន (ឯកសារទី ' + (i + 1) + ') — ប្រហែលតារាងវែងពេក សូមបំបែកជាច្រើនរូប'); }
      (parsed.records || []).forEach(r => all.push(r));
    }

    const year = defDate.slice(0, 4);
    aiAttRows = all.map(r => {
      const date = aiNormDate(r.date, year) || defDate;
      const empId = aiMatchEmployee(r.employeeId, r.name);
      const row = {
        date, empId, rawId: String(r.employeeId || ''), rawName: String(r.name || ''),
        checkin: aiNormTime(r.checkin), breakOut: aiNormTime(r.breakOut), breakIn: aiNormTime(r.breakIn), checkout: aiNormTime(r.checkout),
      };
      row.include = !!empId && !!(row.checkin || row.checkout);
      return row;
    }).filter(r => r.rawId || r.rawName || r.checkin || r.checkout);

    if (!aiAttRows.length) setStatus('✕ មិនឃើញទិន្នន័យវត្តមានក្នុងឯកសារទេ', 'var(--danger)');
    else setStatus(`✓ ស្រង់បាន ${aiAttRows.length} ជួរ — សូមពិនិត្យ/កែ មុនបញ្ចូល`, 'var(--success)');
    renderAiAttTable();
  } catch (e) {
    console.error('AI attendance extract failed', e);
    setStatus('✕ ស្រង់មិនជោគជ័យ៖ ' + e.message, 'var(--danger)');
  } finally {
    aiBusy = false;
    if (btn) btn.disabled = !aiApiKey();
  }
}

function renderAiAttTable() {
  const box = byId('aiAttResult');
  if (!box) return;
  if (!aiAttRows.length) { box.innerHTML = ''; return; }
  const opts = ['<option value="">— មិនទាន់ជ្រើស —</option>']
    .concat(activeEmployeesList().map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(employeeLabel(e))}</option>`)).join('');
  const rows = aiAttRows.map((r, i) => {
    const exists = r.empId && aiAttHasExisting(r.date, r.empId);
    const sel = opts.replace(`value="${escapeHtml(r.empId)}"`, `value="${escapeHtml(r.empId)}" selected`);
    const t = f => `<input type="time" value="${r[f]}" onchange="aiAttSet(${i},'${f}',this.value)" style="width:105px;">`;
    return `<tr style="${!r.empId ? 'background:rgba(239,68,68,.08);' : ''}">
      <td><input type="checkbox" ${r.include ? 'checked' : ''} onchange="aiAttSet(${i},'include',this.checked)"></td>
      <td><input type="date" value="${r.date}" onchange="aiAttSet(${i},'date',this.value)"></td>
      <td style="font-size:.72rem;color:var(--text-muted);">${escapeHtml(r.rawId)}${r.rawId && r.rawName ? ' · ' : ''}${escapeHtml(r.rawName)}</td>
      <td><select onchange="aiAttSet(${i},'empId',this.value)" style="min-width:170px;">${sel}</select>${!r.empId ? ' <span class="badge inactive">រកមិនឃើញ</span>' : ''}${exists ? ' <span class="badge pending" title="មានទិន្នន័យវត្តមានរួចហើយ">មានរួច</span>' : ''}</td>
      <td>${t('checkin')}</td><td>${t('breakOut')}</td><td>${t('breakIn')}</td><td>${t('checkout')}</td>
      <td><a href="#" style="color:var(--danger);text-decoration:none;" onclick="aiAttRemove(${i});return false;">✕</a></td>
    </tr>`;
  }).join('');
  const sel = aiAttRows.filter(r => r.include).length;
  box.innerHTML = `
    <div class="table-wrap" style="margin-top:12px;">
      <table><thead><tr><th></th><th>ថ្ងៃ</th><th>ដែល AI អាន</th><th>បុគ្គលិក</th><th>ចូល</th><th>ចេញសម្រាក</th><th>ចូលវិញ</th><th>ចេញ</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px;">
      <label style="font-size:.8rem;display:inline-flex;gap:6px;align-items:center;"><input type="checkbox" id="aiAttOverwrite"> សរសេរជាន់លើទិន្នន័យដែលមានរួច</label>
      <button onclick="aiAttApply()">✅ បញ្ចូលក្នុងវត្តមាន (${sel})</button>
      <button class="secondary" type="button" onclick="aiAttClear()">🗑 សម្អាត</button>
    </div>`;
}

function aiAttSet(i, field, value) {
  const r = aiAttRows[i]; if (!r) return;
  r[field] = value;
  if (field === 'empId' && value && (r.checkin || r.checkout)) r.include = true;
  renderAiAttTable();
}
function aiAttRemove(i) { aiAttRows.splice(i, 1); renderAiAttTable(); }
function aiAttClear() { aiAttRows = []; aiAttFiles = []; const f = byId('aiAttFile'); if (f) f.value = ''; aiAttPickFiles([]); const s = byId('aiAttStatus'); if (s) s.textContent = ''; renderAiAttTable(); }

async function aiAttApply() {
  const overwrite = !!(byId('aiAttOverwrite') && byId('aiAttOverwrite').checked);
  const todo = aiAttRows.filter(r => r.include && r.empId && r.date && (r.checkin || r.checkout));
  if (!todo.length) { customAlert('មិនមានជួរត្រូវបញ្ចូលទេ (ត្រូវជ្រើសបុគ្គលិក និងមានម៉ោង)'); return; }
  let saved = 0, skipped = 0, locked = 0;
  const lockedMonths = new Set(), applied = new Set();
  for (const r of todo) {
    if (typeof isMonthLocked === 'function' && isMonthLocked(r.date.slice(0, 7))) { locked++; lockedMonths.add(r.date.slice(0, 7)); continue; }
    if (!overwrite && aiAttHasExisting(r.date, r.empId)) { skipped++; continue; }
    const old = (attendance[r.date] && attendance[r.date][r.empId]) || null;
    const rec = { status: 'present', checkin: r.checkin, checkout: r.checkout, breakOut: r.breakOut, breakIn: r.breakIn };
    if (!attendance[r.date]) attendance[r.date] = {};
    attendance[r.date][r.empId] = rec;
    await upsertAttendanceRecord(r.date, r.empId, rec);
    try { logAudit('attendance_edit', { entity: 'attendance', ref: r.date, month: r.date.slice(0, 7), employeeId: r.empId, old: { field: 'ai_extract', value: old ? `${old.status}|${old.checkin}|${old.checkout}` : '' }, new: { field: 'ai_extract', value: `present|${rec.checkin}|${rec.checkout}` } }); } catch (e) { /* ignore */ }
    applied.add(r);
    saved++;
  }
  if (typeof renderAttendanceTab === 'function') renderAttendanceTab();
  aiAttRows = aiAttRows.filter(r => !applied.has(r));
  renderAiAttTable();
  customAlert(`បញ្ចូលវត្តមានរួច ${saved} ជួរ` + (skipped ? `\nរំលង ${skipped} ជួរ (មានទិន្នន័យរួច — ធីក "សរសេរជាន់លើ" បើចង់ជំនួស)` : '') + (locked ? `\nរំលង ${locked} ជួរ (ខែត្រូវបានបិទ: ${[...lockedMonths].join(', ')})` : ''));
}

// ------------------------------------------------ Template CSV (download / upload) ----
const AI_TPL_HEAD = ['ថ្ងៃ (YYYY-MM-DD)', 'អត្តលេខ', 'ឈ្មោះ', 'ម៉ោងចូល', 'ម៉ោងចេញសម្រាក', 'ម៉ោងចូលវិញ', 'ម៉ោងចេញ'];

function aiTplDownload() {
  const date = (byId('aiAttDate') && byId('aiAttDate').value) || todayStr();
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [AI_TPL_HEAD.map(q).join(',')];
  activeEmployeesList().forEach(e => lines.push([date, e.username || '', e.name, '', '', '', ''].map(q).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-template-${date}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function aiParseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}

async function aiTplUpload(file) {
  if (!file) return;
  const status = byId('aiAttStatus');
  try {
    const rows = aiParseCsv(await file.text());
    if (rows.length < 2) throw new Error('ឯកសារគ្មានទិន្នន័យ');
    const defDate = (byId('aiAttDate') && byId('aiAttDate').value) || todayStr();
    const year = defDate.slice(0, 4);
    aiAttRows = rows.slice(1).map(c => {
      const row = {
        date: aiNormDate(c[0], year) || defDate,
        rawId: String(c[1] || '').trim(), rawName: String(c[2] || '').trim(),
        checkin: aiNormTime(c[3]), breakOut: aiNormTime(c[4]), breakIn: aiNormTime(c[5]), checkout: aiNormTime(c[6]),
      };
      row.empId = aiMatchEmployee(row.rawId, row.rawName);
      row.include = !!row.empId && !!(row.checkin || row.checkout);
      return row;
    }).filter(r => r.checkin || r.checkout);
    if (!aiAttRows.length) { if (status) { status.textContent = '✕ គ្មានជួរណាមានម៉ោងទេ — សូមបំពេញម៉ោងក្នុង Template'; status.style.color = 'var(--danger)'; } }
    else if (status) { status.textContent = `✓ អាន Template បាន ${aiAttRows.length} ជួរ — សូមពិនិត្យមុនបញ្ចូល`; status.style.color = 'var(--success)'; }
    renderAiAttTable();
  } catch (e) {
    if (status) { status.textContent = '✕ អាន Template មិនបាន៖ ' + e.message; status.style.color = 'var(--danger)'; }
  } finally { byId('aiTplFile').value = ''; }
}

// ------------------------------------------------------ ID card AI scan ----
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(file);
  });
}

function triggerAiIdScanPicker() {
  if (!aiApiKey()) { customAlert('សូមភ្ជាប់ Google Gemini API Key ជាមុនសិន (Tab "AI ស្រង់វត្តមានការងារ")'); return; }
  byId('aiIdScanInput').click();
}

async function handleAiIdScanFile(file) {
  if (!file) return;
  if (aiBusy) return;
  const statusEl = byId('aiIdScanStatus');
  aiBusy = true;
  if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = '⏳ កំពុងអានអត្តសញ្ញាណប័ណ្ណ…'; statusEl.style.color = 'var(--text-muted)'; }

  try {
    const mediaType = file.type || 'image/jpeg';
    const b64 = await fileToBase64(file);
    const key = aiApiKey();
    const url = `${AI_API_BASE}${AI_MODEL}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { inline_data: { mime_type: mediaType, data: b64 } },
            { text: 'នេះជារូបអត្តសញ្ញាណប័ណ្ណខ្មែរ (ID card)។ សូមស្រង់ចេញព័ត៌មាន ហើយឆ្លើយតបជា JSON ប៉ុណ្ណោះ (គ្មានអត្ថបទផ្សេងទៀត គ្មាន markdown fence) ក្នុងទម្រង់៖ {"name":"ឈ្មោះពេញ","idNumber":"លេខអត្តសញ្ញាណប័ណ្ណ","dob":"YYYY-MM-DD ឬទទេប្រសិនអានមិនច្បាស់"}។ បើអានវាល័យណាមួយមិនច្បាស់ សូមដាក់ទទេ។' },
          ],
        }],
        generationConfig: { maxOutputTokens: 500 },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || res.statusText);
    const cand = (data.candidates || [])[0];
    const text = cand?.content?.parts?.map(p => p.text || '').join('') || '';
    let parsed = null;
    if (text) {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) { try { parsed = JSON.parse(match[0]); } catch (e) { parsed = null; } }
    }
    if (!parsed) throw new Error('មិនអាចអានទិន្នន័យបានច្បាស់ទេ');

    if (parsed.name) byId('empName').value = parsed.name;
    if (parsed.idNumber) byId('empIdCard').value = parsed.idNumber;
    if (statusEl) { statusEl.textContent = '✓ បំពេញឈ្មោះ និងលេខអត្តសញ្ញាណប័ណ្ណដោយស្វ័យប្រវត្តិ — សូមពិនិត្យភាពត្រឹមត្រូវម្តងទៀត' + (parsed.dob ? ` (ថ្ងៃខែឆ្នាំកំណើត: ${parsed.dob})` : ''); statusEl.style.color = 'var(--success)'; }
  } catch (e) {
    console.error('ID scan failed', e);
    if (statusEl) { statusEl.textContent = '✕ ស្កេនមិនជោគជ័យ៖ ' + e.message; statusEl.style.color = 'var(--danger)'; }
  } finally {
    aiBusy = false;
    byId('aiIdScanInput').value = '';
  }
}

// -------------------------------------------------------------- tab hook --
function renderAITab() {
  renderAiKeyStatus();
  const d = byId('aiAttDate');
  if (d && !d.value) d.value = todayStr();
  const m = byId('aiScanMonth'); if (m && !m.value) m.value = todayStr().slice(0, 7);
  aiScanLoad();
  renderAiAttTable();
}

function initAI() {
  if (!byId('aiTab')) return; // AI tab not present in this HTML build
  renderAiKeyStatus();
  byId('aiSaveKeyBtn').addEventListener('click', saveAiApiKeyFromForm);
  const d = byId('aiAttDate'); if (d) d.value = todayStr();
  const sm = byId('aiScanMonth'); if (sm) { sm.value = todayStr().slice(0, 7); sm.addEventListener('change', aiScanLoad); }
  const lb = byId('aiScanLoadBtn'); if (lb) lb.addEventListener('click', aiScanLoad);
  const sb = byId('aiScanSumBtn'); if (sb) sb.addEventListener('click', () => aiScanAsk(''));
  const ab = byId('aiScanAskBtn'); if (ab) ab.addEventListener('click', () => { const q = (byId('aiScanQ').value || '').trim(); if (q) aiScanAsk(q); });
  const aq = byId('aiScanQ'); if (aq) aq.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const q = aq.value.trim(); if (q) aiScanAsk(q); } });
  const f = byId('aiAttFile'); if (f) f.addEventListener('change', e => aiAttPickFiles(e.target.files));
  const b = byId('aiAttExtractBtn'); if (b) b.addEventListener('click', aiAttExtract);
  const td = byId('aiTplDownBtn'); if (td) td.addEventListener('click', aiTplDownload);
  const tu = byId('aiTplUpBtn'); if (tu) tu.addEventListener('click', () => byId('aiTplFile').click());
  const tf = byId('aiTplFile'); if (tf) tf.addEventListener('change', e => aiTplUpload(e.target.files[0]));
  const drop = byId('aiAttDrop');
  if (drop) {
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor = 'var(--primary, #0d9488)'; }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor = ''; }));
    drop.addEventListener('drop', e => aiAttPickFiles(e.dataTransfer.files));
  }

  const scanBtn = byId('aiScanBtnModal');
  if (scanBtn) scanBtn.addEventListener('click', triggerAiIdScanPicker);
  const scanInput = byId('aiIdScanInput');
  if (scanInput) scanInput.addEventListener('change', e => handleAiIdScanFile(e.target.files[0]));
}
