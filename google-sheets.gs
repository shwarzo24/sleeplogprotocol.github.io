/**
 * Fatigue Log sync. Paste into Extensions > Apps Script of a Google Sheet, deploy as a web app
 * (execute as me, access: anyone), then run "setup" once. No key is stored in this file.
 * @OnlyCurrentDoc
 */
const APP_LINK = 'https://shwarzo24.github.io/sleeplogprotocol.github.io/';
const COLS = [['Morning energy /5', 'morningEnergy'], ['Afternoon energy /5', 'afternoonEnergy'], ['Sharpness /5', 'cogSharpness'],
  ['Fatigue /10', 'fatigue'], ['Exercise', 'exercise'], ['Physical effort /10', 'physical'], ['Mental effort /10', 'mental'],
  ['Bedtime', 'bed'], ['Woke up', 'wake'], ['Interruptions', 'interruptions'], ['Mood on waking /5', 'mood'], ['Congestion /10', 'congestion'],
  ['Crash', 'crash'], ['Warning symptoms', 'redflag'], ['Caffeine', 'caffeine'], ['Alcohol', 'alcohol'], ['Notes', 'note']];
const WIDTH = COLS.length + 2; // date, readable columns, app data
const CHUNK = 45000; // a cell holds at most 50,000 characters

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KEY')) props.setProperty('KEY', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  logSheet_(); filesSheet_();
  const key = props.getProperty('KEY'), sh = sheet_('Connect');
  sh.clear();
  sh.getRange(1, 1, 4, 1).setNumberFormat('@').setValues([['Open this link on each device you log from:'], [APP_LINK + '#key=' + key], ['Or paste this key into History > Sync:'], [key]]);
}

function doGet() { return out_({ ok: true, app: 'Fatigue Log' }); }

function doPost(e) {
  let q;
  try { q = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'request' }); }
  const key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || q.key !== key) return out_({ ok: false, error: 'key' });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: 'busy' });
  try { return out_({ ok: true, days: syncDays_(q.days || {}), files: syncFiles_(q.files || {}, q.have || {}) }); }
  finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

// The same rule runs in the app: the newest edit of each answer wins; a delete removes anything older.
function merge_(a, b) {
  const del = Math.max(a._del || 0, b._del || 0), r = { v: 2, _t: {} };
  if (del) r._del = del;
  [a, b].forEach(x => Object.keys(x._t || {}).forEach(k => {
    if (x._t[k] > del && x._t[k] > (r._t[k] || 0)) { r[k] = x[k]; r._t[k] = x._t[k]; }
  }));
  return r;
}

function syncDays_(incoming) {
  const sh = logSheet_(), n = sh.getLastRow() - 1, all = {}, rowOf = {};
  if (n > 0) sh.getRange(2, 1, n, WIDTH).getDisplayValues().forEach((r, i) => {
    try { all[r[0]] = JSON.parse(r[WIDTH - 1]); rowOf[r[0]] = i + 2; } catch (err) {} // leave rows we did not write alone
  });
  let next = sh.getLastRow() + 1, added = false;
  Object.keys(incoming).filter(d => /^\d{4}-\d\d-\d\d$/.test(d)).forEach(d => {
    const old = JSON.stringify(all[d] || null), m = merge_(all[d] || {}, incoming[d]);
    all[d] = m;
    if (JSON.stringify(m) === old) return;
    if (!rowOf[d]) { rowOf[d] = next++; added = true; }
    sh.getRange(rowOf[d], 1, 1, WIDTH).setNumberFormat('@').setValues([[d, ...COLS.map(c => cell_(m[c[1]])), JSON.stringify(m)]]);
  });
  if (added && next > 3) sh.getRange(2, 1, next - 2, WIDTH).sort({ column: 1, ascending: false });
  return all;
}

// Lab results and Garmin data, so the phone can show them too.
function syncFiles_(incoming, have) {
  const sh = filesSheet_(), out = {};
  ['labs', 'garmin'].forEach((name, i) => {
    const row = i + 2, stored = Number(sh.getRange(row, 2).getDisplayValue()) || 0, f = incoming[name];
    if (f && f.t > stored) {
      const text = JSON.stringify(f.data), parts = [];
      for (let p = 0; p < text.length; p += CHUNK) parts.push("'" + text.slice(p, p + CHUNK));
      sh.getRange(row, 1, 1, sh.getMaxColumns()).clearContent();
      if (sh.getMaxColumns() < parts.length + 2) sh.insertColumnsAfter(sh.getMaxColumns(), parts.length + 2 - sh.getMaxColumns());
      sh.getRange(row, 1, 1, parts.length + 2).setNumberFormat('@').setValues([[name, String(f.t), ...parts]]);
    } else if (stored > (have[name] || 0)) {
      const text = sh.getRange(row, 3, 1, sh.getMaxColumns() - 2).getValues()[0].join('');
      out[name] = { t: stored, data: JSON.parse(text) };
    }
  });
  return out;
}

function cell_(v) {
  if (v === true) return 'yes';
  if (v === false || v == null) return '';
  const s = Array.isArray(v) ? v.join('; ') : String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function sheet_(name) { const ss = SpreadsheetApp.getActiveSpreadsheet(); return ss.getSheetByName(name) || ss.insertSheet(name); }
function logSheet_() {
  const sh = sheet_('Log');
  if (!sh.getLastRow()) {
    sh.getRange(1, 1, 1, WIDTH).setValues([['Date', ...COLS.map(c => c[0]), 'App data (do not edit)']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function filesSheet_() {
  const sh = sheet_('Files');
  if (!sh.getLastRow()) sh.getRange(1, 1, 1, 3).setValues([['Name', 'Updated', 'App data (do not edit)']]);
  return sh;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
