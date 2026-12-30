// Daily log, history and stats. Saved in this browser first, then synced to a Google Sheet if connected.
(() => {
  const KEY = 'energy_log_v1', OLD = 'sleep_log_v1', GKEY = 'garmin_v1', AKEY = 'allow_increase_v1';
  const $ = id => document.getElementById(id);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const local = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const ago = (date, n) => { const d = new Date(date + 'T12:00'); d.setDate(d.getDate() - n); return local(d); };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const longDate = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  const garmin = () => read(GKEY, { days: {} });
  const allowed = () => localStorage.getItem(AKEY) !== 'false'; // on until you untick it; read() would lose a saved false

  // One record per day; sleep is the night that ended that morning.
  // Entries from the old sleep log were dated by the evening, so they belong to the next day.
  // They are never rewritten: saving a day makes a v2 record that carries the old fields along.
  function logs() {
    const all = {}, now = read(KEY, {});
    read(OLD, []).forEach(o => {
      const d = ago(o.date, -1);
      if (all[d]) return; // newest entry for a night comes first
      const { id, date, dateLabel, sleepTime, wakeTime, exercise, ...rest } = o;
      all[d] = { ...rest, bed: sleepTime, wake: wakeTime, oldExerciseTime: exercise, exercise: [] };
    });
    Object.keys(now).forEach(d => { all[d] = now[d].v === 2 ? now[d] : { ...all[d], ...now[d] };
      if (all[d]._del && !Object.keys(all[d]._t).length) delete all[d]; }); // deleted day
    return all;
  }

  // Each answer carries the time it was changed (_t), so two devices can edit the same day.
  const times = e => e._t || Object.fromEntries(Object.keys(e).filter(k => k !== 'v').map(k => [k, 1]));
  function merge(a, b) { // same rule as google-sheets.gs
    const del = Math.max(a._del || 0, b._del || 0), r = { v: 2, _t: {} };
    if (del) r._del = del;
    [a, b].forEach(x => Object.keys(x._t || {}).forEach(k => {
      if (x._t[k] > del && x._t[k] > (r._t[k] || 0)) { r[k] = x[k]; r._t[k] = x._t[k]; } }));
    return r;
  }

  // Hours between bedtime and waking. Old entries had time-to-fall-asleep taken off already.
  function nightHours(e) {
    if (e.totalSleep && e.v !== 2) return +e.totalSleep;
    if (!e.bed || !e.wake) return null;
    const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    return +((((mins(e.wake) - mins(e.bed)) + 1440) % 1440) / 60).toFixed(1) || null;
  }

  // ── Log form ──
  const stars = [['morningEnergy','Morning energy'], ['afternoonEnergy','Afternoon energy'], ['cogSharpness','Mental sharpness']];
  const star = ([k,l]) => `<div class="field"><span class="field-lbl">${l}</span><div class="stars" data-f="${k}" role="group" aria-label="${l}, 1 to 5">${[1,2,3,4,5].map(i => `<button type="button" class="star" data-v="${i}">${i}</button>`).join('')}</div></div>`;
  const num = ([k,l]) => `<div class="field"><label class="field-lbl" for="e_${k}">${l}</label><input type="number" inputmode="numeric" min="0" max="${{ interruptions: 20, nap: 720 }[k] || 10}" id="e_${k}"></div>`;
  const check = ([k,l]) => `<div class="field"><label class="field-lbl" style="flex-shrink:1" for="e_${k}">${l}</label><input type="checkbox" id="e_${k}"></div>`;
  const yn = ([k,l]) => `<div class="field"><span class="field-lbl">${l}</span><div class="yn-row" data-yn="${k}"><button type="button" class="yn-btn" data-v="yes">Yes</button><button type="button" class="yn-btn" data-v="no">No</button></div></div>`;
  const tagField = (k, label, hint) => `<div class="field" style="display:block"><label class="field-lbl" for="e_${k}">${label}</label>
      <div class="tag-box"><div id="${k}Tags" class="tags"></div>
        <input type="text" id="e_${k}" placeholder="${hint}" autocomplete="off" autocapitalize="sentences" role="combobox" aria-expanded="false" aria-controls="${k}List" aria-autocomplete="list">
        <div id="${k}List" class="tag-list" role="listbox" hidden></div></div></div>`;
  const headKeys = ['headWake','headMidday','headEvening'];
  const numKeys = ['fatigue','physical','mental','interruptions','nap',...headKeys,'congestion'], flagKeys = ['crash','redflag'];
  const starKeys = [...stars.map(s => s[0]), 'mood'], ynKeys = ['caffeine','alcohol'], textKeys = ['bed','wake','note'];

  $('view-log').innerHTML = `
    <div class="day-label" id="todayLabel"></div>
    <div class="day-title">How is your <em>energy</em>?</div>
    <div id="eStatus" class="stat-card" style="margin-bottom:0.5rem"></div>
    <div class="stat-sub" id="syncLine" role="status" style="margin-bottom:0.75rem"></div>
    <div class="field"><label class="field-lbl" for="eDate">Day</label><input type="date" id="eDate"></div>
    <div class="section-head">Energy</div>
    ${stars.map(star).join('')}${num(['fatigue','Fatigue (0 none, 10 worst)'])}
    <div class="section-head">What you did</div>
    ${tagField('exercise', 'Exercise', 'e.g. a route or session')}
    ${num(['physical','Physical effort (0-10)'])}${num(['mental','Mental effort (0-10)'])}
    <div class="section-head">Sleep</div>
    <div class="field"><label class="field-lbl" for="e_bed">Bedtime</label><input type="time" id="e_bed"></div>
    <div class="field"><label class="field-lbl" for="e_wake">Woke up</label><input type="time" id="e_wake"></div>
    ${num(['interruptions','Interruptions'])}${star(['mood','Mood on waking'])}${num(['nap','Nap during the day (minutes, 0 if none)'])}
    <div class="section-head">Headache</div>
    <p class="field-lbl" style="margin-top:8px">0 is none, 10 is worst.</p>
    ${num(['headWake','On waking'])}${num(['headMidday','Midday'])}${num(['headEvening','Evening'])}
    ${tagField('headTriggers', 'Possible trigger', 'e.g. screens, poor sleep')}
    <p class="field-lbl" style="margin-top:8px">Sudden and severe, or with confusion, weakness, vision or speech changes, fever or a stiff neck: get medical care now.</p>
    <div class="section-head">Symptoms</div>
    ${num(['congestion','Congestion / runny nose (0-10)'])}
    ${check(['crash','Crash / clearly worse than usual'])}${check(['redflag','Chest pain, fainting, palpitations or unusual breathlessness'])}
    <div class="section-head">Other</div>
    ${yn(['caffeine','Caffeine?'])}${yn(['alcohol','Alcohol?'])}
    <div class="field"><label class="field-lbl" for="e_note">Notes</label><input type="text" id="e_note" style="flex:1;min-width:0"></div>
    <button class="save-btn" id="eSave">Save</button>`;

  $('view-history').innerHTML = `
    <div class="section-head">Every day</div><div id="historyList"></div>
    <p class="field-lbl" style="margin-top:1.5rem">Exports, the GP summary and sync are in Settings, the gear at the top right.</p>`;

  $('view-stats').innerHTML = `
    <div class="section-head">Last 7 days</div><p class="field-lbl" id="weekNote"></p>
    <div class="stats-grid" id="statsGrid"></div>
    <div class="section-head">Fatigue, energy and headaches</div>
    <select id="tRange" aria-label="Period shown for fatigue, energy and headaches"><option value="28">Last 4 weeks</option><option value="91">Last 3 months</option><option value="0">Everything</option></select>
    <div id="trend"></div>
    <div class="section-head">Before each crash</div><div id="eCrashes"></div>
    <div class="section-head">After each activity</div><div id="afterActs"></div>
    <div class="section-head">Time in bed vs. energy</div><div id="corrCharts"></div>
    <div class="section-head">Recovery, from your watch</div>
    <p class="field-lbl">Latest readings, next to your own usual.</p>
    <div class="stats-grid" id="recCards"></div>
    <div class="chart-title">On your more tired days</div><div id="recCompare"></div>
    <select id="hRange" style="margin-top:1.5rem" aria-label="Period shown"><option value="13">Last 3 months</option><option value="26" selected>Last 6 months</option><option value="52">Last 12 months</option><option value="999">Everything</option></select>
    <div id="recCharts"></div>
    <div class="section-head">Activity, from your watch</div><div id="hCharts"></div>
    <p class="field-lbl" id="eGarmin" style="margin-top:1rem"></p>
    `;

  $('settings').innerHTML = `
    <div class="chart-title">Daily status</div>
    <div class="field"><label class="field-lbl" for="allowUp">Allow increase suggestions</label><input type="checkbox" id="allowUp"></div>
    <p class="field-lbl">Only shows when every check passes. Remembered on this device.</p>
    <div class="chart-title">Sync</div><p class="field-lbl" id="syncInfo"></p>
    <div style="display:flex;gap:8px;margin-top:8px"><input type="text" id="syncKey" aria-label="Sync key" placeholder="Paste sync key" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:0">
      <button class="export-btn" id="syncNow">Sync now</button><button class="export-btn" id="syncBtn"></button></div>
    <div class="chart-title">Export</div><p class="field-lbl">Spreadsheet files. The GP summary adds 90 days of Garmin data.</p>
    <div style="display:flex;gap:8px;margin-top:8px"><button class="export-btn" id="hCsv">All entries</button><button class="export-btn" id="eGp">GP summary</button></div>
    <div class="chart-title">Import a file by hand</div><p class="field-lbl">Rarely needed. Garmin updates arrive on their own.</p>
    <div style="display:flex;gap:8px;margin-top:8px"><label class="export-btn">Garmin file<input type="file" id="eImport" accept=".json" hidden></label><span id="labImport" style="display:contents"></span></div>`;
  const openSettings = on => { $('settings').hidden = !on; $('gear').setAttribute('aria-expanded', on); };
  $('gear').onclick = () => openSettings($('settings').hidden);
  document.addEventListener('pointerdown', ev => { if (!ev.target.closest('#settings, #gear')) openSettings(false); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('settings').hidden) { openSettings(false); $('gear').focus(); } });

  const picked = {}; // star and yes/no answers
  let dirty = false;
  function paint() {
    document.querySelectorAll('#view-log .stars').forEach(g => g.querySelectorAll('.star').forEach(b => {
      b.classList.toggle('lit', +b.dataset.v <= (picked[g.dataset.f] || 0)); b.setAttribute('aria-pressed', +b.dataset.v === +picked[g.dataset.f]); }));
    document.querySelectorAll('#view-log [data-yn]').forEach(g => g.querySelectorAll('.yn-btn').forEach(b => {
      const on = picked[g.dataset.yn] === b.dataset.v; b.className = 'yn-btn' + (on ? ' ' + b.dataset.v : ''); b.setAttribute('aria-pressed', on); }));
  }
  $('view-log').addEventListener('click', ev => {
    const b = ev.target.closest('.star, .yn-btn'); if (!b) return;
    const k = b.parentNode.dataset.f || b.parentNode.dataset.yn, v = b.classList.contains('star') ? +b.dataset.v : b.dataset.v;
    picked[k] = picked[k] === v ? '' : v; dirty = true; paint(); // tap again to clear
  });
  $('view-log').addEventListener('input', ev => { if (ev.target.id !== 'eDate') dirty = true; });
  $('allowUp').checked = allowed();
  $('allowUp').onchange = ev => { write(AKEY, ev.target.checked); render(); };

  // ── Tag boxes (exercise, headache triggers): anything saved before in that box is suggested while typing ──
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const clean = s => s.replace(/\s+/g, ' ').trim();
  function tagBox(key) {
    const input = $('e_' + key), box = $(key + 'List');
    let tags = [], options = [], at = 0;
    function known() {
      const count = {}, L = logs();
      Object.keys(L).sort().reverse().forEach(d => (L[d][key] || []).forEach(t => {
        const k = t.toLowerCase(); (count[k] ||= { name: t, n: 0 }).n++; }));
      return Object.values(count).sort((a, b) => b.n - a.n).map(t => t.name);
    }
    function add(name) {
      name = clean(name); if (!name) return;
      name = known().find(t => same(t, name)) || name; // keep one spelling
      if (!tags.some(t => same(t, name))) { tags.push(name); dirty = true; }
      input.value = ''; draw(); suggest();
    }
    function draw() {
      $(key + 'Tags').replaceChildren(...tags.map(t => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tag'; b.textContent = t + ' ✕'; b.setAttribute('aria-label', 'Remove ' + t);
        b.onclick = () => { tags = tags.filter(x => x !== t); dirty = true; draw(); }; return b; }));
    }
    function suggest() {
      const q = clean(input.value), low = q.toLowerCase();
      const hits = q ? known().filter(t => t.toLowerCase().includes(low) && !tags.some(x => same(x, t))) : [];
      hits.sort((a, b) => b.toLowerCase().startsWith(low) - a.toLowerCase().startsWith(low));
      options = hits.slice(0, 6).map(t => ({ value: t, label: t }));
      if (q && ![...hits, ...tags].some(t => same(t, q))) options.push({ value: q, label: `Add "${q}"` });
      at = 0; list();
    }
    function list() {
      box.hidden = !options.length; input.setAttribute('aria-expanded', !!options.length);
      box.replaceChildren(...options.map((o, i) => {
        const d = document.createElement('div'); d.className = 'tag-opt' + (i === at ? ' on' : ''); d.id = key + 'Opt' + i; d.textContent = o.label;
        d.setAttribute('role', 'option'); d.setAttribute('aria-selected', i === at);
        d.onpointerdown = ev => ev.preventDefault(); // keep the keyboard open
        d.onclick = () => { add(o.value); input.focus(); }; return d; }));
      if (options.length) input.setAttribute('aria-activedescendant', key + 'Opt' + at); else input.removeAttribute('aria-activedescendant');
    }
    const close = () => { options = []; list(); };
    input.oninput = input.onfocus = suggest;
    input.onblur = close;
    input.onkeydown = ev => {
      if (ev.isComposing) return;
      const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
      if (step && options.length) { ev.preventDefault(); at = (at + step + options.length) % options.length; list(); }
      else if (ev.key === 'Enter' && options.length) { ev.preventDefault(); add(options[at].value); }
      else if (ev.key === ',') { ev.preventDefault(); add(input.value); }
      else if (ev.key === 'Escape') close();
      else if (ev.key === 'Backspace' && !input.value && tags.length) { tags.pop(); dirty = true; draw(); }
    };
    return { get: () => [...tags], set: v => { tags = [...(v || [])]; input.value = ''; close(); draw(); },
      commit: () => { add(input.value); close(); } }; // include text not yet turned into a tag
  }
  const boxes = Object.fromEntries(['exercise', 'headTriggers'].map(k => [k, tagBox(k)]));

  // Median of the previous 28 days; needs at least 7 readings.
  function baseline(days, date, key) {
    const v = [];
    for (let i = 1; i <= 28; i++) { const x = days[ago(date, i)]?.[key]; if (x) v.push(x); }
    if (v.length < 7) return null;
    v.sort((a,b) => a-b);
    return (v[Math.floor((v.length-1)/2)] + v[Math.ceil((v.length-1)/2)]) / 2;
  }

  // Suggests a small increase only if the setting is on and every gate passes. Missing data fails a gate.
  // Otherwise it only says rest, hold steady, check in, or get help. Pure: status.test.js runs it on made-up data.
  function decide(L, days, today, allow) {
    const e = L[today], g = days[today] || {};
    if ([0,1,2].some(i => L[ago(today,i)]?.redflag))
      return { state: 'care', title: 'Get medical care', why: 'You logged warning symptoms. Get seen today; call 000 if severe.' };
    const why = [], tired = e && e.fatigue !== '' && e.fatigue != null;
    if ([0,1,2].some(i => L[ago(today,i)]?.crash)) why.push('crash in the last 3 days');
    if (tired && e.fatigue >= 6) why.push('high fatigue');
    const base = baseline(days, today, 'rhr');
    if (base && g.rhr >= base + 5) why.push(`resting HR ${g.rhr} vs usual ${base}`);
    if (g.hrv && g.hrvLow && g.hrv < g.hrvLow) why.push('HRV below your range');
    if (why.length) return { state: 'rest', title: 'Rest', why: why.join(', ') };
    if (!tired) return { state: 'check', title: 'Check in first', why: 'Add your fatigue score for today.' };
    const held = allow ? holding(L, days, today) : ['off'];
    if (!held.length) return { state: 'increase', title: 'OK to increase', why: 'One small step, physical or mental, not both. Then hold for 2 weeks.' };
    return { state: 'stable', title: 'Keep it stable', why: `${allow ? `Holding: ${held.slice(0, 3).join('; ')}` : 'No warning signs logged'}. This does not rule out a delayed crash.` };
  }

  const toNum = v => v == null || String(v).trim() === '' || isNaN(v) ? null : Number(v); // blank is never 0

  // Every reason not to suggest an increase, in plain words. Day 0 is today.
  function holding(L, days, today) {
    const vals = (k, from, to) => { const out = []; for (let i = from; i <= to; i++) { const v = toNum(L[ago(today, i)]?.[k]); if (v != null) out.push(v); } return out; };
    const mean = v => v.reduce((a,b) => a+b, 0) / v.length;
    const median = v => { v = [...v].sort((a,b) => a-b); return (v[Math.floor((v.length-1)/2)] + v[Math.ceil((v.length-1)/2)]) / 2; };
    const last = k => { for (let i = 0; i <= 27; i++) if (L[ago(today, i)]?.[k]) return i; return null; };
    const out = [], when = i => i === 0 ? 'today' : i === 1 ? 'yesterday' : `${i} days ago`;

    const crash = last('crash'), flag = last('redflag');
    if (crash != null) out.push(`crash ${when(crash)}`);
    if (flag != null) out.push(`warning symptoms ${when(flag)}`);

    const now = toNum(L[today]?.fatigue);
    if (now == null || now > 3) out.push(now == null ? 'no fatigue score today' : `fatigue is ${now} today, needs 3 or less`);
    const n14 = vals('fatigue', 0, 13).length, n28 = vals('fatigue', 0, 27).length;
    if (n14 < 12) out.push(`fatigue logged on ${n14} of the last 14 days, needs 12`);
    if (n28 < 21) out.push(`fatigue logged on ${n28} of the last 28 days, needs 21`);
    const week = vals('fatigue', 0, 6), before = vals('fatigue', 7, 27); // either being empty already fails the counts above
    if (week.length && median(week) > 3) out.push(`typical fatigue this week is ${median(week)}, needs 3 or less`);
    if (week.length && before.length && median(week) > median(before)) out.push('typical fatigue is higher this week than the 3 weeks before');

    const energy = [1,2,3].flatMap(i => ['morningEnergy', 'afternoonEnergy'].map(k => toNum(L[ago(today, i)]?.[k])));
    if (energy.includes(null)) out.push('energy not fully logged for the last 3 days');
    else if (energy.some(v => v < 3)) out.push('energy was below 3 in the last 3 days');

    [['physical', 'physical effort'], ['mental', 'mental effort']].forEach(([k, name]) => {
      const a = vals(k, 1, 7), b = vals(k, 8, 14);
      if (a.length < 6 || b.length < 6) out.push(`${name} logged on ${a.length} and ${b.length} days of the last 2 weeks, needs 6 in each`);
      else if (mean(a) > 1.1 * mean(b) + 1e-9) out.push(`${name} has already gone up this week`); // 1e-9: rounding
    });

    const d = [today, ago(today, 1)].find(x => toNum(days[x]?.rhr)), g = days[d], usual = d && baseline(days, d, 'rhr');
    if (!d) out.push('no overnight resting HR for today or yesterday');
    else if (!usual) out.push('not enough overnight resting HR to know your usual');
    else if (toNum(g.rhr) >= usual + 5) out.push(`resting HR ${g.rhr} vs usual ${usual}`);
    if (d && toNum(g.hrv) != null && toNum(g.hrvLow) != null && toNum(g.hrv) < toNum(g.hrvLow)) out.push('HRV below your range');
    return out;
  }
  // Fatigue 1, 2 and 3 days after each exercise tag, next to days that were neither the activity nor the 3 days after it.
  // An average needs at least 5 scored days, otherwise it is null.
  function afterActivity(L) {
    const tags = {}, need = 5;
    Object.keys(L).sort().forEach(d => new Map((L[d].exercise || []).map(t => [t.toLowerCase(), t])).forEach((t, k) => { (tags[k] ||= { days: [] }).name = t; tags[k].days.push(d); }));
    const score = ds => { const v = ds.map(d => toNum(L[d]?.fatigue)).filter(x => x != null); return v.length < need ? null : { mean: v.reduce((a,b) => a+b, 0) / v.length, n: v.length }; };
    return Object.values(tags).map(({ name, days }) => {
      const near = new Set(days.flatMap(d => [0,1,2,3].map(i => ago(d, -i))));
      return { name, times: days.length, after: [1,2,3].map(i => score(days.map(d => ago(d, -i)))), other: score(Object.keys(L).filter(d => !near.has(d))) };
    }).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
  }
  // end of tested rules

  function render() {
    const G = garmin(), { state, title, why } = decide(logs(), G.days, local(new Date()), allowed());
    $('todayLabel').textContent = new Date().toLocaleDateString('en-AU', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    $('eStatus').className = 'stat-card ' + ({ care: 'lo', rest: 'lo', stable: 'mid', increase: 'hi' }[state] || '');
    $('eStatus').innerHTML = `<div class="stat-val">${esc(title)}</div><div class="stat-sub">${esc(why)}</div>`;
    $('eGarmin').textContent = G.exported ? `Garmin data up to ${Object.keys(G.days).sort().pop() || '?'} (exported ${G.exported.replace('T',' ')})` : 'No Garmin data loaded.';
  }

  function fill() {
    const e = logs()[$('eDate').value] || {};
    [...numKeys, ...textKeys].forEach(k => $('e_'+k).value = e[k] ?? '');
    flagKeys.forEach(k => $('e_'+k).checked = !!e[k]);
    [...starKeys, ...ynKeys].forEach(k => picked[k] = e[k] || '');
    Object.keys(boxes).forEach(k => boxes[k].set(e[k])); paint(); dirty = false; shown = $('eDate').value;
    base = answers();
  }
  function answers() {
    const e = {};
    numKeys.forEach(k => { const v = $('e_'+k).value; e[k] = v === '' ? '' : Math.min(+$('e_'+k).max, Math.max(0, +v)); });
    flagKeys.forEach(k => e[k] = $('e_'+k).checked);
    textKeys.forEach(k => e[k] = $('e_'+k).value.trim());
    [...starKeys, ...ynKeys].forEach(k => e[k] = picked[k] || '');
    Object.keys(boxes).forEach(k => e[k] = boxes[k].get());
    return e;
  }
  let shown, base;
  function openDay(d) {
    if (dirty && !confirm('Leave this day without saving your changes?')) { $('eDate').value = shown; return false; }
    $('eDate').value = d; fill(); return true;
  }
  $('eDate').onchange = () => { if ($('eDate').value) openDay($('eDate').value); else $('eDate').value = shown; };

  $('eSave').onclick = () => {
    Object.values(boxes).forEach(b => b.commit());
    const d = $('eDate').value, L = read(KEY, {}), old = logs()[d] || {}, now = answers(), t = Date.now();
    const changed = Object.keys(now).filter(k => JSON.stringify(now[k]) !== JSON.stringify(base[k]));
    if (!changed.length) return toast('Nothing new to save');
    const e = { ...old, v: 2, _t: { ...times(old) } }; // only touch what changed, so another device's answers survive
    if (L[d]?._del) e._del = L[d]._del;
    changed.forEach(k => { e[k] = now[k]; e._t[k] = t; });
    L[d] = e;
    try { write(KEY, L); } catch { return toast('Could not save: browser storage is full'); }
    fill(); render(); toast('Saved'); sync();
  };

  // Highest score among the given times of day, or null if none were logged.
  const worstHead = (e, keys = headKeys) => { const v = keys.map(k => e?.[k]).filter(x => x !== '' && x != null); return v.length ? Math.max(...v) : null; };

  // ── History ──
  function renderHistory() {
    const L = logs(), dates = Object.keys(L).sort().reverse();
    const tone = v => v >= 4 ? 'hi' : v >= 3 ? 'mid' : 'lo';
    $('historyList').innerHTML = dates.map(d => { const e = L[d], h = nightHours(e);
      const pill = (k, l) => e[k] ? `<span class="pill ${tone(e[k])}">${l} ${esc(e[k])}</span>` : '';
      return `<div class="entry-card"><div style="flex:1;min-width:0;cursor:pointer" data-open="${d}" role="button" tabindex="0" aria-label="Edit ${longDate(d)}">
        <div class="entry-date">${longDate(d)} ${d.slice(0,4)}</div><div class="entry-scores">
        ${e.redflag ? '<span class="pill lo">warning symptoms</span>' : ''}${e.crash ? '<span class="pill lo">crash</span>' : ''}
        ${has(e.fatigue) ? `<span class="pill ${e.fatigue >= 6 ? 'lo' : e.fatigue >= 3 ? 'mid' : 'hi'}">fatigue ${esc(e.fatigue)}/10</span>` : ''}
        ${pill('morningEnergy','AM')}${pill('afternoonEnergy','PM')}${pill('cogSharpness','sharp')}${pill('mood','mood')}${worstHead(e) > 0 ? `<span class="pill ${worstHead(e) >= 6 ? 'lo' : worstHead(e) >= 3 ? 'mid' : 'hi'}">headache ${worstHead(e)}/10</span>` : ''}${e.nap > 0 ? `<span class="pill">nap ${esc(e.nap)} min</span>` : ''}
        ${(e.exercise || []).map(t => `<span class="pill">${esc(t)}</span>`).join('')}</div></div>
        <div class="entry-sleep"><strong>${h ? h + 'h' : '—'}</strong>in bed</div>
        <button class="del-btn" data-del="${d}" aria-label="Delete ${longDate(d)}">✕</button></div>`; }).join('')
      || '<div class="empty-state">No entries yet.</div>';
  }
  $('historyList').onkeydown = ev => { if (ev.key === 'Enter' && ev.target.dataset.open) ev.target.click(); };
  $('historyList').onclick = ev => {
    const del = ev.target.closest('[data-del]')?.dataset.del, open = ev.target.closest('[data-open]')?.dataset.open;
    if (open && openDay(open)) { showView('log'); window.scrollTo(0, 0); }
    if (del && confirm(`Delete everything logged for ${longDate(del)}? This cannot be undone.`)) {
      const L = read(KEY, {}); L[del] = { v: 2, _t: {}, _del: Date.now() }; write(KEY, L);
      write(OLD, read(OLD, []).filter(o => ago(o.date, -1) !== del));
      if ($('eDate').value === del) fill();
      renderHistory(); render(); toast('Entry deleted'); sync();
    }
  };

  // ── Stats ──
  const avg = v => { v = v.filter(x => x !== '' && x != null && !isNaN(x)).map(Number); return v.length ? +(v.reduce((a,b) => a+b, 0) / v.length).toFixed(1) : null; };
  const has = v => v !== '' && v != null;
  const short = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' });
  const dayMonth = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  const span = (from, to) => { const out = []; for (let d = from; d <= to; d = ago(d, -1)) out.push(d); return out; };
  const card = (v, l, sub) => `<div class="stat-card"><div class="stat-lbl">${l}</div><div class="stat-val">${v}</div><div class="stat-sub">${sub}</div></div>`;
  const table = (head, rows) => `<div class="table-wrap"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;

  function renderStats() {
    const L = logs();
    renderWeek(L); renderTrend(L); renderCrashes(L); renderAfter(L); renderBed(L); renderHistoryCharts();
  }

  function renderWeek(L) {
    const today = local(new Date()), pick = from => span(ago(today, from + 6), ago(today, from)).map(d => L[d]).filter(Boolean);
    const now = pick(0), before = pick(7), mins = E => { const a = avg(E.map(e => e.nap)); return a == null ? null : Math.round(a); };
    const row = (label, f, unit) => { const a = f(now), b = f(before); return card(a == null ? '–' : a + unit, label, `Week before: ${b == null ? 'no entries' : b + unit}`); };
    $('weekNote').textContent = `${now.length} of 7 days logged${before.length ? `, ${before.length} of 7 the week before` : ''}.`;
    $('statsGrid').innerHTML = [['Fatigue', E => avg(E.map(e => e.fatigue)), '/10'], ['Crash days', E => E.length ? E.filter(e => e.crash).length : null, ''],
      ['Morning energy', E => avg(E.map(e => e.morningEnergy)), '/5'], ['Afternoon energy', E => avg(E.map(e => e.afternoonEnergy)), '/5'],
      ['Time in bed', E => avg(E.map(nightHours)), 'h'], ['Nap per day', mins, ' min']].map(r => row(...r)).join('');
  }

  function renderTrend(L) {
    L = Object.fromEntries(Object.entries(L).map(([d, e]) => [d, { ...e, headLater: worstHead(e, ['headMidday', 'headEvening']) }]));
    const box = $('trend'), all = Object.keys(L).sort(), today = local(new Date()); box.innerHTML = '';
    if (!all.length) { box.innerHTML = '<p class="field-lbl">No entries yet.</p>'; return; }
    const N = +$('tRange').value, start = N ? ago(today, N - 1) : all[0], xs = span(start, all[all.length-1] > today ? all[all.length-1] : today);
    const crash = d => L[d]?.crash;
    const line = (title, ticks, series, unit) => plot(box, { title, xs, ticks, crash,
      legend: [...(series.length > 1 ? series.map(([, l, c]) => [c, l]) : []), ...(xs.some(crash) ? [['crash', 'Crash day']] : [])],
      has: d => series.some(([k]) => has(L[d]?.[k])) || crash(d),
      say: d => [...series.filter(([k]) => has(L[d]?.[k])).map(([k, l]) => `${series.length > 1 ? l + ' ' : ''}${esc(L[d][k])}${unit}`), crash(d) && 'crash day'].filter(Boolean).join(', '),
      marks: (x, y) => series.map(([k, , c]) => {
        const seen = xs.map((d, i) => has(L[d]?.[k]) ? [x(i), y(+L[d][k]), i] : null);
        const path = seen.map((p, i) => p && seen[i-1] ? `M${seen[i-1][0]} ${seen[i-1][1]}L${p[0]} ${p[1]}` : '').join(''); // a missed day breaks the line
        return `<path d="${path}" fill="none" stroke="${c}" stroke-width="2"/>` + seen.filter(Boolean).map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${c}" stroke="var(--paper)" stroke-width="1.5"/>`).join('');
      }).join('') });
    line('Fatigue (10 is worst)', [0, 5, 10], [['fatigue', 'Fatigue', 'var(--accent)']], '/10');
    line('Energy (5 is best)', [1, 3, 5], [['morningEnergy', 'Morning', 'var(--accent)'], ['afternoonEnergy', 'Afternoon', 'var(--blue)']], '/5');
    if (!xs.some(d => worstHead(L[d]) != null)) return;
    line('Headache (10 is worst)', [0, 5, 10], [['headWake', 'On waking', 'var(--accent)'], ['headLater', 'Worst later in the day', 'var(--blue)']], '/10');
    const count = {};
    xs.forEach(d => new Set((L[d]?.headTriggers || []).map(t => t.toLowerCase())).forEach(k => { (count[k] ||= { n: 0 }).n++; count[k].name = L[d].headTriggers.find(t => t.toLowerCase() === k); }));
    const top = Object.values(count).sort((a, b) => b.n - a.n).slice(0, 6);
    if (top.length) box.insertAdjacentHTML('beforeend', `<p class="field-lbl">Triggers you noted: ${top.map(t => `${esc(t.name)} (${n(t.n, 'day', 'days')})`).join(', ')}.</p>`);
  }

  function renderCrashes(L) {
    const G = garmin().days, crashes = Object.keys(L).filter(d => L[d].crash).sort().reverse(), dash = v => has(v) ? esc(v) : '–';
    $('eCrashes').innerHTML = crashes.slice(0, 5).map(d => {
      const ds = [ago(d, 2), ago(d, 1), d], cell = f => ds.map(x => f(L[x] || {}, G[x] || {}));
      const rows = [['Exercise', ...cell((e, g) => [...(e.exercise || []), ...(g.activities || []).map(a => `${a.sport} ${a.minutes} min`)].map(esc).join('<br>') || '–')],
        ['Physical effort', ...cell(e => dash(e.physical))], ['Mental effort', ...cell(e => dash(e.mental))], ['Fatigue', ...cell(e => dash(e.fatigue))],
        ['Time in bed', ...cell(e => nightHours(e) ? nightHours(e) + 'h' : '–')], ['Nap', ...cell(e => has(e.nap) ? `${esc(e.nap)} min` : '–')],
        ['Watch stress', ...cell((e, g) => dash(g.stress))]].filter(r => r.slice(1).some(v => v !== '–'));
      return `<div class="chart-title">${longDate(d)}</div>${table(['', '2 days before', 'Day before', 'Crash day'], rows)}`;
    }).join('') + (crashes.length > 5 ? '<p class="field-lbl">Showing the latest 5. Older ones are marked in History.</p>' : '') || '<p class="field-lbl">No crashes logged.</p>';
  }

  function renderAfter(L) {
    const all = afterActivity(L), ready = all.filter(t => t.after.some(Boolean)), waiting = all.filter(t => !t.after.some(Boolean));
    const cell = v => v ? `${v.mean.toFixed(1)}<div class="stat-sub" style="white-space:nowrap">${n(v.n, 'day', 'days')}</div>` : '–';
    $('afterActs').innerHTML = (ready.length ? `<p class="field-lbl">Average fatigue out of 10. Higher is worse.</p>${table(['', '1 day later', '2 days later', '3 days later', 'Other days'],
      ready.map(t => [`${esc(t.name)}<div class="stat-sub">${n(t.times, 'time', 'times')}</div>`, ...t.after.map(cell), cell(t.other)]))}
      <p class="field-lbl">A pattern, not proof. You may do more on days you already feel better, which can hide the cost.</p>` : '')
      + (waiting.length || !ready.length ? `<p class="field-lbl">An activity shows here after 5 times, with fatigue logged on the days that follow.${waiting.length ? ` So far: ${waiting.slice(0, 5).map(t => `${esc(t.name)} (${t.times})`).join(', ')}.` : ''}</p>` : '');
  }

  function renderBed(L) {
    const slept = Object.values(L).filter(nightHours), by = {};
    slept.forEach(e => (by[Math.floor(nightHours(e))] ||= []).push(e));
    const mean5 = (E, k) => { const a = avg(E.map(e => e[k])); return a == null ? '–' : `${a}/5`; };
    $('corrCharts').innerHTML = slept.length < 3 ? `<p class="field-lbl">Shows after 3 nights. ${n(slept.length, 'night', 'nights')} logged so far.</p>`
      : table(['In bed', 'Nights', 'Morning', 'Afternoon'], Object.keys(by).map(Number).sort((a,b) => a-b).map(h => [`${h}–${h+1}h`, by[h].length, mean5(by[h], 'morningEnergy'), mean5(by[h], 'afternoonEnergy')]));
  }

  // ── Garmin: facts only, no targets ──
  const monday = d => ago(d, (new Date(d + 'T12:00').getDay() + 6) % 7);
  const mean = v => v.length ? v.reduce((a,b) => a+b, 0) / v.length : null;
  const whole = v => Math.round(v).toLocaleString('en-AU');
  const metrics = [['steps', 'Steps/day', whole], ['mins', 'Activity min', whole], ['exHr', 'Activity HR', whole], ['rhr', 'Resting HR, overnight', whole], ['rhrDay', 'Resting HR, daytime', whole],
    ['stress', 'Stress', whole]];

  function weekly(days) {
    const dates = Object.keys(days).sort(); if (!dates.length) return [];
    const by = {}; dates.forEach(d => (by[monday(d)] ||= []).push(days[d]));
    const out = [], last = monday(dates[dates.length-1]);
    for (let w = monday(dates[0]); w <= last; w = ago(w, -7)) {
      const ds = by[w] || [], acts = ds.flatMap(d => d.activities || []), vals = k => ds.map(d => d[k]).filter(v => v != null);
      const hr = acts.filter(a => a.avgHr && a.minutes), hrMin = hr.reduce((t,a) => t + a.minutes, 0), o = { week: w };
      ['steps', 'rhr', 'rhrDay', 'stress'].forEach(k => o[k] = mean(vals(k)));
      out.push({ ...o, nSteps: vals('steps').length, nActs: acts.length, mins: acts.length ? acts.reduce((t,a) => t + a.minutes, 0) : null,
        exHr: hrMin ? hr.reduce((t,a) => t + a.avgHr * a.minutes, 0) / hrMin : null }); // longer sessions count more
    }
    return out;
  }

  function niceScale(lo, hi) {
    if (lo === hi) hi = lo + 1;
    const raw = (hi - lo || 1) / 2, p = 10 ** Math.floor(Math.log10(raw)), step = [1,2,5,10].map(m => m*p).find(x => x >= raw);
    lo = Math.floor(lo / step) * step; const t = [lo]; while (t[t.length-1] < hi) t.push(+(t[t.length-1] + step).toFixed(6));
    return t;
  }

  // Evenly spaced dates for short periods, month names for long ones.
  function dateLabels(xs, x, W) {
    const days = (new Date(xs[xs.length-1]) - new Date(xs[0])) / 864e5, room = Math.max(2, Math.floor(W / 75));
    const month = d => +d.slice(0,4) * 12 + +d.slice(5,7) - 1;
    const every = days <= 60 ? Math.ceil(xs.length / room) : Math.ceil((month(xs[xs.length-1]) - month(xs[0]) + 1) / room);
    return xs.map((d, i) => {
      const on = days <= 60 ? i % every === 0 : i > 0 && month(d) !== month(xs[i-1]) && month(d) % every === 0;
      if (!on || x(i) > W - 45) return '';
      return `<text x="${x(i)}" y="100%" dy="-4" text-anchor="${i ? 'middle' : 'start'}">${days <= 60 ? dayMonth(d) : new Date(d + 'T12:00').toLocaleDateString('en-AU', { month: 'short', year: '2-digit' })}</text>`;
    }).join('');
  }

  // One chart. xs are dates; pointing, tapping or arrow keys read out the nearest one that has data.
  function plot(box, { title, xs, ticks, marks, has, say, when = short, legend = [], crash }) {
    const W = box.clientWidth || 480, H = 150, L = 48, R = 8, T = 12, B = 24, slot = (W-L-R) / xs.length;
    const lo = ticks[0], hi = ticks[ticks.length-1], x = i => L + slot * (i + .5), y = v => T + (H-T-B) * (1 - (v-lo) / (hi-lo));
    const points = xs.map((d, i) => i).filter(i => has(xs[i])), el = document.createElement('div'); el.className = 'chart';
    const axis = ticks.map(t => `<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--rule)"/><text x="${L-8}" y="${y(t)+4}" text-anchor="end">${t.toLocaleString('en-AU')}</text>`).join('');
    const down = crash ? xs.map((d, i) => crash(d) ? `<path d="M${x(i)-5} ${T-10}h10l-5 8z" fill="var(--bad)"/><line x1="${x(i)}" x2="${x(i)}" y1="${T-2}" y2="${H-B}" stroke="var(--bad)" stroke-dasharray="3 3"/>` : '').join('') : '';
    const key = legend.map(([c, l]) => `<span>${c === 'crash' ? '<i style="color:var(--bad)">▼</i>' : c === 'hollow' ? '<i class="dot" style="border:2px solid var(--accent)"></i>' : `<i class="dot" style="background:${c}"></i>`}${l}</span>`).join('');
    el.innerHTML = `<div class="chart-title">${title}</div><div class="stat-sub" aria-live="polite"></div>${key ? `<div class="legend">${key}</div>` : ''}
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" tabindex="0" role="img" aria-label="${title}. Use left and right arrow keys to read values.">${axis}${dateLabels(xs, x, W)}<line class="cur" y1="${T}" y2="${H-B}" stroke="var(--ink3)" visibility="hidden"/>${down}${marks(x, y, slot)}</svg>`;
    box.append(el);
    const svg = el.querySelector('svg'), out = el.querySelector('.stat-sub'), cur = el.querySelector('.cur');
    if (!points.length) { out.textContent = 'Nothing recorded in this period'; return; }
    let at = points.length - 1;
    const show = (p, line = true) => { at = Math.max(0, Math.min(points.length-1, p)); const i = points[at];
      out.innerHTML = `${when(xs[i])}: ${say(xs[i])}`; cur.setAttribute('x1', x(i)); cur.setAttribute('x2', x(i)); cur.setAttribute('visibility', line ? 'visible' : 'hidden'); };
    const move = e => { const b = svg.getBoundingClientRect(), i = ((e.clientX-b.left) / b.width * W - L) / slot - .5;
      show(points.reduce((best, p, j) => Math.abs(p-i) < Math.abs(points[best]-i) ? j : best, 0)); };
    svg.onpointermove = move; svg.onpointerdown = move; svg.onfocus = () => show(at);
    svg.onpointerleave = svg.onblur = () => show(points.length-1, false);
    svg.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(at + d); } };
    show(at, false);
  }

  // Latest reading of each kind next to your own usual (median of the 28 days before, if there are 7 readings).
  function recoveryCards(days) {
    const dates = Object.keys(days).sort().reverse();
    return [['Resting heart rate', ['rhr', 'rhrDay'], ' bpm'], ['Stress', ['stress'], '']].map(([label, keys, unit]) => {
      const d = dates.find(d => keys.some(k => days[d][k] != null)); if (!d) return '';
      const k = keys.find(k => days[d][k] != null), usual = baseline(days, d, k);
      return card(days[d][k] + unit, label, `${dayMonth(d)}${k === 'rhrDay' ? ', daytime estimate' : ''}<br>${usual ? `Usual: ${usual}${unit}` : 'Usual: needs 7 recent days'}`);
    }).join('');
  }

  // Do the watch readings differ on your worse days? Needs 5 days of each before it says anything.
  function compare(days) {
    const L = logs(), scored = Object.keys(L).filter(d => has(L[d].fatigue) && days[d]), hi = scored.filter(d => L[d].fatigue >= 6), lo = scored.filter(d => L[d].fatigue < 6);
    const rows = [['Resting HR, overnight', 'rhr'], ['Resting HR, daytime', 'rhrDay'], ['Stress', 'stress']].map(([l, k]) => {
      const a = hi.map(d => days[d][k]).filter(has), b = lo.map(d => days[d][k]).filter(has);
      return a.length >= 5 && b.length >= 5 && [l, `${avg(a)} (${a.length} days)`, `${avg(b)} (${b.length} days)`]; }).filter(Boolean);
    return rows.length ? table(['Average', 'Fatigue 6 or more', 'Fatigue under 6'], rows)
      : `<p class="field-lbl">Shows after 5 days with fatigue of 6 or more and 5 days under 6, all with the watch worn. So far: ${hi.length} and ${lo.length}.</p>`;
  }

  function renderHistoryCharts() {
    const days = garmin().days, weeks = weekly(days).slice(-$('hRange').value), rec = $('recCharts'), box = $('hCharts'); rec.innerHTML = box.innerHTML = '';
    $('recCards').innerHTML = recoveryCards(days); $('recCompare').innerHTML = compare(days);
    if (!weeks.length) { rec.innerHTML = '<p class="field-lbl">No Garmin data loaded.</p>'; return; }
    const xs = span(weeks[0].week, ago(weeks[weeks.length-1].week, -6)), missing = [];
    const dots = (title, name, keys, ticks, say, legend) => {
      const get = d => keys.map(k => days[d]?.[k]).find(v => v != null), vals = xs.map(get).filter(v => v != null);
      if (vals.length < 3) return missing.push(name);
      plot(rec, { title, xs, ticks: ticks || niceScale(Math.min(...vals), Math.max(...vals)), has: d => get(d) != null, say, legend,
        marks: (x, y) => xs.map((d, i) => get(d) == null ? '' : days[d][keys[0]] != null ? `<circle cx="${x(i)}" cy="${y(get(d))}" r="4" fill="var(--accent)" stroke="var(--paper)" stroke-width="1"/>`
          : `<circle cx="${x(i)}" cy="${y(get(d))}" r="3.5" fill="var(--paper)" stroke="var(--accent)" stroke-width="2"/>`).join('') });
    };
    dots('Resting heart rate', 'resting heart rate', ['rhr', 'rhrDay'], null, d => days[d].rhr != null ? `${days[d].rhr} bpm, overnight` : `${days[d].rhrDay} bpm, daytime estimate`, [['var(--accent)', 'Overnight'], ['hollow', 'Daytime estimate, usually higher']]);
    dots('Stress score (0 to 100, daily average)', 'stress', ['stress'], [0, 50, 100], d => `${days[d].stress}`);
    if (missing.length) rec.insertAdjacentHTML('beforeend', `<p class="field-lbl">Too few readings to chart: ${missing.join(', ')}.</p>`);

    const wk = weeks.map(w => w.week), of = Object.fromEntries(weeks.map(w => [w.week, w]));
    const bars = (title, k, say) => { const vals = weeks.map(w => w[k]).filter(v => v != null); if (!vals.length) return;
      plot(box, { title, xs: wk, ticks: niceScale(0, Math.max(...vals)), has: d => of[d][k] != null, say, when: d => `Week of ${short(d)}`,
        marks: (x, y, slot) => { const w = Math.min(24, Math.max(1.5, slot - 2)), q0 = Math.min(4, w/2), base = y(0);
          return weeks.map((o, i) => { if (o[k] == null) return ''; const a = x(i)-w/2, b = a+w, top = y(o[k]), q = Math.min(q0, base-top);
            return `<path fill="var(--accent)" d="M${a} ${base}V${top+q}Q${a} ${top} ${a+q} ${top}H${b-q}Q${b} ${top} ${b} ${top+q}V${base}Z"/>`; }).join(''); } }); };
    bars('Steps per day', 'steps', d => `${whole(of[d].steps)} (${n(of[d].nSteps, 'day', 'days')} recorded)`);
    bars('Activity minutes per week', 'mins', d => `${whole(of[d].mins)} min (${n(of[d].nActs, 'activity', 'activities')})`);
    const shown = metrics.filter(([k]) => weeks.some(w => w[k] != null));
    box.insertAdjacentHTML('beforeend', `<p class="field-lbl">Gaps mean the watch recorded nothing.</p>
      <details><summary>Show weekly table</summary>${table(['Week of', ...shown.map(m => m[1])], [...weeks].reverse().map(w => [short(w.week), ...shown.map(([k, , f]) => w[k] == null ? '–' : f(w[k]))]))}</details>`);
  }
  $('hRange').onchange = renderHistoryCharts;
  $('tRange').onchange = () => renderTrend(logs());
  let width = innerWidth;
  window.addEventListener('resize', () => { if (innerWidth !== width && $('view-stats').classList.contains('active')) renderStats(); width = innerWidth; });

  // ── Exports ──
  function csv(name, rows) {
    const text = rows.map(r => r.map(c => { let s = String(c ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g,'""')}"`; }).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'text/csv'}));
    a.download = `${name}_${local(new Date())}.csv`; a.click();
  }
  const cols = [['Morning energy /5','morningEnergy'], ['Afternoon energy /5','afternoonEnergy'], ['Sharpness /5','cogSharpness'], ['Fatigue /10','fatigue'],
    ['Physical effort /10','physical'], ['Mental effort /10','mental'], ['Exercise', e => (e.exercise || []).join('; ')], ['Bedtime','bed'], ['Woke up','wake'],
    ['Hours in bed', nightHours], ['Interruptions','interruptions'], ['Mood on waking /5','mood'], ['Nap (minutes)','nap'], ['Headache on waking /10','headWake'], ['Headache midday /10','headMidday'], ['Headache evening /10','headEvening'],
    ['Headache triggers', e => (e.headTriggers || []).join('; ')], ['Congestion /10','congestion'],
    ['Crash', e => e.crash ? 'yes' : ''], ['Warning symptoms', e => e.redflag ? 'yes' : ''], ['Caffeine','caffeine'], ['Alcohol','alcohol'], ['Notes','note']];
  const cells = (e, list) => list.map(([, k]) => typeof k === 'function' ? k(e) : e[k]);

  $('hCsv').onclick = () => {
    const L = logs(), dates = Object.keys(L).sort(); if (!dates.length) return toast('Nothing to export');
    // Fields no longer asked for are still exported.
    const old = [['Physical readiness /5','physReady'], ['Minutes to fall asleep','onset'], ['Stress before bed /5','stressBed'], ['Last food','lastFood'], ['Activity before bed','activity'], ['Exercise time','oldExerciseTime']]
      .filter(([, k]) => dates.some(d => L[d][k]));
    const all = [...cols, ...old];
    csv('log', [['Date', ...all.map(c => c[0])], ...dates.map(d => [d, ...cells(L[d], all)])]);
  };
  $('eGp').onclick = () => {
    const L = logs(), days = garmin().days, from = ago(local(new Date()), 90); // every log entry, plus 90 days of Garmin data
    const dates = [...new Set([...Object.keys(L), ...Object.keys(days).filter(d => d >= from)])].sort();
    if (!dates.length) return toast('Nothing to export');
    csv('gp_summary', [['Date', ...cols.map(c => c[0]), 'Garmin resting HR (overnight)', 'Garmin resting HR (daytime estimate)', 'Garmin stress', 'Garmin Body Battery high', 'Garmin Body Battery low', 'Garmin HRV', 'Garmin sleep h', 'Garmin steps', 'Garmin activities'],
      ...dates.map(d => { const g = days[d] || {}; return [d, ...cells(L[d] || {}, cols), g.rhr, g.rhrDay, g.stress, g.bodyBattery, g.bodyBatteryLow, g.hrv, g.sleepHours, g.steps,
        (g.activities || []).map(a => `${a.sport} ${a.minutes}min HR${a.avgHr ?? '?'}`).join('; ')]; })]);
  };

  // ── Sync with a Google Sheet ──
  // The address is public; the key is not. It is entered once per device and never put in this file.
  const SYNC_URL = 'https://script.google.com/macros/s/AKfycbwZn5tcTqbrSoCcOILn_SAJfvgmn6LhqLofDljAOlVtckNJYd6h-6_Kr4_U42gSA_lC/exec';
  const SKEY = 'sync_key_v1', SENT = 'sync_sent_v1', FILES = { labs: 'labs_v1', garmin: GKEY };
  const fileTime = n => n === 'garmin' ? Date.parse(garmin().exported) || 0 : read('labs_time_v1', 0);
  let busy = false, again = false, note = '';
  function showSync() {
    const on = !!read(SKEY, ''), text = !SYNC_URL ? 'Saved on this device only' : note || (on ? 'Not synced yet' : 'Saved on this device only. Connect in Settings.');
    $('syncLine').textContent = text; $('syncInfo').textContent = text.replace(' Connect in Settings.', '');
    $('syncKey').hidden = on; $('syncNow').hidden = !on; $('syncBtn').textContent = on ? 'Disconnect' : 'Connect'; $('syncBtn').disabled = !SYNC_URL;
  }
  function connect(key) {
    if (key === read(SKEY, '')) return;
    if (key) write(SKEY, key); else localStorage.removeItem(SKEY);
    localStorage.removeItem(SENT); note = ''; showSync(); if (key) sync();
  }
  $('syncNow').onclick = () => sync();
  $('syncBtn').onclick = () => { if (read(SKEY, '')) { if (confirm('Stop syncing on this device? Entries stay here and in the Sheet.')) connect(''); }
    else if ($('syncKey').value.trim()) { connect($('syncKey').value.trim().replace(/^.*#key=/, '')); $('syncKey').value = ''; } };

  async function sync() {
    const key = read(SKEY, ''); if (!SYNC_URL || !key) return showSync();
    if (busy) { again = true; return; }
    busy = true; note = 'Syncing…'; showSync();
    try {
      const started = Date.now(), sent = read(SENT, { t: 0, files: {} }), L = read(KEY, {}), days = {}, files = {}, have = {};
      const all = logs(); Object.keys(all).forEach(d => { if (all[d].v !== 2 || !all[d]._t) L[d] = { ...all[d], v: 2, _t: times(all[d]) }; });
      write(KEY, L);
      Object.keys(L).forEach(d => { if (Math.max(L[d]._del || 0, ...Object.values(L[d]._t)) > sent.t || !sent.t) days[d] = L[d]; });
      Object.keys(FILES).forEach(n => { have[n] = fileTime(n); if (have[n] > (sent.files[n] || 0)) files[n] = { t: have[n], data: read(FILES[n], null) }; });
      const res = await fetch(SYNC_URL, { method: 'POST', body: JSON.stringify({ key, days, files, have }), signal: AbortSignal.timeout?.(45000) });
      const r = await res.json();
      if (read(SKEY, '') !== key) return;
      if (!r.ok) { note = r.error === 'key' ? 'Sync key not accepted. Entries are saved on this device.' : 'Sync is busy. Entries are saved on this device.'; return; }
      const now = read(KEY, {}); // may have changed while waiting
      Object.keys(r.days).forEach(d => { now[d] = merge(now[d]?._t ? now[d] : {}, r.days[d]); });
      write(KEY, now);
      const got = n => r.files[n] && r.files[n].t > fileTime(n); // unless a newer one was loaded meanwhile
      if (got('garmin')) write(GKEY, r.files.garmin.data);
      if (got('labs')) { write('labs_v1', r.files.labs.data); write('labs_time_v1', r.files.labs.t); window.renderLabs?.(); }
      write(SENT, { t: started - 1, files: Object.fromEntries(Object.keys(FILES).map(n => [n, Math.max(sent.files[n] || 0, files[n]?.t || 0, r.files[n]?.t || 0)])) });
      note = `Synced ${new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`;
      if (!dirty) fill();
      render();
      if ($('view-history').classList.contains('active')) renderHistory();
      if ($('view-stats').classList.contains('active')) renderStats();
    } catch { note = 'Could not reach Google. Saved on this device; will retry.'; }
    finally { busy = false; showSync(); if (again) { again = false; sync(); } }
  }
  window.addEventListener('online', sync);
  window.syncLog = sync;

  const accept = data => { if (!data?.days) throw new Error('not a Garmin export'); write(GKEY, data); render(); renderHistoryCharts(); };
  $('eImport').onchange = async ev => {
    try { accept(JSON.parse(await ev.target.files[0].text())); toast('Garmin data loaded'); sync(); }
    catch { toast('Could not read that file'); }
    ev.target.value = '';
  };

  $('eDate').value = local(new Date());
  fill(); render(); showSync();
  const readHash = () => { const k = new URLSearchParams(location.hash.slice(1)).get('key'); if (k) connect(k); };
  window.addEventListener('hashchange', readHash); readHash();
  let day = local(new Date());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    sync();
    const now = local(new Date()); if (now === day) return; // left open overnight: move on to the new day
    if (!dirty && $('eDate').value === day) { $('eDate').value = now; fill(); }
    day = now; render();
  });
  window.renderLog = render; window.renderHistory = renderHistory; window.renderStats = renderStats;
  // When served from your Mac, pick up garmin.json automatically.
  fetch('garmin.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => { if (d && Date.parse(d.exported) > fileTime('garmin')) accept(d); }).catch(() => {}).then(sync);
})();
