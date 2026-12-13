// Community map: every outpost and every pin from a public schlep, on one Google Map, with a
// list beside it and a KML download that imports straight into Google My Maps (one layer per kind).
// Uses the same backend as the app (Live or Demo, whichever the visitor last chose).
/* global google */
import { world, call, fallbackToDemo, isPrivate, OUTPOST_KINDS, PIN_CATEGORIES } from './api.js';

const CFG = window.SCHLEP_CONFIG || {};
const $ = (q, el = document) => el.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SITE = 'https://www.schlepping.earth/';

// One entry per layer: label, map colour, a KML icon Google already hosts.
const TYPES = {
  shop: { group: 'Outposts', label: 'Bag & gear shops', color: '#b46cff', kml: 'shopping' },
  repair: { group: 'Outposts', label: 'Repair shops', color: '#ff8a3d', kml: 'mechanic' },
  storage: { group: 'Outposts', label: 'Luggage storage', color: '#3dd6c6', kml: 'parking_lot' },
  restaurant: { group: 'Pins', label: 'Restaurants', color: '#ff5d7a', kml: 'dining' },
  cafe: { group: 'Pins', label: 'Cafés', color: '#e0b25b', kml: 'coffee' },
  fun: { group: 'Pins', label: 'Fun', color: '#5b9dff', kml: 'star' },
  store: { group: 'Pins', label: 'Stores', color: '#9bd35a', kml: 'shopping' },
  pin: { group: 'Pins', label: 'Other pins', color: '#c9c9c9', kml: 'placemark_circle' },
};
const state = { off: new Set(), q: '', hot: null };
let places = [], map = null, info = null, markers = new Map();

const ok = (v) => v !== '' && v != null && isFinite(v);
function collect() {
  const S = new Map(world.schlepers.map((s) => [s.id, s]));
  const pub = new Map(world.schleps.filter((x) => !isPrivate(x)).map((x) => [x.id, x]));
  const out = [];
  for (const o of world.outposts || []) {
    if (!ok(o.lat) || !ok(o.lng)) continue;
    const p = S.get(o.schleper_id) || {};
    out.push({ id: o.id, type: OUTPOST_KINDS.includes(o.kind) ? o.kind : 'shop', name: o.name, city: o.city || '', note: o.note || '', address: o.address || '', lat: +o.lat, lng: +o.lng, by: p.handle || '', votes: (world.scores || {})['outpost:' + o.id] || 0, phone: o.phone || '', website: o.website || '', notes: (world.outpostnotes || []).filter((n) => n.outpost_id === o.id).length });
  }
  for (const m of world.moments || []) {
    if (m.kind !== 'pin' || !ok(m.lat) || !ok(m.lng)) continue;
    const sc = pub.get(m.schlep_id); if (!sc) continue;
    const p = S.get(sc.schleper_id) || {};
    out.push({ id: m.id, type: PIN_CATEGORIES.includes(m.category) ? m.category : 'pin', name: m.title || m.place || 'Pin', city: String(m.place || '').split(' · ')[1] || '', note: m.note || '', address: '', lat: +m.lat, lng: +m.lng, by: p.handle || '', trip: sc.title || '', votes: (world.scores || {})['schlep:' + sc.id] || 0, verified: !!m.proof && m.proof_cc && m.proof_cc === m.pin_cc });
  }
  return out;
}
const visible = () => places.filter((x) => !state.off.has(x.type) && (!state.q || `${x.name} ${x.city} ${x.note} ${x.by}`.toLowerCase().includes(state.q)));
const gmaps = (x) => `https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}`;

