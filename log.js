// Daily log, history and stats. Saved in this browser first, then synced to a Google Sheet if connected.
(() => {
  const KEY = 'energy_log_v1', OLD = 'sleep_log_v1', GKEY = 'garmin_v1';
  const $ = id => document.getElementById(id);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const local = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const ago = (date, n) => { const d = new Date(date + 'T12:00'); d.setDate(d.getDate() - n); return local(d); };
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const longDate = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  const garmin = () => read(GKEY, { days: {} });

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
  const num = ([k,l]) => `<div class="field"><label class="field-lbl" for="e_${k}">${l}</label><input type="number" inputmode="numeric" min="0" max="${k === 'interruptions' ? 20 : 10}" id="e_${k}"></div>`;
  const check = ([k,l]) => `<div class="field"><label class="field-lbl" style="flex-shrink:1" for="e_${k}">${l}</label><input type="checkbox" id="e_${k}"></div>`;
  const yn = ([k,l]) => `<div class="field"><span class="field-lbl">${l}</span><div class="yn-row" data-yn="${k}"><button type="button" class="yn-btn" data-v="yes">Yes</button><button type="button" class="yn-btn" data-v="no">No</button></div></div>`;
  const numKeys = ['fatigue','physical','mental','interruptions','congestion'], flagKeys = ['crash','redflag'];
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
    <div class="field" style="display:block"><label class="field-lbl" for="e_ex">Exercise</label>
      <div class="tag-box"><div id="exTags" class="tags"></div>
        <input type="text" id="e_ex" placeholder="e.g. a route or session" autocomplete="off" autocapitalize="sentences" role="combobox" aria-expanded="false" aria-controls="exList" aria-autocomplete="list">
        <div id="exList" class="tag-list" role="listbox" hidden></div></div></div>
    ${num(['physical','Physical effort (0-10)'])}${num(['mental','Mental effort (0-10)'])}
    <div class="section-head">Last night's sleep</div>
    <div class="field"><label class="field-lbl" for="e_bed">Bedtime</label><input type="time" id="e_bed"></div>
    <div class="field"><label class="field-lbl" for="e_wake">Woke up</label><input type="time" id="e_wake"></div>
    ${num(['interruptions','Interruptions'])}${star(['mood','Mood on waking'])}
    <div class="section-head">Symptoms</div>
    ${num(['congestion','Congestion / runny nose (0-10)'])}
    ${check(['crash','Crash / clearly worse than usual'])}${check(['redflag','Chest pain, fainting, palpitations or unusual breathlessness'])}
    <div class="section-head">Other</div>
    ${yn(['caffeine','Caffeine?'])}${yn(['alcohol','Alcohol?'])}
    <div class="field"><label class="field-lbl" for="e_note">Notes</label><input type="text" id="e_note" style="flex:1;min-width:0"></div>
    <button class="save-btn" id="eSave">Save</button>`;

  $('view-history').innerHTML = `
    <div class="history-bar"><h2>All entries</h2>
      <div style="display:flex;gap:8px"><button class="export-btn" id="hCsv">Export</button><button class="export-btn" id="eGp">GP summary</button></div></div>
    <div class="section-head">Crashes and the 2 days before</div><div id="eCrashes"></div>
    <div class="section-head">Every day</div><div id="historyList"></div>
    <div class="section-head">Sync</div><p class="field-lbl" id="syncInfo"></p>
    <div style="display:flex;gap:8px;margin-top:8px"><input type="text" id="syncKey" aria-label="Sync key" placeholder="Paste sync key" autocomplete="off" autocapitalize="off" spellcheck="false" style="flex:1;min-width:0">
      <button class="export-btn" id="syncBtn"></button></div>`;

  $('view-stats').innerHTML = `
    <div class="stats-grid" id="statsGrid"></div>
    <div class="corr-section"><h3>Time in bed vs. energy</h3><div id="corrCharts"></div></div>
    <div class="section-head">Garmin history</div>
    <select id="hRange" aria-label="Period shown"><option value="26">Last 6 months</option><option value="52">Last 12 months</option><option value="999">Everything</option></select>
    <div id="hCharts"></div>
    <p class="field-lbl" id="eGarmin" style="margin-top:1rem"></p>
    <label class="export-btn" style="display:inline-block;margin-top:8px">Import Garmin file<input type="file" id="eImport" accept=".json" hidden></label>`;

  const picked = {}; // star and yes/no answers
  let tags = [], dirty = false;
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

  // ── Exercise tags: anything saved before is suggested while typing ──
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const clean = s => s.replace(/\s+/g, ' ').trim();
  function knownTags() {
    const count = {}, L = logs();
    Object.keys(L).sort().reverse().forEach(d => (L[d].exercise || []).forEach(t => {
      const k = t.toLowerCase(); (count[k] ||= { name: t, n: 0 }).n++; }));
    return Object.values(count).sort((a, b) => b.n - a.n).map(t => t.name);
  }
  let options = [], at = 0;
  function addTag(name) {
    name = clean(name); if (!name) return;
    name = knownTags().find(t => same(t, name)) || name; // keep one spelling
    if (!tags.some(t => same(t, name))) { tags.push(name); dirty = true; }
    $('e_ex').value = ''; drawTags(); suggest();
  }
  function drawTags() {
    $('exTags').replaceChildren(...tags.map(t => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tag'; b.textContent = t + ' ✕'; b.setAttribute('aria-label', 'Remove ' + t);
      b.onclick = () => { tags = tags.filter(x => x !== t); dirty = true; drawTags(); }; return b; }));
  }
  function suggest() {
    const q = clean($('e_ex').value), low = q.toLowerCase(), box = $('exList');
    const hits = q ? knownTags().filter(t => t.toLowerCase().includes(low) && !tags.some(x => same(x, t))) : [];
    hits.sort((a, b) => b.toLowerCase().startsWith(low) - a.toLowerCase().startsWith(low));
    options = hits.slice(0, 6).map(t => ({ value: t, label: t }));
    if (q && ![...hits, ...tags].some(t => same(t, q))) options.push({ value: q, label: `Add "${q}"` });
    at = 0; drawList();
  }
  function drawList() {
    const box = $('exList'); box.hidden = !options.length; $('e_ex').setAttribute('aria-expanded', !!options.length);
    box.replaceChildren(...options.map((o, i) => {
      const d = document.createElement('div'); d.className = 'tag-opt' + (i === at ? ' on' : ''); d.id = 'exOpt' + i; d.textContent = o.label;
      d.setAttribute('role', 'option'); d.setAttribute('aria-selected', i === at);
      d.onpointerdown = ev => ev.preventDefault(); // keep the keyboard open
      d.onclick = () => { addTag(o.value); $('e_ex').focus(); }; return d; }));
    if (options.length) $('e_ex').setAttribute('aria-activedescendant', 'exOpt' + at); else $('e_ex').removeAttribute('aria-activedescendant');
  }
  $('e_ex').oninput = suggest;
  $('e_ex').onfocus = suggest;
  $('e_ex').onblur = () => { options = []; drawList(); };
  $('e_ex').onkeydown = ev => {
    if (ev.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
    if (step && options.length) { ev.preventDefault(); at = (at + step + options.length) % options.length; drawList(); }
    else if (ev.key === 'Enter' && options.length) { ev.preventDefault(); addTag(options[at].value); }
    else if (ev.key === ',') { ev.preventDefault(); addTag($('e_ex').value); }
    else if (ev.key === 'Escape') { options = []; drawList(); }
    else if (ev.key === 'Backspace' && !$('e_ex').value && tags.length) { tags.pop(); dirty = true; drawTags(); }
  };

  // Median of the previous 28 days; needs at least 7 readings.
  function baseline(days, date, key) {
    const v = [];
    for (let i = 1; i <= 28; i++) { const x = days[ago(date, i)]?.[key]; if (x) v.push(x); }
    if (v.length < 7) return null;
    v.sort((a,b) => a-b);
    return (v[Math.floor((v.length-1)/2)] + v[Math.ceil((v.length-1)/2)]) / 2;
  }

  // Only ever says rest, keep it light, or get help. It never says push.
  function status() {
    const today = local(new Date()), L = logs(), e = L[today], days = garmin().days, g = days[today] || {};
    if ([0,1,2].some(i => L[ago(today,i)]?.redflag))
      return ['Get medical care', 'You logged warning symptoms. Get seen today; call 000 if severe.'];
    const why = [], tired = e && e.fatigue !== '' && e.fatigue != null;
    if ([0,1,2].some(i => L[ago(today,i)]?.crash)) why.push('crash in the last 3 days');
    if (tired && e.fatigue >= 6) why.push('high fatigue');
    const base = baseline(days, today, 'rhr');
    if (base && g.rhr >= base + 5) why.push(`resting HR ${g.rhr} vs usual ${base}`);
    if (g.hrv && g.hrvLow && g.hrv < g.hrvLow) why.push('HRV below your range');
    if (why.length) return ['Rest', why.join(', ')];
    if (!tired) return ['Check in first', 'Add your fatigue score for today.'];
    return ['Keep it light', 'No warning signs logged. This does not rule out a delayed crash.'];
  }

  function render() {
    const [title, why] = status(), G = garmin();
    $('todayLabel').textContent = new Date().toLocaleDateString('en-AU', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    $('eStatus').innerHTML = `<div class="stat-val">${esc(title)}</div><div class="stat-sub">${esc(why)}</div>`;
    $('eGarmin').textContent = G.exported ? `Garmin data up to ${Object.keys(G.days).sort().pop() || '?'} (exported ${G.exported.replace('T',' ')})` : 'No Garmin data loaded.';
  }

  function fill() {
    const e = logs()[$('eDate').value] || {};
    [...numKeys, ...textKeys].forEach(k => $('e_'+k).value = e[k] ?? '');
    flagKeys.forEach(k => $('e_'+k).checked = !!e[k]);
    [...starKeys, ...ynKeys].forEach(k => picked[k] = e[k] || '');
    tags = [...(e.exercise || [])]; $('e_ex').value = ''; options = []; drawList(); drawTags(); paint(); dirty = false; shown = $('eDate').value;
    base = answers();
  }
  function answers() {
    const e = {};
    numKeys.forEach(k => { const v = $('e_'+k).value; e[k] = v === '' ? '' : Math.min(+$('e_'+k).max, Math.max(0, +v)); });
    flagKeys.forEach(k => e[k] = $('e_'+k).checked);
    textKeys.forEach(k => e[k] = $('e_'+k).value.trim());
    [...starKeys, ...ynKeys].forEach(k => e[k] = picked[k] || '');
    e.exercise = [...tags];
    return e;
  }
  let shown, base;
  function openDay(d) {
    if (dirty && !confirm('Leave this day without saving your changes?')) { $('eDate').value = shown; return false; }
    $('eDate').value = d; fill(); return true;
  }
  $('eDate').onchange = () => { if ($('eDate').value) openDay($('eDate').value); else $('eDate').value = shown; };

  $('eSave').onclick = () => {
    addTag($('e_ex').value); options = []; drawList(); // include text not yet turned into a tag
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

  // ── History ──
  function renderHistory() {
    const L = logs(), G = garmin(), dates = Object.keys(L).sort().reverse();
    const crashes = dates.filter(d => L[d].crash);
    $('eCrashes').innerHTML = crashes.map(d => `<div class="entry-card"><div><div class="entry-date">Crash: ${longDate(d)}</div>${
      [1,2].map(i => { const p = ago(d,i), e = L[p], acts = G.days[p]?.activities || [], h = e && nightHours(e);
        const bits = [e && `effort ${esc(e.physical === '' ? '?' : e.physical ?? '?')} body / ${esc(e.mental === '' ? '?' : e.mental ?? '?')} mind`, ...(e?.exercise || []).map(esc),
          h && `${h}h in bed`, esc(e?.note), ...acts.map(a => esc(`${a.sport} ${a.minutes} min`))].filter(Boolean);
        return `<div class="field-lbl">${longDate(p)}: ${bits.join('; ') || 'nothing logged'}</div>`; }).join('')
    }</div></div>`).join('') || '<p class="field-lbl">None logged.</p>';
    const tone = v => v >= 4 ? 'hi' : v >= 3 ? 'mid' : 'lo', has = v => v !== '' && v != null;
    $('historyList').innerHTML = dates.map(d => { const e = L[d], h = nightHours(e);
      const pill = (k, l) => e[k] ? `<span class="pill ${tone(e[k])}">${l} ${esc(e[k])}</span>` : '';
      return `<div class="entry-card"><div style="flex:1;min-width:0;cursor:pointer" data-open="${d}" role="button" tabindex="0" aria-label="Edit ${longDate(d)}">
        <div class="entry-date">${longDate(d)} ${d.slice(0,4)}</div><div class="entry-scores">
        ${e.redflag ? '<span class="pill lo">warning symptoms</span>' : ''}${e.crash ? '<span class="pill lo">crash</span>' : ''}
        ${has(e.fatigue) ? `<span class="pill ${e.fatigue >= 6 ? 'lo' : e.fatigue >= 3 ? 'mid' : 'hi'}">fatigue ${esc(e.fatigue)}/10</span>` : ''}
        ${pill('morningEnergy','AM')}${pill('afternoonEnergy','PM')}${pill('cogSharpness','sharp')}${pill('mood','mood')}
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
  function renderStats() {
    const E = Object.values(logs()), get = k => avg(E.map(e => e[k])), show = (v, unit) => v == null ? '—' : v + unit;
    $('statsGrid').innerHTML = E.length ? [[E.length, 'Days logged'], [E.filter(e => e.crash).length, 'Crashes'],
      [show(get('fatigue'), '/10'), 'Avg fatigue'], [show(get('morningEnergy'), '/5'), 'Avg morning energy'], [show(get('afternoonEnergy'), '/5'), 'Avg afternoon energy'],
      [show(get('cogSharpness'), '/5'), 'Avg sharpness'], [show(avg(E.map(nightHours)), 'h'), 'Avg time in bed'], [show(get('mood'), '/5'), 'Avg mood on waking']]
      .map(([v, l]) => `<div class="stat-card"><div class="stat-val">${v}</div><div class="stat-lbl">${l}</div></div>`).join('')
      : '<div class="empty-state" style="grid-column:1/-1">No entries yet.</div>';
    const slept = E.filter(nightHours);
    $('corrCharts').innerHTML = slept.length < 3 ? '<div style="font-size:0.78rem;color:var(--ink3)">Log at least 3 nights to compare.</div>'
      : [['morningEnergy','Morning energy'], ['afternoonEnergy','Afternoon energy'], ['cogSharpness','Mental sharpness'], ['mood','Mood on waking']].map(([k, l]) => {
        const by = {}; slept.filter(e => e[k]).forEach(e => (by[Math.floor(nightHours(e))] ||= []).push(e[k]));
        const rows = Object.keys(by).map(Number).sort((a,b) => a-b).map(h => { const a = avg(by[h]);
          return `<div class="corr-row"><div class="corr-lbl">${h}h in bed (n=${by[h].length})</div><div class="corr-bar-wrap"><div class="corr-bar" style="width:${a/5*100}%;background:var(--accent)"></div></div><div class="corr-val">${a}/5</div></div>`; }).join('');
        return rows && `<div style="margin-bottom:1.25rem"><div class="stat-lbl" style="margin-bottom:8px">${l}</div>${rows}</div>`; }).join('');
    renderHistoryCharts();
  }

  // ── Garmin history: weekly totals and averages, facts only, no targets ──
  const monday = d => ago(d, (new Date(d + 'T12:00').getDay() + 6) % 7);
  const mean = v => v.length ? v.reduce((a,b) => a+b, 0) / v.length : null;
  const short = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { day:'numeric', month:'short', year:'2-digit' });
  const n = (c, one, many) => `${c} ${c === 1 ? one : many}`;
  const metrics = [
    ['steps', 'Steps per day', 'bar', v => Math.round(v).toLocaleString('en-AU'), w => `${n(w.nSteps, 'day', 'days')} recorded`],
    ['mins', 'Activity minutes per week', 'bar', v => `${Math.round(v)} min`, w => n(w.nActs, 'activity', 'activities')],
    ['exHr', 'Average heart rate during activities', 'dot', v => `${Math.round(v)} bpm`, w => n(w.nActs, 'activity', 'activities')],
    ['sleep', 'Sleep per night', 'dot', v => `${v.toFixed(1)} h`, w => `${n(w.nSleep, 'night', 'nights')} recorded`],
    ['rhr', 'Resting heart rate', 'dot', v => `${Math.round(v)} bpm`, w => `${n(w.nRhr, 'day', 'days')} recorded`]];

  function weekly(days) {
    const dates = Object.keys(days).sort(); if (!dates.length) return [];
    const by = {}; dates.forEach(d => (by[monday(d)] ||= []).push(days[d]));
    const out = [], last = monday(dates[dates.length-1]);
    for (let w = monday(dates[0]); w <= last; w = ago(w, -7)) {
      const ds = by[w] || [], acts = ds.flatMap(d => d.activities || []);
      const vals = k => ds.map(d => d[k]).filter(v => v != null);
      const hr = acts.filter(a => a.avgHr && a.minutes), hrMin = hr.reduce((t,a) => t + a.minutes, 0);
      out.push({ week: w, steps: mean(vals('steps')), nSteps: vals('steps').length,
        mins: acts.length ? acts.reduce((t,a) => t + a.minutes, 0) : null, nActs: acts.length,
        exHr: hrMin ? hr.reduce((t,a) => t + a.avgHr * a.minutes, 0) / hrMin : null, // longer sessions count more
        sleep: mean(vals('sleepHours')), nSleep: vals('sleepHours').length, rhr: mean(vals('rhr')), nRhr: vals('rhr').length });
    }
    return out;
  }

  function niceScale(lo, hi) {
    if (lo === hi) hi = lo + 1;
    const raw = (hi - lo || 1) / 2, p = 10 ** Math.floor(Math.log10(raw)), step = [1,2,5,10].map(m => m*p).find(x => x >= raw);
    lo = Math.floor(lo / step) * step; const t = [lo]; while (t[t.length-1] < hi) t.push(+(t[t.length-1] + step).toFixed(6));
    return t;
  }

  function chart(box, weeks, [key, title, kind, fmt, count]) {
    const vals = weeks.map(w => w[key]).filter(v => v != null); if (vals.length < 3) return false; // too few to chart; still in the table
    const W = 480, H = 130, L = 46, R = 6, T = 8, B = 20, slot = (W-L-R) / weeks.length;
    const ticks = niceScale(kind === 'bar' ? 0 : Math.min(...vals), Math.max(...vals)), lo = ticks[0], hi = ticks[ticks.length-1];
    const x = i => L + slot * (i + .5), y = v => T + (H-T-B) * (1 - (v-lo) / (hi-lo));
    const axis = ticks.map(t => `<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--rule)"/><text x="${L-6}" y="${y(t)+3}" text-anchor="end">${t.toLocaleString('en-AU')}</text>`).join('');
    const every = Math.max(1, Math.ceil(weeks.length / 5));
    const months = weeks.map((w,i) => i % every === 0 && x(i) < W - 45 ? `<text x="${x(i)-slot/2}" y="${H-5}">${new Date(w.week+'T12:00').toLocaleDateString('en-AU',{month:'short',year:'2-digit'})}</text>` : '').join('');
    const bw = Math.min(24, Math.max(1.5, slot - 2)), r = Math.min(4, bw / 2);
    const marks = weeks.map((w,i) => { const v = w[key]; if (v == null) return '';
      if (kind === 'dot') return `<circle data-i="${i}" cx="${x(i)}" cy="${y(v)}" r="4" fill="var(--accent)" stroke="var(--paper)" stroke-width="1.5"/>`;
      const a = x(i)-bw/2, b = a+bw, top = y(v), base = y(0), q = Math.min(r, base-top);
      return `<path data-i="${i}" fill="var(--accent)" d="M${a} ${base}V${top+q}Q${a} ${top} ${a+q} ${top}H${b-q}Q${b} ${top} ${b} ${top+q}V${base}Z"/>`; }).join('');
    const el = document.createElement('div'); el.style.marginTop = '1.25rem';
    el.innerHTML = `<div class="stat-lbl" style="color:var(--ink2)">${title}</div><div class="stat-sub" aria-live="polite"></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" tabindex="0" role="img" aria-label="${title}, by week. Use left and right arrow keys to read values." style="display:block;touch-action:pan-y;font-size:10px;fill:var(--ink3)">${axis}${months}<line class="cur" y1="${T}" y2="${H-B}" stroke="var(--ink3)" visibility="hidden"/>${marks}</svg>`;
    box.append(el);
    const svg = el.querySelector('svg'), out = el.querySelector('.stat-sub'), cur = el.querySelector('.cur');
    let at = weeks.length - 1;
    const show = (i, line = true) => { at = Math.max(0, Math.min(weeks.length-1, i)); const w = weeks[at], v = w[key];
      out.textContent = `Week of ${short(w.week)}: ${v == null ? 'nothing recorded' : `${fmt(v)} (${count(w)})`}`;
      cur.setAttribute('x1', x(at)); cur.setAttribute('x2', x(at)); cur.setAttribute('visibility', line ? 'visible' : 'hidden'); };
    const move = e => { const b = svg.getBoundingClientRect(); show(Math.floor(((e.clientX-b.left) / b.width * W - L) / slot)); };
    svg.onpointermove = move; svg.onpointerdown = move; svg.onfocus = () => show(at);
    svg.onpointerleave = svg.onblur = () => show(weeks.length-1, false);
    svg.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(at + d); } };
    show(at, false);
    return true;
  }

  function renderHistoryCharts() {
    const box = $('hCharts'), weeks = weekly(garmin().days).slice(-$('hRange').value); box.innerHTML = '';
    if (!weeks.length) { box.innerHTML = '<p class="field-lbl" style="margin-top:8px">No Garmin data loaded.</p>'; return; }
    const missing = metrics.filter(m => !chart(box, weeks, m)).map(m => m[1].toLowerCase());
    const cell = (w, [k,,,fmt]) => `<td style="padding:4px 8px 4px 0">${w[k] == null ? '–' : fmt(w[k])}</td>`;
    box.insertAdjacentHTML('beforeend', `<p class="field-lbl" style="margin-top:1rem">A gap means nothing was recorded, not that nothing was done. Averages only use days the watch recorded, so check the day count. The latest week may be incomplete.${missing.length ? ` Not enough data in this period to chart: ${missing.join(', ')}.` : ''}</p>
      <details style="margin-top:8px;font-size:0.72rem"><summary>Show as a table</summary><div style="overflow-x:auto"><table style="white-space:nowrap;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums">
      <tr>${['Week of', 'Steps/day', 'Activity', 'Activity HR', 'Sleep', 'Resting HR'].map(h => `<th style="padding:4px 8px 4px 0">${h}</th>`).join('')}</tr>
      ${[...weeks].reverse().map(w => `<tr><td style="padding:4px 8px 4px 0">${short(w.week)}</td>${metrics.map(m => cell(w, m)).join('')}</tr>`).join('')}</table></div></details>`);
  }
  $('hRange').onchange = renderHistoryCharts;

  // ── Exports ──
  function csv(name, rows) {
    const text = rows.map(r => r.map(c => { let s = String(c ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g,'""')}"`; }).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'text/csv'}));
    a.download = `${name}_${local(new Date())}.csv`; a.click();
  }
  const cols = [['Morning energy /5','morningEnergy'], ['Afternoon energy /5','afternoonEnergy'], ['Sharpness /5','cogSharpness'], ['Fatigue /10','fatigue'],
    ['Physical effort /10','physical'], ['Mental effort /10','mental'], ['Exercise', e => (e.exercise || []).join('; ')], ['Bedtime','bed'], ['Woke up','wake'],
    ['Hours in bed', nightHours], ['Interruptions','interruptions'], ['Mood on waking /5','mood'], ['Congestion /10','congestion'],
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
    csv('gp_summary', [['Date', ...cols.map(c => c[0]), 'Garmin resting HR', 'Garmin HRV', 'Garmin sleep h', 'Garmin steps', 'Garmin activities'],
      ...dates.map(d => { const g = days[d] || {}; return [d, ...cells(L[d] || {}, cols), g.rhr, g.hrv, g.sleepHours, g.steps,
        (g.activities || []).map(a => `${a.sport} ${a.minutes}min HR${a.avgHr ?? '?'}`).join('; ')]; })]);
  };

  // ── Sync with a Google Sheet ──
  // The address is public; the key is not. It is entered once per device and never put in this file.
  const SYNC_URL = 'https://script.google.com/macros/s/AKfycbwZn5tcTqbrSoCcOILn_SAJfvgmn6LhqLofDljAOlVtckNJYd6h-6_Kr4_U42gSA_lC/exec';
  const SKEY = 'sync_key_v1', SENT = 'sync_sent_v1', FILES = { labs: 'labs_v1', garmin: GKEY };
  const fileTime = n => n === 'garmin' ? Date.parse(garmin().exported) || 0 : read('labs_time_v1', 0);
  let busy = false, again = false, note = '';
  function showSync() {
    const on = !!read(SKEY, ''), text = !SYNC_URL ? 'Saved on this device only' : note || (on ? 'Not synced yet' : 'Saved on this device only. Connect under History > Sync.');
    $('syncLine').textContent = text; $('syncInfo').textContent = text;
    $('syncKey').hidden = on; $('syncBtn').textContent = on ? 'Disconnect' : 'Connect'; $('syncBtn').disabled = !SYNC_URL;
  }
  function connect(key) {
    if (key === read(SKEY, '')) return;
    if (key) write(SKEY, key); else localStorage.removeItem(SKEY);
    localStorage.removeItem(SENT); note = ''; showSync(); if (key) sync();
  }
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
