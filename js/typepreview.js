// Typography preview. Add ?type=<key> to the address to try a pairing on the live site; a small bar at the
// bottom switches between them. Nothing here runs without that parameter, and nothing is saved.
const OPTIONS = {
  current: { name: 'Current', note: 'Space Grotesk + Space Mono' },
  bricolage: { name: 'Bricolage', note: 'Bricolage Grotesque + JetBrains Mono', css: 'family=Bricolage+Grotesque:opsz,wght@12..96,300..800&family=JetBrains+Mono:wght@400;500;700',
    sans: '"Bricolage Grotesque"', mono: '"JetBrains Mono"' },
  instrument: { name: 'Instrument', note: 'Instrument Sans + DM Mono', css: 'family=Instrument+Sans:wght@400;500;600;700&family=DM+Mono:wght@400;500',
    sans: '"Instrument Sans"', mono: '"DM Mono"' },
  figtree: { name: 'Figtree', note: 'Figtree + IBM Plex Mono', css: 'family=Figtree:wght@300..800&family=IBM+Plex+Mono:wght@400;500;700',
    sans: '"Figtree"', mono: '"IBM Plex Mono"' },
  fraunces: { name: 'Fraunces', note: 'Fraunces headings + DM Sans + DM Mono', css: 'family=Fraunces:opsz,wght,SOFT@9..144,400..700,50&family=DM+Sans:wght@300..700&family=DM+Mono:wght@400;500',
    sans: '"DM Sans"', mono: '"DM Mono"', display: '"Fraunces"' },
};
const key = new URLSearchParams(location.search).get('type');
if (key && OPTIONS[key]) {
  const o = OPTIONS[key], root = document.documentElement;
  if (o.css) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?' + o.css + '&display=swap'; document.head.appendChild(l); }
  if (o.sans) root.style.setProperty('--sans', o.sans + ', ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif');
  if (o.mono) root.style.setProperty('--mono', o.mono + ', ui-monospace, "SF Mono", Menlo, Consolas, monospace');
  const st = document.createElement('style');
  st.textContent = (o.display ? `h1, h2, dialog h2, .bagprof h2, #drawer h2, .ab-main h1 { font-family: ${o.display}, Georgia, serif !important; font-weight: 600; letter-spacing: -.01em; }` : '')
    + '#type-bar{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:200;display:flex;gap:2px;align-items:center;padding:4px;background:#111;border:1px solid #39ff14;font:12px/1 system-ui,sans-serif}'
    + '#type-bar a{color:#ddd;text-decoration:none;padding:7px 10px}#type-bar a.on{background:#39ff14;color:#06140a;font-weight:600}#type-bar a:hover{color:#fff}#type-bar a.on:hover{color:#06140a}#type-bar span{color:#888;padding:0 8px 0 6px}';
  document.head.appendChild(st);
  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('nav'); bar.id = 'type-bar'; bar.setAttribute('aria-label', 'Typography preview');
    const link = (k) => { const u = new URL(location.href); u.searchParams.set('type', k); return `<a href="${u.pathname + u.search}" class="${k === key ? 'on' : ''}" title="${OPTIONS[k].note}">${OPTIONS[k].name}</a>`; };
    const off = new URL(location.href); off.searchParams.delete('type');
    bar.innerHTML = '<span>Type</span>' + Object.keys(OPTIONS).map(link).join('') + `<a href="${off.pathname + off.search}" title="Close the preview">✕</a>`;
    document.body.appendChild(bar);
  });
}