function renderFilters() {
  const n = (k) => places.filter((x) => x.type === k).length;
  $('#cm-filters').innerHTML = ['Outposts', 'Pins'].map((g) => `<div class="cm-group"><div class="dlabel">${g}</div><div class="chips">${Object.entries(TYPES).filter(([k, v]) => v.group === g && n(k)).map(([k, v]) => `<button class="chip ${state.off.has(k) ? '' : 'active'}" data-k="${k}" aria-pressed="${!state.off.has(k)}"><i class="cm-dot" style="--c:${v.color}"></i>${esc(v.label)} <span class="mono">${n(k)}</span></button>`).join('')}</div></div>`).join('');
}
function renderList() {
  const list = visible().sort((a, b) => b.votes - a.votes || a.name.localeCompare(b.name));
  $('#cm-count').textContent = `${list.length} of ${places.length} places`;
  $('#cm-list').innerHTML = list.map((x) => { const T = TYPES[x.type];
    return `<div class="cm-row ${state.hot === x.id ? 'hot' : ''}" data-id="${esc(x.id)}" role="button" tabindex="0"><i class="cm-dot" style="--c:${T.color}"></i><span class="cm-body"><span class="cm-name">${esc(x.name)}</span><span class="mono dim">${esc(T.label)}${x.city ? ' · ' + esc(x.city) : ''}${x.verified ? ' · verified' : ''}</span>${x.note ? `<span class="dim cm-note">${esc(x.note)}</span>` : ''}${x.by ? `<span class="mono dim">@${esc(x.by)}${x.notes ? ` · ${x.notes} note${x.notes > 1 ? 's' : ''}` : ''}</span>` : ''}${x.phone || x.website ? `<span class="cm-contact mono">${x.phone ? `<a href="tel:${esc(x.phone.replace(/[^+0-9]/g, ''))}">${esc(x.phone)}</a>` : ''}${x.website ? `<a href="${esc(x.website)}" target="_blank" rel="noopener nofollow">${esc(x.website.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''))}</a>` : ''}</span>` : ''}</span></div>`; }).join('') || '<div class="empty">No places match.</div>';
  if (map) for (const [id, mk] of markers) mk.setMap(list.some((x) => x.id === id) ? map : null);
}
function infoHtml(x) {
  const T = TYPES[x.type];
  return `<div class="cm-info"><div class="cm-info-k" style="color:${T.color}">${esc(T.label)}</div><b>${esc(x.name)}</b>${x.city ? `<div>${esc(x.city)}</div>` : ''}${x.address ? `<div>${esc(x.address)}</div>` : ''}${x.note ? `<p>${esc(x.note)}</p>` : ''}${x.trip ? `<div class="dim">On “${esc(x.trip)}”</div>` : ''}${x.by ? `<div class="dim">Shared by @${esc(x.by)}</div>` : ''}<div class="cm-info-links">${x.phone ? `<a href="tel:${esc(x.phone.replace(/[^+0-9]/g, ''))}">Call ${esc(x.phone)}</a>` : ''}${x.website ? `<a href="${esc(x.website)}" target="_blank" rel="noopener nofollow">Website</a>` : ''}<a href="${gmaps(x)}" target="_blank" rel="noopener">Open in Google Maps</a></div></div>`;
}
function focus(id) {
  const x = places.find((q) => q.id === id); if (!x) return;
  state.hot = id; renderList();
  const row = $(`.cm-row[data-id="${CSS.escape(id)}"]`); if (row) row.scrollIntoView({ block: 'nearest' });
  if (map) { map.panTo({ lat: x.lat, lng: x.lng }); if (map.getZoom() < 12) map.setZoom(13); info.setContent(infoHtml(x)); info.open({ map, anchor: markers.get(id) }); }
}

