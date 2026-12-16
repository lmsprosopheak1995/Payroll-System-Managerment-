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

// បើកតារាងវត្តមានការងារ តាមខែដែលបានជ្រើស (និងបុគ្គលិកម្នាក់ បើបញ្ជាក់)
function aiScanViewAttendance(empId) {
  const mi = byId('attendanceMonth');
  if (mi) mi.value = aiScanMonth();
  showTab('attendance');
  if (empId) {
    const sel = byId('attendanceEmployeeSelect');
    if (sel) {
      sel.value = empId;
      const si = byId('attendanceSearch'), e = empById(empId);
      if (si && e) si.value = employeeLabel(e);
      renderAttendanceTab();
    }
  }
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
      <td>${escapeHtml(o.label)} <a href="#" title="មើលវត្តមានបុគ្គលិកនេះ" onclick="aiScanViewAttendance('${o.id}');return false;" style="text-decoration:none;">👁</a></td><td>${o.work}</td>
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

function aiAttRowOk(r) { return r.status !== 'present' || !!(r.checkin || r.checkout || r.codeP); }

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
    '- បើជាតារាងវត្តមានប្រចាំខែ (ជួរ=បុគ្គលិក ជួរឈរ=ថ្ងៃ 1–31, ក្បាលតារាងមាន "Attendance Record MM-YYYY") ៖ បង្កើត record មួយសម្រាប់ក្រឡាថ្ងៃនីមួយៗដែលមានម៉ោងសរសេរ (ថ្ងៃ = ឆ្នាំ-ខែ ពីក្បាលតារាង + លេខជួរឈរ; អត្តលេខ = ជួរ Code); រំលងក្រឡាទទេ និងជួរឈរពណ៌ប្រផេះ (ថ្ងៃអាទិត្យ/បុណ្យ)។\n' +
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
      row.status = 'present';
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
    const abs = r.status !== 'present';
    const t = f => `<input type="time" value="${r[f]}" ${abs ? 'disabled' : ''} onchange="aiAttSet(${i},'${f}',this.value)" style="width:105px;">`;
    return `<tr style="${!r.empId ? 'background:rgba(239,68,68,.08);' : ''}">
      <td><input type="checkbox" ${r.include ? 'checked' : ''} onchange="aiAttSet(${i},'include',this.checked)"></td>
      <td><input type="date" value="${r.date}" onchange="aiAttSet(${i},'date',this.value)"></td>
      <td style="font-size:.72rem;color:var(--text-muted);">${escapeHtml(r.rawId)}${r.rawId && r.rawName ? ' · ' : ''}${escapeHtml(r.rawName)}</td>
      <td><select onchange="aiAttSet(${i},'empId',this.value)" style="min-width:170px;">${sel}</select>${!r.empId ? ' <span class="badge inactive">រកមិនឃើញ</span>' : ''}${exists ? ' <span class="badge pending" title="មានទិន្នន័យវត្តមានរួចហើយ">មានរួច</span>' : ''}</td>
      <td><select onchange="aiAttSet(${i},'status',this.value)"><option value="present" ${r.status === 'present' ? 'selected' : ''}>មកធ្វើការ (P)</option><option value="absent" ${r.status === 'absent' ? 'selected' : ''}>អវត្តមាន (A)</option><option value="annual" ${r.status === 'annual' ? 'selected' : ''}>ច្បាប់ប្រចាំឆ្នាំ (AL)</option></select></td>
      <td>${t('checkin')}</td><td>${t('breakOut')}</td><td>${t('breakIn')}</td><td>${t('checkout')}</td>
      <td><a href="#" style="color:var(--danger);text-decoration:none;" onclick="aiAttRemove(${i});return false;">✕</a></td>
    </tr>`;
  }).join('');
  const sel = aiAttRows.filter(r => r.include).length;
  box.innerHTML = `
    <div class="table-wrap" style="margin-top:12px;">
      <table><thead><tr><th></th><th>ថ្ងៃ</th><th>ដែល AI អាន</th><th>បុគ្គលិក</th><th>ស្ថានភាព</th><th>ចូល</th><th>ចេញសម្រាក</th><th>ចូលវិញ</th><th>ចេញ</th><th></th></tr></thead>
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
  if (field === 'empId' && value && aiAttRowOk(r)) r.include = true;
  if (field === 'status') { if (value !== 'present') r.checkin = r.breakOut = r.breakIn = r.checkout = ''; else r.codeP = true; }
  renderAiAttTable();
}
function aiAttRemove(i) { aiAttRows.splice(i, 1); renderAiAttTable(); }
function aiAttClear() { aiAttRows = []; aiAttFiles = []; const f = byId('aiAttFile'); if (f) f.value = ''; aiAttPickFiles([]); const s = byId('aiAttStatus'); if (s) s.textContent = ''; renderAiAttTable(); }

async function aiAttApply() {
  const overwrite = !!(byId('aiAttOverwrite') && byId('aiAttOverwrite').checked);
  const todo = aiAttRows.filter(r => r.include && r.empId && r.date && aiAttRowOk(r));
  if (!todo.length) { customAlert('មិនមានជួរត្រូវបញ្ចូលទេ (ត្រូវជ្រើសបុគ្គលិក និងមានម៉ោង)'); return; }
  let saved = 0, skipped = 0, locked = 0;
  const lockedMonths = new Set(), applied = new Set();
  for (const r of todo) {
    if (typeof isMonthLocked === 'function' && isMonthLocked(r.date.slice(0, 7))) { locked++; lockedMonths.add(r.date.slice(0, 7)); continue; }
    if (!overwrite && aiAttHasExisting(r.date, r.empId)) { skipped++; continue; }
    const old = (attendance[r.date] && attendance[r.date][r.empId]) || null;
    if (r.status === 'annual') {
      if (typeof createDayLeave !== 'function') { skipped++; continue; }
      const ok = await createDayLeave(r.date, r.empId, { type: 'annual', unit: 'day' });
      if (!ok) { skipped++; continue; }
      applied.add(r); saved++; continue;
    }
    const rec = r.status === 'absent' ? { status: 'absent', checkin: '', checkout: '', breakOut: '', breakIn: '' } : { status: 'present', checkin: r.checkin, checkout: r.checkout, breakOut: r.breakOut, breakIn: r.breakIn };
    if (!attendance[r.date]) attendance[r.date] = {};
    attendance[r.date][r.empId] = rec;
    await upsertAttendanceRecord(r.date, r.empId, rec);
    try { logAudit('attendance_edit', { entity: 'attendance', ref: r.date, month: r.date.slice(0, 7), employeeId: r.empId, old: { field: 'ai_extract', value: old ? `${old.status}|${old.checkin}|${old.checkout}` : '' }, new: { field: 'ai_extract', value: `${rec.status}|${rec.checkin}|${rec.checkout}` } }); } catch (e) { /* ignore */ }
    applied.add(r);
    saved++;
  }
  if (typeof renderAttendanceTab === 'function') renderAttendanceTab();
  aiAttRows = aiAttRows.filter(r => !applied.has(r));
  renderAiAttTable();
  customAlert(`បញ្ចូលវត្តមានរួច ${saved} ជួរ` + (skipped ? `\nរំលង ${skipped} ជួរ (មានទិន្នន័យរួច — ធីក "សរសេរជាន់លើ" បើចង់ជំនួស)` : '') + (locked ? `\nរំលង ${locked} ជួរ (ខែត្រូវបានបិទ: ${[...lockedMonths].join(', ')})` : ''));
}

// ------------------------------------- Template តារាងវត្តមានប្រចាំខែ (Excel) ----
// ទម្រង់ដូចតារាងក្រដាស៖ ជួរ=បុគ្គលិក, ជួរឈរ=ថ្ងៃ 1–31។ ក្នុងក្រឡាសរសេរ៖
//   07:58-17:05  ឬ  07:58-12:00-13:00-17:05  (ចូល-ចេញសម្រាក-ចូលវិញ-ចេញ)   ·   A = អវត្តមាន
function aiXmlEsc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function aiXmlUnesc(t) { return String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&'); }
function aiColName(i) { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }

const AI_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function aiCrc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = AI_CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function aiZipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  files.forEach(f => {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = aiCrc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(12, 33, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(14, 33, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + data.length;
  });
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let o = 0;
  all.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

// cells: 2D array of [value, styleIdx]; styles 0 default,1 header,2 body(text),3 body shaded,4 title,5 bold-left
function aiBuildGridXlsx(sheetName, cells, widths, merges, freezeRow, freezeCol) {
  const sheetRows = cells.map((row, ri) => `<row r="${ri + 1}"${ri === 3 ? ' ht="30" customHeight="1"' : ''}>${row.map((c, ci) => {
    const ref = aiColName(ci) + (ri + 1), v = c[0], st = c[1];
    if (v === '' || v == null) return `<c r="${ref}" s="${st}"/>`;
    if (typeof v === 'number') return `<c r="${ref}" s="${st}"><v>${v}</v></c>`;
    return `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${aiXmlEsc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane xSplit="${freezeCol}" ySplit="${freezeRow}" topLeftCell="${aiColName(freezeCol)}${freezeRow + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData><mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="landscape"/></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEEEEE"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF9CA3AF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF555555"/></left><right style="thin"><color rgb="FF555555"/></right><top style="thin"><color rgb="FF555555"/></top><bottom style="thin"><color rgb="FF555555"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="49" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  return aiZipStore([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${aiXmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: styles },
    { name: 'xl/worksheets/sheet1.xml', data: sheet },
  ]);
}

function aiTplDownload() {
  const date = (byId('aiAttDate') && byId('aiAttDate').value) || todayStr();
  const month = date.slice(0, 7), [yy, mm] = month.split('-').map(Number);
  const nDays = new Date(yy, mm, 0).getDate();
  const dept = (byId('aiTplDept') && byId('aiTplDept').value) || '';
  const list = activeEmployeesList().filter(e => !dept || (e.dept || '') === dept)
    .sort((a, b) => String(a.username || '').localeCompare(String(b.username || '')));
  if (!list.length) { customAlert('គ្មានបុគ្គលិកក្នុងផ្នែកនេះទេ'); return; }
  const dayStr = d => `${month}-${String(d).padStart(2, '0')}`;
  const shaded = d => d > nDays || (typeof dayMultiplier === 'function' && dayMultiplier(dayStr(d)) > 1);
  const head = ['ល.រ\nNo.', 'អត្តលេខ\nCode', 'ឈ្មោះ\nName', 'ភេទ\nSex', 'មុខងារ\nPosition', 'ថ្ងៃចូលធ្វើការ\nStartDate'];
  const W = head.length + 31;
  const blank = st => Array.from({ length: W }, () => ['', st]);
  const r1 = blank(0); r1[0] = [`តារាងវត្តមានប្រចាំខែ  Attendance Record  ${String(mm).padStart(2, '0')}-${yy}`, 4];
  const r2 = blank(0); r2[0] = [`Dept: ${dept || 'ទាំងអស់ (All)'}`, 5];
  const r3 = blank(0); r3[0] = ['សរសេរក្នុងក្រឡាថ្ងៃ៖ ម៉ោងចូល-ម៉ោងចេញ ឧ. 07:58-17:05 ឬ ៤ ម៉ោង 07:58-12:00-13:00-17:05 · P = មកធ្វើការ (គ្មានម៉ោង) · A = អវត្តមាន · AL = ច្បាប់ប្រចាំឆ្នាំ · ក្រឡាប្រផេះ = ថ្ងៃអាទិត្យ/បុណ្យ (ទុកទទេ)', 0];
  const hdr = [...head.map(h => [h, 1])];
  for (let d = 1; d <= 31; d++) hdr.push([d, 1]);
  const body = list.map((e, i) => [
    [i + 1, 2], [e.username || '', 2], [e.name, 2], [e.gender || e.sex || '', 2], [e.position || '', 2], [e.startDate || '', 2],
    ...Array.from({ length: 31 }, (_, k) => ['', shaded(k + 1) ? 3 : 2]),
  ]);
  const bytes = aiBuildGridXlsx('Attendance ' + String(mm).padStart(2, '0') + '-' + yy, [r1, r2, r3, hdr, ...body], [6, 11, 24, 6, 16, 13, ...Array(31).fill(11)], [`A1:${aiColName(W - 1)}1`], 4, 3);
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-${month}${dept ? '-' + dept : ''}.xlsx`;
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
  return rows;
}

// អាន .xlsx (zip: STORE ឬ deflate) → grid (2D string array)
async function aiReadXlsxGrid(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder();
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('មិនមែនឯកសារ .xlsx ទេ');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const files = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const ds = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    files[name] = { method, data: u8.subarray(ds, ds + csize) };
    p += 46 + nl + el + cl;
  }
  const text = async f => {
    if (!f) return '';
    if (f.method === 0) return dec.decode(f.data);
    const ab = await new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
    return dec.decode(ab);
  };
  const sst = [];
  const sx = await text(files['xl/sharedStrings.xml']);
  (sx.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).forEach(si => sst.push(aiXmlUnesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join(''))));
  const sheetName = Object.keys(files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]))[0];
  if (!sheetName) throw new Error('រកមិនឃើញ Sheet ក្នុង Excel');
  const xml = await text(files[sheetName]);
  const grid = [];
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let m;
  while ((m = re.exec(xml))) {
    const ref = (m[1].match(/\br="([A-Z]+)(\d+)"/) || []);
    if (!ref[1]) continue;
    const t = (m[1].match(/\bt="(\w+)"/) || [])[1];
    const inner = m[2] || '';
    let val = '';
    if (t === 'inlineStr') val = aiXmlUnesc((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join(''));
    else { const v = inner.match(/<v>([\s\S]*?)<\/v>/); if (v) val = t === 's' ? (sst[+v[1]] || '') : aiXmlUnesc(v[1]); }
    let col = 0; for (const ch of ref[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
    const r = +ref[2] - 1; (grid[r] = grid[r] || [])[col - 1] = val;
  }
  for (let i = 0; i < grid.length; i++) grid[i] = grid[i] || [];
  return grid;
}

// ក្រឡាថ្ងៃ → { status, checkin, breakOut, breakIn, checkout } ឬ null បើអានមិនបាន
function aiParseDayCell(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return undefined;
  if (/^(a|abs|absent|អវត្តមាន)$/i.test(s)) return { status: 'absent', checkin: '', breakOut: '', breakIn: '', checkout: '' };
  if (/^(al|annual|ច្បាប់ប្រចាំឆ្នាំ)$/i.test(s)) return { status: 'annual', checkin: '', breakOut: '', breakIn: '', checkout: '' };
  if (/^(p|present|✓|✔)$/i.test(s)) return { status: 'present', codeP: true, checkin: '', breakOut: '', breakIn: '', checkout: '' };
  let times = [];
  if (/^0?\.\d+$/.test(s)) { const mins = Math.round(parseFloat(s) * 1440); times = [String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')]; }
  else times = (s.match(/\d{1,2}\s*[:.hH]\s*\d{2}/g) || []).map(aiNormTime).filter(Boolean);
  if (!times.length) return null;
  const o = { status: 'present', checkin: times[0], breakOut: '', breakIn: '', checkout: '' };
  if (times.length === 2) o.checkout = times[1];
  else if (times.length === 3) { o.breakOut = times[1]; o.checkout = times[2]; }
  else if (times.length >= 4) { o.breakOut = times[1]; o.breakIn = times[2]; o.checkout = times[times.length - 1]; }
  return o;
}

function aiGridToRows(grid, defDate) {
  let hi = -1, dayCols = {};
  for (let r = 0; r < grid.length && hi < 0; r++) {
    const map = {}; let c = 0;
    (grid[r] || []).forEach((v, ci) => { const t = String(v == null ? '' : v).trim(); if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 31 && !(t in map)) { map[t] = ci; c++; } });
    if (c >= 28) { hi = r; dayCols = map; }
  }
  if (hi < 0) throw new Error('រកមិនឃើញជួរក្បាលតារាងថ្ងៃ 1–31 ទេ — សូមប្រើ Template ដែលទាញយកពីប្រព័ន្ធ');
  let year = +defDate.slice(0, 4), month = +defDate.slice(5, 7);
  for (let r = 0; r < hi; r++) for (const v of (grid[r] || [])) { const m = String(v || '').match(/(\d{1,2})\s*[-\/]\s*(20\d{2})/); if (m && +m[1] >= 1 && +m[1] <= 12) { month = +m[1]; year = +m[2]; } }
  const hdr = (grid[hi] || []).map(v => String(v || '').toLowerCase());
  let codeCol = hdr.findIndex(h => /code|អត្តលេខ/.test(h)); if (codeCol < 0) codeCol = 1;
  let nameCol = hdr.findIndex(h => /name|ឈ្មោះ/.test(h)); if (nameCol < 0) nameCol = 2;
  const out = []; let unreadable = 0;
  for (let r = hi + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const rawId = String(row[codeCol] || '').trim(), rawName = String(row[nameCol] || '').trim();
    if (!rawId && !rawName) continue;
    const empId = aiMatchEmployee(rawId, rawName);
    for (let d = 1; d <= 31; d++) {
      const col = dayCols[String(d)]; if (col == null) continue;
      if (new Date(year, month - 1, d).getMonth() !== month - 1) continue;
      const cell = aiParseDayCell(row[col]);
      if (cell === undefined) continue;
      if (cell === null) { unreadable++; continue; }
      out.push({ date: `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`, empId, rawId, rawName, ...cell, include: !!empId });
    }
  }
  return { rows: out, unreadable, month: `${year}-${String(month).padStart(2, '0')}` };
}

async function aiTplUpload(file) {
  if (!file) return;
  const status = byId('aiAttStatus');
  const say = (t, c) => { if (status) { status.textContent = t; status.style.color = c || 'var(--text-muted)'; } };
  try {
    say('⏳ កំពុងអាន Template…');
    const defDate = (byId('aiAttDate') && byId('aiAttDate').value) || todayStr();
    const grid = /\.xlsx$/i.test(file.name) ? await aiReadXlsxGrid(await file.arrayBuffer()) : aiParseCsv(await file.text());
    const res = aiGridToRows(grid, defDate);
    aiAttRows = res.rows;
    if (!aiAttRows.length) say('✕ គ្មានក្រឡាណាមានម៉ោង ឬ A ទេ — សូមបំពេញក្នុង Template', 'var(--danger)');
    else say(`✓ អានបាន ${aiAttRows.length} ក្រឡា (ខែ ${res.month})` + (res.unreadable ? ` · រំលង ${res.unreadable} ក្រឡាអានមិនបាន` : '') + ' — សូមពិនិត្យមុនបញ្ចូល', 'var(--success)');
    renderAiAttTable();
  } catch (e) {
    console.error(e);
    say('✕ អាន Template មិនបាន៖ ' + e.message, 'var(--danger)');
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
            { text: 'នេះជារូបអត្តសញ្ញាណប័ណ្ណខ្មែរ (ID card)។ សូមស្រង់ចេញព័ត៌មាន ហើយឆ្លើយតបជា JSON ប៉ុណ្ណោះ (គ្មានអត្ថបទផ្សេងទៀត គ្មាន markdown fence) ក្នុងទម្រង់៖ {"name":"ឈ្មោះពេញ","idNumber":"លេខអត្តសញ្ញាណប័ណ្ណ","dob":"YYYY-MM-DD ឬទទេប្រសិនអានមិនច្បាស់","gender":"M (ប្រុស) ឬ F (ស្រី) ឬទទេ"}។ បើអានវាល័យណាមួយមិនច្បាស់ សូមដាក់ទទេ។' },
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
    const g = String(parsed.gender || '').trim().toUpperCase().charAt(0);
    const gEl = byId('empGender'); if (gEl && (g === 'M' || g === 'F')) gEl.value = g;
    if (statusEl) { statusEl.textContent = '✓ បំពេញឈ្មោះ លេខអត្តសញ្ញាណប័ណ្ណ និងភេទដោយស្វ័យប្រវត្តិ — សូមពិនិត្យភាពត្រឹមត្រូវម្តងទៀត' + (parsed.dob ? ` (ថ្ងៃខែឆ្នាំកំណើត: ${parsed.dob})` : ''); statusEl.style.color = 'var(--success)'; }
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
  const ds = byId('aiTplDept');
  if (ds) {
    const cur = ds.value, depts = [...new Set(activeEmployeesList().map(e => e.dept || '').filter(Boolean))].sort();
    ds.innerHTML = '<option value="">ផ្នែកទាំងអស់</option>' + depts.map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('');
    ds.value = depts.includes(cur) ? cur : '';
  }
  aiScanLoad();
  renderAiAttTable();
}

function initAI() {
  if (!byId('aiTab')) return; // AI tab not present in this HTML build
  renderAiKeyStatus();
  byId('aiSaveKeyBtn').addEventListener('click', saveAiApiKeyFromForm);
  const d = byId('aiAttDate'); if (d) d.value = todayStr();
  const sm = byId('aiScanMonth'); if (sm) { sm.value = todayStr().slice(0, 7); sm.addEventListener('change', aiScanLoad); }
  const vb = byId('aiScanViewBtn'); if (vb) vb.addEventListener('click', () => aiScanViewAttendance(''));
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
