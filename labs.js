// Lab results. Shows what the lab reported, with the lab's own flags; no interpretation.
// Data comes from labs.json (private, never committed) or an imported file, kept in this browser.
(() => {
  const KEY = 'labs_v1', view = document.getElementById('view-labs');
  const FLAGS = { H: 'High', L: 'Low' };
  const el = (tag, text, css) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (css) e.style.cssText = css; return e; };
  const date = d => new Date(d + 'T12:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

  function result(r) {
    const s = el('span', r.value);
    if (r.flag) { const f = el('span', FLAGS[r.flag] || r.flag); f.className = 'pill lo'; f.style.marginLeft = '6px'; s.append(f); }
    return s;
  }

  function render() {
    const data = read();
    view.replaceChildren();
    if (!data) { const e = el('div', 'No lab results loaded.'); e.className = 'empty-state'; view.append(e); }
    (data?.panels || []).forEach(p => {
      const h = el('div', p.name); h.className = 'section-head'; view.append(h);
      if (p.note) view.append(el('p', p.note, 'font-size:0.75rem;color:var(--ink3);margin-bottom:4px'));
      p.tests.forEach(t => {
        const dates = Object.keys(t.results).sort().reverse(), row = el('div'); row.className = 'field'; row.style.alignItems = 'flex-start';
        const left = el('div'), right = el('div', null, 'text-align:right;font-size:0.9rem');
        left.append(el('div', t.name, 'font-size:0.85rem'), el('div', t.ref ? `Range ${t.ref} ${t.unit}` : `${t.unit}, no range given`, 'font-size:0.7rem;color:var(--ink3);margin-top:3px'));
        dates.forEach((d, i) => {
          const line = el('div', null, i ? 'font-size:0.72rem;color:var(--ink3);margin-top:3px' : '');
          const own = t.results[d].ref ? ` (range ${t.results[d].ref})` : ''; // set when a different lab's range applied
          line.append(result(t.results[d]), el('span', i ? `  ${date(d)}${own}` : '', 'white-space:pre-wrap'));
          right.append(line);
          if (!i) right.append(el('div', date(d), 'font-size:0.7rem;color:var(--ink3);margin-top:3px'));
        });
        row.append(left, right); view.append(row);
      });
    });
    if (data) view.append(el('p', 'High and Low are the lab\'s own flags, against the range it used at the time. Ask your GP what they mean for you.', 'font-size:0.75rem;color:var(--ink3);margin:1.25rem 0'));
    const label = el('label', 'Import lab file', 'display:inline-block;margin-top:8px'); label.className = 'export-btn';
    const input = el('input'); input.type = 'file'; input.accept = '.json'; input.hidden = true;
    input.onchange = async () => {
      try { accept(JSON.parse(await input.files[0].text())); toast('Lab results loaded'); } catch { toast('Could not read that file'); }
    };
    label.append(input); view.append(label);
  }

  function accept(data) {
    if (!Array.isArray(data?.panels) || !data.panels.every(p => Array.isArray(p.tests) && p.tests.every(t => t.results))) throw new Error('not a lab file');
    localStorage.setItem(KEY, JSON.stringify(data)); localStorage.setItem('labs_time_v1', Date.now()); render(); window.syncLog?.();
  }

  render(); window.renderLabs = render;
  // Take labs.json only when the file itself has changed, so it never overwrites newer synced results.
  fetch('labs.json', { cache: 'no-store' }).then(r => r.ok ? r.text() : null).then(t => {
    if (t && t !== localStorage.getItem('labs_file_v1')) { accept(JSON.parse(t)); localStorage.setItem('labs_file_v1', t); }
  }).catch(() => {});
})();