async function startMap() {
  if (!CFG.MAPS_API_KEY) throw new Error('no key');
  await new Promise((resolve, reject) => {
    window.__cmReady = resolve; window.gm_authFailure = () => reject(new Error('key'));
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(CFG.MAPS_API_KEY)}&v=weekly&loading=async&callback=__cmReady`;
    s.async = true; s.onerror = reject; document.head.appendChild(s);
    setTimeout(() => reject(new Error('timeout')), 12000);
  });
  const { Map, InfoWindow } = await google.maps.importLibrary('maps');
  const { Marker } = await google.maps.importLibrary('marker');
  map = new Map($('#cm-map'), { center: { lat: 25, lng: 10 }, zoom: 2, minZoom: 2, gestureHandling: 'greedy', clickableIcons: false, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
  info = new InfoWindow();
  const outpostPath = 'M0 -7 L7 0 L0 7 L-7 0 Z';
  for (const x of places) {
    const T = TYPES[x.type], isOut = T.group === 'Outposts';
    const mk = new Marker({ position: { lat: x.lat, lng: x.lng }, map, title: x.name,
      icon: isOut ? { path: outpostPath, fillColor: T.color, fillOpacity: 1, strokeColor: '#0b0b0b', strokeWeight: 1.5, scale: 1.3 } : { path: google.maps.SymbolPath.CIRCLE, fillColor: T.color, fillOpacity: 1, strokeColor: '#0b0b0b', strokeWeight: 1.5, scale: 6 } });
    mk.addListener('click', () => focus(x.id));
    markers.set(x.id, mk);
  }
  if (places.length) { const b = new google.maps.LatLngBounds(); places.forEach((x) => b.extend({ lat: x.lat, lng: x.lng })); map.fitBounds(b, 40); }
  renderList();
}

// KML for Google My Maps: a folder (layer) per kind, a style per kind, a link back to Google Maps.
function kml() {
  const x = (s) => esc(s);
  const styles = Object.entries(TYPES).map(([k, v]) => { const c = v.color.slice(1); const abgr = 'ff' + c.slice(4, 6) + c.slice(2, 4) + c.slice(0, 2);
    return `<Style id="${k}"><IconStyle><color>${abgr}</color><scale>1.1</scale><Icon><href>https://maps.google.com/mapfiles/kml/shapes/${v.kml}.png</href></Icon></IconStyle></Style>`; }).join('');
  const folders = Object.entries(TYPES).map(([k, v]) => { const list = places.filter((p) => p.type === k); if (!list.length) return '';
    return `<Folder><name>${x(v.group + ' · ' + v.label)}</name>${list.map((p) => `<Placemark><name>${x(p.name)}</name><styleUrl>#${k}</styleUrl><description>${x([v.label, p.city, p.address, p.note, p.trip ? 'On “' + p.trip + '”' : '', p.phone ? 'Phone: ' + p.phone : '', p.website ? 'Website: ' + p.website : '', p.by ? 'Shared by @' + p.by + ' on Schlepping.Earth' : 'From Schlepping.Earth', gmaps(p)].filter(Boolean).join('\n'))}</description><ExtendedData><Data name="kind"><value>${x(v.label)}</value></Data><Data name="city"><value>${x(p.city)}</value></Data><Data name="shared_by"><value>${x(p.by ? '@' + p.by : '')}</value></Data><Data name="phone"><value>${x(p.phone || '')}</value></Data><Data name="website"><value>${x(p.website || '')}</value></Data></ExtendedData><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`).join('')}</Folder>`; }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Schlepping.Earth community map</name><description>${x('Outposts and pins shared by schleppers. ' + SITE)}</description>${styles}${folders}</Document></kml>`;
}
function download() {
  const blob = new Blob([kml()], { type: 'application/vnd.google-earth.kml+xml' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `schlepping-earth-community-map-${new Date().toISOString().slice(0, 10)}.kml`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

document.addEventListener('click', (e) => {
  const chip = e.target.closest('#cm-filters [data-k]');
  if (chip) { const k = chip.dataset.k; state.off.has(k) ? state.off.delete(k) : state.off.add(k); renderFilters(); renderList(); return; }
  if (e.target.closest('.cm-row a')) return;
  const row = e.target.closest('.cm-row'); if (row) focus(row.dataset.id);
});
document.addEventListener('keydown', (e) => { const row = e.target.closest && e.target.closest('.cm-row'); if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); focus(row.dataset.id); } });
$('#cm-q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); renderList(); });
$('#cm-kml').addEventListener('click', download);
$('#cm-help-btn').addEventListener('click', (e) => { const h = $('#cm-help'); h.hidden = !h.hidden; e.currentTarget.setAttribute('aria-expanded', String(!h.hidden)); });
try { const th = localStorage.getItem('schlep.theme'); if (th) document.documentElement.dataset.theme = th; } catch (e) { /* ignore */ }

(async () => {
  try { await call('world'); } catch (e) { fallbackToDemo(); await call('world'); }
  if (world.me) { const m = world.schlepers.find((s) => s.id === world.me); if (m && m.scheme) document.documentElement.dataset.scheme = m.scheme; }
  places = collect();
  renderFilters(); renderList();
  window.__community = { places, kml, state };
  try { await startMap(); } catch (e) { $('#cm-nomap').hidden = false; }
})();
