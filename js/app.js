/* global d3, google */
import { suggestModels, sameModel, capIn } from './modelkey.js';
import { world, call, cleanCondition, findBagPhotos, DEMO, CAN_GO_LIVE, setDemoMode, DEFAULT_CONFIG, DEFAULT_POINTS, fallbackToDemo, setToken, hasToken, demoSignIn, demoSignOut, resetDemo, isPrivate, OUTPOST_KINDS, PIN_CATEGORIES, DEMO_SWITCH_KEY, LOCAL, DEMO_FALLBACK, BAG_COLORS, MATERIALS, LINKISH, authCall, getToken, newPreview } from './api.js';
import { createGlobe, zoomForScale } from './globe.js';
import { createMap } from './map.js';
import { prepareBagPhoto } from './cutout.js';
import { photoGps } from './exif.js';
import { startPixelSave } from './saveanim.js';
import { startScanLoop } from './scanloop.js';
import { mountLogo } from './logo.js';
import { guessDetails } from './data/catalog.js';
import { sampleColor } from './data/seed.js';
import { searchCities, CITIES, airportCode } from './data/cities.js';
import { slug } from './data/catalog.js';
import { CATEGORIES } from './data/catalog.js';
import { LANGS, langInfo, flagFor, flagImg, fromBrowser, browserRegion, ccFromPlace, ccFromCountry, defaultLangFor, COUNTRIES } from './data/locales.js';
import { t, plural, getLang, setUiLang, onTranslated, onTranslating, contentFor, translationOn } from './i18n.js';

const CFG = window.SCHLEP_CONFIG || {};
const ENTER_FLAT = 5.6, EXIT_FLAT = 5.0;
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = (u) => (/^https:\/\//.test(u || '') || /^data:image\/(png|jpeg|webp);base64,/.test(u || '') || /^assets\/bags\/[a-z0-9._-]+$/.test(u || '') ? u : '');

const state = {
  openNotes: new Set(), noteDrafts: {}, tp: { trade: true, buy: true }, sel: null, hot: null, city: null, filter: null, tab: 'cities', okind: '', flat: false, theme: 'night', signedIn: false, orig: new Set() };
let globe, mapApi = null, logo = null;

/* ---------------- lookups ---------------- */
const by = (arr) => { const m = new Map(); arr.forEach((x) => m.set(x.id, x)); return m; };
let S, M, B, G, SAMPLE = new Set(); // schlepers, models, brands, bags by id; ids of sample items
function index() {
  S = by(world.schlepers); M = by(world.models); B = by(world.brands); G = by(world.bags); SAMPLE = new Set([...world.schlepers, ...world.bags, ...world.schleps].filter((x) => x.sample).map((x) => x.id));
  // Size and material belong to the bag model and are the same on every copy (older copies may still carry their own).
  for (const b of world.bags) { const m = M.get(b.model_id); if (!m) continue; if (m.material) b.material = m.material; if (m.capacity_l) b.capacity_l = m.capacity_l; }
  // Sample bags always get a colour, material and size, even from an older backend that doesn't send them.
  for (const b of world.bags) {
    if (!b.sample) continue;
    const m = M.get(b.model_id); if (!m) continue;
    const g = guessDetails(m.name, m.category, m.style_tags);
    if (!m.material) m.material = g.material; if (!m.capacity_l) m.capacity_l = g.capacity_l;
    if (!b.color) b.color = sampleColor(String(b.id).replace(/^demo_/, ''));
    if (!b.material) b.material = m.material; if (!b.capacity_l) b.capacity_l = m.capacity_l;
  }
}
const cfg = () => world.config || DEFAULT_CONFIG;
const me = () => (world.me ? S.get(world.me) : null);
const bagsOf = (sid) => world.bags.filter((b) => b.schleper_id === sid);
const schlepsOf = (sid) => world.schleps.filter((s) => s.schleper_id === sid).sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''));
const bagName = (bag) => { const m = M.get(bag.model_id); return m ? `${(B.get(m.brand_id) || {}).name || ''} ${m.name}`.trim() : t('Unknown bag'); };
const tagsOfModel = (m) => (m && m.style_tags ? m.style_tags.split(',').filter(Boolean) : []);
const score = (type, id) => world.scores[type + ':' + id] || 0;
const myVote = (type, id) => world.myVotes[type + ':' + id] || 0;
const follows = (a, b) => world.follows.some((f) => f.follower_id === a && f.followee_id === b);
const followers = (sid) => world.follows.filter((f) => f.followee_id === sid).length;
// A schlep is From → To, or From → stop → stop… for multi-city trips (stops JSON).
function stopsOf(s) {
  if (s.stops) { try { const v = typeof s.stops === 'string' ? JSON.parse(s.stops) : s.stops; if (Array.isArray(v) && v.length) return v.map((x) => ({ ...x, lat: Number(x.lat), lng: Number(x.lng) })); } catch (e) { /* fall through */ } }
  return [{ label: s.dest_city, lat: s.dest_lat, lng: s.dest_lng, start: s.start_date, end: s.end_date }];
}
function legsOf(s) {
  const pts = [[s.origin_lng, s.origin_lat], ...stopsOf(s).map((x) => [x.lng, x.lat])];
  return pts.slice(1).map((p, i) => [pts[i], p]);
}
const km = (s) => legsOf(s).reduce((n, [a, b]) => n + d3.geoDistance(a, b) * 6371, 0);
const fmtDay = (v) => { if (!v) return ''; const dt = new Date(v + 'T12:00:00'); return isNaN(dt) ? v : dt.toLocaleDateString(langTag(), { month: 'short', day: 'numeric' }); };
const routeText = (s, max = 4) => { const names = [s.origin_city, ...stopsOf(s).map((x) => x.label)].map(city); return names.length > max ? [...names.slice(0, max - 1), '…', names[names.length - 1]].join(' → ') : names.join(' → '); };

/* ---------------- points, levels, bag mileage ---------------- */
const sum = (arr, f) => arr.reduce((n, x) => n + (Number(f(x)) || 0), 0);
// Scoring rules come from the Points tab of the config sheet; everything is worked out from
// what's in the database, so changing a number there re-scores everyone.
const P = () => ({ ...DEFAULT_POINTS, ...(cfg().points || {}) });
const isVerifiedPin = (m) => m.kind === 'pin' && m.proof_cc && m.proof_cc === m.pin_cc;
const pinPts = (m) => (m.kind !== 'pin' ? 0 : isVerifiedPin(m) ? P().pin_verified : P().pin_unverified);
const repairPts = (r) => (safeImg(r.image_url) ? P().repair_with_photo : P().repair_no_photo);
const pinPoints = (schlepId) => sum(world.moments.filter((m) => m.schlep_id === schlepId), pinPts);
// Every way a schleper earned points, rule by rule.
// Only public schleps and bags score. withPrivate counts everything, to show what sharing would earn.
function pointsBreakdown(sid, withPrivate = false) {
  const ok = (x) => withPrivate || !isPrivate(x);
  const rules = P(), sch = world.schleps.filter((s) => s.schleper_id === sid && ok(s)), ids = new Set(sch.map((s) => s.id));
  const pins = world.moments.filter((m) => ids.has(m.schlep_id) && m.kind === 'pin');
  const verified = pins.filter(isVerifiedPin), countries = new Set(verified.map((m) => m.pin_cc));
  const bags = bagsOf(sid).filter(ok), bagIds = new Set(bags.map((b) => b.id));
  const fixes = (world.repairs || []).filter((r) => r.schleper_id === sid && bagIds.has(r.bag_id)), withPhoto = fixes.filter((r) => safeImg(r.image_url)).length;
  const outs = (world.outposts || []).filter((o) => o.schleper_id === sid);
  const upvotes = sum([...bags.map((b) => 'bag:' + b.id), ...sch.map((s) => 'schlep:' + s.id), ...outs.map((o) => 'outpost:' + o.id)], (k) => Math.max(0, world.scores[k] || 0));
  const kmTotal = sum(sch, km);
  // a note on someone else's outpost scores once per outpost
  const ownOut = new Set(outs.map((o) => o.id)), noted = new Set((world.outpostnotes || []).filter((n) => n.schleper_id === sid && !ownOut.has(n.outpost_id)).map((n) => n.outpost_id));
  return [
    ['pin_verified', verified.length], ['pin_unverified', pins.length - verified.length], ['new_country', countries.size],
    ['repair_with_photo', withPhoto], ['repair_no_photo', fixes.length - withPhoto], ['schlep_logged', sch.length],
    ['bag_added', bags.length], ['upvote_received', upvotes], ['per_100_km', Math.floor(kmTotal / 100)], ['outpost_added', outs.length], ['outpost_note', noted.size],
  ].map(([rule, n]) => ({ rule, n, each: rules[rule] || 0, pts: n * (rules[rule] || 0) }));
}
const schleperPoints = (sid) => sum(pointsBreakdown(sid), (x) => x.pts);
const privatePointsGap = (sid) => sum(pointsBreakdown(sid, true), (x) => x.pts) - schleperPoints(sid);
// Where each kind of point comes from, shown as a tooltip on its row in "How points work".
const RULE_HOW = {
  pin_verified: 'Open one of your schleps and tap "+ Note, pic, pin or date", then Pin. Share your location or add a photo taken there, and it counts as verified.',
  pin_unverified: 'Drop a pin on any schlep: from "+ Note, pic, pin or date" on the schlep, or with "Pins along the way" when you log it.',
  new_country: 'Your first verified pin in each country earns this bonus once.',
  repair_with_photo: 'In your trunk, tap "+ repair" on a bag and add a photo of the fix, with what happened and how you fixed it.',
  repair_no_photo: 'A repair logged on a bag without a photo.',
  schlep_logged: 'Tap "+ Log schlep" at the top and add where you went.',
  bag_added: 'Tap "+ Add bag" at the top to put a bag in your trunk.',
  upvote_received: 'Other schleppers voting up your bags, schleps and outposts. Downvotes cancel them out.',
  per_100_km: 'Distance across all your public schleps, every leg including the trip home.',
  outpost_added: 'Save a bag shop, repair shop or luggage storage from the Outposts tab or a city panel. Store pins on a schlep count too.',
  outpost_note: 'Add a note to an outpost someone else saved. Counts once per outpost.',
};
const RULE_LABEL = { pin_verified: 'Verified pins', pin_unverified: 'Other pins', new_country: 'New countries, verified', repair_with_photo: 'Repairs with a photo', repair_no_photo: 'Repairs without a photo', schlep_logged: 'Schleps logged', bag_added: 'Bags in the trunk', upvote_received: 'Upvotes received', per_100_km: 'Every 100 km', outpost_added: 'Outposts saved', outpost_note: 'Notes on outposts' };
// Top cities: every public schlep credits the cities it arrives in with the km of the leg that
// got there, the pins dropped nearest them, and any new-country bonus earned on those pins.
const cityKey = (label) => city(label).toLowerCase();
function cityTable() {
  const rules = P(), out = new Map(), firstCountry = new Set();
  const add = (label, lat, lng) => { const k = cityKey(label); if (!out.has(k)) out.set(k, { key: k, label, lat, lng, pts: 0, km: 0, schleps: new Set(), schlepers: new Set(), pins: 0 }); return out.get(k); };
  const pubSchleps = world.schleps.filter((s) => !isPrivate(s)).sort((a, b) => (a.start_date || a.created_at || '').localeCompare(b.start_date || b.created_at || ''));
  for (const s of pubSchleps) {
    const legs = legsOf(s), dests = stopsOf(s).filter((x) => !x.return);
    dests.forEach((d, i) => {
      const c = add(d.label, d.lat, d.lng), leg = legs[i];
      const dkm = leg ? d3.geoDistance(leg[0], leg[1]) * 6371 : 0;
      c.km += dkm; c.pts += (dkm / 100) * rules.per_100_km; c.schleps.add(s.id); c.schlepers.add(s.schleper_id);
    });
    for (const m of world.moments.filter((x) => x.schlep_id === s.id && x.kind === 'pin' && x.lat !== '' && x.lat != null)) {
      let best = null, bd = Infinity;
      for (const d of dests) { const dd = d3.geoDistance([d.lng, d.lat], [+m.lng, +m.lat]); if (dd < bd) { bd = dd; best = d; } }
      if (!best) continue;
      const c = add(best.label, best.lat, best.lng); c.pts += pinPts(m); c.pins++;
      const fk = s.schleper_id + '|' + m.pin_cc;
      if (isVerifiedPin(m) && m.pin_cc && !firstCountry.has(fk)) { firstCountry.add(fk); c.pts += rules.new_country; }
    }
  }
  return [...out.values()].map((c) => ({ ...c, pts: Math.round(c.pts) })).sort((a, b) => b.pts - a.pts);
}
// What's on screen: the Google map when it's showing, otherwise the globe. Zoomed all the way
// out, the whole world counts, so the lists don't churn while the globe idles and spins.
const zoomedIn = () => state.flat || (globe && globe.scale > (globe.refScale || globe.baseScale) * 1.5);
const inView = (lat, lng) => {
  if (lat === '' || lat == null || !isFinite(lat)) return false;
  if (!zoomedIn()) return true;
  return state.flat && mapApi ? mapApi.inView([+lng, +lat]) : globe.inView([+lng, +lat]);
};
const nearKm = (a, b) => d3.geoDistance([+a.lng, +a.lat], [+b.lng, +b.lat]) * 6371;
// Line icons (inherit the text colour), used instead of emoji so they match every scheme.
const ICO = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
// Bullets: the main glyphs are always drawn white (or black) on a solid circle, like subway line signs. The
// colour belongs to the glyph, not to the theme, so a schlep is the same orange everywhere.
const BULLET = { orange: ['#FF6319', '#fff'], yellow: ['#FCCC0A', '#111'], green: ['#00933C', '#fff'], red: ['#EE352E', '#fff'], blue: ['#0039A6', '#fff'], purple: ['#B933AD', '#fff'], lime: ['#6CBE45', '#111'], brown: ['#996633', '#fff'], grey: ['#808183', '#fff'] };
const BUL = (d, colour) => { const [bg, ink] = BULLET[colour]; return `<svg class="ico bul" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="${bg}"/><g transform="translate(12 12) scale(.62) translate(-12 -12)" style="color:${ink}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</g></svg>`; };
const ICONS = {
  // bag: a wheeled suitcase
  bag: BUL('<rect x="6" y="6.5" width="12" height="12.5" rx="2.5"/><path d="M9.5 6.5V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2.5"/><path d="M10 10v5.5M14 10v5.5"/><circle cx="9" cy="20.8" r="1"/><circle cx="15" cy="20.8" r="1"/>', 'blue'),
  // pin: a push pin
  pin: BUL('<g transform="rotate(35 12 12)"><path d="M9 2.5h6"/><path d="M10 2.5v4.5l-2.5 3.5h9L14 7V2.5"/><path d="M12 10.5V21"/></g>', 'yellow'),
  // outpost: a radio mast sending out its spot
  outpost: BUL('<path d="M12 9.5L8 21.5M12 9.5l4 12M9.3 17.6h5.4M10.4 14.2h3.2"/><circle cx="12" cy="7.4" r="1.5" fill="currentColor" stroke="none"/><path d="M8.4 4.4a4.6 4.6 0 0 0 0 6M15.6 4.4a4.6 4.6 0 0 1 0 6M5.6 2.2a8 8 0 0 0 0 10.4M18.4 2.2a8 8 0 0 1 0 10.4"/>', 'green'),
  // schlep: a globe with a flight arc over it (look 2)
  schlep: BUL('<circle cx="12" cy="13.5" r="7"/><path d="M5 13.5h14M12 6.5c-2.2 2-3.2 4.3-3.2 7s1 5 3.2 7c2.2-2 3.2-4.3 3.2-7s-1-5-3.2-7"/><path d="M3 8.5C6 3.5 15 2 21 5.5" stroke-dasharray="2 2.3"/><circle cx="21" cy="5.5" r="1.4" fill="currentColor" stroke="none"/>', 'orange'),
  shop: BUL('<path d="M4.5 8.5h15l-1.2 11.1a1.6 1.6 0 0 1-1.6 1.4H7.3a1.6 1.6 0 0 1-1.6-1.4z"/><path d="M8.5 11V7.2a3.5 3.5 0 0 1 7 0V11"/>', 'blue'),
  repair: BUL('<rect x="4" y="3.5" width="10" height="2.5" rx="1"/><rect x="4" y="18" width="10" height="2.5" rx="1"/><path d="M6 6v12M12 6v12M6 10l6-2M6 14l6-2M6 17.5l6-2"/><ellipse cx="19" cy="5.2" rx=".9" ry="1.6"/><path d="M19 7.6V19l-.6 1.8"/><path d="M12 8c2.6-.4 4.4-1.6 5.6-3"/>', 'orange'),
  storage: BUL('<rect x="4" y="7.5" width="16" height="12" rx="2"/><path d="M9.5 7.5V5.2a.7.7 0 0 1 .7-.7h3.6a.7.7 0 0 1 .7.7v2.3"/><path d="M8 7.5v12M16 7.5v12"/><path d="M7 21v-1.5M17 21v-1.5"/>', 'grey'),
  restaurant: BUL('<path d="M7 3v8a2 2 0 0 0 2 2v8"/><path d="M5 3v5a2 2 0 0 0 2 2M9 3v5a2 2 0 0 1-2 2"/><path d="M17 21V3c-2 1.5-3 4-3 7h3"/>', 'red'),
  cafe: BUL('<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5c0 1 1 1.5 1 2.5M12 3.5c0 1 1 1.5 1 2.5"/>', 'brown'),
  fun: BUL('<path d="M12 3.5l2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/>', 'purple'),
  store: BUL('<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v2a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0A2.7 2.7 0 0 1 4 11z"/><path d="M5.5 13v7h13v-7"/><path d="M10 20v-4h4v4"/>', 'lime'),
  sun: ICO('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>'),
  moon: ICO('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  matrix: ICO('<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/><path d="M12 6a6 6 0 1 1-6 6"/><path d="M12 2a10 10 0 0 1 10 10"/><path d="M2 12a10 10 0 0 0 10 10"/><circle cx="6" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="22" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="22" r="1.6" fill="currentColor" stroke="none"/>'),
  help: ICO('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.3 2.4c-.6.3-.9.8-.9 1.4v.4"/><path d="M12 17h.01"/>'),
};
// Add buttons show + and the icon; the label slides out on hover or focus (and is always there for screen readers).
const ibx = (icon, label) => `<span class="ib-ico" aria-hidden="true">+${icon}</span><span class="ib-txt">${esc(label)}</span>`;
const KIND = { shop: { label: 'Bag & gear shop', icon: ICONS.shop }, repair: { label: 'Repair shop', icon: ICONS.repair }, storage: { label: 'Luggage storage', icon: ICONS.storage } };
const PINCAT = { restaurant: { label: 'Restaurant', icon: ICONS.restaurant }, cafe: { label: 'Café', icon: ICONS.cafe }, fun: { label: 'Fun', icon: ICONS.fun }, store: { label: 'Store', icon: ICONS.store } };
function nearestCity(lat, lng) { let best = null, bd = Infinity; for (const c of CITIES) { const d = (c.lat - lat) ** 2 + ((c.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2; if (d < bd) { bd = d; best = c; } } return best; }
function levelOf(points) {
  const L = cfg().levels && cfg().levels.length ? cfg().levels : DEFAULT_CONFIG.levels;
  let cur = L[0], next = null;
  for (const l of L) { if (points >= l.min) cur = l; else { next = l; break; } }
  return { cur, next };
}
// A bag earns the km of every schlep it was carried on, the points of the pins on those schleps, and its repairs.
function bagStats(bag) {
  const trips = world.schleps.filter((s) => (s.bag_ids || '').split(',').includes(bag.id));
  const fixes = (world.repairs || []).filter((r) => r.bag_id === bag.id);
  const dist = sum(trips, km);
  // One bag score: distance carried + the pins on its trips + its repairs, all from the Points tab.
  return { km: dist, pts: Math.floor(dist / 100) * P().per_100_km + sum(trips, (s) => pinPoints(s.id)) + sum(fixes, repairPts), repairs: fixes.length, trips: trips.length };
}
const isVerified = isVerifiedPin;
const countryName = (cc) => (COUNTRIES.find((c) => c.cc === cc) || {}).name || cc;
// Passport-stamp mark for pins proven on the spot.
const STAMP = '<svg class="stamp" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="1.6 1.6"/><path d="M8.2 12.3l2.6 2.6 5-5.4"/></svg>';
// Rough country for a point from the built-in city list (demo mode only; the live backend asks Google).
function ccNear(lat, lng) {
  let best = null, bd = 1e9;
  for (const c of CITIES) { const d = d3.geoDistance([lng, lat], [c.lng, c.lat]); if (d < bd) { bd = d; best = c; } }
  return best && bd * 6371 < 600 ? best.cc : '';
}
const langTag = () => ({ iw: 'he', tl: 'fil', no: 'nb' }[getLang()] || getLang());
const fmtKm = (n) => Math.round(n).toLocaleString(langTag());
const fmtDates = (s) => [s.start_date, s.end_date].filter(Boolean).join(' → ');
const city = (label) => String(label || '').split(',')[0];
const ccOf = (s) => (s ? s.home_cc || ccFromPlace(s.home_city) : '');
const CAT = { backpack: 'backpack', 'travel pack': 'travel pack', daypack: 'daypack', duffel: 'duffel', roller: 'roller', tote: 'tote', messenger: 'messenger', briefcase: 'briefcase', sling: 'sling', other: 'other' };
const catName = (c) => (CAT[c] ? t(CAT[c]) : c || '');
// A to Z in the reader's language, with "other" kept last.
const categoriesAZ = () => [...CATEGORIES.filter((c) => c !== 'other').sort((a, b) => catName(a).localeCompare(catName(b), langTag())), 'other'];

function styleOf(sid) {
  const models = new Set(), brands = new Set(), tags = new Set();
  for (const b of bagsOf(sid)) { if (isPrivate(b)) continue; const m = M.get(b.model_id); if (!m) continue; models.add(m.id); brands.add(m.brand_id); tagsOfModel(m).forEach((x) => tags.add(x)); }
  return { models, brands, tags };
}
// Similarity: same exact model counts 3, same brand 1, each shared style tag 1.
function kindred(sid) {
  const mine = styleOf(sid), out = [];
  for (const o of world.schlepers) {
    if (o.id === sid) continue;
    const st = styleOf(o.id), why = []; let pts = 0;
    for (const id of st.models) if (mine.models.has(id)) { pts += 3; why.push({ t: 'model', v: id, label: t('Bag twin: {name}', { name: M.get(id).name }) }); }
    for (const id of st.brands) if (mine.brands.has(id)) { pts += 1; why.push({ t: 'brand', v: id, label: B.get(id).name }); }
    for (const x of st.tags) if (mine.tags.has(x)) { pts += 1; why.push({ t: 'tag', v: x, label: '#' + x }); }
    if (pts) out.push({ s: o, pts, why });
  }
  return out.sort((a, b) => b.pts - a.pts).slice(0, 6);
}
function matches(sid, f) {
  if (!f) return true;
  const st = styleOf(sid);
  return f.t === 'model' ? st.models.has(f.v) : f.t === 'brand' ? st.brands.has(f.v) : st.tags.has(f.v);
}
const filterLabel = (f) => (f.t === 'model' ? bagName({ model_id: f.v }) : f.t === 'brand' ? (B.get(f.v) || {}).name : '#' + f.v);

/* ---------------- other schlepers' words, auto-translated ---------------- */
const baseLang = (l) => String(l || '').split('-')[0];
// Shows a post in the reader's language with a caveat, or the original if it's already theirs.
function tx(type, id, field, text, authorId) {
  if (!text) return '';
  const plain = (s) => `<span dir="auto">${esc(s)}</span>`;
  const author = S.get(authorId);
  if (authorId && authorId === world.me) return plain(text);
  if (!cfg().translation) return plain(text);
  if (author && author.lang && baseLang(author.lang) === baseLang(getLang())) return plain(text);
  const tr = contentFor({ type, id, field }, text);
  if (!tr || tr.same) return plain(text);
  const k = `${type}:${id}:${field}`;
  if (state.orig.has(k)) return `${plain(text)}<button class="tr-note" data-act="flip-tr" data-k="${esc(k)}">${esc(t('Show translation'))}</button>`;
  return `${plain(tr.text)}<button class="tr-note" data-act="flip-tr" data-k="${esc(k)}" title="${esc(t('Machine translation. It may not say exactly what the schlepper meant.'))}">${esc(t('Translated by Google · Show original'))}</button>`;
}

/* ---------------- wireframe bag glyphs (placeholder when a bag has no photo) ---------------- */
const GLYPH = {
  backpack: '<path d="M16 22c0-8 4-12 8-12s8 4 8 12v16a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3z"/><path d="M20 10V8a4 4 0 0 1 8 0v2M19 28h10v8H19zM16 24h16"/>',
  duffel: '<rect x="6" y="18" width="36" height="20" rx="8"/><path d="M16 18c0-8 16-8 16 0M6 28h36M14 18v20M34 18v20"/>',
  roller: '<rect x="14" y="12" width="20" height="28" rx="2"/><path d="M20 12V5h8v7M19 18v16M24 18v16M29 18v16"/><circle cx="18" cy="43" r="2"/><circle cx="30" cy="43" r="2"/>',
  tote: '<path d="M10 20h28l-3 22H13z"/><path d="M17 20c0-12 14-12 14 0M10 26h28"/>',
  messenger: '<rect x="8" y="18" width="32" height="22" rx="3"/><path d="M8 26h32M4 40 14 8h20l10 32M22 30h4"/>',
};
const glyphFor = (cat) => GLYPH[{ 'travel pack': 'backpack', daypack: 'backpack', briefcase: 'messenger', sling: 'messenger', other: 'tote' }[cat] || cat] || GLYPH.tote;
// A bag with no picture shows its type as a bullet: one colour per type.
const GLYPH_KEY = (cat) => ({ 'travel pack': 'backpack', daypack: 'backpack', briefcase: 'messenger', sling: 'messenger', other: 'tote' }[cat] || (GLYPH[cat] ? cat : 'tote'));
// One colour per category, shared by the bullet, the matrix filter dots and the matrix lines.
const CAT_BULLET = { backpack: 'green', 'travel pack': 'brown', daypack: 'lime', duffel: 'orange', roller: 'blue', tote: 'yellow', messenger: 'purple', briefcase: 'grey', sling: 'red', other: 'grey' };
const glyphSvg = (cat) => { const [bg, ink] = BULLET[CAT_BULLET[cat] || 'grey']; return `<svg class="glyph-bul" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="${bg}"/><g transform="translate(24 24) scale(.6) translate(-24 -24)" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${glyphFor(cat)}</g></svg>`; };
// Broken catalog photos fall back to Brave's thumbnail, then to the outline glyph.
window.__schlepImgFail = (img) => {
  const next = img.dataset.thumb;
  if (next && img.src !== next) { img.src = next; img.dataset.thumb = ''; return; }
  const span = document.createElement('span'); span.innerHTML = glyphSvg(img.dataset.cat || ''); img.replaceWith(span.firstChild);
};
// Which picture stands for a bag. A studio shot is the top photo everywhere: the one for this bag's colour if there
// is one, else any studio shot of the model. Only when a model has none do other pictures show: a sample bag's
// linked shop photo, the catalog picture, then the schlepper's own photo. Own photos otherwise live in the bag
// profile's community section.
const shotFor = (modelId, color) => (world.studioshots || []).find((x) => x.model_id === modelId && x.color === color && safeImg(x.image_url));
const anyShot = (modelId) => (world.studioshots || []).find((x) => x.model_id === modelId && safeImg(x.image_url));
const ownPhoto = (b) => (b.image_credit ? '' : safeImg(b.image_url));
function bagPic(bag, withCredit = false) {
  const m = M.get(bag.model_id) || {}, mine = ownPhoto(bag), attrs = `data-cat="${esc(m.category || '')}" onerror="__schlepImgFail(this)" alt="${esc(bagName(bag))}" loading="lazy" referrerpolicy="no-referrer"`;
  const credit = (x) => (withCredit && x.image_credit ? `<a class="credit" data-act="noop" href="${esc(/^https?:\/\//.test(x.image_page || '') ? x.image_page : '#')}" target="_blank" rel="noopener noreferrer">${esc(t('photo: {source}', { source: x.image_credit }))}</a>` : '');
  const shot = shotFor(bag.model_id, bag.color) || anyShot(bag.model_id);
  if (shot) return `<img class="studio" src="${esc(safeImg(shot.image_url))}" ${attrs}>`;
  const shop = bag.image_credit ? safeImg(bag.image_url) : ''; // a sample bag's linked shop photo
  if (shop) return `<img class="catalog" src="${esc(shop)}" ${attrs}>${credit(bag)}`;
  const cu = safeImg(m.image_url);
  if (cu) return `<img class="catalog" src="${esc(cu)}" data-thumb="${esc(safeImg(m.image_thumb))}" ${attrs}>${credit(m)}`;
  if (mine) return `<img src="${esc(mine)}" ${attrs}>`;
  return `<span class="tinted" style="color:${tintOf(bag.color)}">${glyphSvg(m.category || '')}</span>`; // no photo: the outline, in the bag's colour
}
const avatar = (s) => { const u = safeImg(s.avatar_url); return `<div class="avatar">${u ? `<img src="${esc(u)}" alt="" referrerpolicy="no-referrer">` : esc((s.handle || '?')[0].toUpperCase())}</div>`; };
function voteHtml(type, id) {
  if (SAMPLE.has(id)) return `<div class="vote sample-vote" title="${esc(t('Sample, not votable'))}"><span>·</span></div>`;
  const v = myVote(type, id);
  return `<div class="vote"><button class="up ${v === 1 ? 'on' : ''}" data-act="vote" data-type="${type}" data-id="${esc(id)}" data-v="1" aria-label="${esc(t('Upvote'))}" aria-pressed="${v === 1}">▲</button><span>${score(type, id)}</span><button class="down ${v === -1 ? 'on' : ''}" data-act="vote" data-type="${type}" data-id="${esc(id)}" data-v="-1" aria-label="${esc(t('Downvote'))}" aria-pressed="${v === -1}">▼</button></div>`;
}
const chip = (ty, v, label, active) => `<button class="chip ${active ? 'active' : ''}" data-act="filter" data-t="${ty}" data-v="${esc(v)}" title="${esc(t('Show schleppers who carry this'))}">${esc(label)}</button>`;
function modelChips(m) {
  if (!m) return '';
  const b = B.get(m.brand_id);
  return `<div class="chips">${b ? chip('brand', b.id, b.name) : ''}${tagsOfModel(m).map((x) => chip('tag', x, '#' + x)).join('')}</div>`;
}

/* ---------------- globe / map layers ---------------- */
function layers() {
  const points = [], arcs = [], sel = state.sel && S.get(state.sel);
  const groups = new Map();
  for (const s of world.schlepers) {
    if (s.home_lat == null) continue;
    const key = s.home_lat.toFixed(1) + ',' + s.home_lng.toFixed(1);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  for (const [key, list] of groups) {
    const hasSel = sel && list.includes(sel), hit = list.filter((s) => matches(s.id, state.filter));
    const c = city(list[0].home_city);
    const shown = hasSel ? [sel] : list, rings = shown.flatMap((x) => bagsOf(x.id).map((b, i) => i)).slice(0, 6);
    points.push({ id: 'home:' + key, kind: 'home', lat: list[0].home_lat, lng: list[0].home_lng, r: 3.5 + 1.6 * Math.sqrt(list.length - 1), members: list.map((s) => s.id), rings,
      label: hasSel ? `@${sel.handle} · ${c}` : list.length > 1 ? `${c} · ${plural(list.length, '{n} schlepper', '{n} schleppers')}` : `@${list[0].handle} · ${c}`,
      selected: hasSel, showLabel: hasSel || (!!state.filter && hit.length > 0), dim: sel ? !hasSel : state.filter ? !hit.length : false });
  }
  if (sel) {
    const seen = new Set();
    for (const s of schlepsOf(sel.id)) {
      const hot = state.hot === s.id;
      legsOf(s).forEach(([a, b]) => arcs.push({ from: a, to: b, strong: true, hot }));
      for (const [cityLabel, lat, lng] of [...stopsOf(s).map((x) => [x.label, x.lat, x.lng]), [s.origin_city, s.origin_lat, s.origin_lng]]) {
        const k = lat.toFixed(1) + ',' + lng.toFixed(1);
        if (seen.has(k) || (Math.abs(lat - sel.home_lat) < 0.15 && Math.abs(lng - sel.home_lng) < 0.15)) continue;
        seen.add(k);
        points.push({ id: 'dest:' + s.id + k, kind: 'dest', lat, lng, r: 3.5, label: city(cityLabel), pick: true, schlep: s.id, showLabel: hot });
      }
    }
    if (state.hot) for (const m of world.moments) if (m.schlep_id === state.hot && m.lat != null) points.push({ id: 'pin:' + m.id, kind: 'pin', verified: isVerified(m), lat: m.lat, lng: m.lng, label: (isVerified(m) ? '✓ ' : '') + (m.title || m.place), showLabel: true, pick: true, schlep: state.hot });
  } else {
    for (const s of world.schleps) if (matches(s.schleper_id, state.filter)) legsOf(s).forEach(([a, b]) => arcs.push({ from: a, to: b }));
  }
  // Outposts: always on the map; labels show when zoomed in or when you're browsing them.
  for (const o of world.outposts || []) {
    if (o.lat === '' || o.lat == null) continue;
    const k = KIND[o.kind] || KIND.shop;
    points.push({ id: 'op:' + o.id, kind: 'outpost', lat: +o.lat, lng: +o.lng, label: o.name, pick: true, selected: state.hotOutpost === o.id, showLabel: state.hotOutpost ? state.hotOutpost === o.id : state.tab === 'outposts' && zoomedIn(), dim: !!sel && state.hotOutpost !== o.id });
  }
  return { points, arcs };
}

/* ---------------- rendering ---------------- */
function render() {
  index();
  if (!cfg().translation && getLang() !== 'en') setUiLang('en');
  const { points, arcs } = layers();
  globe.setData(points, arcs);
  if (mapApi) mapApi.setData(points, arcs);
  renderTop(); renderFeed(); renderDrawer(); renderStats();
  if (!$('#lang-pop').hidden) renderLangMenu(($('#lang-pop input') || {}).value || '');
}

function langButton() {
  const l = getLang(), cc = flagFor(l, ccOf(me()) || browserRegion());
  return `<button class="lang-btn" data-act="lang-menu" aria-haspopup="listbox" aria-expanded="${!$('#lang-pop').hidden}" title="${esc(t('Language'))}: ${esc(langInfo(l).name)}">${flagImg(cc)}<span>${esc(l.split('-')[0].toUpperCase())}</span></button>`;
}
// Colour scheme: ?scheme= in the URL (to preview), then the signed-in schleper's own choice,
// then this browser's last choice, then the config sheet's "scheme" setting.
const SCHEMES = ['tron', 'flight', 'canopy'];
function currentScheme() {
  let want = ''; try { want = new URLSearchParams(location.search).get('scheme') || ''; } catch (e) { /* ignore */ }
  const m = me(); let saved = ''; try { saved = localStorage.getItem('schlep.scheme') || ''; } catch (e) { /* ignore */ }
  for (const c of [state.schemePreview, want, m && m.scheme, saved, cfg().scheme]) { const v = String(c || '').toLowerCase().trim(); if (SCHEMES.includes(v)) return v; }
  return 'tron';
}
function applyScheme(force) {
  const want = force || currentScheme();
  if (force) { try { localStorage.setItem('schlep.scheme', force); } catch (e) { /* ignore */ } }
  if (document.documentElement.dataset.scheme === want) return;
  document.documentElement.dataset.scheme = want;
  if (globe) setTheme(state.theme);
  setFavicon();
}
// The tab icon follows the scheme: the bag in the logo colour on the scheme's background.
// Language loader: while UI text is being translated, a bar sweeps across the top of the page and
// a "Translating…" pill sits under the language button. It waits 150 ms so cached languages don't flash.
let busyTimer = null;
onTranslating((busy) => {
  clearTimeout(busyTimer);
  if (busy) busyTimer = setTimeout(() => {
    document.documentElement.classList.add('translating');
    const info = langInfo(getLang());
    $('#lang-busy').textContent = t('Translating to {lang}', { lang: info.name });
  }, 150);
  else document.documentElement.classList.remove('translating');
});
function setFavicon() {
  const cs = getComputedStyle(document.documentElement), c = cs.getPropertyValue('--c-logo').trim() || '#b26bff';
  const bg = { tron: '#07090a', flight: '#0b1020', canopy: '#12100c' }[document.documentElement.dataset.scheme] || '#07090a';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${bg}"/><g fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="M12.5 10.5c0-5 7-5 7 0"/><path d="M7 10.5h18v15a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 7 25.5z"/><rect x="8.6" y="13" width="6.4" height="12.6" rx="1"/><rect x="17" y="13" width="6.4" height="5.6" rx="1"/><rect x="17" y="20" width="6.4" height="5.6" rx="1"/></g></svg>`;
  const link = document.querySelector('link[rel="icon"]'); if (link) link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
}
// Tagline: translate it as written. If the translator has no word for "schlepping" and hands it
// back untouched, translate the "carrying" version instead. English always keeps "schlepping".
const carryVersion = (s) => String(s).replace(/schle?p+ing/gi, (w) => (w[0] === 'S' ? 'Carrying' : 'carrying'));
function taglineText(src) {
  if (baseLang(getLang()) === 'en') return src;
  const first = t(src);
  if (first === src) return src;                        // translation still loading
  return /schle?p+ing/i.test(first) ? t(carryVersion(src)) : first; // German "Schleppens" counts as translated
}
// Keep --top-h true whenever the header's height changes (fonts landing, buttons wrapping, phone rotation).
if (typeof ResizeObserver !== 'undefined') { let seen = 0; new ResizeObserver(() => { const t = $('#top'); if (!t) return; const h = t.getBoundingClientRect().bottom | 0; if (h !== seen) { seen = h; fitSearch(); } }).observe(document.getElementById('top') || document.documentElement); }
// The search box sits centred in the header, unless the buttons (long in some languages) would
// run into it; then it takes the space between the logo and the buttons instead.
function fitSearch() {
  const top = $('#top'), q = $('#top .search'), acts = $('#actions'), brand = $('#top .brandbox');
  if (!top || !q || !acts) return;
  fitTabletRow();
  top.classList.remove('search-inline');
  if ($('#view-toggle')) $('#view-toggle').style.marginRight = ''; // measure from the resting layout
  if (window.innerWidth < 1000) centerToggle();
  const topH = (top.getBoundingClientRect().bottom | 0) + 'px';
  if (document.documentElement.style.getPropertyValue('--top-h') !== topH) { document.documentElement.style.setProperty('--top-h', topH); if (globe && globe.resize) globe.resize(); } // the globe is centred under the header
  if (window.innerWidth < 1000) return;
  const vt = $('#view-toggle'), a = q.getBoundingClientRect(), c = brand.getBoundingClientRect();
  const b = { left: Math.min(acts.getBoundingClientRect().left, vt ? vt.getBoundingClientRect().left : Infinity) };
  if (a.right + 12 > b.left || a.left - 12 < c.right) top.classList.add('search-inline');
  centerToggle();
}
// 601–999px: logo, switch and buttons share one row. Tighten in steps until the buttons stop wrapping under the logo.
function fitTabletRow() {
  const top = $('#top'), acts = $('#actions'), brand = $('#top .brandbox'), vt = $('#view-toggle');
  if (!top || !acts || !brand) return;
  top.classList.remove('t-icons', 't-mark');
  if (window.innerWidth <= 600 || window.innerWidth >= 1000) return;
  const fits = () => { const b = brand.getBoundingClientRect(), a = acts.getBoundingClientRect(), v = vt ? vt.getBoundingClientRect() : a; return a.top < b.bottom && v.top < b.bottom && a.right <= window.innerWidth + 1; };
  if (fits()) return;
  top.classList.add('t-icons'); if (fits()) return;
  top.classList.add('t-mark');
}
// Globe/Matrix sits halfway between the search bar and the buttons on the right.
function centerToggle() {
  const vt = $('#view-toggle'), q = $('#top .search'), acts = $('#actions');
  if (!vt || !q || !acts) return;
  vt.style.marginRight = '';
  if (window.innerWidth < 1000) return;
  // measure, then nudge until the space on each side matches (the search can shift as the toggle moves)
  let m = 0;
  for (let i = 0; i < 3; i++) {
    const v = vt.getBoundingClientRect(), d = (v.left - q.getBoundingClientRect().right) - (acts.getBoundingClientRect().left - v.right);
    if (Math.abs(d) < 1) break;
    m = Math.max(0, m + d / 2); vt.style.marginRight = m + 'px';
  }
}
window.addEventListener('resize', () => fitSearch());
// Phone: the header is one row; everything but the Globe/Matrix switch lives behind the menu button.
function setMenu(open) { document.documentElement.classList.toggle('menu-open', open); const mb = $('#menu-btn'); if (mb) mb.setAttribute('aria-expanded', String(open)); }
document.addEventListener('click', (e) => {
  if (e.target.closest('#menu-btn')) { setMenu(!document.documentElement.classList.contains('menu-open')); return; }
  if (document.documentElement.classList.contains('menu-open') && (!e.target.closest('#actions') || e.target.closest('#actions button'))) setMenu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
// widths change when the fonts arrive or labels translate, so re-centre the Globe/Matrix switch then too
if (window.ResizeObserver) { const ro = new ResizeObserver(() => centerToggle()); ['#view-toggle', '#actions', '#top .search'].forEach((q) => { const el = document.querySelector(q); if (el) ro.observe(el); }); }
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitSearch());
if (document.fonts) document.fonts.ready.then(() => fitSearch());
// Top lists (phones and tablets): the button shows when the lists are open, and a red ✕ on the panel closes them.
function syncFeedBtn() {
  const on = document.body.classList.contains('feed-open');
  document.querySelectorAll('[data-act="toggle-feed"]').forEach((b) => { if (b.classList.contains('feed-x')) return; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  let x = document.querySelector('.feed-x');
  if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'feed-x'; x.dataset.act = 'toggle-feed'; x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; document.body.appendChild(x); }
  x.setAttribute('aria-label', t('Close top lists')); x.title = t('Close top lists');
}
function renderTop() {
  applyScheme();
  const m = me(), a = [];
  a.push(`<button class="only-mobile" data-act="toggle-feed">${esc(t('Top lists'))}</button>`);
  if (m) a.push(`<button data-act="my-trunk">${esc(t('My trunk'))}</button><button class="ghost" data-act="sign-out" title="${esc(t('Sign out'))}" aria-label="${esc(t('Sign out'))}">⏻</button>`);
  else if (state.signedIn) a.push(`<button class="primary" data-act="edit-profile">${esc(t('Set your home base'))}</button><button class="ghost" data-act="sign-out" title="${esc(t('Sign out'))}" aria-label="${esc(t('Sign out'))}">⏻</button>`);
  else a.push(`<button class="primary" data-act="sign-in">${esc(LOCAL ? t('Try it as a schlepper') : t('Sign in'))}</button>`);
  const toLight = state.theme === 'night', themeLabel = toLight ? t('Switch to light mode') : t('Switch to dark mode');
  // The light/dark switch sits in the header, right of the sign-out (power) button.
  a.push(`<button class="ghost theme-btn" data-act="theme" title="${esc(themeLabel)}" aria-label="${esc(themeLabel)}">${toLight ? ICONS.sun : ICONS.moon}</button>`);
  $('#theme-slot').innerHTML = '';
  if (cfg().translation) a.push(langButton());
  $('#actions').innerHTML = a.join('');
  syncFeedBtn();
  // Log schlep and Add bag sit on their own row, right under the language button.
  let qa = $('#quick-adds');
  if (!qa) { qa = document.createElement('div'); qa.id = 'quick-adds'; document.body.appendChild(qa); }
  qa.innerHTML = m ? `<button class="primary ib" data-act="add-schlep">${ibx(ICONS.schlep, t('Log schlep'))}</button><button class="primary ib" data-act="add-bag">${ibx(ICONS.bag, t('Add bag'))}</button><button class="primary ib" data-act="add-outpost">${ibx(ICONS.outpost, t('Add outpost'))}</button>` : '';
  document.documentElement.classList.toggle('has-adds', !!m);
  requestAnimationFrame(fitSearch);
  renderViewToggle();
  $('#q').placeholder = t('Find a schlepper, brand, bag, tag or city');
  $('#q').setAttribute('aria-label', t('Search'));
  $('[data-act="zoom-in"]').setAttribute('aria-label', t('Zoom in'));
  $('[data-act="zoom-out"]').setAttribute('aria-label', t('Zoom out'));
  $('.wordmark').title = t('Back to the whole world');
  if ($('#menu-btn')) $('#menu-btn').setAttribute('aria-label', t('Menu'));
  $('#filter-chip').innerHTML = state.filter ? `<button class="chip active filter-on" data-act="clear-filter" aria-label="${esc(t('Clear filter'))}: ${esc(filterLabel(state.filter))}"><span class="lbl">${esc(filterLabel(state.filter))} ✕</span><span class="clr">${esc(t('Clear filter'))} ✕</span></button>` : '';
  const banner = $('#demo-banner');
  banner.hidden = !DEMO;
  if (LOCAL) banner.innerHTML = `${esc(t('Offline demo: sample schleppers only; changes stay in this browser.'))}<button data-act="reset-demo">${esc(t('Reset'))}</button>`;
  else if (DEMO) banner.innerHTML = `${esc(t('Demo: fictional sample schleppers are mixed in with real ones. Switch to Live to see real activity only.'))}`;
  // Demo / live switch (only offered when a live backend is configured).
  $('#tagline').textContent = cfg().tagline ? taglineText(cfg().tagline) : '';
  const ann = $('#announce');
  ann.hidden = !cfg().announcement;
  if (cfg().announcement) ann.textContent = t(cfg().announcement);
  const sw = $('#mode-switch');
  // Shown when the config sheet allows it, in demo mode, and always once this browser has used it,
  // so flipping to Live never strands you without a way back.
  let used = false; try { used = localStorage.getItem(DEMO_SWITCH_KEY) !== null; } catch (e) { /* ignore */ }
  sw.hidden = !CAN_GO_LIVE || LOCAL && !DEMO_FALLBACK || !(cfg().show_demo_switch || DEMO || used);
  sw.innerHTML = `<button class="${DEMO ? '' : 'on'}" data-act="mode" data-demo="0" aria-pressed="${!DEMO}">${esc(t('Live'))}</button><button class="${DEMO ? 'on' : ''}" data-act="mode" data-demo="1" aria-pressed="${DEMO}">${esc(t('Demo'))}</button>`;
}

function renderLangMenu(q = '') {
  const pop = $('#lang-pop'), home = ccOf(me()) || browserRegion(), cur = getLang();
  const query = q.trim().toLowerCase();
  const list = LANGS.filter((l) => !query || (l.name + ' ' + l.english + ' ' + l.code).toLowerCase().includes(query));
  // Languages spoken in the home country float to the top.
  const local = new Set(home ? LANGS.filter((l) => flagFor(l.code, home) === home).map((l) => l.code) : []);
  list.sort((a, b) => local.has(b.code) - local.has(a.code));
  $('.lang-list', pop).innerHTML = list.map((l) => `<button role="option" aria-selected="${l.code === cur}" class="${l.code === cur ? 'on' : ''}" data-act="set-lang" data-code="${l.code}">${flagImg(flagFor(l.code, home))}<span class="ln">${esc(l.name)}</span><span class="mono">${esc(l.english)}</span></button>`).join('') || `<div class="empty">${esc(t('No match'))}</div>`;
}
function openLangMenu() {
  const pop = $('#lang-pop');
  pop.innerHTML = `<input type="search" placeholder="${esc(t('Search languages'))}" aria-label="${esc(t('Search languages'))}"><div class="lang-list" role="listbox"></div><p class="note">${esc(t('App text and other schleppers’ posts are translated by Google.'))}</p>`;
  pop.hidden = false; renderLangMenu();
  const input = $('input', pop);
  input.addEventListener('input', () => renderLangMenu(input.value));
  input.focus();
  renderTop();
}
const closeLangMenu = () => { if (!$('#lang-pop').hidden) { $('#lang-pop').hidden = true; renderTop(); } };

function renderStats() {
  const total = world.schleps.reduce((n, s) => n + km(s), 0);
  $('#stats').innerHTML = `<b>${world.schlepers.length}</b> ${esc(t('schleppers'))} · <b>${world.bags.length}</b> ${esc(t('bags'))} · <b>${world.schleps.length}</b> ${esc(t('schleps'))} · <b>${fmtKm(total)}</b> ${esc(t('km schlepped'))}`;
  $('#legend').innerHTML = `<span><i class="sch"></i>${esc(t('Schleppers'))}</span><span class="lg-ico"><b class="lgi" style="color:var(--ink)">${ICONS.bag}</b>${esc(t('Bags'))}</span><span class="lg-ico"><b class="lgi" style="color:var(--c-schlep)">${ICONS.schlep}</b>${esc(t('Schleps'))}</span><span class="lg-ico"><b class="lgi" style="color:var(--c-pin)">${ICONS.pin}</b>${esc(t('Pins'))}</span><span class="lg-ico"><b class="lgi" style="color:var(--c-outpost)">${ICONS.outpost}</b>${esc(t('Outposts'))}</span><a class="about-link" href="about/">${esc(t('About'))}</a>`;
  $('#view-label').textContent = state.flat ? t('FLAT · GOOGLE MAPS') : t('GLOBE');
}

function renderFeed() {
  if (state.tab === 'leaders') state.tab = 'following';
  const tabs = [['cities', t('Top cities')], ['bags', t('Top bags')], ['people', t('Top schleppers')], ['following', t('Following')], ['choice', t('People’s choice')], ['outposts', t('Outposts')]];
  if (state.tab !== 'trading' && !tabs.some(([k]) => k === state.tab)) state.tab = 'cities';
  // Trading post: its own row under the tabs, with Trade and Buy switches on the right.
  const onOffer = world.bags.filter((b) => openTo(b) && S.has(b.schleper_id)), tpSw = (k, label) => `<button class="tp-switch ${state.tp[k] ? 'on' : ''}" role="switch" aria-checked="${state.tp[k]}" data-act="tp-toggle" data-k="${k}">${esc(label)}</button>`;
  let h = `<div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${state.tab === k}" class="${state.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}">${esc(l)}</button>`).join('')}<div class="tp-row ${state.tab === 'trading' ? 'on' : ''}"><button role="tab" aria-selected="${state.tab === 'trading'}" class="tp-tab ${state.tab === 'trading' ? 'on' : ''}" data-act="tab" data-tab="trading">${TRADE_ICO}${esc(t('Trading post'))}<span class="tp-n">${onOffer.length}</span></button>${tpSw('trade', t('Trade'))}${tpSw('buy', t('Buy'))}</div></div>`;
  const ok = (sid) => matches(sid, state.filter);
  const ptsCell = (n, label = t('pts')) => `<div class="pts"><b>${Number(n).toLocaleString(langTag())}</b><span class="mono">${esc(label)}</span></div>`;
  const where = () => `<div class="scope mono">${esc(zoomedIn() ? t('In view on the map') : t('Everywhere · zoom in to narrow this down'))}</div>`;
  const empty = (msg) => `<div class="empty">${esc(msg)}</div>`;
  if (state.tab === 'cities') {
    const rows = cityTable().filter((c) => !state.filter || [...c.schlepers].some(ok)).slice(0, 60);
    h += `<div class="scope mono">${esc(t('Ranked by points earned there: km arriving, pins and new countries'))}</div>`;
    h += rows.map((c, i) => { const cc = ccFromPlace(c.label); return `<div class="row click" data-act="open-city" data-key="${esc(c.key)}"><div class="rank">${i + 1}</div><div class="body"><div class="title">${cc ? flagImg(cc) + ' ' : ''}${esc(city(c.label))}</div><div class="mono">${esc(plural(c.schlepers.size, '{n} schlepper', '{n} schleppers'))} · ${esc(plural(c.schleps.size, '{n} schlep', '{n} schleps'))}${c.pins ? ' · ' + esc(plural(c.pins, '{n} pin', '{n} pins')) : ''}</div></div>${ptsCell(c.pts)}</div>`; }).join('') || empty(t('No schleps logged yet. Be the first.'));
  } else if (state.tab === 'bags') {
    const list = world.bags.filter((b) => ok(b.schleper_id) && !isPrivate(b)).map((b) => ({ b, st: bagStats(b) })).sort((x, y) => y.st.pts - x.st.pts || y.st.km - x.st.km).slice(0, 60);
    h += `<div class="scope mono">${esc(t('Bag score: km carried, pins on its trips and repairs'))}</div>`;
    h += list.map(({ b, st }, i) => { const p = S.get(b.schleper_id) || {}; return `<div class="row click" data-act="open-bag" data-id="${esc(b.model_id)}" title="${esc(t('See this bag'))}"><div class="rank">${i + 1}</div><div class="thumb">${bagPic(b)}</div><div class="body"><div class="title bagname">${esc(bagName(b))}</div><button class="ghost small mono" data-act="open-schleper" data-id="${esc(p.id)}">@${esc(p.handle)}</button><div class="mono">${fmtKm(st.km)} km${st.repairs ? ' · ' + esc(plural(st.repairs, '{n} repair', '{n} repairs')) : ''}</div></div>${ptsCell(st.pts)}</div>`; }).join('') || empty(t('No bags in any trunk yet.'));
  } else if (state.tab === 'following') {
    const m = me();
    if (!m) h += `<div class="empty">${esc(t('Follow schleppers to see what they’ve been up to: new bags, schleps, pins and repairs.'))}<div style="margin-top:12px"><button class="primary" data-act="sign-in">${esc(t('Sign in to follow'))}</button></div></div>`;
    else {
      const list = world.follows.filter((f) => f.follower_id === m.id && S.has(f.followee_id)).map((f) => ({ s: S.get(f.followee_id), last: lastAction(f.followee_id) }))
        .sort((a, b) => (b.last ? b.last.when : '').localeCompare(a.last ? a.last.when : ''));
      h += `<div class="scope mono">${esc(t('Schleppers you follow, latest first'))}</div>`;
      h += list.map(({ s: o, last }) => `<div class="row click ${state.sel === o.id ? 'hot' : ''}" data-act="open-schleper" data-id="${esc(o.id)}">${avatar(o)}<div class="body"><div class="title">${esc(o.display_name)}</div><div class="mono">@${esc(o.handle)} · ${esc(city(o.home_city))}</div>${last ? `<div class="act-line">${last.icon}<span>${esc(last.text)}</span>${last.when ? `<span class="mono when">${esc(ago(last.when))}</span>` : ''}</div>` : `<div class="dim">${esc(t('Nothing yet'))}</div>`}</div>${followBtn(o)}</div>`).join('');
      if (!list.length) {
        const kin = kindred(m.id).slice(0, 4);
        h += empty(t('You’re not following anyone yet.'));
        if (kin.length) h += `<div class="scope mono">${esc(t('Kindred schleppers you might follow'))}</div>` + kin.map(({ s: o }) => `<div class="row click" data-act="open-schleper" data-id="${esc(o.id)}">${avatar(o)}<div class="body"><div class="title">${esc(o.display_name)}</div><div class="mono">@${esc(o.handle)} · ${esc(city(o.home_city))}</div></div>${followBtn(o)}</div>`).join('');
      }
    }
  } else if (state.tab === 'choice') {
    const items = [...world.bags.filter((b) => !isPrivate(b) && ok(b.schleper_id)).map((b) => ({ type: 'bag', x: b })), ...world.schleps.filter((x) => !isPrivate(x) && ok(x.schleper_id)).map((x) => ({ type: 'schlep', x }))]
      .sort((a, b) => score(b.type, b.x.id) - score(a.type, a.x.id)).slice(0, 60);
    h += `<div class="scope mono">${esc(t('Voted up by schleppers. Tap ▲ or ▼ to weigh in.'))}</div>`;
    h += items.map(({ type, x }) => { const p = S.get(x.schleper_id) || {};
      return type === 'bag'
        ? `<div class="row">${voteHtml('bag', x.id)}<div class="thumb">${bagPic(x)}</div><div class="body"><span class="kind-tag">${ICONS.bag} ${esc(t('Bag'))}</span><div class="title bagname">${esc(bagName(x))}</div><button class="ghost small mono" data-act="open-schleper" data-id="${esc(p.id)}">@${esc(p.handle)}</button></div></div>`
        : `<div class="row click ${state.hot === x.id ? 'hot' : ''}" data-act="open-schlep" data-id="${esc(x.id)}">${voteHtml('schlep', x.id)}<div class="body"><span class="kind-tag">${ICONS.schlep} ${esc(t('Schlep'))}</span><div class="title">${tx('schlep', x.id, 'title', x.title, x.schleper_id)}</div><div class="dim">${esc(routeText(x))}</div><div class="mono">@${esc(p.handle)} · ${fmtKm(km(x))} km</div></div></div>`; }).join('') || empty(t('Nothing to vote on yet.'));
  } else if (state.tab === 'trading') {
    const want = (b) => { const v = openTo(b); return (state.tp.trade && (v === 'trade' || v === 'both')) || (state.tp.buy && (v === 'sell' || v === 'both')); };
    const list = onOffer.filter((b) => ok(b.schleper_id) && want(b)).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    h += `<div class="scope mono">${esc(!state.tp.trade && !state.tp.buy ? t('Turn on Trade or Buy to see bags') : state.tp.trade && state.tp.buy ? t('Bags open to trade or for sale') : state.tp.trade ? t('Bags open to trade') : t('Bags for sale'))}</div>`;
    h += list.map((b) => { const p = S.get(b.schleper_id) || {}, r = ratingOf(p.id);
      return `<div class="row click tp-item" data-act="open-bag" data-id="${esc(b.model_id)}"><div class="thumb">${bagPic(b)}</div><div class="body"><div class="title bagname">${esc(bagName(b))}</div><button class="ghost small mono" data-act="open-schleper" data-id="${esc(p.id)}">@${esc(p.handle)}${r ? ` · ★ ${r.all.toFixed(1)}` : ''}</button>${openBadge(b)}${condLine(b)}<div class="foot">${interestBtn(b)}</div></div>${openTo(b) !== 'trade' && b.asking_usd ? `<div class="pts"><b>${usd(b.asking_usd)}</b><span class="mono">${esc(t('obo'))}</span></div>` : ''}</div>`; }).join('')
      || empty(state.tp.trade || state.tp.buy ? t('Nothing on offer here yet. Mark one of your bags open to trade or sell.') : '');
  } else if (state.tab === 'outposts') {
    const list = (world.outposts || []).filter((o) => (!state.okind || o.kind === state.okind) && inView(o.lat, o.lng)).sort((a, b) => score('outpost', b.id) - score('outpost', a.id)).slice(0, 80);
    h += `<div class="okinds">${[['', '', t('All')], ...OUTPOST_KINDS.map((k) => [k, KIND[k].icon, t(KIND[k].label)])].map(([k, ic, l]) => `<button class="chip ${state.okind === k ? 'active' : ''}" data-act="okind" data-k="${k}">${ic}${esc(l)}</button>`).join('')}</div>`;
    h += `<div class="op-section"><div class="scope-row"><div class="scope mono">${esc(zoomedIn() ? t('Outposts in view') : t('All outposts · zoom in to narrow'))} ${opQ()} · <a class="cm-link" href="map/">${esc(t('Community map'))} ↗</a></div>${me() ? `<button class="small primary ib" data-act="add-outpost">${ibx(ICONS.outpost, t('Add outpost'))}</button>` : ''}</div>${OP_HELP()}</div>`;
    h += list.map(outpostRow).join('') || empty(zoomedIn() ? t('No outposts saved in this area yet.') : t('No outposts saved yet.'));
  } else {
    const onMap = state.peopleScope === 'map';
    const list = world.schlepers.filter((s) => ok(s.id) && (!onMap || inView(s.home_lat, s.home_lng))).map((s) => ({ s, p: schleperPoints(s.id) })).sort((a, b) => b.p - a.p).slice(0, 100);
    h += `<div class="scope-row"><div class="scope mono">${esc(onMap ? (zoomedIn() ? t('Based in the area on the map') : t('Everywhere · zoom in to narrow this down')) : t('Ranked by points, worldwide'))}</div><div class="seg scope-seg" role="group" aria-label="${esc(t('Where'))}"><button class="${onMap ? '' : 'on'}" data-act="people-scope" data-k="global" aria-pressed="${!onMap}">${esc(t('Global'))}</button><button class="${onMap ? 'on' : ''}" data-act="people-scope" data-k="map" aria-pressed="${onMap}">${esc(t('Map view'))}</button></div></div>`;
    h += list.map(({ s, p }, i) => `<div class="row click ${state.sel === s.id ? 'hot' : ''}" data-act="open-schleper" data-id="${esc(s.id)}"><div class="rank">${i + 1}</div>${avatar(s)}<div class="body"><div class="title">${esc(s.display_name)}</div><div class="mono">@${esc(s.handle)} · ${esc(city(s.home_city))}</div><div class="dim">${esc(plural(bagsOf(s.id).length, '{n} bag', '{n} bags'))} · ${esc(plural(schlepsOf(s.id).length, '{n} schlep', '{n} schleps'))}</div></div>${ptsCell(p)}</div>`).join('') || empty(zoomedIn() ? t('No schleppers are based in this area. Zoom out or pan around.') : t('No schleppers match.'));
  }
  $('#feed').innerHTML = h;
  state.feedSig = viewSig();
}
const OP_HELP = () => `<p class="op-help" hidden>${esc(t('Outposts are places schleppers save so others can find them: bag and gear shops, repair shops that fix zips, wheels and straps, and luggage storage. Vote the good ones up. Saving one earns {n} points.', { n: P().outpost_added }))}</p>`;
const opQ = () => `<button type="button" class="qmark" data-act="op-help" aria-expanded="false" title="${esc(t('What’s an outpost?'))}">?</button>`;
const outpostsOf = (sid) => (world.outposts || []).filter((o) => o.schleper_id === sid);
// Outpost notes: anyone signed in can add one. Bullets, italics and underline; no links. Most hearts first.
function noteHtml(body) {
  const inline = (x) => esc(x).replace(/__(.+?)__/g, '<u>$1</u>').replace(/\*(.+?)\*/g, '<em>$1</em>');
  const out = []; let list = [];
  const flush = () => { if (list.length) { out.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join('')}</ul>`); list = []; } };
  for (const line of String(body || '').split('\n')) {
    const m = line.match(/^\s*[-•*]\s+(.*)$/);
    if (m) list.push(m[1]); else { flush(); if (line.trim()) out.push(`<p>${inline(line)}</p>`); }
  }
  flush();
  return out.join('');
}
const HEART = ICO('<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>');
const notesOf = (oid) => (world.outpostnotes || []).filter((n) => n.outpost_id === oid).map((n) => ({ ...n, hearts: Math.max(0, world.scores['note:' + n.id] || 0) }))
  .sort((a, b) => b.hearts - a.hearts || String(b.created_at).localeCompare(String(a.created_at)));
function notesBlock(o) {
  const list = notesOf(o.id), open = state.openNotes.has(o.id), m = me();
  const head = `<button class="ghost notes-toggle" data-act="toggle-notes" data-id="${esc(o.id)}" aria-expanded="${open}">${esc(list.length ? t('Notes · {n}', { n: list.length }) : t('Add a note'))}<svg viewBox="0 0 8 12" width="6" height="9" aria-hidden="true"><path d="${open ? 'M1 4l3 3 3-3' : 'M2 1.5L6 6l-4 4.5'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  if (!open) return `<div class="notes" data-act="noop">${head}${list[0] ? `<div class="note-peek">${esc(String(list[0].body).replace(/[*_]|^\s*-\s+/gm, '').split('\n')[0])}</div>` : ''}</div>`;
  const rows = list.map((n) => { const a = S.get(n.schleper_id) || {}, mine = m && n.schleper_id === m.id, on = !!world.myVotes['note:' + n.id];
    return `<div class="note-item"><button class="heart ${on ? 'on' : ''}" data-act="heart-note" data-id="${esc(n.id)}" aria-pressed="${on}" ${mine ? 'disabled title="' + esc(t('Your note')) + '"' : `aria-label="${esc(t('Heart this note'))}"`}>${HEART}<span>${n.hearts}</span></button><div class="note-main"><div class="note-body">${noteHtml(n.body)}</div><div class="saved-by mono">${a.handle ? `<button class="ghost link" data-act="open-schleper" data-id="${esc(a.id)}">@${esc(a.handle)}</button>` : ''}${n.created_at ? ' · ' + esc(ago(n.created_at)) : ''}${mine ? ` · <button class="ghost link" data-act="delete-note" data-id="${esc(n.id)}">${esc(t('Delete'))}</button>` : ''}</div></div></div>`; }).join('');
  const draft = state.noteDrafts[o.id] || '';
  const composer = m ? `<div class="note-compose"><div class="note-tools" role="toolbar" aria-label="${esc(t('Formatting'))}"><button type="button" class="ghost" data-act="note-fmt" data-f="ul" data-id="${esc(o.id)}" title="${esc(t('Bulleted list'))}" aria-label="${esc(t('Bulleted list'))}">${ICO('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>')}</button><button type="button" class="ghost" data-act="note-fmt" data-f="i" data-id="${esc(o.id)}" title="${esc(t('Italic'))}" aria-label="${esc(t('Italic'))}"><em>I</em></button><button type="button" class="ghost" data-act="note-fmt" data-f="u" data-id="${esc(o.id)}" title="${esc(t('Underline'))}" aria-label="${esc(t('Underline'))}"><u>U</u></button><span class="mono dim note-hint">${esc(t('No links'))}</span></div><textarea class="note-input" data-id="${esc(o.id)}" maxlength="600" rows="3" placeholder="${esc(t('What should other schleppers know?'))}">${esc(draft)}</textarea><div class="note-actions"><span class="err note-err" role="alert"></span><button class="small primary" data-act="post-note" data-id="${esc(o.id)}">${esc(t('Post note'))}${o.schleper_id !== m.id && !list.some((n) => n.schleper_id === m.id) ? ` <span class="pts-tag">+${P().outpost_note || 0}</span>` : ''}</button></div></div>`
    : `<button class="small" data-act="sign-in">${esc(t('Sign in to add a note'))}</button>`;
  return `<div class="notes open" data-act="noop">${head}${rows}${composer}</div>`;
}
function contactLine(o) {
  const site = o.website ? String(o.website).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') : '';
  if (!o.phone && !site) return '';
  return `<div class="contact mono">${o.phone ? `<a href="tel:${esc(String(o.phone).replace(/[^+0-9]/g, ''))}" data-act="noop">${ICO('<path d="M5 3.5h3.2l1.5 4-2 1.3a10 10 0 0 0 5.5 5.5l1.3-2 4 1.5V17a2 2 0 0 1-2 2A15.5 15.5 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>')}${esc(o.phone)}</a>` : ''}${site ? `<a href="${esc(o.website)}" target="_blank" rel="noopener nofollow" data-act="noop">${ICO('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.4 3.7 5.2 3.7 8.5s-1.2 6.1-3.7 8.5c-2.5-2.4-3.7-5.2-3.7-8.5s1.2-6.1 3.7-8.5"/>')}${esc(site.length > 28 ? site.slice(0, 27) + '…' : site)}</a>` : ''}</div>`;
}
const outpostRow = (o) => { const p = S.get(o.schleper_id) || {}, k = KIND[o.kind] || KIND.shop;
  return `<div class="row click outpost-row ${state.hotOutpost === o.id ? 'hot' : ''}" data-act="fly-outpost" data-id="${esc(o.id)}" data-outpost="${esc(o.id)}">${voteHtml('outpost', o.id)}<div class="body"><span class="kind-tag">${k.icon} ${esc(t(k.label))}</span><button class="ghost title outpost-name" data-act="fly-outpost" data-id="${esc(o.id)}">${esc(o.name)}</button><div class="mono">${o.cc ? flagImg(o.cc) + ' ' : ''}${esc(city(o.city || ''))}</div>${p.handle ? `<div class="saved-by mono">${esc(t('Saved by'))} <button class="ghost link" data-act="open-schleper" data-id="${esc(p.id)}">@${esc(p.handle)}</button>${o.created_at ? ' · ' + esc(fmtDay(String(o.created_at).slice(0, 10))) : ''}</div>` : ''}${o.note ? `<div class="dim">${tx('outpost', o.id, 'note', o.note, o.schleper_id)}</div>` : ''}${contactLine(o)}${notesBlock(o)}${world.me && o.schleper_id === world.me ? `<button class="small" data-act="delete-outpost" data-id="${esc(o.id)}">${esc(t('Delete'))}</button>` : ''}</div></div>`; };
// The Schlepers and Outposts tabs follow the map; re-draw them only when what's in view changes.
function viewSig() {
  if (state.tab !== 'people' && state.tab !== 'outposts') return '';
  const ids = state.tab === 'people' ? world.schlepers.filter((s) => inView(s.home_lat, s.home_lng)).map((s) => s.id) : (world.outposts || []).filter((o) => inView(o.lat, o.lng)).map((o) => o.id);
  return (zoomedIn() ? 'z' : 'w') + ids.join(',');
}
setInterval(() => { if (globe && ((state.tab === 'people' && state.peopleScope === 'map') || state.tab === 'outposts') && viewSig() !== state.feedSig) renderFeed(); }, 900);

// The latest thing a schleper did, for the Following tab.
function lastAction(sid) {
  const ev = [], when = (...v) => v.find((x) => x) || '';
  for (const b of world.bags) if (b.schleper_id === sid && !isPrivate(b)) ev.push({ when: when(b.created_at), icon: ICONS.bag, text: t('Added a bag: {name}', { name: bagName(b) }) });
  for (const x of world.schleps) if (x.schleper_id === sid && !isPrivate(x)) ev.push({ when: when(x.created_at, x.start_date), icon: ICONS.schlep, text: t('Logged a schlep: {title}', { title: x.title || routeText(x) }) });
  const mineSch = new Set(world.schleps.filter((x) => x.schleper_id === sid && !isPrivate(x)).map((x) => x.id));
  for (const mo of world.moments || []) if (mineSch.has(mo.schlep_id)) ev.push({ when: when(mo.created_at, mo.date), icon: mo.kind === 'pin' ? ICONS.pin : ICONS.fun,
    text: mo.kind === 'pin' ? t('Dropped a pin: {place}', { place: mo.title || mo.place }) : mo.kind === 'pic' ? t('Added a picture') : mo.kind === 'note' ? t('Added a note') : t('Added a date') });
  for (const r of world.repairs || []) if (r.schleper_id === sid) ev.push({ when: when(r.created_at, r.date), icon: ICONS.repair, text: t('Logged a repair: {title}', { title: r.title || t('Repair') }) });
  for (const o of world.outposts || []) if (o.schleper_id === sid) ev.push({ when: when(o.created_at), icon: ICONS.outpost, text: t('Saved an outpost: {name}', { name: o.name }) });
  return ev.sort((a, b) => String(b.when).localeCompare(String(a.when)))[0] || null;
}
// "3 days ago" in the reader's language.
function ago(d) {
  const ms = Date.parse(String(d).length === 10 ? d + 'T12:00:00' : d); if (!isFinite(ms)) return '';
  const s = (ms - Date.now()) / 1000, rtf = new Intl.RelativeTimeFormat(langTag(), { numeric: 'auto' });
  for (const [u, n] of [['year', 31536e3], ['month', 2592e3], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
  return rtf.format(0, 'minute');
}
// A new account's votes are kept but only count once it has a bag or a schlep; say so once per visit.
let hinted = false;
function voteHint(ok) { if (ok && world.me && world.voteCounts === false && !hinted) { hinted = true; toast(t('Saved. Your votes start counting once you add a bag or log a schlep.')); } }
// Admin only: mark an account as a bot. It disappears for everyone else, and its votes and points with it.
const banBtn = (s) => (world.admin && s.id !== world.me && !SAMPLE.has(s.id) ? `<button class="small ban admin-act ${s.banned ? 'on' : ''}" data-act="set-banned" data-id="${esc(s.id)}" data-on="${s.banned ? '' : '1'}">${esc(s.banned ? t('Suspended · undo') : t('Mark as bot'))}</button>` : '');
function followBtn(s) {
  const m = me();
  if (m && m.id === s.id) return '';
  const on = m && follows(m.id, s.id);
  return `<button class="small ${on ? 'on' : ''}" data-act="follow" data-id="${esc(s.id)}" aria-pressed="${!!on}">${esc(on ? t('Following') : t('Follow'))}</button>`;
}

// On your own profile: what your private schleps and bags would add if you shared them.
function gapRow(sid) {
  if (world.me !== sid) return '';
  const gap = privatePointsGap(sid); if (gap <= 0) return '';
  const n = world.schleps.filter((x) => x.schleper_id === sid && isPrivate(x)).length + bagsOf(sid).filter(isPrivate).length;
  return `<tr class="gap"><td>🔒 ${esc(t('Private, not counted ({n} items)', { n }))}</td><td class="mono"></td><td class="mono">+${gap.toLocaleString(langTag())} ${esc(t('if shared'))}</td></tr>`;
}
// Public / private: a two-button switch in forms, and a lock toggle on your own cards.
const LOCK = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
function visibilityField(priv, what) {
  return `<div class="vis-field" data-what="${esc(what)}"><div class="seg vis" role="group" aria-label="${esc(t('Who can see it'))}">
    <button type="button" data-vis="0" class="${priv ? '' : 'on'}" aria-pressed="${!priv}">${esc(t('Public'))}</button>
    <button type="button" data-vis="1" class="${priv ? 'on' : ''}" aria-pressed="${!!priv}">${LOCK} ${esc(t('Private'))}</button></div>
    <input type="hidden" name="private" value="${priv ? '1' : ''}"><span class="hint vis-hint">${esc(priv ? t('Only you can see this {what}. It doesn’t earn points.', { what: t(what) }) : t('Everyone can see this {what}.', { what: t(what) }))}</span></div>`;
}
function wireVisibility(form, what) {
  form.querySelectorAll('.vis button').forEach((b) => b.addEventListener('click', () => {
    const priv = b.dataset.vis === '1';
    form.querySelectorAll('.vis button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    form.querySelector('[name=private]').value = priv ? '1' : '';
    form.querySelector('.vis-hint').textContent = priv ? t('Only you can see this {what}. It doesn’t earn points.', { what: t(what) }) : t('Everyone can see this {what}.', { what: t(what) });
  }));
}
// Open to trade / sell: two toggles on your own bags, a badge everyone sees.
const openTo = (b) => (isPrivate(b) ? '' : ['trade', 'sell', 'both'].includes(b.open_to) ? b.open_to : '');
const OPEN_LABEL = { trade: 'Open to trade', sell: 'Open to sell', both: 'Open to trade or sell' };
const TRADE_ICO = ICO('<path d="M4 8h14M14.5 4.5L18 8l-3.5 3.5"/><path d="M20 16H6M9.5 12.5L6 16l3.5 3.5"/>');
const SELL_ICO = ICO('<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.4"/>');
const openBadge = (b) => { const v = openTo(b); return v ? `<span class="open-badge ${v}" title="${esc(t(OPEN_LABEL[v]))}">${v === 'sell' ? SELL_ICO : TRADE_ICO}${esc(t(OPEN_LABEL[v]))}</span>` : ''; };
const openToggles = (b) => { const v = openTo(b), tr = v === 'trade' || v === 'both', se = v === 'sell' || v === 'both', dis = isPrivate(b) ? ` disabled title="${esc(t('Make the bag public first'))}"` : '';
  const nx = (a, c) => (a && c ? 'both' : a ? 'trade' : c ? 'sell' : '');
  return `<span class="open-toggles" role="group" aria-label="${esc(t('Open to'))}"><button class="small ${tr ? 'on' : ''}" data-act="set-open" data-id="${esc(b.id)}" data-v="${nx(!tr, se)}" aria-pressed="${tr}"${dis}>${TRADE_ICO}${esc(t('Trade'))}</button><button class="small sell ${se ? 'on' : ''}" data-act="set-open" data-id="${esc(b.id)}" data-v="${nx(tr, !se)}" aria-pressed="${se}"${dis}>${SELL_ICO}${esc(t('Sell'))}</button></span>`; };
// Condition of a bag on offer. All five are required before it can be marked open to trade or sell; funk, stains
// and repairs need a comment unless the answer is none / no.
const WEAR = ['Like new', 'Light', 'Moderate', 'Heavy', 'Beat up'], LIFE = [['long', 'Decades'], ['years', 'Years'], ['short', 'A season or two'], ['last', 'On its last legs']], LIFE_UI = [...LIFE].reverse();
const COND3 = {
  funk: { label: 'Funk factor', hint: 'What does it smell of?', opts: [['none', 'None'], ['faint', 'Faint'], ['strong', 'Funky']] },
  stains: { label: 'Permanent stains?', hint: 'Where, and how big?', opts: [[false, 'No'], [true, 'Yes']] },
  repairs: { label: 'Repairs?', hint: 'What was fixed?', opts: [[false, 'No'], [true, 'Yes']] },
};
const condOf = (b) => { try { const c = JSON.parse(b.condition || 'null'); if (!c || !c.wear) return null; if (c.funk === undefined) { c.funk = c.smell || 'none'; c.stains = !!c.stains; c.repairs = !!c.repairs; } return c; } catch (e) { return null; } };
const condLine = (b) => { const c = condOf(b); if (!c || !openTo(b)) return '';
  const life = (LIFE.find((q) => q[0] === c.life) || [])[1] || '', bit = (k, text) => `<span${c[k + '_note'] ? ` title="${esc(c[k + '_note'])}"` : ''}><i>${esc(t(COND3[k].label.replace('?', '')))}</i> ${esc(text)}</span>`;
  const notes = ['funk', 'stains', 'repairs'].filter((k) => c[k + '_note']).map((k) => `<div class="cond-note"><i>${esc(t(COND3[k].label.replace('?', '')))}:</i> ${esc(c[k + '_note'])}</div>`).join('');
  return `<div class="cond mono"><span><i>${esc(t('Wear'))}</i> ${esc(t(WEAR[c.wear - 1] || ''))}</span><span><i>${esc(t('Life left'))}</i> ${esc(t(life))}</span>${bit('funk', t((COND3.funk.opts.find((q) => q[0] === c.funk) || [])[1] || ''))}${bit('stains', t(c.stains ? 'Yes' : 'No'))}${bit('repairs', t(c.repairs ? 'Yes' : 'No'))}</div>${notes}`; };
// Suggested used price = price new x wear % x life % (both lists live in the config sheet's Settings tab).
const pctList = (k, d) => String(cfg()[k] || d).split(',').map((x) => Number(x) / 100);
function suggestPrice(newUsd, c) {
  if (!(newUsd > 0) || !c || !c.wear || !c.life) return 0;
  const w = pctList('used_wear_pct', '90,75,60,45,30')[c.wear - 1], l = pctList('used_life_pct', '100,95,85,65')[['long', 'years', 'short', 'last'].indexOf(c.life)];
  let v = newUsd * (w || 0.5) * (l || 1); if (c.stains) v *= 0.9; if (c.funk === 'strong') v *= 0.85; else if (c.funk === 'faint') v *= 0.95;
  return Math.max(1, Math.round(v / 5) * 5);
}
const usd = (n) => '$' + Number(n).toLocaleString(langTag());
const askLine = (b) => (openTo(b) && openTo(b) !== 'trade' && b.asking_usd ? `<div class="ask mono"><b>${usd(b.asking_usd)}</b> ${esc(t('or best offer'))}</div>` : '');
// "Available new": a shopping search for this exact bag. Plain links, so an affiliate script can convert them later.
const newQuery = (b) => { const m = M.get(b.model_id) || {}, br = B.get(m.brand_id) || {}; return `${br.name || ''} ${m.name || ''}${b.color && b.color !== 'multi' ? ' ' + b.color : ''}`.trim(); };
const newUrl = (b) => `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(newQuery(b))}`;
const findNew = (b) => { const q = newQuery(b); return q ? `<a class="find-new mono" href="${esc(newUrl(b))}" target="_blank" rel="noopener sponsored" data-act="noop">${esc(t('Find it new'))} ↗</a>` : ''; };
const PLAY_NICE = 'Schlepping.Earth only introduces schleppers. It doesn’t inspect bags, handle returns, or step in to settle disputes. Describe things honestly, pay what you agreed, ship when you said you would. Play nice.';
function openConditionForm(bagId, openToValue) {
  const b = world.bags.find((x) => x.id === bagId); if (!b) return;
  const cur = condOf(b) || {}, lifeIx = LIFE_UI.findIndex((q) => q[0] === cur.life);
  const slider = (name, labels, val) => `<div class="dfield cond-slide" data-k="${name}"><div class="dlabel">${esc(t(name === 'wear' ? 'Wear' : 'Life left'))} <span class="req">*</span></div><input type="range" name="${name}" min="1" max="${labels.length}" step="1" value="${val || Math.ceil(labels.length / 2)}" ${val ? 'data-set="1"' : ''} aria-label="${esc(t(name === 'wear' ? 'Wear' : 'Life left'))}"><div class="slide-val mono">${val ? esc(t(labels[val - 1])) : esc(t('Drag to set'))}</div><div class="slide-ends mono"><span>${esc(t(labels[0]))}</span><span>${esc(t(labels.at(-1)))}</span></div></div>`;
  const form = openForm(`<h2>${esc(t('Bag condition'))}</h2><p class="note">${esc(t('Buyers and traders see this. All five are required.'))}</p>
    <div class="slide-row">${slider('wear', WEAR, cur.wear)}${slider('life', LIFE_UI.map((q) => q[1]), lifeIx + 1)}</div>
    ${Object.keys(COND3).map((k) => `<div class="dfield cond-field" data-k="${k}"><div class="dlabel">${esc(t(COND3[k].label))} <span class="req">*</span></div><div class="pin-adds">${COND3[k].opts.map(([v, l]) => `<button type="button" class="chip ${cur[k] === v ? 'active' : ''}" data-v="${esc(JSON.stringify(v))}" aria-pressed="${cur[k] === v}">${esc(t(l))}</button>`).join('')}</div><input class="cond-note-in" name="${k}_note" maxlength="200" placeholder="${esc(t(COND3[k].hint))}" value="${esc(cur[k + '_note'] || '')}" ${cur[k] && cur[k] !== 'none' ? '' : 'hidden'}></div>`).join('')}
    ${openToValue !== 'trade' ? `<div class="price-row"><label>${esc(t('Price new (USD)'))}<input type="number" name="new_usd" min="1" max="100000" step="1" inputmode="numeric" value="${esc((M.get(b.model_id) || {}).new_usd || b.new_usd || (M.get(b.model_id) || {}).retail_usd || '')}" placeholder="220"></label><label>${esc(t('Asking price (USD), or best offer'))} <span class="req">*</span><input type="number" name="asking_usd" min="1" max="100000" step="1" inputmode="numeric" value="${esc(b.asking_usd || '')}"></label></div><div class="note suggest" hidden></div><p class="note"><a href="https://www.google.com/search?tbm=shop&q=${encodeURIComponent(bagName(b))}" target="_blank" rel="noopener">${esc(t('Look up what it sells for new'))} ↗</a></p>` : ''}
    <label class="agree"><input type="checkbox" name="agree" required> <span>${esc(t(PLAY_NICE))}</span></label>`,
  async (f) => {
    const c = read(true);
    if (!f.agree.checked) throw new Error(t('Tick the play-nice box to continue'));
    const extra = {};
    if (f.asking_usd) { if (!(+f.asking_usd.value >= 1)) throw new Error(t('Set an asking price')); extra.asking_usd = +f.asking_usd.value; extra.new_usd = +f.new_usd.value || ''; }
    await call('setOpenTo', { id: bagId, open_to: openToValue, condition: c, ...extra });
    render(); toast(t(OPEN_LABEL[openToValue] || 'Condition saved'));
  });
  // Reads the form; with strict on, throws on the first thing missing.
  function read(strict) {
    const c = {};
    for (const k of ['wear', 'life']) { const el = form[k]; if (el.dataset.set) c[k] = k === 'wear' ? +el.value : LIFE_UI[+el.value - 1][0]; else if (strict) throw new Error(t('Drag the {field} slider to set it', { field: t(k === 'wear' ? 'Wear' : 'Life left') })); }
    for (const el of form.querySelectorAll('.cond-field')) { const k = el.dataset.k, on = el.querySelector('.chip.active');
      if (!on) { if (strict) throw new Error(t('Pick one for {field}', { field: t(COND3[k].label) })); continue; }
      c[k] = JSON.parse(on.dataset.v);
      if (c[k] && c[k] !== 'none') { const note = form[k + '_note'].value.trim(); if (!note && strict) throw new Error(t('Add a comment for {field}', { field: t(COND3[k].label) })); if (note) c[k + '_note'] = note; } }
    return c;
  }
  const suggest = () => { const box = $('.suggest', form); if (!box) return;
    const v = suggestPrice(+form.new_usd.value, read(false)); box.hidden = !v; if (v) box.innerHTML = `${esc(t('Suggested for this condition:'))} <button type="button" class="ghost link use-suggest">${usd(v)}</button>`; const u = $('.use-suggest', box); if (u) u.onclick = () => { form.asking_usd.value = v; }; };
  form.querySelectorAll('.cond-slide input').forEach((el) => el.addEventListener('input', () => { el.dataset.set = '1'; const labels = el.name === 'wear' ? WEAR : LIFE_UI.map((q) => q[1]); el.parentElement.querySelector('.slide-val').textContent = t(labels[+el.value - 1]); suggest(); }));
  form.querySelectorAll('.cond-field .chip').forEach((ch) => ch.addEventListener('click', () => { ch.parentElement.querySelectorAll('.chip').forEach((q) => { q.classList.toggle('active', q === ch); q.setAttribute('aria-pressed', String(q === ch)); });
    const v = JSON.parse(ch.dataset.v), note = ch.closest('.cond-field').querySelector('.cond-note-in'); note.hidden = !(v && v !== 'none'); if (!note.hidden) note.focus(); suggest(); }));
  if (form.new_usd) { form.new_usd.addEventListener('input', suggest); suggest(); }
  // Selling a bag whose condition is already on file: say so, and go straight to the price.
  if (cleanCondition(b.condition) && /^(sell|both)$/.test(openToValue) && form.asking_usd) {
    $('h2', form).textContent = t('Sell this bag');
    const n = $('h2 + .note', form); if (n) n.textContent = t('Your condition report is filled in from before. Check it, then set your asking price.');
    setTimeout(() => { const box = form.asking_usd.closest('label') || form.asking_usd; box.scrollIntoView({ block: 'center', behavior: 'smooth' }); form.asking_usd.focus({ preventScroll: true }); }, 60);
  }
}
// Deals: a buyer or trader asks, the owner answers, both mark it done, then each rates the other.
const dealsOn = (bagId) => (world.deals || []).filter((d) => d.bag_id === bagId && ['requested', 'accepted'].includes(d.status));
const interestBtn = (b) => { const v = openTo(b), m = me(); if (!v || (m && b.schleper_id === m.id) || (b.sample && !LOCAL)) return '';
  if (m && dealsOn(b.id).some((d) => d.buyer_id === m.id)) return `<span class="chip">${esc(t('You asked about this'))}</span>`;
  return `<button class="small primary" data-act="ask-deal" data-id="${esc(b.id)}">${esc(t('I’m interested'))}</button>`; };
function openDealForm(bagId) {
  if (!needMe()) return;
  const b = world.bags.find((x) => x.id === bagId); if (!b) return;
  const v = openTo(b), owner = S.get(b.schleper_id) || {};
  const kinds = v === 'both' ? [['buy', 'Buy it'], ['trade', 'Trade for it']] : v === 'sell' ? [['buy', 'Buy it']] : [['trade', 'Trade for it']];
  const form = openForm(`<h2>${esc(t('Ask about this bag'))}</h2><p class="note">${esc(bagName(b))} · @${esc(owner.handle || '')}</p>${condLine(b)}
    <div class="dfield"><div class="dlabel">${esc(t('I’d like to'))}</div><div class="seg deal-kind">${kinds.map(([k, l], i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-k="${k}">${esc(t(l))}</button>`).join('')}</div></div>
    ${v !== 'trade' ? `<label class="offer-field">${esc(b.asking_usd ? t('Your offer (USD). Asking {price}, or best offer', { price: usd(b.asking_usd) }) : t('Your offer (USD)'))}<input type="number" name="offer_usd" min="1" max="100000" step="1" inputmode="numeric" value="${esc(b.asking_usd || '')}"></label><div class="note lowball" hidden>${esc(t('That’s a long way under the asking price. Fair offers get answered. Please don’t lowball.'))}</div>` : ''}
    <label>${esc(t('Message'))}<textarea name="message" maxlength="500" placeholder="${esc(t('Say hello, or what you’d trade for it.'))}"></textarea></label>
    <label class="agree"><input type="checkbox" name="agree" required> <span>${esc(t(PLAY_NICE))}</span></label>`,
  async (f) => {
    if (!f.agree.checked) throw new Error(t('Tick the play-nice box to continue'));
    const kind = f.querySelector('.deal-kind .on').dataset.k;
    await call('requestDeal', { bag_id: bagId, kind, message: f.message.value, offer_usd: kind === 'buy' && f.offer_usd ? +f.offer_usd.value || '' : '', agreed: true });
    select(world.me); toast(t('Sent. You’ll find it under Deals in your trunk.'));
  });
  const low = () => { const box = $('.lowball', form); if (!box) return; const buy = form.querySelector('.deal-kind .on').dataset.k === 'buy'; $('.offer-field', form).hidden = !buy;
    box.hidden = !(buy && b.asking_usd && +form.offer_usd.value > 0 && +form.offer_usd.value < b.asking_usd * (Number(cfg().lowball_pct) || 70) / 100); };
  form.querySelectorAll('.deal-kind button').forEach((bt) => bt.addEventListener('click', () => { form.querySelectorAll('.deal-kind button').forEach((q) => q.classList.toggle('on', q === bt)); low(); }));
  if (form.offer_usd) form.offer_usd.addEventListener('input', low);
}
function openRateForm(dealId) {
  const d = (world.deals || []).find((x) => x.id === dealId); if (!d) return;
  const other = S.get(d.seller_id === world.me ? d.buyer_id : d.seller_id) || {};
  const R = [['communication', 'Communication'], ['accuracy', 'Accuracy of description'], ['shipping', 'Shipping speed']];
  const form = openForm(`<h2>${esc(t('Rate @{handle}', { handle: other.handle || '' }))}</h2>
    ${R.map(([k, l]) => `<div class="dfield rate-field" data-k="${k}"><div class="dlabel">${esc(t(l))} <span class="req">*</span></div><div class="pin-adds">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="chip" data-v="${n}" aria-label="${n}">${n}</button>`).join('')}</div></div>`).join('')}
    <label>${esc(t('Comment (optional)'))}<textarea name="comment" maxlength="300"></textarea></label>`,
  async (f) => {
    const p = { id: dealId, comment: f.comment.value };
    for (const el of f.querySelectorAll('.rate-field')) { const on = el.querySelector('.chip.active'); if (!on) throw new Error(t('Give all three scores, 1 to 5')); p[el.dataset.k] = +on.dataset.v; }
    await call('rateDeal', p); render(); toast(t('Thanks. Rating saved.'));
  });
  form.querySelectorAll('.rate-field .chip').forEach((ch) => ch.addEventListener('click', () => ch.parentElement.querySelectorAll('.chip').forEach((q) => q.classList.toggle('active', q === ch))));
}
const ratingOf = (sid) => { const rs = (world.dealratings || []).filter((r) => r.ratee_id === sid); if (!rs.length) return null;
  const avg = (k) => sum(rs, (r) => +r[k] || 0) / rs.length;
  return { n: rs.length, communication: avg('communication'), accuracy: avg('accuracy'), shipping: avg('shipping'), all: (avg('communication') + avg('accuracy') + avg('shipping')) / 3, rs }; };
function ratingBlock(sid) {
  const r = ratingOf(sid); if (!r) return '';
  const f = (n) => n.toFixed(1);
  return `<div class="rating-box"><div class="rating-top"><b>★ ${f(r.all)}</b><span class="mono dim">${esc(plural(r.n, '{n} deal rated', '{n} deals rated'))}</span></div><div class="rating-rows mono"><span>${esc(t('Communication'))} <b>${f(r.communication)}</b></span><span>${esc(t('Accuracy'))} <b>${f(r.accuracy)}</b></span><span>${esc(t('Shipping'))} <b>${f(r.shipping)}</b></span></div></div>`;
}
// Shipping inside an accepted deal: each side adds an address, the shipper gets live rates and makes a label.
const BOX_LABEL = { small: 'Small · 14×10×4 in', medium: 'Medium · 18×14×6 in', large: 'Large · 24×16×10 in' };
function shipBlock(d, seller) {
  const sh = d.ship || {}, mine = sh.mine, theirs = sh.theirs, iShip = seller || d.kind === 'trade' || sh.demo, a = sh.my_address;
  if (sh.ready === false) return `<div class="ship"><div class="dlabel">${esc(t('Shipping'))}</div><div class="dim">${esc(t('Shipping labels aren’t set up yet.'))}</div></div>`;
  let h = `<div class="ship"><div class="dlabel">${esc(t('Shipping'))}</div>`;
  h += `<div class="ship-addr"><span>${a ? `${esc(a.name)} · ${esc(a.street1)}${a.street2 ? ' ' + esc(a.street2) : ''}, ${esc(a.city)}, ${esc(a.state)} ${esc(a.zip)}` : esc(t('Add your address so rates can be worked out.'))}</span><button class="small ${a ? '' : 'primary'}" data-act="ship-address" data-id="${esc(d.id)}">${esc(a ? t('Edit') : t('Add my address'))}</button></div>`;
  h += `<div class="mono dim">${sh.other_place ? esc(t('Their end: {place}', { place: sh.other_place })) : esc(t('Waiting for their address'))}</div>`;
  if (iShip && a && sh.other_place) {
    if (mine && mine.labelled) {
      h += `<div class="ship-label"><b>${esc(mine.carrier)} ${esc(mine.service)}</b> · ${usd(mine.amount)}${mine.test ? ` <span class="chip">${esc(t('Test label, not valid postage'))}</span>` : ''}<div class="foot">${mine.label_url && mine.label_url !== 'demo' ? `<a class="small-link" href="${esc(mine.label_url)}" target="_blank" rel="noopener">${esc(t('Print label'))} ↗</a>` : `<button class="small" data-act="ship-sample" data-id="${esc(d.id)}">${esc(t('View sample label'))}</button>`}${mine.tracking ? (mine.tracking_url ? `<a class="small-link mono" href="${esc(mine.tracking_url)}" target="_blank" rel="noopener">${esc(mine.tracking)} ↗</a>` : `<span class="mono">${esc(mine.tracking)}</span>`) : ''}</div></div>`;
    } else {
      h += `<div class="ship-quote"><label>${esc(t('Weight (lb)'))}<input type="number" class="ship-w" data-id="${esc(d.id)}" min="0.1" max="70" step="0.1" inputmode="decimal" value="${esc(mine && mine.weight_lb || 3)}"></label><label>${esc(t('Box'))}<select class="ship-b" data-id="${esc(d.id)}">${Object.keys(BOX_LABEL).map((k) => `<option value="${k}" ${(mine && mine.box || 'medium') === k ? 'selected' : ''}>${esc(t(BOX_LABEL[k]))}</option>`).join('')}</select></label><button class="small primary" data-act="ship-quote" data-id="${esc(d.id)}">${esc(mine && mine.rates ? t('Update rates') : t('Get rates'))}</button></div>`;
      if (mine && mine.rates) h += `<div class="rates">${mine.rates.map((r, i) => `<div class="rate ${i === 0 ? 'best' : ''}"><div><b>${esc(r.carrier)}</b> ${esc(r.service)}${r.days ? `<span class="mono dim"> · ${esc(plural(+r.days, '{n} day', '{n} days'))}</span>` : ''}</div><div class="rate-r"><b>${usd(r.amount.toFixed(2))}</b><button class="small" data-act="ship-buy" data-id="${esc(d.id)}" data-rate="${esc(r.id)}">${esc(sh.labels_test_only ? t('Make test label') : t('Buy label'))}</button></div></div>`).join('')}</div>${sh.labels_test_only ? `<p class="op-help">${esc(t('Rates are quotes. Labels are test labels for now: free, and not valid postage.'))}</p>` : ''}`;
    }
  }
  if (theirs && theirs.labelled) h += `<div class="mono">${esc(t('They shipped: {carrier} {service}', { carrier: theirs.carrier, service: theirs.service }))}${theirs.tracking ? ' · ' + (theirs.tracking_url ? `<a class="small-link" href="${esc(theirs.tracking_url)}" target="_blank" rel="noopener">${esc(theirs.tracking)} ↗</a>` : esc(theirs.tracking)) : ''}${theirs.test ? ` <span class="chip">${esc(t('Test'))}</span>` : ''}</div>`;
  return h + '</div>';
}
function openAddressForm(dealId) {
  const d = (world.deals || []).find((x) => x.id === dealId); if (!d) return;
  const a = (d.ship && d.ship.my_address) || {}, m = me() || {};
  openForm(`<h2>${esc(t('Your shipping address'))}</h2><p class="note">${esc(t('US addresses only for now. The other schlepper sees only your city, state and ZIP; the full address goes on the label.'))}</p>
    <label>${esc(t('Full name'))}<input name="name" maxlength="60" required value="${esc(a.name || m.display_name || '')}" autocomplete="name"></label>
    <label>${esc(t('Street address'))}<input name="street1" maxlength="80" required value="${esc(a.street1 || '')}" autocomplete="address-line1"></label>
    <label>${esc(t('Apt, suite (optional)'))}<input name="street2" maxlength="60" value="${esc(a.street2 || '')}" autocomplete="address-line2"></label>
    <div class="addr-row"><label>${esc(t('City'))}<input name="city" maxlength="50" required value="${esc(a.city || '')}" autocomplete="address-level2"></label><label>${esc(t('State'))}<input name="state" maxlength="2" required placeholder="CA" value="${esc(a.state || '')}" autocomplete="address-level1"></label><label>${esc(t('ZIP'))}<input name="zip" maxlength="5" required inputmode="numeric" pattern="\\d{5}" value="${esc(a.zip || '')}" autocomplete="postal-code"></label></div>`,
  async (f) => {
    const addr = { name: f.name.value.trim(), street1: f.street1.value.trim(), street2: f.street2.value.trim(), city: f.city.value.trim(), state: f.state.value.trim().toUpperCase(), zip: f.zip.value.trim() };
    if (!addr.name || !addr.street1 || !addr.city || !/^[A-Z]{2}$/.test(addr.state) || !/^\d{5}$/.test(addr.zip)) throw new Error(t('Fill in name, street, city, a 2-letter state and a 5-digit ZIP'));
    await call('setShipAddress', { id: dealId, address: addr }); render(); toast(t('Address saved'));
  });
}
function openSampleLabel(dealId) {
  const d = (world.deals || []).find((x) => x.id === dealId), l = d && d.ship && d.ship.mine; if (!l) return;
  const A = (x) => (x ? `${esc(x.name)}<br>${esc(x.street1)}${x.street2 ? ' ' + esc(x.street2) : ''}<br>${esc(x.city)}, ${esc(x.state)} ${esc(x.zip)}` : '');
  const dlg = $('#modal');
  dlg.innerHTML = `<div class="sample-label"><button class="ghost close" data-act="close-modal" aria-label="${esc(t('Close'))}">✕</button><div class="sl-paper"><div class="sl-top"><b>${esc(l.carrier)}</b><span>${esc(l.service)}</span></div><div class="sl-from">${A(l.from)}</div><div class="sl-to"><i>${esc(t('Ship to'))}</i>${A(l.to)}</div><div class="sl-bars" aria-hidden="true"></div><div class="sl-trk">${esc(l.tracking)}</div><div class="sl-void">${esc(t('Sample · not valid postage'))}</div></div></div>`;
  dlg.showModal();
}
function dealsSection() {
  const m = me(), list = (world.deals || []).slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  if (!m || !list.length) return '';
  const ST = { requested: 'Waiting for an answer', accepted: 'Accepted', declined: 'Declined', cancelled: 'Cancelled', done: 'Done' };
  return `<div class="section deals-section"><h3><span class="h-ico">${TRADE_ICO}${esc(t('Deals'))}</span></h3>${list.map((d) => {
    const seller = d.seller_id === m.id, other = S.get(seller ? d.buyer_id : d.seller_id) || {}, b = world.bags.find((x) => x.id === d.bag_id);
    const iDone = seller ? d.seller_done : d.buyer_done, rated = (world.dealratings || []).some((r) => r.deal_id === d.id && r.rater_id === m.id);
    let acts = '';
    if (d.status === 'requested') acts = seller ? `<button class="small primary" data-act="deal-respond" data-id="${esc(d.id)}" data-ok="1">${esc(t('Accept'))}</button><button class="small" data-act="deal-respond" data-id="${esc(d.id)}" data-ok="">${esc(t('Decline'))}</button>` : `<button class="small" data-act="deal-cancel" data-id="${esc(d.id)}">${esc(t('Withdraw'))}</button>`;
    else if (d.status === 'accepted') acts = `${iDone ? `<span class="chip">${esc(t('Waiting for them to mark it done'))}</span>` : `<button class="small primary" data-act="deal-done" data-id="${esc(d.id)}">${esc(t('Mark done'))}</button>`}<button class="small" data-act="deal-cancel" data-id="${esc(d.id)}">${esc(t('Cancel'))}</button>`;
    else if (d.status === 'done') acts = rated ? `<span class="chip">${esc(t('Rated'))}</span>` : `<button class="small primary" data-act="deal-rate" data-id="${esc(d.id)}">${esc(t('Rate @{handle}', { handle: other.handle || '' }))}</button>`;
    return `<div class="deal ${d.status}"><div class="mono dim">${esc(t(seller ? (d.kind === 'trade' ? 'Wants to trade for your' : 'Wants to buy your') : (d.kind === 'trade' ? 'You asked to trade for' : 'You asked to buy')))}</div><div class="title">${esc(b ? bagName(b) : t('a bag'))}</div><div class="mono"><button class="ghost link" data-act="open-schleper" data-id="${esc(other.id || '')}">@${esc(other.handle || '')}</button> · ${esc(t(ST[d.status] || d.status))}</div>${d.message ? `<div class="dim deal-msg">“${esc(d.message)}”</div>` : ''}${d.offer_usd ? `<div class="mono">${esc(t('Offer'))} <b>${usd(d.offer_usd)}</b>${b && b.asking_usd ? ` · ${esc(t('asking'))} ${usd(b.asking_usd)}` : ''}</div>` : ''}${(() => { const msgs = (world.dealmessages || []).filter((x) => x.deal_id === d.id).sort((a, c) => String(a.created_at).localeCompare(String(c.created_at))), live = ['requested', 'accepted'].includes(d.status);
      return (msgs.length || live) ? `<div class="thread">${msgs.map((x) => `<div class="msg ${x.sender_id === m.id ? 'me' : ''}"><span>${esc(x.body)}</span><i class="mono">${esc(ago(x.created_at))}</i></div>`).join('')}${live ? `<div class="msg-compose"><input class="msg-input" data-id="${esc(d.id)}" maxlength="500" placeholder="${esc(t('Message @{handle}', { handle: other.handle || '' }))}"><button class="small" data-act="deal-msg" data-id="${esc(d.id)}">${esc(t('Send'))}</button></div>` : ''}</div>` : ''; })()}${d.status === 'accepted' ? shipBlock(d, seller) : ''}<div class="foot">${acts}</div></div>`; }).join('')}<p class="op-help">${esc(t(PLAY_NICE))}</p></div>`;
}
const privToggle = (kind, x) => `<button class="small vis-toggle ${isPrivate(x) ? 'is-priv' : ''}" data-act="set-private" data-kind="${kind}" data-id="${esc(x.id)}" data-private="${isPrivate(x) ? '' : '1'}" title="${esc(isPrivate(x) ? t('Private: only you can see it. Tap to make it public.') : t('Public. Tap to make it private.'))}">${isPrivate(x) ? LOCK + ' ' + esc(t('Private')) : esc(t('Public'))}</button>`;
function levelBadge(sid) {
  const p = schleperPoints(sid), { cur, next } = levelOf(p);
  const pct = next ? Math.max(4, Math.round(((p - cur.min) / (next.min - cur.min)) * 100)) : 100;
  return `<div class="level"><div class="lv-top"><span class="lv-name">${STAMP}${esc(t(cur.name))}</span><span class="mono">${p.toLocaleString(langTag())} ${esc(t('pts'))}</span></div>
    <div class="lv-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    <div class="mono">${next ? esc(t('{n} pts to {level}', { n: (next.min - p).toLocaleString(langTag()), level: t(next.name) })) : esc(t('Top level reached'))}</div>
    <details class="how"><summary>${esc(t('How points work'))}</summary><table>${pointsBreakdown(sid).filter((x) => x.each || x.n).sort((a, b) => b.each - a.each || b.pts - a.pts).map((x) => `<tr><td><span class="tip" tabindex="0" data-tip="${esc(t(RULE_HOW[x.rule] || ''))}">${esc(t(RULE_LABEL[x.rule]))}</span></td><td class="mono">${x.each} × ${x.n}</td><td class="mono">${x.pts.toLocaleString(langTag())}</td></tr>`).join('')}${gapRow(sid)}</table></details></div>`;
}

function renderDrawer() {
  const el = $('#drawer');
  if (state.city && !state.sel) {
    const c = state.city, R = 40; // km
    const based = (c.members ? c.members.map((id) => S.get(id)) : world.schlepers.filter((x) => x.home_lat != null && nearKm(c, { lat: x.home_lat, lng: x.home_lng }) < R)).filter(Boolean);
    const arriving = world.schleps.filter((x) => !isPrivate(x) && stopsOf(x).some((st) => !st.return && nearKm(c, st) < R));
    const outs = (world.outposts || []).filter((o) => nearKm(c, o) < R).sort((a, b) => score('outpost', b.id) - score('outpost', a.id));
    const row = cityTable().find((x) => x.key === cityKey(c.label));
    el.hidden = false;
    el.innerHTML = `<div class="profile-head"><button class="ghost close" data-act="close-drawer" aria-label="${esc(t('Close'))}">✕</button><div class="mono">${esc(t('City'))}</div><h2>${ccFromPlace(c.label) ? flagImg(ccFromPlace(c.label)) + ' ' : ''}${esc(city(c.label))}</h2>
      <div class="statline"><div><b>${based.length}</b><span class="mono">${esc(t('based here'))}</span></div><div><b>${arriving.length}</b><span class="mono">${esc(t('schleps'))}</span></div><div><b>${outs.length}</b><span class="mono">${esc(t('outposts'))}</span></div><div><b>${(row ? row.pts : 0).toLocaleString(langTag())}</b><span class="mono">${esc(t('pts'))}</span></div></div></div>
      <div class="section op-section"><h3><span class="h-ico">${ICONS.outpost}${esc(t('Outposts'))} ${opQ()}</span>${me() ? `<button class="small primary ib" data-act="add-outpost" data-lat="${c.lat}" data-lng="${c.lng}">${ibx(ICONS.outpost, t('Add outpost'))}</button>` : ''}</h3>${OP_HELP()}${outs.map(outpostRow).join('') || `<div class="dim">${esc(t('No outposts saved here yet. Know a good bag shop, repair place or luggage storage?'))}</div>`}</div>
      ${arriving.length ? `<div class="section"><h3><span>${esc(t('Schleps here'))}</span></h3>${arriving.slice(0, 20).map((x) => { const p = S.get(x.schleper_id) || {}; return `<div class="row click" data-act="open-schlep" data-id="${esc(x.id)}"><div class="body"><div class="title">${tx('schlep', x.id, 'title', x.title, x.schleper_id)}</div><div class="dim">${esc(routeText(x))}</div><div class="mono">@${esc(p.handle)}</div></div></div>`; }).join('')}</div>` : ''}
      ${based.length ? `<div class="section"><h3><span>${esc(t('Based here'))}</span></h3>${based.map((x) => `<div class="row click" data-act="open-schleper" data-id="${esc(x.id)}">${avatar(x)}<div class="body"><div class="title">${esc(x.display_name)}</div><div class="mono">@${esc(x.handle)}</div><div class="dim">${tx('schleper', x.id, 'bio', x.bio, x.id)}</div></div></div>`).join('')}</div>` : ''}`;
    return;
  }
  const s = state.sel && S.get(state.sel);
  if (!s) { el.hidden = true; el.innerHTML = ''; return; }
  const mine = world.me === s.id, bags = bagsOf(s.id), schleps = schlepsOf(s.id), total = schleps.reduce((n, x) => n + km(x), 0);
  let h = `<div class="profile-head"><button class="ghost close" data-act="close-drawer" aria-label="${esc(t('Close profile'))}">✕</button>${avatar(s)}<h2>${esc(s.display_name)}${s.sample ? ` <span class="chip sample">${esc(t('Sample'))}</span>` : ''}</h2><div class="mono">@${esc(s.handle)} · ${esc(t('home base'))} ${esc(s.home_city)}</div>${s.sample ? '' : levelBadge(s.id)}${s.bio ? `<p>${tx('schleper', s.id, 'bio', s.bio, s.id)}</p>` : ''}
    <div class="statline"><div><b>${bags.length}</b><span class="mono">${esc(t('bags'))}</span></div><div><b>${schleps.length}</b><span class="mono">${esc(t('schleps'))}</span></div><div><b>${fmtKm(total)}</b><span class="mono">km</span></div><div><b>${outpostsOf(s.id).length}</b><span class="mono">${esc(t('outposts'))}</span></div><div><b>${followers(s.id)}</b><span class="mono">${esc(t('followers'))}</span></div></div>
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">${followBtn(s)}${banBtn(s)}${mine ? `<button class="small" data-act="edit-profile">${esc(t('Edit profile'))}</button>` : ''}<button class="small" data-act="fly-home" data-id="${esc(s.id)}">${esc(t('Zoom to home'))}</button></div></div>`;

  h += ratingBlock(s.id);
  if (mine) h += dealsSection();
  h += `<div class="section"><h3><span class="h-ico">${ICONS.bag}${esc(t('Trunk'))}</span>${mine ? `<button class="small primary ib" data-act="add-bag">${ibx(ICONS.bag, t('Add bag'))}</button>` : ''}</h3>`;
  h += bags.length ? `<div class="trunk">${bags.map((b, bi) => {
    const m = M.get(b.model_id), twins = world.bags.filter((x) => x.model_id === b.model_id && x.schleper_id !== s.id).length;
    return `<div class="bag" data-bag="${esc(b.id)}">${bi < 6 ? `<span class="ring-dot" style="--rc:var(--ring-${bi + 1})" title="${esc(t('This bag’s ring around the home base'))}"></span>` : ''}<div class="pic to-bag" data-act="open-bag" data-id="${esc(b.model_id)}" data-color="${esc(b.color || '')}" title="${esc(t('See this bag'))}">${bagPic(b, true)}</div><div><button class="title bagname to-bag" data-act="open-bag" data-id="${esc(b.model_id)}" data-color="${esc(b.color || '')}" title="${esc(t('See this bag'))}">${mine && isPrivate(b) ? `<span class="lock" title="${esc(t('Private'))}">${LOCK}</span> ` : ''}${esc(bagName(b))}</button>${b.nickname ? `<div class="dim">“${esc(b.nickname)}”</div>` : ''}<div class="mono">${esc(catName(m ? m.category : ''))}</div></div>${modelChips(m)}
      ${bagSpecs(b)}${openBadge(b)}${askLine(b)}${condLine(b)}${mine && openTo(b) ? `<button class="ghost link cond-edit" data-act="edit-condition" data-id="${esc(b.id)}">${esc(t('Edit condition'))}</button>` : ''}
      <div class="mono bagstats">${(() => { const st = bagStats(b); return `${fmtKm(st.km)} km · ${st.pts} ${esc(t('pts'))}${st.repairs ? ' · ' + esc(plural(st.repairs, '{n} repair', '{n} repairs')) : ''}`; })()}</div>
      ${placesOf(b).length ? `<div class="places">${placesOf(b).map((p) => `<span class="pchip" title="${esc(p.label)}">${placeChip(p)}</span>`).join('')}</div>` : ''}
      ${b.notes ? `<div class="dim">${tx('bag', b.id, 'notes', b.notes, s.id)}</div>` : ''}
      <div class="foot">${voteHtml('bag', b.id)}${interestBtn(b)}${findNew(b)}${twins ? `<button class="chip" data-act="filter" data-t="model" data-v="${esc(b.model_id)}">${esc(plural(twins, '{n} bag twin', '{n} bag twins'))}</button>` : ''}</div>
      ${mine ? `<div class="foot">${privToggle('bag', b)}${openToggles(b)}<button class="small" data-act="edit-bag" data-id="${esc(b.id)}">${esc(t('Edit'))}</button>${cfg().repairs ? `<button class="small" data-act="add-repair" data-id="${esc(b.id)}">+ ${esc(t('repair'))}</button>` : ''}${!b.image_url && m && !m.image_url && !m.sample && cfg().product_photos && !LOCAL ? `<button class="small" data-act="find-photo" data-id="${esc(b.id)}">+ ${esc(t('photo'))}</button>` : ''}<button class="small" data-act="tag-model" data-id="${esc(b.model_id)}">+ ${esc(t('tag'))}</button><button class="small" data-act="delete-bag" data-id="${esc(b.id)}" aria-label="${esc(t('Remove'))}">✕</button></div>` : world.admin ? `<div class="foot"><button class="small admin-act" data-act="edit-bag" data-id="${esc(b.id)}">${esc(t('Edit'))}</button>${SAMPLE.has(b.id) || LOCAL ? `<button class="small admin-act" data-act="delete-demo-bag" data-id="${esc(b.id)}">${esc(t('Delete sample bag'))}</button>` : ''}</div>` : ''}</div>`;
  }).join('')}</div>` : `<div class="dim">${esc(mine ? t('Your trunk is empty. Add the bag you travel with most.') : t('Nothing in this trunk yet.'))}</div>`;
  h += `</div>`;

  h += `<div class="section"><h3><span class="h-ico">${ICONS.schlep}${esc(t('Schleps'))}</span>${mine ? `<button class="small primary ib" data-act="add-schlep">${ibx(ICONS.schlep, t('Log schlep'))}</button>` : ''}</h3>`;
  h += schleps.length ? schleps.map((x) => {
    const hot = state.hot === x.id, carried = (x.bag_ids || '').split(',').map((id) => G.get(id)).filter(Boolean);
    let d = '';
    if (hot) {
      const ms = world.moments.filter((m) => m.schlep_id === x.id).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const kind = { note: t('note'), pic: t('picture'), pin: t('pin'), date: t('date') };
      const st = stopsOf(x), fmtD = fmtDay;
      const itinerary = st.length > 1 ? `<ol class="itinerary">${st.map((p) => p.return
        ? `<li class="ret"><span>↩ ${esc(t('Back to {city}', { city: city(p.label) }))}</span><span class="mono">${esc(fmtD(p.start))}</span></li>`
        : `<li><span>${esc(city(p.label))}</span><span class="mono">${esc([fmtD(p.start), fmtD(p.end)].filter(Boolean).join(' – '))}</span></li>`).join('')}</ol>` : '';
      d = `${itinerary}${x.notes ? `<p>${tx('schlep', x.id, 'notes', x.notes, s.id)}</p>` : ''}${carried.length ? `<div class="chips" style="margin:6px 0">${carried.map((b) => `<span class="chip">${esc(bagName(b))}</span>`).join('')}</div>` : ''}
        ${ms.length ? `<ul class="moments">${ms.map((m) => `<li><div class="mono">${esc(kind[m.kind] || m.kind)}${m.date ? ' · ' + esc(m.date) : ''}${m.place ? ' · ' + esc(m.place) : ''}</div>${m.kind === 'pin' && PINCAT[m.category] ? `<span class="kind-tag">${PINCAT[m.category].icon} ${esc(t(PINCAT[m.category].label))}</span> ` : ''}${m.kind === 'pin' ? (isVerified(m) ? `<span class="vbadge" title="${esc(t('Proven on the spot by {how}', { how: m.proof === 'photo' ? t('photo GPS') : t('phone location') }))}">${STAMP}${esc(t('Verified in {country}', { country: countryName(m.pin_cc) }))} · +${pinPts(m)}</span>` : `<span class="pbadge">+${pinPts(m)} ${esc(t('pts'))}</span>`) : ''}${m.title ? `<b>${tx('moment', m.id, 'title', m.title, s.id)}</b>` : ''}${m.note ? `<div>${tx('moment', m.id, 'note', m.note, s.id)}</div>` : ''}${safeImg(m.image_url) ? `<img src="${esc(safeImg(m.image_url))}" alt="${esc(m.title || t('Schlep photo'))}" loading="lazy" referrerpolicy="no-referrer">` : ''}</li>`).join('')}</ul>` : ''}
        ${mine ? `<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">${privToggle('schlep', x)}<button class="small" data-act="add-moment" data-id="${esc(x.id)}">+ ${esc(t('Note, pic, pin or date'))}</button><button class="small" data-act="edit-schlep" data-id="${esc(x.id)}">${esc(t('Edit'))}</button><button class="small" data-act="delete-schlep" data-id="${esc(x.id)}">${esc(t('Delete'))}</button></div>` : ''}`;
    }
    return `<div class="schlep ${hot ? 'hot' : ''}" data-act="hot-schlep" data-id="${esc(x.id)}">${voteHtml('schlep', x.id)}<div class="body" style="flex:1;min-width:0"><div class="title">${mine && isPrivate(x) ? `<span class="lock" title="${esc(t('Private'))}">${LOCK}</span> ` : ''}${tx('schlep', x.id, 'title', x.title, s.id)}</div><div class="dim">${esc(routeText(x))} · ${fmtKm(km(x))} km</div><div class="mono">${esc(fmtDates(x))}</div>${d}</div></div>`;
  }).join('') : `<div class="dim">${esc(mine ? t('No schleps yet. Log one and watch the line draw.') : t('No schleps logged yet.'))}</div>`;
  h += `</div>`;

  const fixes = (world.repairs || []).filter((r) => r.schleper_id === s.id).sort((a, b) => (b.date || b.created_at || '').localeCompare(a.date || a.created_at || ''));
  if (cfg().repairs && fixes.length) {
    h += `<div class="section"><h3><span>${esc(t('Repairs'))}</span></h3>${fixes.map((r) => {
      const bag = G.get(r.bag_id), parts = String(r.parts || '').split(',').map((x) => x.trim()).filter(Boolean);
      return `<div class="repair"><div class="mono">${bag ? `<span class="bagname">${esc(bagName(bag))}</span> · ` : ''}${esc(r.date || '')}<span class="pbadge">${repairPts(r) ? `+${repairPts(r)} ${esc(t('pts'))}` : esc(t('no photo, no points'))}</span></div>
        ${r.title ? `<div class="title">${tx('repair', r.id, 'title', r.title, s.id)}</div>` : ''}
        <div class="chips">${r.method ? `<span class="chip">${esc(t(r.method))}</span>` : ''}${parts.map((x) => `<span class="chip">+ ${esc(x)}</span>`).join('')}</div>
        ${r.story ? `<div class="dim">${tx('repair', r.id, 'story', r.story, s.id)}</div>` : ''}
        ${safeImg(r.image_url) ? `<img src="${esc(safeImg(r.image_url))}" alt="${esc(t('Repair photo'))}" loading="lazy" referrerpolicy="no-referrer">` : ''}
        ${mine ? `<button class="small" data-act="delete-repair" data-id="${esc(r.id)}">${esc(t('Delete'))}</button>` : ''}</div>`;
    }).join('')}</div>`;
  }
  const outs = outpostsOf(s.id).sort((a, b) => score('outpost', b.id) - score('outpost', a.id));
  if (outs.length || mine) h += `<div class="section op-section"><h3><span class="h-ico">${ICONS.outpost}${esc(t('Outposts saved'))} ${opQ()}</span>${mine ? `<button class="small primary ib" data-act="add-outpost">${ibx(ICONS.outpost, t('Add outpost'))}</button>` : ''}</h3>${OP_HELP()}${outs.map(outpostRow).join('') || `<div class="dim">${esc(t('No outposts yet. Save a bag shop, repair place or luggage storage you rate.'))}</div>`}</div>`;
  const kin = kindred(s.id);
  if (kin.length) h += `<div class="section"><h3><span>${esc(t('Kindred schleppers'))} <button type="button" class="qmark" data-act="kin-help" aria-expanded="false" aria-controls="kin-help" title="${esc(t('Why these schleppers?'))}">?</button></span></h3>
    <p class="kin-help" id="kin-help" hidden>${esc(t('Schleppers whose trunks look like this one. Carrying the exact same bag model counts most, then the same brand or a shared style tag. The tags under each name show what you have in common; tap one to see everyone who shares it.'))}</p>${kin.map(({ s: o, why }) => `<div class="row" style="padding:8px 0">${avatar(o)}<div class="body"><button class="ghost" style="padding:0;font-weight:500" data-act="open-schleper" data-id="${esc(o.id)}">${esc(o.display_name)}</button><div class="mono">@${esc(o.handle)} · ${esc(city(o.home_city))}</div><div class="chips" style="margin-top:4px">${why.slice(0, 4).map((w) => chip(w.t, w.v, w.label)).join('')}</div></div>${followBtn(o)}</div>`).join('')}</div>`;
  el.hidden = false; el.innerHTML = h;
}

/* ---------------- bag matrix ---------------- */
// Every bag model floats in space as its picture, clustered by category. Size shows how many
// carry it, km carried, or bag score. Filters: style tags, material, colour, capacity.
const CAP_RANGES = [['s', '≤20L', 0, 20], ['m', '21–35L', 21, 35], ['l', '36–45L', 36, 45], ['xl', '46L+', 46, 999]];
const mx = { open: false, size: 'count', cats: new Set(), brands: new Set(), brandsOpen: false, tags: new Set(), mats: new Set(), colors: new Set(), caps: new Set(), offers: new Set(), pick: null, rot: { lam: 0.6, phi: -0.32 }, R: 0, Rt: 0, nodes: [], hubs: [] };
function matrixModels() {
  const byModel = new Map();
  for (const b of world.bags) {
    if (isPrivate(b)) continue;
    const m = M.get(b.model_id); if (!m) continue;
    if (!byModel.has(m.id)) byModel.set(m.id, { m, bags: [] });
    byModel.get(m.id).bags.push(b);
  }
  return [...byModel.values()].map((x) => {
    const st = x.bags.map((b) => bagStats(b)), colors = {};
    x.bags.forEach((b) => { if (b.color) colors[b.color] = (colors[b.color] || 0) + 1; });
    const topColor = Object.entries(colors).sort((a, b) => b[1] - a[1])[0];
    return { ...x, carriers: new Set(x.bags.map((b) => b.schleper_id)).size, km: sum(st, (s) => s.km), score: sum(st, (s) => s.pts), color: topColor ? topColor[0] : '' };
  });
}
const capOf = (b, m) => +(b.capacity_l || m.capacity_l || 0);
function passes(x) {
  const m = x.m;
  if (mx.cats.size && !mx.cats.has(m.category || 'other')) return false;
  if (mx.brands.size && !mx.brands.has(m.brand_id)) return false;
  if (mx.tags.size && !tagsOfModel(m).some((g) => mx.tags.has(g))) return false;
  // per-bag fields: the model shows if any of its bags matches every active filter
  return x.bags.some((b) => (!mx.mats.size || mx.mats.has(b.material || m.material)) && (!mx.colors.size || mx.colors.has(b.color))
    && (!mx.offers.size || (mx.offers.has('trade') && ['trade', 'both'].includes(openTo(b))) || (mx.offers.has('sell') && ['sell', 'both'].includes(openTo(b))))
    && (!mx.caps.size || CAP_RANGES.some(([k, , lo, hi]) => mx.caps.has(k) && capOf(b, m) >= lo && capOf(b, m) <= hi)));
}
const SHOW_HEX = { black: 'var(--ink)', navy: '#6079c8', brown: '#b0805e', white: 'var(--ink)', multi: 'var(--neon)' };
const tintOf = (c) => (c ? SHOW_HEX[c] || COLOR_HEX[c] : 'var(--ink)');
// Globe / Matrix switch, just under the sign-in button.
function renderViewToggle() {
  const el = $('#view-toggle'); if (!el) return;
  const globeIco = ICO('<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.6" ry="8.5"/><path d="M3.5 12h17"/>');
  el.innerHTML = `<button class="${mx.open ? '' : 'on'}" data-act="view-globe" aria-pressed="${!mx.open}" aria-label="${esc(t('Globe'))}">${globeIco}<span>${esc(t('Globe'))}</span></button><button class="${mx.open ? 'on' : ''}" data-act="open-matrix" aria-pressed="${mx.open}" aria-label="${esc(t('Matrix'))}">${ICONS.matrix}<span>${esc(t('Matrix'))}</span></button>`;
}
function openMatrix() {
  mx.open = true; mx.pick = null;
  let el = $('#matrix');
  if (!el) { el = document.createElement('div'); el.id = 'matrix'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', t('Bag matrix')); document.body.appendChild(el); }
  el.hidden = false; document.documentElement.classList.add('matrix-open');
  if (globe) globe.pause(true); // the matrix covers the globe: don't keep drawing it
  document.documentElement.style.setProperty('--top-h', ($('#top').getBoundingClientRect().bottom | 0) + 'px');
  renderMatrix(); renderViewToggle();
  requestAnimationFrame(() => el.classList.add('in'));
}
function closeMatrix() { mx.open = false; if (globe && !state.flat) globe.pause(false); renderViewToggle(); const el = $('#matrix'); if (!el) return; el.classList.remove('in'); document.documentElement.classList.remove('matrix-open'); setTimeout(() => { if (!mx.open) el.hidden = true; }, 250); }
function renderMatrix() {
  const el = $('#matrix'); if (!el) return;
  const all = matrixModels(); mx.total = all.length; const tagsAll = [...new Set(all.flatMap((x) => tagsOfModel(x.m)))].sort();
  const sizeBtn = (k, l) => `<button class="${mx.size === k ? 'on' : ''}" data-mx="size" data-k="${k}" aria-pressed="${mx.size === k}">${esc(l)}</button>`;
  const fchip = (set, k, label, extra = '') => `<button class="chip ${mx[set].has(k) ? 'active' : ''}" data-mx="${set}" data-k="${esc(k)}" aria-pressed="${mx[set].has(k)}">${extra}${esc(label)}</button>`;
  const active = mx.cats.size + mx.brands.size + mx.tags.size + mx.mats.size + mx.colors.size + mx.caps.size + mx.offers.size;
  // Brands: each one once, most models first. The first eight show; the rest sit behind "more" (picked ones always show).
  const bCount = new Map(); all.forEach((x) => bCount.set(x.m.brand_id, (bCount.get(x.m.brand_id) || 0) + 1));
  const brandsAll = [...bCount.keys()].filter((id) => B.get(id)).sort((a, b) => bCount.get(b) - bCount.get(a) || B.get(a).name.localeCompare(B.get(b).name));
  const BRAND_TOP = 8, brandsShown = mx.brandsOpen ? brandsAll : brandsAll.filter((id, i) => i < BRAND_TOP || mx.brands.has(id)), brandsHidden = brandsAll.length - brandsShown.length;
  const catsAll = [...new Set(all.map((x) => x.m.category || 'other'))].sort((a, b) => catName(a).localeCompare(catName(b)));
  const space = $('#mx-space'), fScroll = ($('.mx-filters', el) || {}).scrollTop || 0;
  el.classList.toggle('filters-open', !!mx.filtersOpen);
  el.innerHTML = `<div class="mx-top"><div><div class="mono dim">${esc(t('Bag matrix'))}</div><h2>${esc(t('A world of bags'))}</h2></div>
      <div class="mx-sizewrap"><span class="mx-sizelabel mono" aria-hidden="true">${esc(t('Size'))}<svg viewBox="0 0 8 12" width="6" height="9"><path d="M1.5 1.5L6 6l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div class="seg mx-size" role="group" aria-label="${esc(t('Bubble size'))}">${sizeBtn('count', t('Carried by'))}${sizeBtn('km', t('Km'))}${sizeBtn('score', t('Score'))}</div></div>
      <button type="button" class="mx-filterbtn" data-mx="filterstoggle" aria-expanded="${!!mx.filtersOpen}" aria-controls="mx-filters">${esc(mx.filtersOpen ? t('Hide filters') : t('Filters'))}${active ? `<span class="n">${active}</span>` : ''}</button>
      ${active ? `<button type="button" class="mx-clearbtn" data-mx="clear">${esc(t('Clear filters'))}</button>` : ''}
      </div>
    <div class="mx-filters" id="mx-filters">
      <div class="dlabel">${esc(t('Category'))}</div><div class="chips">${catsAll.map((c) => `<button class="chip ${mx.cats.has(c) ? 'active' : ''}" data-mx="cats" data-k="${esc(c)}" aria-pressed="${mx.cats.has(c)}" style="--cc:${catColor(c)}"><i class="catdot"></i>${esc(catName(c))}</button>`).join('')}</div>
      <div class="dlabel">${esc(t('Brand'))}</div><div class="chips mx-brands">${brandsShown.map((id) => `<button class="chip ${mx.brands.has(id) ? 'active' : ''}" data-mx="brands" data-k="${esc(id)}" aria-pressed="${mx.brands.has(id)}">${esc(B.get(id).name)}<span class="n">${bCount.get(id)}</span></button>`).join('')}${brandsHidden > 0 ? `<button class="chip more" data-mx="brandsmore" aria-expanded="false">+${brandsHidden} ${esc(t('more'))}</button>` : mx.brandsOpen && brandsAll.length > BRAND_TOP ? `<button class="chip more" data-mx="brandsmore" aria-expanded="true">${esc(t('Show fewer'))}</button>` : ''}</div>
      <div class="dlabel">${esc(t('Open to'))}</div><div class="chips">${fchip('offers', 'trade', t('Trade'))}${fchip('offers', 'sell', t('Sell'))}</div>
      <div class="dlabel">${esc(t('Capacity'))}</div><div class="chips">${CAP_RANGES.map(([k, l]) => fchip('caps', k, l)).join('')}</div>
      <div class="dlabel">${esc(t('Colour'))}</div><div class="swatches">${BAG_COLORS.map((c) => `<button class="sw ${mx.colors.has(c) ? 'on' : ''}" data-mx="colors" data-k="${c}" aria-pressed="${mx.colors.has(c)}" aria-label="${esc(t(c))}" title="${esc(t(c))}" style="--sw:${COLOR_HEX[c]}"></button>`).join('')}</div>
      <div class="dlabel">${esc(t('Material'))}</div><div class="chips">${MATERIALS.map((m) => fchip('mats', m, t(matName(m)))).join('')}</div>
      <div class="dlabel">${esc(t('Style tags'))}</div><div class="chips">${tagsAll.map((g) => fchip('tags', g, '#' + g)).join('')}</div>
      ${active ? `<button class="small" data-mx="clear">${esc(t('Clear filters'))} (${active})</button>` : ''}
    </div>
    <div class="mx-space" id="mx-space"></div>`;
  $('.mx-filters', el).scrollTop = fScroll;
  if (space) el.replaceChild(space, $('#mx-space', el)); // keep the bags' elements so they glide instead of redrawing
  layoutMatrix(all.filter(passes));
}
// A sphere of bags that turns like the globe. Each category gets its own patch of the sphere (its
// hub in the middle, spokes out to its bags); the bags spread evenly over the surface. Drag to turn
// it; it pauses while you hover a bag. The sphere's size follows how many bags the filters leave.
const catColor = (c) => BULLET[CAT_BULLET[c] || 'grey'][0];
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function fib(n, i) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996323; return [Math.cos(a) * r, y, Math.sin(a) * r]; }
function layoutMatrix(list) {
  const space = $('#mx-space'); if (!space) return;
  if (!space.querySelector('canvas.mx-sky')) space.insertAdjacentHTML('afterbegin', '<canvas class="mx-sky" aria-hidden="true"></canvas>');
  space.querySelector('.mx-empty')?.remove();
  if (!list.length) {
    space.querySelectorAll('.mb, .mx-cat').forEach((e) => e.remove()); mx.nodes = []; mx.hubs = [];
    space.insertAdjacentHTML('beforeend', `<div class="empty mx-empty">${esc(t('No bags match these filters.'))}</div>`); return;
  }
  const val = (x) => (mx.size === 'km' ? x.km : mx.size === 'score' ? x.score : x.carriers);
  const max = Math.max(1, ...list.map(val));
  // category centres spread over the sphere, bigger categories first
  const groups = new Map();
  for (const x of list) { const c = x.m.category || 'other'; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(x); }
  const cats = [...groups.keys()].sort((a, b) => groups.get(b).length - groups.get(a).length);
  // Filtering by category: the picked categories face you. One sits dead centre; several are spaced evenly on a ring
  // around the centre of the face you're looking at (in the ball's current orientation), and the slow spin waits.
  const facing = () => { const M = mxM(); return { f: [M[6], M[7], M[8]], r: [M[0], M[1], M[2]], u: [M[3], M[4], M[5]] }; };
  const ring = (n, i) => {
    const { f, r, u } = facing(); if (n === 1) return f;
    const th = n === 2 ? 0.55 : n <= 4 ? 0.7 : Math.min(1.25, 0.7 + 0.08 * (n - 4)), a = (2 * Math.PI * i) / n + (n === 2 ? 0 : Math.PI / 2);
    const c = Math.cos(th), sn = Math.sin(th), ca = Math.cos(a), sa = Math.sin(a);
    return norm3([0, 1, 2].map((k) => c * f[k] + sn * (ca * r[k] + sa * u[k])));
  };
  // Several picked: each gets an even slice of the whole ball (slices meet at the front-to-back axis), its bags spread
  // across its slice out to the walls, and its label floats inside the ball, evenly spaced around the centre.
  const spread = mx.cats.size > 0 && cats.length > 1;
  mx.spread = spread;
  const slice = (n, i) => { const { r, u } = facing(), a = (2 * Math.PI * i) / n + (n === 2 ? 0 : Math.PI / 2); return norm3([0, 1, 2].map((k) => Math.cos(a) * r[k] + Math.sin(a) * u[k])); };
  const centre = new Map(cats.map((c, i) => [c, spread ? slice(cats.length, i) : mx.cats.size ? ring(cats.length, i) : cats.length === 1 ? [0, 0, 1] : fib(cats.length, i)]));
  // targets for the spread: evenly spaced points over the ball, each handed to the nearest slice, then shared out
  const target = new Map();
  if (spread) {
    const N = Math.max(60, list.length * 8), pts = Array.from({ length: N }, (_, i) => fib(N, i)), byCat = new Map(cats.map((c) => [c, []]));
    for (const q of pts) { let best = cats[0], bd = -2; for (const c of cats) { const v = centre.get(c), d = v[0] * q[0] + v[1] * q[1] + v[2] * q[2]; if (d > bd) { bd = d; best = c; } } byCat.get(best).push(q); }
    for (const c of cats) { const mine = groups.get(c), pool = byCat.get(c).filter((q) => { const v = centre.get(c); return v[0] * q[0] + v[1] * q[1] + v[2] * q[2] > 0.12; }); // keep off the borders
      mine.forEach((x, k) => target.set(x.m.id, pool[Math.floor(((k + 0.5) * pool.length) / mine.length)] || centre.get(c))); }
  }
  // bag sizes as angles on the sphere: together they cover about half of its surface
  const sz = list.map((x) => 1 + 1.6 * Math.sqrt(val(x) / max)), unit = Math.sqrt((0.42 * 4) / sum(sz, (q) => q * q));
  // Keep clear space between categories: estimate each category's cluster radius from its bags (as they pack,
  // 1.22× apart, about 80% dense), and shrink every bag until neighbouring clusters leave a gap of MX_GAP between them.
  // So as bags are added they get smaller instead of the categories running into each other.
  const MX_GAP = 0.16, rho = new Map(cats.map((c) => [c, 0]));
  list.forEach((x, i) => { const c = x.m.category || 'other', r = 1.22 * sz[i] * unit; rho.set(c, rho.get(c) + r * r); });
  for (const c of cats) rho.set(c, Math.sqrt(rho.get(c) / 0.8));
  let shrink = 1;
  if (!spread) for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++) {
    const p = centre.get(cats[i]), q = centre.get(cats[j]), sep = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
    shrink = Math.min(shrink, Math.max(0.15, (sep - MX_GAP) / (rho.get(cats[i]) + rho.get(cats[j]))));
  }
  const prev = new Map(mx.nodes.map((n) => [n.d.m.id, n]));
  const ns = list.map((x, i) => {
    const c = centre.get(x.m.category || 'other'), k = groups.get(x.m.category || 'other').indexOf(x), a = k * 2.39996, d = 0.12 * shrink * Math.sqrt(k + 0.5);
    // start near the category centre, nudged out on a spiral
    const t1 = norm3(Math.abs(c[1]) < 0.9 ? [-c[2], 0, c[0]] : [1, 0, 0]), t2 = [c[1] * t1[2] - c[2] * t1[1], c[2] * t1[0] - c[0] * t1[2], c[0] * t1[1] - c[1] * t1[0]];
    const v = spread ? target.get(x.m.id).slice() : norm3([c[0] + d * (Math.cos(a) * t1[0] + Math.sin(a) * t2[0]), c[1] + d * (Math.cos(a) * t1[1] + Math.sin(a) * t2[1]), c[2] + d * (Math.cos(a) * t1[2] + Math.sin(a) * t2[2])]);
    return { d: x, cat: x.m.category || 'other', ang: sz[i] * unit * shrink, v };
  });
  // relax: bags push apart (by their angular size), and are pulled back toward their category's centre
  for (let it = 0; it < 220; it++) {
    const f = ns.map(() => [0, 0, 0]);
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const p = ns[i], q = ns[j], dx = p.v[0] - q.v[0], dy = p.v[1] - q.v[1], dz = p.v[2] - q.v[2], d = Math.hypot(dx, dy, dz) || 1e-3, min = (p.ang + q.ang) * 1.22;
      if (d < min) { const push = (min - d) / d * 0.5; f[i][0] += dx * push; f[i][1] += dy * push; f[i][2] += dz * push; f[j][0] -= dx * push; f[j][1] -= dy * push; f[j][2] -= dz * push; }
    }
    const pull = 0.05 * (1 - it / 260); // a firmer pull home keeps each category a tight cluster
    ns.forEach((n, i) => { const c = spread ? target.get(n.d.m.id) : centre.get(n.cat); n.v = norm3([n.v[0] + f[i][0] + (c[0] - n.v[0]) * pull, n.v[1] + f[i][1] + (c[1] - n.v[1]) * pull, n.v[2] + f[i][2] + (c[2] - n.v[2]) * pull]); });
  }
  // DOM: reuse elements so filtered bags glide on the sphere; new ones fade in, removed ones fade out
  const keep = new Set(ns.map((n) => n.d.m.id));
  space.querySelectorAll('.mb').forEach((el) => { if (!keep.has(el.dataset.k)) { el.classList.add('gone'); setTimeout(() => el.remove(), 300); } });
  mx.nodes = ns.map((n) => {
    // The bag that pictures this model: one in a colour that has a studio shot, else one with a photo, else any.
    const x = n.d, bg = x.bags.find((q) => shotFor(q.model_id, q.color)) || x.bags.find((q) => safeImg(q.image_url)) || x.bags[0], old = prev.get(x.m.id);
    const inner = `<span class="mbi">${bagPic(bg)}<span class="mb-name">${esc(bagName(bg))}</span></span>`;
    let el = space.querySelector(`.mb[data-k="${CSS.escape(x.m.id)}"]:not(.gone)`);
    if (el && el._inner !== inner) { el.innerHTML = inner; el._inner = inner; } // a studio shot was added or changed since
    if (!el) {
      el = document.createElement('button'); el.className = 'mb new'; el.dataset.mx = 'pick'; el.dataset.k = x.m.id;
      el.innerHTML = inner; el._inner = inner;
      space.appendChild(el); requestAnimationFrame(() => el.classList.remove('new'));
    }
    el.setAttribute('aria-label', `${bagName(bg)}: ${plural(x.carriers, '{n} schlepper', '{n} schleppers')}`);
    el.style.setProperty('--tint', tintOf(x.color));
    return { ...n, el, cur: old ? old.cur : n.v.slice(), curAng: old ? old.curAng : n.ang };
  });
  space.querySelectorAll('.mx-cat, .mx-key').forEach((el) => el.remove());
  // Several categories picked: each hub is a small square with a letter, and a one-line key above the ball names them.
  // One letter when it's unique among those shown, else a two-letter code (backpack BP, briefcase BC, …).
  const CODE2 = { backpack: 'BP', briefcase: 'BC', daypack: 'DP', duffel: 'DF', travel_pack: 'TP', tote: 'TO', sling: 'SL', messenger: 'MS', roller: 'RL', other: 'OT' };
  const first = (c) => (catName(c) || c).trim().charAt(0).toUpperCase();
  const code = (c) => (cats.filter((o) => first(o) === first(c)).length > 1 ? CODE2[c] || (catName(c) || c).slice(0, 2).toUpperCase() : first(c));
  const lettered = mx.spread;
  if (lettered) {
    const key = document.createElement('div'); key.className = 'mx-key mono';
    key.innerHTML = cats.map((c) => `<button type="button" data-mx="cats" data-k="${esc(c)}" style="--cc:${catColor(c)}" title="${esc(t('Show every category'))}"><b>${esc(code(c))}</b>${esc(catName(c))} <span>${groups.get(c).length}</span></button>`).join('');
    space.appendChild(key);
  }
  mx.hubs = cats.map((c) => {
    const mine = mx.nodes.filter((n) => n.cat === c), v = norm3([sum(mine, (n) => n.v[0]), sum(mine, (n) => n.v[1]), sum(mine, (n) => n.v[2])]);
    const el = document.createElement('button'); el.className = 'mx-cat mono'; el.dataset.mx = 'cats'; el.dataset.k = c; el.style.setProperty('--cc', catColor(c));
    el.title = mx.cats.has(c) ? t('Show every category') : t('Show only {cat}', { cat: catName(c) });
    if (lettered) { el.classList.add('letter'); el.setAttribute('aria-label', `${catName(c)} ${mine.length}`); el.innerHTML = esc(code(c)); }
    else el.innerHTML = `${esc(catName(c))} <span>${mine.length}</span>`;
    space.appendChild(el);
    return { cat: c, v, el, color: catColor(c) };
  });
  // shared brands between categories: faint chords between their hubs
  const brands = new Map(cats.map((c) => [c, new Set(groups.get(c).map((x) => x.m.brand_id))]));
  mx.bridges = [];
  for (let i = 0; i < mx.hubs.length; i++) for (let j = i + 1; j < mx.hubs.length; j++) {
    const a = brands.get(mx.hubs[i].cat), n = [...brands.get(mx.hubs[j].cat)].filter((q) => a.has(q)).length;
    if (n >= 2) mx.bridges.push([mx.hubs[i], mx.hubs[j]]);
  }
  mx.Rt = 0.38 + 0.62 * Math.sqrt(list.length / Math.max(1, mx.total || list.length)); // share of the full radius
  if (!mx.R) mx.R = mx.Rt;
  showPick();
  startSpin();
}
// The matrix turns like a ball: its orientation is a 3×3 rotation, and every drag, wheel turn or idle step
// rotates it about the screen's own axes (vertical for side to side, horizontal for up and down), with no limit.
function mxM() {
  if (!mx.M) { const { lam, phi } = mx.rot, cl = Math.cos(lam), sl = Math.sin(lam), cp = Math.cos(phi), sp = Math.sin(phi); mx.M = [cl, 0, sl, -sp * -sl, cp, -sp * cl, cp * -sl, sp, cp * cl]; }
  return mx.M;
}
function turnMx(ay, ax) {
  // ay: about the screen's vertical axis (drag right turns the front to the right); ax: about the horizontal axis (drag down tips the top toward you)
  const M = mxM(), cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
  const R = [cy, 0, sy, sx * sy, cx, -sx * cy, -cx * sy, sx, cx * cy]; // Rx(ax) · Ry(ay)
  const N = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) N[r * 3 + c] = R[r * 3] * M[c] + R[r * 3 + 1] * M[3 + c] + R[r * 3 + 2] * M[6 + c];
  // keep it a clean rotation (rounding drifts over thousands of turns)
  const a = norm3([N[0], N[3], N[6]]), b0 = [N[1], N[4], N[7]], d = a[0] * b0[0] + a[1] * b0[1] + a[2] * b0[2], b = norm3([b0[0] - d * a[0], b0[1] - d * a[1], b0[2] - d * a[2]]);
  const c3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  mx.M = [a[0], b[0], c3[0], a[1], b[1], c3[1], a[2], b[2], c3[2]];
}
function rot3(v) { const M = mxM(); return [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]]; }
function startSpin() { mx.movedAt = performance.now(); mx.drawn = false; if (mx.raf) return; mx.last = performance.now(); mx.raf = requestAnimationFrame(spinFrame); }
function spinFrame(now) {
  mx.raf = 0;
  if (!mx.open || document.hidden) return;
  const space = $('#mx-space'), cv = space && space.querySelector('canvas.mx-sky'); if (!cv) return;
  // Kept cheap: about 30 frames a second, and no work at all while it is held still (hover, an open dialog,
  // the window in the background) once everything has settled into place.
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, held = mx.hover || $('#modal').open || !document.hasFocus() || reduce, paused = held || mx.drag;
  const settled = Math.abs(mx.Rt - mx.R) < 0.002 && now - (mx.movedAt || 0) > 1500;
  if ((held && !mx.drag && settled && mx.drawn) || now - mx.last < 30) { mx.raf = requestAnimationFrame(spinFrame); return; }
  const dt = Math.min(0.05, (now - mx.last) / 1000); mx.last = now; mx.drawn = true;
  const W = space.clientWidth, H = space.clientHeight, cx = W / 2, cy = H / 2;
  if (mx.fling && !mx.drag) { // a flicked ball keeps rolling for a moment, then the slow spin takes over again
    turnMx(mx.fling[0] * dt, mx.fling[1] * dt); const f = Math.pow(0.04, dt); mx.fling[0] *= f; mx.fling[1] *= f;
    if (Math.hypot(mx.fling[0], mx.fling[1]) < 0.05) mx.fling = null; else mx.movedAt = now;
  } else if (!paused && !mx.cats.size) turnMx(dt * 0.07, 0); // picked categories stay facing you
  mx.R += (mx.Rt - mx.R) * Math.min(1, dt * 5);
  const R = (Math.min(W, H) / 2 - MX_MARGIN) * mx.R;
  for (const n of mx.nodes) { const k = Math.min(1, dt * 6); n.cur = norm3([n.cur[0] + (n.v[0] - n.cur[0]) * k, n.cur[1] + (n.v[1] - n.cur[1]) * k, n.cur[2] + (n.v[2] - n.cur[2]) * k]); n.curAng += (n.ang - n.curAng) * k; }
  // canvas: sphere outline, a few meridians and parallels, bridges, spokes
  const dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
  // Theme colours are read once a second, not on every frame.
  if (!mx.css || now - mx.cssAt > 1000) { const cs = getComputedStyle(document.documentElement), memo = new Map(); mx.css = { getPropertyValue: (k) => { if (!memo.has(k)) memo.set(k, cs.getPropertyValue(k)); return memo.get(k); } }; mx.cssAt = now; }
  const g = cv.getContext('2d'), css = mx.css, wire = css.getPropertyValue('--wire').trim(), fine = css.getPropertyValue('--wire-fine').trim();
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  g.strokeStyle = wire; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = fine;
  const line = (pts) => { g.beginPath(); let up = false; for (const p of pts) { const r = rot3(p); if (r[2] < 0) { up = false; continue; } const X = cx + r[0] * R, Y = cy - r[1] * R; if (up) g.lineTo(X, Y); else g.moveTo(X, Y); up = true; } g.stroke(); };
  for (let m = 0; m < 6; m++) { const a = (m * Math.PI) / 6; line(Array.from({ length: 61 }, (_, i) => { const b = (i / 60) * Math.PI * 2; return [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)]; })); }
  for (const lat of [-0.5, 0, 0.5]) { const r = Math.cos(lat), y = Math.sin(lat); line(Array.from({ length: 61 }, (_, i) => { const b = (i / 60) * Math.PI * 2; return [Math.cos(b) * r, y, Math.sin(b) * r]; })); }
  const P = (v) => { const r = rot3(v); return { X: cx + r[0] * R, Y: cy - r[1] * R, z: r[2] }; };
  const hubP = new Map(mx.hubs.map((h) => { const mine = mx.nodes.filter((n) => n.cat === h.cat); h.v = norm3([sum(mine, (n) => n.cur[0]), sum(mine, (n) => n.cur[1]), sum(mine, (n) => n.cur[2])]); if (mx.spread) h.v = h.v.map((q) => q * 0.5); return [h.cat, P(h.v)]; }));
  g.setLineDash([3, 4]); g.strokeStyle = css.getPropertyValue('--dim').trim();
  for (const [a, b] of mx.bridges || []) { const p = hubP.get(a.cat), q = hubP.get(b.cat); if (p.z < 0 && q.z < 0) continue; g.globalAlpha = 0.18; g.beginPath(); g.moveTo(p.X, p.Y); g.lineTo(q.X, q.Y); g.stroke(); }
  g.setLineDash([]);
  const colorOf = new Map(mx.hubs.map((h) => [h.cat, h.color]));
  for (const n of mx.nodes) {
    const p = P(n.cur), h = hubP.get(n.cat); n.p = p;
    g.globalAlpha = p.z > 0 ? 0.42 : 0.08; g.strokeStyle = colorOf.get(n.cat); g.beginPath(); g.moveTo(h.X, h.Y); g.lineTo(p.X, p.Y); g.stroke();
  }
  for (const h of mx.hubs) { const p = hubP.get(h.cat); g.globalAlpha = p.z > 0 ? 1 : 0.15; g.fillStyle = colorOf.get(h.cat); g.beginPath(); g.arc(p.X, p.Y, 5, 0, Math.PI * 2); g.fill();
    h.el.style.transform = `translate(${p.X}px, ${p.Y}px) translate(-50%, calc(-100% - 10px))`; h.el.classList.toggle('back', !mx.spread && p.z < 0.05); }
  g.globalAlpha = 1;
  // bags: front ones full size and clickable, back ones small and faint
  for (const n of mx.nodes) {
    const p = n.p, depth = (p.z + 1) / 2, r = n.curAng * R * (0.55 + 0.45 * depth);
    // Sizes in whole pixels, and only written when they change: resizing forces layout, moving doesn't.
    const d = Math.max(2, Math.round(r * 2)), z = Math.round(depth * 100), back = p.z < 0, el = n.el, st = el._st || (el._st = {});
    el.style.transform = `translate(${(p.X - d / 2).toFixed(1)}px, ${(p.Y - d / 2).toFixed(1)}px)`;
    if (st.d !== d) { el.style.width = el.style.height = d + 'px'; st.d = d; }
    if (st.z !== z) { el.style.zIndex = String(z); st.z = z; }
    if (st.back !== back) { el.classList.toggle('back', back); st.back = back; }
    const eL = p.X < 110, eR = p.X > W - 110;
    if (st.eL !== eL) { el.classList.toggle('edge-l', eL); st.eL = eL; }
    if (st.eR !== eR) { el.classList.toggle('edge-r', eR); st.eR = eR; }
  }
  mx.raf = requestAnimationFrame(spinFrame);
}
// Picking only highlights the bag; nothing moves.
function showPick() {
  mx.movedAt = performance.now(); // the layout is about to move: keep drawing until it settles
  const space = $('#mx-space'); if (!space) return;
  space.querySelectorAll('.mb').forEach((el) => el.classList.toggle('picked', el.dataset.k === mx.pick));
}
// Full bag profile: everything known about a bag model, across everyone who carries it.
const MX_LEFT = 260, MX_MARGIN = 54; // the matrix's filter column, and the gap its sphere keeps from the edges; the globe uses both to match it
const bp = { id: null, color: '' }; // the open bag profile and the colour it is showing
function openBagProfile(modelId, keep = false, color = '') {
  const x = matrixModels().find((q) => q.m.id === modelId); if (!x) return;
  const m = x.m, br = B.get(m.brand_id) || {};
  const mats = [...new Set(x.bags.map((b) => b.material || m.material).filter(Boolean))];
  const caps = [...new Set(x.bags.map((b) => capOf(b, m)).filter(Boolean))].sort((a, b) => a - b);
  const colors = {}; x.bags.forEach((b) => { if (b.color) colors[b.color] = (colors[b.color] || 0) + 1; });
  // Colours on show: the ones people own, plus any that already have a studio shot.
  const shots = (world.studioshots || []).filter((q) => q.model_id === m.id && safeImg(q.image_url));
  shots.forEach((q) => { if (!(q.color in colors)) colors[q.color] = 0; });
  const colorList = Object.entries(colors).sort((a, b) => b[1] - a[1]).map((q) => q[0]);
  if (color && color in colors) bp.color = color; // opened from a particular bag: show its colour
  else if (bp.id !== m.id || !keep || !(bp.color in colors)) bp.color = colorList.find((c) => shotFor(m.id, c)) || colorList[0] || '';
  bp.id = m.id;
  const col = bp.color, shot = col && shotFor(m.id, col), by = shot && S.get(shot.schleper_id);
  const rep = x.bags.find((q) => q.color === col && q.image_credit) || { id: '', model_id: m.id, color: col };
  const photos = x.bags.filter((b) => ownPhoto(b)).map((b) => ({ b, s: S.get(b.schleper_id), h: score('photo', b.id) })).filter((q) => q.s).sort((a, b) => b.h - a.h);
  const studioLine = shot
    ? `<div class="bp-studio mono"><span>${esc(t('Studio shot'))}${by ? ` · @${esc(by.handle)}` : ''}</span>${world.admin ? `<button class="admin-act" data-act="studio-add" data-id="${esc(m.id)}" data-color="${esc(col)}">${esc(t('Replace'))}</button><button class="admin-act" data-act="studio-remove" data-id="${esc(shot.id)}">${esc(t('Remove'))}</button>` : ''}</div>`
    : world.admin ? `<button class="small bp-add-studio admin-act" data-act="studio-add" data-id="${esc(m.id)}" data-color="${esc(col)}">+ ${esc(col ? t('Add a {color} studio shot', { color: t(col) }) : t('Add a studio shot'))}</button>` : '';
  const ids = new Set(x.bags.map((b) => b.id));
  const trips = world.schleps.filter((sc) => !isPrivate(sc) && String(sc.bag_ids || '').split(',').some((id) => ids.has(id))).sort((a, b) => km(b) - km(a));
  const fixes = (world.repairs || []).filter((r) => ids.has(r.bag_id));
  const places = []; const seen = new Set();
  for (const b of x.bags) for (const p of placesOf(b)) { const key = city(p.label).toLowerCase(); if (!seen.has(key)) { seen.add(key); places.push(p); } }
  const votes = sum(x.bags, (b) => score('bag', b.id));
  const people = x.bags.map((b) => ({ b, s: S.get(b.schleper_id), st: bagStats(b) })).filter((q) => q.s).sort((a, b) => b.st.km - a.st.km);
  const dlg = $('#modal');
  dlg.innerHTML = `<div class="bagprof">
    <button class="ghost close" data-act="close-modal" aria-label="${esc(t('Close'))}">✕</button>
    <div class="bp-head"><div class="bp-left"><div class="bp-pic" style="color:${tintOf(col || x.color)}">${bagPic(rep, true)}</div>${studioLine}<div class="bp-new" data-k="${esc(m.id + '|' + col)}">${findNew({ model_id: m.id, color: col })}</div></div>
      <div><div class="mono dim">${esc(br.name || '')}</div><h2 class="bagname">${esc(m.name)}</h2>
        <div class="mono dim">${esc(catName(m.category))}${mats.length ? ' · ' + mats.map((q) => esc(t(matName(q)))).join(', ') : ''}${caps.length ? ' · ' + (caps.length > 1 ? `${caps[0]}–${caps.at(-1)}L` : caps[0] + 'L') : ''}</div>
        <div class="bp-colors">${colorList.map((c) => `<button class="bp-color ${c === col ? 'on' : ''}" data-act="bp-color" data-k="${esc(c)}" aria-pressed="${c === col}" title="${esc(world.admin ? (shotFor(m.id, c) ? t('Has a studio shot') : t('No studio shot yet')) : t(c))}"><i class="sw sm" style="--sw:${COLOR_HEX[c]}"></i>${esc(t(c))}${colors[c] > 1 ? ` ×${colors[c]}` : ''}${shotFor(m.id, c) || !world.admin ? '' : '<em aria-hidden="true">+</em>'}</button>`).join('')}</div>
        ${zipLine(m) ? `<div class="mono dim bp-zip">${esc(t('Zipper'))}: ${esc(zipLine(m))}</div>` : ''}
        ${tagsOfModel(m).length ? `<div class="chips">${tagsOfModel(m).map((g) => `<span class="chip">#${esc(g)}</span>`).join('')}</div>` : ''}</div></div>
    <div class="statline bp-stats"><div><b>${x.carriers}</b><span class="mono">${esc(t('carry it'))}</span></div><div><b>${fmtKm(x.km)}</b><span class="mono">km</span></div><div><b>${x.score.toLocaleString(langTag())}</b><span class="mono">${esc(t('score'))}</span></div><div><b>${trips.length}</b><span class="mono">${esc(t('schleps'))}</span></div><div><b>${fixes.length}</b><span class="mono">${esc(t('repairs'))}</span></div><div><b>${votes > 0 ? '+' : ''}${votes}</b><span class="mono">${esc(t('votes'))}</span></div></div>
    <div class="section"><h3><span>${esc(t('Community photos'))}</span></h3>${photos.length
      ? `<div class="cp-grid">${photos.map(({ b, s: sp, h }, i) => { const on = myVote('photo', b.id) > 0, mineP = b.schleper_id === world.me, smp = SAMPLE.has(b.id); return `<figure class="cp"><div class="cp-pic"><img src="${esc(ownPhoto(b))}" alt="${esc(t('{who}’s {bag}', { who: '@' + sp.handle, bag: m.name }))}" loading="lazy" referrerpolicy="no-referrer">${i === 0 && h > 0 ? `<span class="cp-top mono">${esc(t('Top photo'))}</span>` : ''}</div><figcaption><button class="ghost link mono" data-act="bp-person" data-id="${esc(sp.id)}">@${esc(sp.handle)}</button>${b.color ? `<span class="mono dim"><i class="sw sm" style="--sw:${COLOR_HEX[b.color]}"></i>${esc(t(b.color))}</span>` : ''}<button class="heart ${on ? 'on' : ''}" data-act="heart-photo" data-id="${esc(b.id)}" aria-pressed="${on}" ${mineP ? 'disabled title="' + esc(t('Your photo')) + '"' : smp ? 'disabled title="' + esc(t('Sample, not votable')) + '"' : `aria-label="${esc(t('Heart this photo'))}"`}>${HEART}<span>${h}</span></button></figcaption>${world.admin ? `<button class="cp-promote mono admin-act" data-act="photo-promote" data-id="${esc(b.id)}">${esc(t('Make studio shot'))}</button>` : ''}</figure>`; }).join('')}</div><p class="note">${esc(t('From schleppers’ own trunks. Hearts decide the order.'))}</p>`
      : `<p class="note">${esc(t('None yet. Add this bag to your trunk with your own photo and it shows up here.'))}</p>`}</div>
    ${places.length ? `<div class="section"><h3><span>${esc(t('Places it’s been'))}</span></h3><div class="places">${places.slice(0, 18).map((p) => `<span class="pchip" title="${esc(p.label)}">${placeChip(p)}</span>`).join('')}</div></div>` : ''}
    <div class="section"><h3><span>${esc(t('Who carries it'))}</span></h3>${people.map(({ b, s: sp, st }) => `<div class="row click" data-act="bp-person" data-id="${esc(sp.id)}">${avatar(sp)}<div class="body"><div class="title">${esc(sp.display_name)}</div><div class="mono">@${esc(sp.handle)} · ${esc(city(sp.home_city))}</div>${bagSpecs(b)}${openBadge(b)}${askLine(b)}${condLine(b)}</div><div class="pts"><b>${fmtKm(st.km)}</b><span class="mono">km</span>${world.admin && (SAMPLE.has(b.id) || LOCAL) && b.schleper_id !== (me() || {}).id ? `<button type="button" class="small admin-act bp-del" data-act="delete-demo-bag" data-id="${esc(b.id)}" data-back="${esc(m.id)}">${esc(t('Delete sample bag'))}</button>` : ''}</div></div>`).join('')}</div>
    ${trips.length ? `<div class="section"><h3><span>${esc(t('Schleps it’s been on'))}</span></h3>${trips.slice(0, 6).map((sc) => { const p = S.get(sc.schleper_id) || {}; return `<div class="row click" data-act="bp-schlep" data-id="${esc(sc.id)}"><div class="body"><div class="title">${tx('schlep', sc.id, 'title', sc.title, sc.schleper_id)}</div><div class="dim">${esc(routeText(sc))}</div><div class="mono">@${esc(p.handle)} · ${fmtKm(km(sc))} km</div></div></div>`; }).join('')}</div>` : ''}
    ${fixes.length ? `<div class="section"><h3><span>${esc(t('Repairs'))}</span></h3>${fixes.slice(0, 4).map((r) => `<div class="row"><div class="body"><div class="title">${tx('repair', r.id, 'title', r.title || t('Repair'), r.schleper_id)}</div>${r.story ? `<div class="dim">${tx('repair', r.id, 'story', r.story, r.schleper_id)}</div>` : ''}</div></div>`).join('')}</div>` : ''}
    <div class="btns"><button data-act="close-modal">${esc(t('Close'))}</button><button class="primary" data-act="bp-globe" data-id="${esc(m.id)}">${esc(t('Show who carries it on the globe'))}</button></div>
  </div>`;
  if (!dlg.open) dlg.showModal();
  if (!keep) zoomBagModal(true);
  // "Find it new" preview: the first image result for this bag and colour, linked to the shopping search.
  const k = m.id + '|' + col;
  newPreview(m.id, col).then((pv) => {
    const box = dlg.querySelector('.bp-new'); if (!pv || !box || box.dataset.k !== k || !safeImg(pv.thumb)) return;
    box.innerHTML = `<a class="bp-new-card" href="${esc(newUrl({ model_id: m.id, color: col }))}" target="_blank" rel="noopener sponsored" data-act="noop"><img src="${esc(pv.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"><span><b class="mono">${esc(t('Find it new'))} ↗</b><em>${esc(pv.credit ? t('First result: {source}', { source: pv.credit }) : t('First result'))}</em></span></a>`;
  });
}
// Admin: make a schlepper's own bag photo the studio shot for a colour. The photo is copied, so it stays the
// studio shot even if they later change or delete their bag; they keep the credit.
function openPromoteForm(bag) {
  const m = M.get(bag.model_id); if (!m) return;
  const br = B.get(m.brand_id) || {}, who = S.get(bag.schleper_id), dlg = $('#modal'), back = m.id;
  if (dlg.open) dlg.close();
  const form = openForm(`<h2>${esc(t('Make this the studio shot?'))}</h2>
    <div class="preview"><img src="${esc(ownPhoto(bag))}" alt="" referrerpolicy="no-referrer"></div>
    <p class="note">${esc(t('{who}’s photo becomes the picture of the {bag} in the colour you pick, everywhere on the site. It replaces any studio shot that colour already has.', { who: who ? '@' + who.handle : t('This schlepper'), bag: `${br.name || ''} ${m.name}`.trim() }))}</p>
    <label>${esc(t('Colour in the photo'))}<select name="color">${BAG_COLORS.map((c) => `<option value="${c}" ${c === bag.color ? 'selected' : ''}>${esc(t(c))}</option>`).join('')}</select></label>`,
  async (f) => {
    await call('promotePhoto', { bag_id: bag.id, color: f.color.value });
    bp.id = back; bp.color = f.color.value; render(); if (mx.open) renderMatrix(); toast(t('Studio shot set'));
    setTimeout(() => openBagProfile(back, true), 0);
  }, { admin: true });
  $('button[type=submit]', form).textContent = t('Make studio shot');
  backToBag(form, back);
}
// Only cutouts are saved as bag pictures. When the background can't be removed, the photo is not kept.
const NO_CUT = () => t('We couldn’t cut the bag out of that photo, so it wasn’t added. Try again, or use a photo with a plainer backdrop.');
// The studio shot is the one picture of a bag model in a colour that everyone sees.
function openStudioForm(modelId, color) {
  const m = M.get(modelId); if (!m) return;
  const br = B.get(m.brand_id) || {}, dlg = $('#modal'); let photo = null, busy = false;
  const replacing = !!shotFor(modelId, color); // only an admin gets here with a shot already in place
  if (dlg.open) dlg.close();
  const form = openForm(`<h2>${esc(replacing ? t('Replace the studio shot') : t('Add a studio shot'))}</h2>
    <p class="note">${esc(t('This becomes the picture of the {bag} for everyone, so make it a clean one: the whole bag, front on, on a plain backdrop, nothing else in the frame.', { bag: `${br.name || ''} ${m.name}`.trim() }))}</p>
    <label>${esc(t('Colour in the photo'))}<select name="color">${BAG_COLORS.map((c) => `<option value="${c}" ${c === color ? 'selected' : ''}>${esc(t(c))}</option>`).join('')}</select></label>
    <label>${esc(t('Photo'))}<input type="file" name="photo" accept="image/*"></label>
    <div class="preview"><span class="note" id="photo-status">${esc(t('No photo yet. Choose a file, paste a copied image, or drop one here. A plain backdrop gives the cleanest cutout.'))}</span></div>`,
  async (f) => {
    if (busy) return t('Still working on the photo…');
    if (!photo) return t('Add a photo');
    // Same pixel-build as saving a bag, so the wait (upload and filing) visibly has something going on.
    const anim = startPixelSave(dlg, { image: photo, glyph: glyphFor(m.category || ''), label: t('SAVING'), slowNote: t('Still saving. Uploading the photo can take 10 to 20 seconds.') });
    dlg.dataset.saving = '1';
    try { await call('addStudioShot', { model_id: modelId, color: f.color.value, image_data: photo }); await anim.finish(); }
    catch (e) { anim.fail(); throw e; }
    finally { delete dlg.dataset.saving; }
    bp.id = modelId; bp.color = f.color.value; render(); if (mx.open) renderMatrix(); toast(t('Studio shot added')); // and straight back to wherever the bag was opened from (the matrix, usually)
  }, { admin: true });
  backToBag(form, modelId);
  const take = async (file) => {
    const box = $('.preview', form); if (!file || busy) return;
    busy = true; box.innerHTML = `<span class="note" id="photo-status">${esc(t('Looks great, sprucing it up a bit…'))}</span>`;
    // Same scan-line progress as the add-bag form: their photo, swept in passes, with a percentage.
    const status = $('#photo-status', form), line = t('Looks great, sprucing it up a bit…');
    const loop = startScanLoop(box, file, (pct) => { status.textContent = `${line} ${pct}%`; });
    try {
      const r = await prepareBagPhoto(file, { cutout: true, model: cfg().cutout_model, bgMatch: cfg().cutout_bg_match, edge: cfg().cutout_edge, onProgress: (p) => loop && loop.setProgress(p) });
      if (loop) await loop.finish();
      if (!r.cut) throw new Error(NO_CUT());
      photo = r.dataUrl; box.innerHTML = `<img src="${r.dataUrl}" alt="${esc(t('Bag photo preview'))}">`;
    } catch (e) { if (loop) loop.stop(); photo = null; box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    busy = false;
  };
  form.photo.addEventListener('change', () => take(form.photo.files[0]));
  removablePhoto(form, form.photo, () => { photo = null; });
  // Paste a copied image (button or Cmd/Ctrl+V), or drop a file on the form.
  pastePhoto(form, form.photo);
  form.addEventListener('dragover', (e) => e.preventDefault());
  form.addEventListener('drop', (e) => { const f = [...((e.dataTransfer && e.dataTransfer.files) || [])].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); take(f); } });
}
// Every photo picker gets a "Remove photo" once a picture is in: it clears the picker and the prepared picture, puts
// the empty box back, and you can choose, paste or drop another. onClear resets the form's own state.
function removablePhoto(form, input, onClear, emptyHTML) {
  const box = $('.preview', form), wasHidden = box ? box.hidden : false, empty = emptyHTML !== undefined ? emptyHTML : box ? box.innerHTML : '';
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'small ghost photo-rm'; btn.hidden = true;
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>${esc(t('Remove photo'))}`;
  (box || input.closest('label')).after(btn);
  const sync = () => { btn.hidden = box ? !box.querySelector('img') : !input.files.length; };
  input.addEventListener('change', sync);
  if (box) new MutationObserver(sync).observe(box, { childList: true, subtree: true });
  btn.addEventListener('click', () => {
    input.value = ''; onClear();
    if (box) { box.innerHTML = empty; box.hidden = wasHidden; }
    const err = $('.err', form); if (err) err.textContent = '';
    sync(); input.focus();
  });
  sync();
  return btn;
}
// A photo picker that also takes a copied image: a "Paste image" button (phones have no Cmd+V), plus Cmd/Ctrl+V anywhere in the form.
// The pasted image is handed to the file input, so each form keeps reading form.photo.files as before.
function pastePhoto(form, input) {
  const give = (file) => { try { const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; } catch (_) { return false; } input.dispatchEvent(new Event('change', { bubbles: true })); return true; };
  const fromPaste = (cd) => { if (!cd) return null; const f = [...(cd.files || [])].find((x) => /^image\//.test(x.type)); if (f) return f; const it = [...(cd.items || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type)); return it ? it.getAsFile() : null; };
  const row = document.createElement('div'); row.className = 'paste-row';
  // Two ways in: the button reads the clipboard directly (Safari, Android Chrome, desktop); where the browser won't allow
  // that (Chrome and Firefox on iPhone, which can't ask), a box you press and hold, then Paste from the phone's own menu.
  const canRead = !!(navigator.clipboard && navigator.clipboard.read && window.DataTransfer);
  row.innerHTML = `${canRead ? `<button type="button" class="small paste-btn">${esc(t('Paste image'))}</button>` : ''}
    <div class="paste-zone" contenteditable="true" role="textbox" aria-label="${esc(t('Paste a copied image here'))}" ${canRead ? 'hidden' : ''} data-ph="${esc(t('Press and hold here, then tap Paste'))}"></div>
    <span class="note paste-msg" role="status"></span>`;
  input.closest('label').after(row);
  const msg = $('.paste-msg', row), zone = $('.paste-zone', row);
  const showZone = (text) => { zone.hidden = false; msg.textContent = text || ''; zone.focus(); };
  form.addEventListener('paste', (e) => {
    const f = fromPaste(e.clipboardData);
    if (f) { e.preventDefault(); if (give(f)) { msg.textContent = ''; zone.textContent = ''; if (canRead) zone.hidden = true; } return; }
    if (e.target === zone) { e.preventDefault(); msg.textContent = t('That wasn’t an image. Copy a photo first: press and hold it, then Copy.'); }
  });
  zone.addEventListener('input', () => { zone.textContent = ''; }); // never keep anything typed or dropped in as text
  if (!canRead) return;
  $('.paste-btn', row).addEventListener('click', async () => {
    msg.textContent = '';
    try {
      // Must run straight from the tap: Safari then shows its own "Paste" bubble to confirm.
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((x) => /^image\//.test(x));
        if (type) { const blob = await item.getType(type); give(new File([blob], `pasted.${(type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type })); return; }
      }
      msg.textContent = t('There’s no image on your clipboard. Copy a photo first: press and hold it, then Copy.');
    } catch (e) {
      showZone(t('This browser won’t hand over the clipboard from a button. Press and hold the box below, then tap Paste.'));
    }
  });
}
// The bag profile grows out of the bag you clicked, and shrinks back into it when it closes.
const bagEl = () => mx.pick && $(`#mx-space .mb[data-k="${CSS.escape(mx.pick)}"] .mbi`);
function zoomFrom(dlg, el) {
  const a = el.getBoundingClientRect(), b = dlg.getBoundingClientRect();
  if (!a.width || !b.width) return null;
  const s = Math.max(0.04, Math.min(a.width / b.width, a.height / b.height));
  return `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${s})`;
}
function zoomBagModal(open) {
  const dlg = $('#modal'), el = bagEl();
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = el && !reduce ? zoomFrom(dlg, el) : null;
  if (open) {
    if (from) dlg.animate([{ transform: from, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
    if (el) el.animate([{ transform: 'scale(1.22)' }, { transform: 'scale(1.6)', opacity: 0.3 }, { transform: 'scale(1.22)', opacity: 1 }], { duration: 340 });
    return;
  }
  if (!dlg.open || dlg.dataset.closing) return;
  if (!from) { dlg.close(); return; }
  dlg.dataset.closing = '1';
  const done = () => { delete dlg.dataset.closing; dlg.close(); if (el) el.animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1.22)' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); };
  dlg.animate([{ transform: 'none', opacity: 1 }, { transform: from, opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' }).finished.then(() => { done(); dlg.getAnimations().forEach((q) => q.cancel()); }, done);
}
const isBagProfile = () => !!$('#modal .bagprof');
// once the profile is gone, nothing is picked: no lingering label on the bag
$('#modal').addEventListener('close', () => {
  if (mx.pick) { mx.pick = null; showPick(); mx.hover = false; }
  // the browser hands focus back to the bag button, which would keep its label showing
  setTimeout(() => { const a = document.activeElement; if (a && a.closest && a.closest('#mx-space .mb')) a.blur(); });
});
// Escape and clicks outside the box close the bag profile the same animated way.
$('#modal').addEventListener('cancel', (e) => { if (isBagProfile()) { e.preventDefault(); zoomBagModal(false); } });
$('#modal').addEventListener('click', (e) => {
  if (e.target !== $('#modal') || !isBagProfile()) return;
  const r = $('#modal').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) zoomBagModal(false);
});
document.addEventListener('click', (e) => {
  if (!mx.open) return;
  const b = e.target.closest('[data-mx]');
  if (!b) { if (mx.pick && e.target.closest('#mx-space') && !e.target.closest('.mx-card')) { mx.pick = null; showPick(); } return; }
  const k = b.dataset.k;
  switch (b.dataset.mx) {
    case 'close': closeMatrix(); break;
    case 'size': mx.size = k; renderMatrix(); break;
    case 'filterstoggle': mx.filtersOpen = !mx.filtersOpen; renderMatrix(); break;
    case 'brandsmore': mx.brandsOpen = !mx.brandsOpen; renderMatrix(); break;
    case 'cats': case 'brands': case 'tags': case 'mats': case 'colors': case 'caps': case 'offers': { const set = mx[b.dataset.mx]; set.has(k) ? set.delete(k) : set.add(k); mx.pick = null; renderMatrix(); break; }
    case 'clear': ['cats', 'brands', 'tags', 'mats', 'colors', 'caps', 'offers'].forEach((q) => mx[q].clear()); renderMatrix(); break;
    case 'pick': mx.pick = k; showPick(); openBagProfile(k); break;
    case 'person': closeMatrix(); select(k); break;
    case 'globe': { closeMatrix(); const fake = document.createElement('button'); fake.dataset.act = 'filter'; fake.dataset.t = 'model'; fake.dataset.v = k; document.body.appendChild(fake); fake.click(); fake.remove(); break; }
  }
});
document.addEventListener('keydown', (e) => { if (mx.open && e.key === 'Escape' && !$('#modal').open) closeMatrix(); });
// turn the sphere by dragging; hovering a bag holds it still so it's easy to click
// Dragging works from anywhere on the sphere, bags included. A bag (or category label) only opens on a quick tap:
// press and let go within 400 ms without moving more than 6 px. A drag or a long press never opens it.
const MX_TAP_MS = 400, MX_TAP_PX = 6;
document.addEventListener('pointerdown', (e) => {
  if (!mx.open || !e.target.closest('#mx-space') || e.button > 0) return;
  const now = performance.now();
  mx.drag = { x: e.clientX, y: e.clientY, t: now, v: [0, 0], x0: e.clientX, y0: e.clientY, t0: now, moved: 0 }; mx.fling = null; mx.noTap = false;
  try { const sel = window.getSelection(); if (sel && sel.rangeCount) sel.removeAllRanges(); } catch (_) { /* nothing selected */ }
});
document.addEventListener('pointermove', (e) => {
  if (mx.drag) {
    const now = performance.now(), dx = e.clientX - mx.drag.x, dy = e.clientY - mx.drag.y, dt = Math.max(1, now - mx.drag.t) / 1000;
    mx.drag.moved = Math.max(mx.drag.moved, Math.hypot(e.clientX - mx.drag.x0, e.clientY - mx.drag.y0));
    if (mx.drag.moved <= MX_TAP_PX) return; // not a drag yet: leave the ball still so a tap lands on the bag
    turnMx(dx * 0.006, dy * 0.006);
    mx.drag.v = [mx.drag.v[0] * 0.6 + (dx * 0.006 / dt) * 0.4, mx.drag.v[1] * 0.6 + (dy * 0.006 / dt) * 0.4]; // recent speed, for the fling
    mx.drag.x = e.clientX; mx.drag.y = e.clientY; mx.drag.t = now; mx.movedAt = now;
  }
  if (mx.open) mx.hover = !!(e.target.closest && e.target.closest('#mx-space .mb:not(.back), #mx-space .mx-cat:not(.back)'));
});
document.addEventListener('pointerup', () => {
  if (mx.drag) { mx.noTap = mx.drag.moved > MX_TAP_PX || performance.now() - mx.drag.t0 > MX_TAP_MS; mx.movedAt = performance.now(); const v = mx.drag.v, sp = Math.hypot(v[0], v[1]); if (performance.now() - mx.drag.t < 120 && sp > 0.4) { const k = Math.min(1, 6 / sp); if (mx.drag.moved > MX_TAP_PX) { mx.fling = [v[0] * k, v[1] * k]; startSpin(); } } }
  mx.drag = null;
});
document.addEventListener('click', (e) => { if (mx.noTap && e.target.closest && e.target.closest('#mx-space')) { mx.noTap = false; e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('pointercancel', () => { if (mx.drag) mx.noTap = true; mx.drag = null; });
// Pinching on the globe or the matrix zooms them, not the page. iPhone Safari pinch-zooms the whole page on top of
// touch-action, so stop its own gesture events (and two-finger touch moves) when they start on either.
const onStage = (e) => { const el = e.target && e.target.closest ? e.target : null; return !!el && !!el.closest('#globe, #stage, #mx-space, #matrix .mx-space') && !el.closest('dialog, #feed, #drawer, .mx-filters'); };
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => { if (onStage(e)) e.preventDefault(); }, { passive: false }));
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && onStage(e)) e.preventDefault(); }, { passive: false });
document.addEventListener('selectstart', (e) => { if (mx.open && e.target.closest && e.target.closest('#mx-space')) e.preventDefault(); }); // belt and braces for browsers that ignore user-select
document.addEventListener('dragstart', (e) => { if (mx.open && e.target.closest && e.target.closest('#mx-space')) e.preventDefault(); });
document.addEventListener('wheel', (e) => {
  if (!mx.open || !e.target.closest('#mx-space')) return;
  e.preventDefault(); turnMx(-e.deltaX * 0.004, e.deltaY * 0.003); mx.movedAt = performance.now(); startSpin();
}, { passive: false });
window.addEventListener('resize', () => { if (mx.open) renderMatrix(); });

/* ---------------- navigation ---------------- */
function leaveFlat(center, zoom) {
  if (!state.flat) return;
  state.flat = false; $('#stage').classList.remove('flat'); mapApi.hide();
  globe.setView(center, Math.min(zoom, EXIT_FLAT - 0.1)); globe.pause(false); renderStats();
}
function enterFlat(center, zoom) {
  if (state.flat || !mapApi) return;
  state.flat = true; mapApi.show(center, zoom); $('#stage').classList.add('flat'); globe.pause(true); renderStats();
}
function select(sid, hot = null) {
  if (mx.open && sid) closeMatrix(); // the profile opens on the globe, so leave the matrix
  index();
  const s = S.get(sid); if (!s) return;
  if (state.sel !== sid) $('#drawer').scrollTop = 0;
  state.sel = sid; state.hot = hot; state.city = null;
  if (state.flat) leaveFlat([s.home_lng, s.home_lat], EXIT_FLAT - 0.1);
  render();
  const pts = [[s.home_lng, s.home_lat]];
  const list = hot ? world.schleps.filter((x) => x.id === hot) : schlepsOf(sid);
  list.forEach((x) => { pts.push([x.origin_lng, x.origin_lat]); stopsOf(x).forEach((p) => pts.push([p.lng, p.lat])); });
  globe.fit(pts);
}
function goWorld() { state.sel = state.hot = state.city = state.hotOutpost = null; if (state.flat) leaveFlat(globe.center(), 3); render(); globe.home(); }

function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3600); }
async function act(action, payload, okMsg) {
  try { await call(action, payload); state.signedIn = !!world.signedIn; adoptProfileLang(); render(); if (okMsg) toast(okMsg); return true; }
  catch (e) { toast(e.message); if (/sign in/i.test(e.message)) { setToken(null); state.signedIn = false; renderTop(); } return false; }
}
// A "Back to bag" button at the top of a form that was opened from a bag's profile.
function backToBag(form, modelId) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'ghost link back-btn mono'; b.textContent = '← ' + t('Back to bag');
  b.addEventListener('click', () => { const dlg = $('#modal'); if (dlg.open) dlg.close(); openBagProfile(modelId, true); });
  const h = form.querySelector('h2'); form.insertBefore(b, h);
}
// Admin-only confirmation, in the site's own dialog with the "Admin mode" band.
function adminConfirm(title, body, label, run, after) {
  const dlg = $('#modal'); if (dlg.open) dlg.close();
  const form = openForm(`<h2>${esc(title)}</h2><p class="note">${esc(body)}</p>`, async () => { await run(); render(); if (mx.open) renderMatrix(); if (after) setTimeout(after, 0); }, { admin: true });
  $('button[type=submit]', form).textContent = label;
  return form;
}
function needMe() {
  if (me()) return true;
  if (state.signedIn) openProfileForm(); else signIn();
  return false;
}

/* ---------------- language ---------------- */
const LS_LANG = 'schlep.lang';
function savedLang() { try { return localStorage.getItem(LS_LANG); } catch (e) { return null; } }
function setLanguage(code) {
  if (!LANGS.some((l) => l.code === code)) code = 'en';
  try { localStorage.setItem(LS_LANG, code); } catch (e) { /* ignore */ }
  state.orig.clear();
  setUiLang(code);
  render();
  if (code !== 'en' && !translationOn()) toast('Translation is unavailable right now. Showing English.');
}
// A signed-in schleper's saved language wins over this browser's.
function adoptProfileLang() {
  index(); // world may have just changed; read the fresh profile row
  const m = me();
  if (m && m.lang && m.lang !== getLang() && LANGS.some((l) => l.code === m.lang)) { try { localStorage.setItem(LS_LANG, m.lang); } catch (e) { /* ignore */ } state.orig.clear(); setUiLang(m.lang); }
}
async function chooseLanguage(code) {
  closeLangMenu();
  setLanguage(code);
  if (me()) await act('setLang', { lang: code });
}

/* ---------------- auth ---------------- */
async function signIn() {
  if (LOCAL) { demoSignIn(); await act('world'); if (!me()) openProfileForm(); return; }
  // Two ways in: Google, or a 6-digit code sent to your email. Both lead to the same profile for the same email.
  const dlg = $('#modal');
  const done = async (token, store) => {
    setToken(token); try { store.setItem(store === localStorage ? 'schlep.s' : 'schlep.t', token); } catch (e) { /* ignore */ }
    dlg.close(); if (await act('world')) { if (!me()) openProfileForm(); else toast(t('Welcome back, @{handle}', { handle: me().handle })); }
  };
  dlg.innerHTML = `<form class="signin" novalidate><button type="button" class="form-x" data-act="close-modal" aria-label="${esc(t('Cancel'))}">✕</button><h2>${esc(t('Sign in to Schlepping.Earth'))}</h2><p class="note">${esc(t('Your email is never shown to other schleppers.'))}</p>
    <div id="gsi"></div><div class="or mono"><span>${esc(t('or'))}</span></div>
    <div class="em-step1"><label>${esc(t('Email'))}<input type="email" name="email" autocomplete="email" inputmode="email" placeholder="name@example.com" required></label><button type="submit" class="primary em-send">${esc(t('Email me a code'))}</button></div>
    <div class="em-step2" hidden><p class="note em-sent"></p><label>${esc(t('6-digit code'))}<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" placeholder="000000"></label><div class="btns"><button type="button" class="ghost link em-back">${esc(t('Use a different email'))}</button><button type="submit" class="primary em-verify">${esc(t('Sign in'))}</button></div></div>
    <div class="err" role="alert"></div></form>`;
  const form = $('form', dlg), err = $('.err', form), s1 = $('.em-step1', form), s2 = $('.em-step2', form);
  let email = '';
  $('.em-back', form).addEventListener('click', () => { s2.hidden = true; s1.hidden = false; err.textContent = ''; form.email.focus(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const btn = $(s2.hidden ? '.em-send' : '.em-verify', form); btn.disabled = true;
    try {
      if (s2.hidden) {
        email = form.email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error(t('Enter a valid email address'));
        await authCall('emailCode', { email });
        s1.hidden = true; s2.hidden = false; $('.em-sent', form).textContent = t('We sent a code to {email}. It works for 10 minutes.', { email }); form.code.value = ''; form.code.focus();
      } else {
        const code = form.code.value.replace(/\D/g, '');
        if (code.length !== 6) throw new Error(t('Enter the 6-digit code'));
        const r = await authCall('emailVerify', { email, code });
        await done(r.token, localStorage);
      }
    } catch (ex) { err.textContent = ex.message; }
    btn.disabled = false;
  });
  dlg.showModal();
  if (CFG.GOOGLE_CLIENT_ID) {
    if (!window.google || !google.accounts) await new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.onload = res; sc.onerror = () => rej(new Error('gsi')); document.head.appendChild(sc); }).catch(() => {});
    const host = $('#gsi', dlg);
    if (window.google && google.accounts && host) {
      google.accounts.id.initialize({ client_id: CFG.GOOGLE_CLIENT_ID, callback: (r) => done(r.credential, sessionStorage) });
      google.accounts.id.renderButton(host, { theme: state.theme === 'paper' ? 'outline' : 'filled_black', size: 'large', shape: 'rectangular', locale: langTag() });
    } else if (host) { host.remove(); const or = $('.or', dlg); if (or) or.remove(); }
  } else { $('#gsi', dlg).remove(); $('.or', dlg).remove(); }
}
async function signOut() {
  if (LOCAL) demoSignOut(); else { { const tk = getToken(); if (tk && tk.startsWith('se_')) authCall('signOutSession', {}, tk).catch(() => {}); setToken(null); } try { sessionStorage.removeItem('schlep.t'); localStorage.removeItem('schlep.s'); } catch (e) { /* ignore */ } if (window.google && google.accounts) google.accounts.id.disableAutoSelect(); }
  state.signedIn = false; await act('world', {}, t('Signed out'));
}

/* ---------------- forms ---------------- */
// opts.admin marks a form only an admin can reach: it gets an "Admin mode" band across the top.
const ADMIN_BAR = () => `<div class="admin-bar mono" role="note">${esc(t('Admin mode'))}</div>`;
function openForm(html, onSubmit, opts = {}) {
  const dlg = $('#modal');
  dlg.innerHTML = `<form novalidate class="${opts.admin ? 'is-admin' : ''}">${opts.admin ? ADMIN_BAR() : ''}<button type="button" class="form-x" data-act="close-modal" aria-label="${esc(t('Cancel'))}" title="${esc(t('Cancel'))}">✕</button>${html}<div class="err" role="alert"></div><div class="btns"><button type="button" data-act="close-modal">${esc(t('Cancel'))}</button><button class="primary" type="submit">${esc(t('Save'))}</button></div></form>`;
  { const f0 = dlg.querySelector('form'), v = f0.querySelector('.vis-field'); if (v) wireVisibility(f0, v.dataset.what); }
  const form = $('form', dlg), err = $('.err', dlg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const btn = $('button[type=submit]', form); btn.disabled = true;
    // Only close if this form is still the one showing (a save animation may have moved on already).
    try { const msg = await onSubmit(form); if (msg) { err.textContent = msg; } else if (dlg.open && dlg.contains(form)) dlg.close(); }
    catch (ex) { err.textContent = ex.message; }
    btn.disabled = false;
  });
  dlg.showModal();
  return form;
}
// City / place picker. Cities come from the built-in list instantly. With Google Maps
// configured, `places: true` also searches Google Places as you type (businesses,
// landmarks), biased toward `near`; otherwise there is a "Search Google" fallback.
function cityPicker(host, initial, onChange = () => {}, opts = {}) {
  host.classList.add('picker');
  host.innerHTML = `<input type="text" autocomplete="off" placeholder="${esc(opts.places ? t('Search for a place, shop or landmark') : t('Start typing a city'))}" value="${esc(initial ? initial.label : '')}"><div class="pop" hidden></div><div class="picked"></div>`;
  const input = $('input', host), pop = $('.pop', host), picked = $('.picked', host);
  let value = initial || null, items = [], timer = null, seq = 0;
  const set = (c) => { value = c; input.value = c.label; pop.hidden = true; picked.textContent = `✓ ${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`; onChange(c); };
  if (initial) picked.textContent = `✓ ${initial.lat.toFixed(2)}, ${initial.lng.toFixed(2)}`;
  const draw = (q, note) => {
    const rows = items.map((c, i) => `<button type="button" data-i="${i}"><span>${esc(c.label)}</span></button>`).join('');
    const extra = note ? `<div class="empty">${esc(note)}</div>` : (mapApi && q && !opts.places ? `<button type="button" data-geo="1"><span>${esc(t('Search Google for “{q}”', { q }))}</span></button>` : '');
    pop.innerHTML = rows + extra || `<div class="empty">${esc(t('No match in the built-in list.'))}</div>`;
    pop.hidden = false;
  };
  const searchGoogle = async (q, fn) => {
    const my = ++seq;
    draw(q, t('Searching…'));
    try { const r = await fn(); if (my !== seq) return; items = [...r, ...items.filter((c) => !r.some((x) => x.label === c.label))].slice(0, 8); draw(q, items.length ? '' : t('Nothing found')); }
    catch (ex) { if (my === seq) draw(q, ex.message); }
  };
  pop.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.geo) { const q = input.value.trim(); searchGoogle(q, () => mapApi.geocode(q)); return; }
    set(items[+b.dataset.i]);
  };
  input.addEventListener('input', () => {
    value = null; picked.textContent = ''; clearTimeout(timer); seq++; host.dispatchEvent(new Event('edited'));
    const q = input.value.trim(); if (!q) { pop.hidden = true; return; }
    items = searchCities(q); draw(q);
    if (opts.places && mapApi && q.length >= 3) timer = setTimeout(() => searchGoogle(q, () => mapApi.searchPlaces(q, opts.near)), 400);
  });
  return {
    get value() { return value; },
    get text() { return input.value.trim(); },
    setValue(c) { value = c || null; input.value = c ? c.label : ''; pop.hidden = true; picked.textContent = c ? `✓ ${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}` : ''; },
  };
}
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const langOptions = (sel) => LANGS.map((l) => `<option value="${l.code}" ${l.code === sel ? 'selected' : ''}>${esc(l.name)} · ${esc(l.english)}</option>`).join('');

const SCHEME_INFO = {
  tron: { name: 'RP1', blurb: 'Neon, retro', sw: ['#07090a', '#b26bff', '#1de9d0', '#ff3dd8', '#ffd23f'] },
  flight: { name: 'Flight', blurb: 'Bright, modern', sw: ['#0b1020', '#ff6a3d', '#3d9bff', '#2ee59d', '#ffc93d'] },
  canopy: { name: 'Canopy', blurb: 'Earth tones', sw: ['#12100c', '#8cc152', '#d9814f', '#e0b050', '#7d9aa0'] },
};
const schemePicker = (cur) => `<div class="schemes" role="radiogroup" aria-label="${esc(t('Colour scheme'))}">${SCHEMES.map((k) => { const i = SCHEME_INFO[k];
  return `<label class="scheme ${k === cur ? 'on' : ''}"><input type="radio" name="scheme" value="${k}" ${k === cur ? 'checked' : ''}><span class="sw">${i.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span><b>${esc(i.name)}</b><span class="mono">${esc(t(i.blurb))}</span></label>`; }).join('')}</div>`;
function openProfileForm() {
  const m = me() || {};
  // Home language follows the home base's country until the schleper picks one themselves.
  let langTouched = !!m.lang;
  const form = openForm(`<h2>${esc(me() ? t('Edit profile') : t('Welcome, schlepper'))}</h2>
    <p class="note">${esc(t('Every schlepper has a home base. It is shown at city level only, never an address.'))}</p>
    <div class="two"><label>${esc(t('Handle'))}<input name="handle" required maxlength="20" pattern="[a-zA-Z0-9_]{3,20}" value="${esc(m.handle || '')}" placeholder="one_bag_wonder"></label>
    <label>${esc(t('Display name'))}<input name="display_name" maxlength="40" value="${esc(m.display_name || '')}"></label></div>
    <label>${esc(t('Home base'))}<div id="home-pick"></div></label>
    <label>${esc(t('Home language'))}<select name="lang">${langOptions(m.lang || getLang())}</select></label>
    <label>${esc(t('Bio'))}<textarea name="bio" maxlength="200" placeholder="${esc(t('What do you carry, and why?'))}">${esc(m.bio || '')}</textarea></label>
    <label>${esc(t('Colour scheme'))}</label>${schemePicker(currentScheme())}`,
  async (f) => {
    const home = pick.value; if (!home) return t('Pick your home base from the list');
    const cc = home.cc || ccFromPlace(home.label);
    await call('saveProfile', { handle: f.handle.value, display_name: f.display_name.value, bio: f.bio.value, home_city: home.label, home_lat: home.lat, home_lng: home.lng, home_cc: cc, lang: f.lang.value, scheme: f.scheme.value });
    state.schemePreview = null; applyScheme(f.scheme.value);
    state.signedIn = true; setLanguage(f.lang.value); select(world.me); toast(t('Home base set. Now add a bag to your trunk.'));
  });
  form.lang.addEventListener('change', () => { langTouched = true; });
  // Preview a scheme as soon as it's picked; Cancel puts the old one back.
  form.querySelectorAll('[name=scheme]').forEach((r) => r.addEventListener('change', () => { state.schemePreview = r.value; applyScheme(); }));
  $('#modal').addEventListener('close', () => { state.schemePreview = null; applyScheme(); }, { once: true });
  const initial = m.home_city ? { label: m.home_city, lat: m.home_lat, lng: m.home_lng, cc: ccOf(m) } : null;
  const pick = cityPicker($('#home-pick', form), initial, (c) => { const cc = c.cc || ccFromPlace(c.label); if (!langTouched && cc) form.lang.value = defaultLangFor(cc); });
}

/* ---------------- chip inputs (style tags, places) ---------------- */
const placesOf = (bag) => { try { const v = JSON.parse(bag.places || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
const placeChip = (p) => { const cc = p.cc || ccFromPlace(p.label) || ccFromCountry(p.label); return `${cc ? flagImg(cc) : '<span class="flag">📍</span>'}<span>${esc(city(p.label))}</span>`; };
const allTags = () => { const n = new Map(); world.models.forEach((m) => tagsOfModel(m).forEach((x) => n.set(x, (n.get(x) || 0) + 1))); return [...n].sort((a, b) => b[1] - a[1]).map(([x]) => x); };

// Type, then comma / semicolon / Enter turns the text into a chip. Paste "a, b; c" for three.
// Backspace in an empty box removes the last chip. Suggestions are tap-to-add.
function chipInput(host, { initial = [], placeholder = '', key, parse, suggest, chip: drawChip, max = 40, hint = '', always = false }) {
  host.classList.add('chip-field');
  // Suggestions sit inline under the box (never over the next field).
  host.innerHTML = `<div class="chipbox"><span class="chips-in"></span><input type="text" autocomplete="off" placeholder="${esc(placeholder)}" enterkeyhint="done"></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<div class="sugg" hidden></div>`;
  const box = $('.chipbox', host), wrap = $('.chips-in', host), input = $('input', host), pop = $('.sugg', host);
  let items = [], sugg = [];
  const has = (v) => items.some((x) => key(x) === key(v));
  const draw = () => {
    wrap.innerHTML = items.map((v, i) => `<span class="ichip">${drawChip(v)}<button type="button" data-i="${i}" aria-label="${esc(t('Remove'))}">✕</button></span>`).join('');
    input.placeholder = items.length ? '' : placeholder;
  };
  const add = (v) => { if (v && !has(v) && items.length < max) { items.push(v); draw(); host.dispatchEvent(new Event('change')); } };
  const commit = (text) => {
    text = String(text || '').trim(); if (!text) return;
    const exact = sugg.find((x) => key(x.value) === key(parse(text) || {}) || x.label.toLowerCase() === text.toLowerCase());
    add(exact ? exact.value : parse(text));
  };
  const showSugg = () => {
    sugg = suggest(input.value.trim()).filter((x) => !has(x.value)).slice(0, 8);
    pop.innerHTML = sugg.map((x, i) => `<button type="button" data-s="${i}">${x.html}</button>`).join('');
    pop.hidden = !sugg.length || (!always && !input.value.trim());
  };
  initial.forEach(add);
  showSugg();
  input.addEventListener('keydown', (e) => {
    if (e.key === ',' || e.key === ';' || e.key === 'Enter') { e.preventDefault(); if (e.key === 'Enter' && !input.value.trim() && sugg.length && input.dataset.typed) { add(sugg[0].value); } else commit(input.value); input.value = ''; input.dataset.typed = ''; showSugg(); }
    else if (e.key === 'Backspace' && !input.value && items.length) { items.pop(); draw(); }
  });
  input.addEventListener('input', () => {
    input.dataset.typed = '1';
    if (/^\s/.test(input.value)) input.value = input.value.trimStart();
    if (/[,;]/.test(input.value)) { const parts = input.value.split(/[,;]/); input.value = parts.pop().trimStart(); parts.forEach(commit); }
    showSugg();
  });
  input.addEventListener('focus', showSugg);
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement === input) return; if (input.value.trim()) { commit(input.value); input.value = ''; } showSugg(); }, 150));
  box.addEventListener('click', (e) => { e.preventDefault(); const b = e.target.closest('button[data-i]'); if (b) { items.splice(+b.dataset.i, 1); draw(); showSugg(); } input.focus(); });
  pop.addEventListener('mousedown', (e) => e.preventDefault());
  pop.addEventListener('click', (e) => { e.preventDefault(); const b = e.target.closest('button[data-s]'); if (b) { add(sugg[+b.dataset.s].value); input.value = ''; showSugg(); } });
  return { get values() { if (input.value.trim()) { commit(input.value); input.value = ''; } return items.slice(); } };
}
function tagField(host, initial = [], skip = () => []) {
  return chipInput(host, {
    initial, key: (x) => x, parse: (x) => slug(x).slice(0, 24) || null, chip: (x) => `#${esc(x)}`, always: true,
    placeholder: t('ultralight, heritage, techwear…'), hint: t('Comma or semicolon makes a tag. Tap one below to add it.'), max: 8,
    suggest: (q) => allTags().filter((x) => !skip().includes(x) && (!q || x.includes(slug(q)))).slice(0, 8).map((x) => ({ value: x, label: x, html: `#${esc(x)}` })),
  });
}
function placesField(host, initial = []) {
  return chipInput(host, {
    initial, key: (p) => (p.label || '').toLowerCase(), chip: placeChip,
    parse: (x) => { const c = searchCities(x, 1)[0]; if (c && c.name.toLowerCase() === x.toLowerCase()) return { label: c.label, cc: c.cc, lat: c.lat, lng: c.lng }; const cc = ccFromCountry(x); return { label: cc ? (COUNTRIES.find((k) => k.cc === cc) || {}).name || x : x, cc }; },
    placeholder: t('Japan, Lisbon, Patagonia…'), hint: t('Countries or cities. Comma or semicolon adds one.'),
    suggest: (q) => {
      if (!q) return [];
      const lq = q.toLowerCase();
      const countries = COUNTRIES.filter((c) => c.name.toLowerCase().startsWith(lq)).slice(0, 4).map((c) => ({ value: { label: c.name, cc: c.cc }, label: c.name, html: `${flagImg(c.cc)}<span>${esc(c.name)}</span><span class="mono">${esc(t('country'))}</span>` }));
      const cities = searchCities(q, 5).map((c) => ({ value: { label: c.label, cc: c.cc, lat: c.lat, lng: c.lng }, label: c.name, html: `${flagImg(c.cc)}<span>${esc(c.label)}</span><span class="mono">${esc(t('city'))}</span>` }));
      return [...countries, ...cities];
    },
  });
}

// Shows up to 6 product photos found for a brand + model; tap one to use it, or skip.
function photoChooser(host) {
  let picked = null, lastKey = '', busy = false;
  host.innerHTML = '';
  const run = async (brand, model) => {
    const key = (brand + '|' + model).toLowerCase();
    if (!brand || !model || key === lastKey || busy) return;
    lastKey = key; busy = true; picked = null;
    host.hidden = false;
    host.innerHTML = `<div class="note">${esc(t('Finding a product photo…'))}</div>`;
    try {
      const photos = await findBagPhotos(brand, model);
      if (!photos || !photos.length) { host.innerHTML = `<div class="note">${esc(t('No product photos found. Your own photo works best anyway.'))}</div>`; return; }
      host.innerHTML = `<div class="note">${esc(t('No photo of your own? Pick the product shot that matches your bag. It’s linked from its source, with credit.'))}</div>
        <div class="photo-grid">${photos.map((p, i) => `<button type="button" class="photo-opt" data-i="${i}" title="${esc(p.title || p.credit)}"><img src="${esc(p.thumb)}" alt="${esc(p.title || '')}" referrerpolicy="no-referrer"><span class="mono">${esc(p.credit)}</span></button>`).join('')}
        <button type="button" class="photo-opt none" data-i="-1">${esc(t('None of these'))}</button></div>`;
      host.querySelectorAll('.photo-opt').forEach((b) => b.addEventListener('click', () => {
        host.querySelectorAll('.photo-opt').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
        picked = +b.dataset.i >= 0 ? photos[+b.dataset.i] : null;
      }));
    } catch (e) { host.innerHTML = `<div class="note">${esc(e.message)}</div>`; lastKey = ''; }
    finally { busy = false; }
  };
  return { run, get pick() { return picked; }, reset() { lastKey = ''; picked = null; host.innerHTML = ''; host.hidden = true; } };
}
function openPhotoPicker(bagId) {
  const bag = G.get(bagId), m = bag && M.get(bag.model_id), b = m && B.get(m.brand_id);
  if (!bag || !m || !b) return;
  const form = openForm(`<h2>${esc(t('Find a product photo'))}</h2><div class="mono bagname">${esc(bagName(bag))}</div>
    <p class="note">${esc(t('The photo you pick becomes the catalog photo for every {model} without its own picture.', { model: m.name }))}</p>
    <div id="photo-chooser"></div>`,
  async () => {
    if (!chooser.pick) return t('Pick a photo, or cancel');
    await call('setModelPhoto', { model_id: m.id, photo_pick: chooser.pick });
    render(); toast(t('Catalog photo set'));
  });
  const chooser = photoChooser($('#photo-chooser', form));
  chooser.run(b.name, m.name);
}

// Bag details: tap a colour, tap a material, tap a size (or type litres). Material and size
// prefill from the model until the schleper picks their own.
const COLOR_HEX = { black: '#151515', grey: '#8a8a8a', white: '#f4f4f2', navy: '#1d2b4f', blue: '#2f6fd6', green: '#2f8f5b', olive: '#6b7038', tan: '#c8a97e', brown: '#6e4a2f', red: '#c8352e', orange: '#e8742a', yellow: '#e9c43a', pink: '#e58fb4', purple: '#7d4fc4', multi: 'conic-gradient(#c8352e, #e9c43a, #2f8f5b, #2f6fd6, #7d4fc4, #c8352e)' };
const SIZE_CHIPS = [10, 15, 20, 25, 30, 35, 40, 45, 55, 65];
const matName = (m) => ({ 'x-pac': 'X-Pac', 'ballistic nylon': 'Ballistic nylon', 'waxed canvas': 'Waxed canvas' }[m] || (m ? m[0].toUpperCase() + m.slice(1) : ''));
function detailsField(host, init = {}) {
  const v = { color: init.color || '', material: init.material || '', capacity_l: init.capacity_l ? +init.capacity_l : '' };
  const touched = { material: !!init.material, capacity_l: !!init.capacity_l };
  host.innerHTML = `<div class="dfield" data-part="color"><div class="dlabel">${esc(t('Colour'))}</div><div class="swatches" role="radiogroup" aria-label="${esc(t('Colour'))}">${BAG_COLORS.map((c) => `<button type="button" class="sw" data-color="${c}" role="radio" aria-label="${esc(t(c))}" title="${esc(t(c))}" style="--sw:${COLOR_HEX[c]}"></button>`).join('')}</div></div>
    <div class="dfield" data-part="material"><div class="dlabel">${esc(t('Material'))}</div><div class="pin-adds mats" role="radiogroup" aria-label="${esc(t('Material'))}">${MATERIALS.map((m) => `<button type="button" class="chip" data-mat="${m}" role="radio">${esc(t(matName(m)))}</button>`).join('')}</div></div>
    <div class="dfield" data-part="capacity"><div class="dlabel">${esc(t('Capacity'))}</div><div class="pin-adds sizes">${SIZE_CHIPS.map((n) => `<button type="button" class="chip" data-cap="${n}">${n}L</button>`).join('')}<label class="cap-in"><input type="number" min="1" max="200" step="1" inputmode="numeric" aria-label="${esc(t('Capacity in litres'))}" placeholder="—"><span>L</span></label></div></div>`;
  const num = host.querySelector('.cap-in input');
  const paint = () => {
    host.querySelectorAll('[data-color]').forEach((b) => { const on = b.dataset.color === v.color; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    host.querySelectorAll('[data-mat]').forEach((b) => { const on = b.dataset.mat === v.material; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); });
    host.querySelectorAll('[data-cap]').forEach((b) => b.classList.toggle('active', +b.dataset.cap === +v.capacity_l));
    if (document.activeElement !== num) num.value = v.capacity_l || '';
  };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.color) v.color = v.color === b.dataset.color ? '' : b.dataset.color;
    if (b.dataset.mat) { v.material = v.material === b.dataset.mat ? '' : b.dataset.mat; touched.material = true; }
    if (b.dataset.cap) { v.capacity_l = +b.dataset.cap; touched.capacity_l = true; }
    paint();
  });
  num.addEventListener('input', () => { const n = Math.round(+num.value); v.capacity_l = n >= 1 && n <= 200 ? n : ''; touched.capacity_l = true; paint(); });
  paint();
  return {
    get values() { return { ...v }; },
    prefill(model) { if (!model) return; if (!touched.material && model.material) v.material = model.material; if (!touched.capacity_l && model.capacity_l) v.capacity_l = +model.capacity_l; paint(); },
    // Forget values that only came from a matched bag (when what's typed no longer matches it); a size in the name is used instead.
    unprefill(nameCap) { if (!touched.material) v.material = ''; if (!touched.capacity_l) v.capacity_l = nameCap || ''; paint(); },
    // Show only some parts: colour is your copy's, material and capacity are the shared bag's.
    show(parts) { host.querySelectorAll('[data-part]').forEach((el) => { el.hidden = !parts.includes(el.dataset.part); }); },
  };
}
// One line of bag details for cards: colour dot, material, litres.
function bagSpecs(b) {
  const m = M.get(b.model_id) || {}, mat = b.material || m.material, cap = b.capacity_l || m.capacity_l;
  if (!b.color && !mat && !cap) return '';
  return `<div class="mono bagspecs">${b.color ? `<i class="sw sm" style="--sw:${COLOR_HEX[b.color]}" title="${esc(t(b.color))}"></i>` : ''}${[b.color ? esc(t(b.color)) : '', mat ? esc(t(matName(mat))) : '', cap ? cap + 'L' : ''].filter(Boolean).join(' · ')}</div>`;
}
function openBagForm() {
  if (!needMe()) return;
  let photo = null, busy = false;
  const form = openForm(`<h2>${esc(t('Add a bag to your trunk'))}</h2>
    <div class="two"><label>${esc(t('Brand'))}<input name="brand" class="caps" list="dl-brands" required maxlength="60" autocomplete="off" placeholder="OSPREY"></label>
    <label>${esc(t('Model'))}<input name="model" class="caps" list="dl-models" required maxlength="80" autocomplete="off" placeholder="FARPOINT 40"></label></div>
    <datalist id="dl-brands">${world.brands.map((b) => `<option value="${esc(b.name)}">`).join('')}</datalist><datalist id="dl-models"></datalist>
    <div id="sugg-bags" class="sugg-bags"></div>
    <div id="known" class="note"></div>
    <div id="newmodel" hidden><label>${esc(t('Category'))}<select name="category">${categoriesAZ().map((c) => `<option value="${c}">${esc(catName(c))}</option>`).join('')}</select></label></div>
    <label>${esc(t('Style tags'))}<div id="tag-field"></div></label>
    <div id="details-field"></div>
    <label>${esc(t('Nickname (optional)'))}<input name="nickname" maxlength="40" placeholder="${esc(t('Old Faithful'))}"></label>
    <label>${esc(t('Places it’s been'))}<div id="places-field"></div></label>
    <label>${esc(t('Photo'))}<input name="photo" type="file" accept="image/*"></label>
    <div id="photo-chooser" class="photo-chooser" hidden></div>
    <div class="preview"><span class="note" id="photo-status">${esc(t('No photo yet. Choose one, or copy one and paste it. A plain backdrop gives the cleanest cutout.'))}</span></div>
    ${visibilityField(false, 'bag')}`,
  async (f) => {
    if (!f.brand.value.trim() || !f.model.value.trim()) return t('Brand and model are required');
    if (busy) return t('Still preparing the photo');
    // Pixel-build the bag while it saves: its photo, or its category's outline.
    const dlg = $('#modal'), category = matched ? matched.category : f.category.value;
    const anim = startPixelSave(dlg, { image: photo || (chooser.pick && chooser.pick.thumb) || null, glyph: glyphFor(category), label: t('PACKING'), slowNote: t('Still saving. Uploading the photo can take 10 to 20 seconds.') });
    dlg.dataset.saving = '1';
    const before = new Set(world.bags.map((x) => x.id));
    let shot;
    try {
      await call('addBag', { ...details.values, ...(matched ? { model_id: matched.id } : {}), brand_name: f.brand.value, model_name: f.model.value, category: f.category.value, style_tags: tags.values.join(','), nickname: f.nickname.value, image_data: photo || '', places: JSON.stringify(places.values), private: !!f.private.value,
        photo_pick: !photo && chooser.pick ? chooser.pick : null });
      shot = await anim.finish();
    } catch (e) { anim.fail(); throw e; }
    finally { delete dlg.dataset.saving; }
    const made = world.bags.find((x) => !before.has(x.id));
    dlg.close();
    // Added from the matrix: stay there and show the new bag in the cloud. Otherwise fly it home to the trunk.
    if (mx.open) { render(); renderMatrix(); toast(t('Bag saved to your trunk')); return; }
    await flyHome(shot);
    select(world.me);
    flashBag(made && made.id);
    toast(t('Bag saved to your trunk'));
  });
  const known = $('#known', form), nm = $('#newmodel', form), sugg = $('#sugg-bags', form);
  let matched = null;
  const tags = tagField($('#tag-field', form), [], () => tagsOfModel(matched)), places = placesField($('#places-field', form)), details = detailsField($('#details-field', form));
  // "Is it one of these?": bags already in the catalog that fit what's typed. Picking one adds your copy to it; a new
  // catalog entry is only made when none fits. Brand, model and size decide a match; colour is yours either way.
  let picked = null, notThese = false;
  const carriers = (id) => world.bags.filter((x) => x.model_id === id && !isPrivate(x)).length;
  const modelPic = (md) => { const sh = anyShot(md.id); if (sh) return `<img src="${esc(sh.image_url)}" alt="">`; const bg = world.bags.find((x) => x.model_id === md.id && safeImg(x.image_url)); return bg ? `<img src="${esc(bg.image_url)}" alt="">` : glyphSvg(md.category || 'other'); };
  const card = (md, on) => `<button type="button" class="sugg-bag ${on ? 'on' : ''}" data-mid="${esc(md.id)}" aria-pressed="${!!on}"><span class="sb-pic">${modelPic(md)}</span><span class="sb-txt"><b>${esc((B.get(md.brand_id) || {}).name || '')} ${esc(md.name)}</b><span class="mono dim">${[md.capacity_l ? md.capacity_l + 'L' : '', catName(md.category || 'other'), plural(carriers(md.id), '{n} carries it', '{n} carry it')].filter(Boolean).join(' · ')}</span></span></button>`;
  const find = () => {
    const b = world.brands.find((x) => x.name.toLowerCase() === form.brand.value.trim().toLowerCase());
    $('#dl-models', form).innerHTML = world.models.filter((m) => !b || m.brand_id === b.id).map((m) => `<option value="${esc(m.name)}">`).join('');
    const bn = form.brand.value.trim(), mn = form.model.value.trim(), typed = bn && mn;
    // an exact match (same brand, model and size) is taken automatically, unless they said "none of these"
    const exact = b && mn && world.models.find((x) => sameModel(x, b.id, mn, capIn(mn) || details.values.capacity_l));
    const m = picked && !notThese ? picked : !notThese && exact ? exact : null;
    if (matched && !m) details.unprefill(capIn(mn));
    matched = m || null;
    details.prefill(matched);
    details.show(matched ? ['color'] : ['color', 'material', 'capacity']); // size and material are the shared bag's
    const list = notThese ? [] : suggestModels(world.models, world.brands, bn, mn, carriers, 4);
    if (matched && !list.includes(matched)) list.unshift(matched);
    nm.hidden = !!m || !typed;
    sugg.innerHTML = list.length ? `<div class="sugg-h mono">${esc(matched ? t('Adding your copy to') : t('Is it one of these?'))}</div>${list.slice(0, 4).map((md) => card(md, md === matched)).join('')}<button type="button" class="ghost link sugg-none">${esc(t('None of these, it’s a different bag'))}</button>` : notThese && typed ? `<button type="button" class="ghost link sugg-back">${esc(t('Show matching bags again'))}</button>` : '';
    known.innerHTML = m ? `${esc(t('In the catalog'))}: ${esc(catName(m.category))}${m.capacity_l ? ' · ' + m.capacity_l + 'L' : ''}${m.material ? ' · ' + esc(t(matName(m.material))) : ''}${m.style_tags ? ' · ' + tagsOfModel(m).map((x) => '#' + esc(x)).join(' ') + ` <span class="dim">(${esc(t('add more below'))})</span>` : ''}` : typed ? esc(t('New to the catalog. You are adding it for every schlepper.')) : '';
  };
  const typing = () => { picked = null; find(); };
  form.brand.addEventListener('input', typing); form.model.addEventListener('input', typing);
  $('#details-field', form).addEventListener('click', () => setTimeout(find, 0)); // a different size can make it a different bag
  sugg.addEventListener('click', (e) => {
    const c = e.target.closest('.sugg-bag');
    if (c) { const md = M.get(c.dataset.mid); if (!md) return; picked = md; notThese = false; form.brand.value = (B.get(md.brand_id) || {}).name || form.brand.value; form.model.value = md.name; find(); form.brand.dispatchEvent(new Event('change')); return; }
    if (e.target.closest('.sugg-none')) { notThese = true; picked = null; find(); return; }
    if (e.target.closest('.sugg-back')) { notThese = false; find(); }
  });
  find();
  // Product photo search: once brand and model are filled in, if the catalog has no photo yet.
  const chooser = photoChooser($('#photo-chooser', form));
  let searchTimer = null;
  const maybeSearch = () => {
    clearTimeout(searchTimer);
    if (photo || LOCAL || !cfg().product_photos) return;
    const bn = form.brand.value.trim(), mn = form.model.value.trim();
    if (!bn || !mn) return;
    if (matched && safeImg(matched.image_url)) { chooser.reset(); const box = $('#photo-chooser', form); box.hidden = false; box.innerHTML = `<div class="catalog-has"><img src="${esc(matched.image_url)}" data-thumb="${esc(safeImg(matched.image_thumb))}" onerror="__schlepImgFail(this)" alt="" referrerpolicy="no-referrer"><span class="note">${esc(t('The catalog already has a photo of this model. It shows unless you add your own.'))}</span></div>`; return; }
    searchTimer = setTimeout(() => chooser.run(bn, mn), 700);
  };
  form.brand.addEventListener('input', maybeSearch); form.model.addEventListener('input', maybeSearch);
  form.model.addEventListener('change', maybeSearch);
  const prep = async () => {
    const file = form.photo.files[0], box = $('.preview', form); if (!file) return;
    busy = true; box.innerHTML = `<span class="note" id="photo-status">${esc(t('Looks great, sprucing it up a bit…'))}</span>`;
    // Scan-line progress over their own photo while the background is cleaned up: 4 passes, 25% each.
    const status = $('#photo-status', form), line = t('Looks great, sprucing it up a bit…');
    const loop = startScanLoop(box, file, (pct) => { status.textContent = `${line} ${pct}%`; }); // every photo gets cleaned up
    try {
      const r = await prepareBagPhoto(file, { cutout: true, model: cfg().cutout_model, bgMatch: cfg().cutout_bg_match, edge: cfg().cutout_edge, onProgress: (p) => loop && loop.setProgress(p) });
      if (loop) await loop.finish();
      if (!r.cut) throw new Error(NO_CUT());
      photo = r.dataUrl;
      box.innerHTML = `<img src="${r.dataUrl}" alt="${esc(t('Bag photo preview'))}">`;
    } catch (e) { if (loop) loop.stop(); photo = null; box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    busy = false;
  };
  form.photo.addEventListener('change', () => { if (form.photo.files[0]) chooser.reset(); });
  form.photo.addEventListener('change', prep);
  removablePhoto(form, form.photo, () => { photo = null; });
  pastePhoto(form, form.photo);
}

// After a save: the finished bag shrinks in a straight line onto your home on the globe.
async function flyHome(shot) {
  const m = me();
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const target = m && !state.flat ? globe.project([m.home_lng, m.home_lat]) : null;
  if (!shot || !shot.image || !target || reduce) return;
  const r = shot.rect, ghost = document.createElement('img');
  ghost.src = shot.image; ghost.className = 'fly-ghost'; ghost.alt = '';
  Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.appendChild(ghost);
  const dx = target[0] - (r.left + r.width / 2), dy = target[1] - (r.top + r.height / 2);
  const flight = ghost.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(${dx}px, ${dy}px) scale(0.04)`, opacity: 0.9 },
  ], { duration: 800, easing: 'linear', fill: 'forwards' });
  await flight.finished.catch(() => {});
  ghost.remove();
  // a quick ring where it landed
  const ring = document.createElement('div');
  ring.className = 'land-ring'; Object.assign(ring.style, { left: target[0] + 'px', top: target[1] + 'px' });
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 900);
}
// Briefly light up a bag's card in the trunk.
function flashBag(bagId) {
  if (!bagId) return;
  requestAnimationFrame(() => {
    const card = document.querySelector(`#drawer .bag[data-bag="${CSS.escape(bagId)}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    card.classList.add('flash');
    setTimeout(() => card.classList.remove('flash'), 1800);
  });
}

// Optional zipper details on the shared bag: brand, material, gauge.
const ZIP_MAT = { coil: 'Nylon coil', metal: 'Metal', molded: 'Molded plastic (Vislon)', water_resistant: 'Water-resistant coil' };
const ZIP_GAUGES = ['3', '4.5', '5', '8', '10'];
const ZIP_BRANDS = ['YKK', 'Riri', 'Lampo', 'Talon', 'SBS', 'YCC', 'Opti', 'Ideal'];
const zipLine = (m) => [m.zipper_brand, m.zipper_material && t(ZIP_MAT[m.zipper_material] || m.zipper_material), m.zipper_gauge && '#' + m.zipper_gauge].filter(Boolean).join(' · ');

// Edit a bag. Two parts: the shared bag (brand, model, category, size, material, tags, price new), which anyone who
// carries it or an admin can change for everyone (last edit wins); and this copy (colour, photo, nickname, places,
// public or private), which only its owner or an admin can change.
function openEditBagForm(bagId) {
  const bag = G.get(bagId); if (!bag) return;
  const m = M.get(bag.model_id) || {}, br = B.get(m.brand_id) || {}, mine = bag.schleper_id === world.me, owner = S.get(bag.schleper_id) || {};
  const canShared = world.admin || bagsOf(world.me).some((x) => x.model_id === m.id);
  let photo = null, removePhoto = false, busy = false;
  const form = openForm(`<h2>${esc(t('Edit bag'))}</h2>
    <div class="ed-sec ed-shared"><h3 class="ed-h">${esc(t('The bag'))} <span class="ed-tag mono">${esc(t('shared'))}</span></h3>
      <p class="note">${esc(canShared ? t('Everyone who carries this bag sees these. The latest edit wins.') : t('Only people who carry this bag can change these.'))}</p>
      <div class="two"><label>${esc(t('Brand'))}<input name="brand" class="caps" required maxlength="60" autocomplete="off" value="${esc(br.name || '')}"></label>
      <label>${esc(t('Model'))}<input name="model" class="caps" required maxlength="80" autocomplete="off" value="${esc(m.name || '')}"></label></div>
      <label>${esc(t('Category'))}<select name="category">${categoriesAZ().map((c) => `<option value="${c}" ${c === m.category ? 'selected' : ''}>${esc(catName(c))}</option>`).join('')}</select></label>
      <div id="shared-details"></div>
      <label>${esc(t('Style tags'))}<div id="tag-field"></div></label>
      <label>${esc(t('Price new (USD)'))}<input type="number" name="new_usd" min="1" max="100000" step="1" inputmode="numeric" value="${esc(m.new_usd || '')}"></label>
      <details class="ed-zip" ${zipLine(m) ? 'open' : ''}><summary>${esc(t('Zipper'))} <span class="dim">${esc(t('optional'))}</span></summary>
        <label>${esc(t('Zipper brand'))}<input name="zipper_brand" maxlength="40" list="dl-zip" autocomplete="off" value="${esc(m.zipper_brand || '')}" placeholder="YKK"><datalist id="dl-zip">${ZIP_BRANDS.map((z) => `<option value="${z}">`).join('')}</datalist></label>
        <div class="two"><label>${esc(t('Zipper material'))}<select name="zipper_material"><option value="">—</option>${Object.keys(ZIP_MAT).map((k) => `<option value="${k}" ${k === m.zipper_material ? 'selected' : ''}>${esc(t(ZIP_MAT[k]))}</option>`).join('')}</select></label>
        <label>${esc(t('Gauge'))}<select name="zipper_gauge"><option value="">—</option>${ZIP_GAUGES.map((g) => `<option value="${g}" ${g === String(m.zipper_gauge || '') ? 'selected' : ''}>#${g}</option>`).join('')}</select></label></div>
      </details>
    </div>
    <div class="ed-sec"><h3 class="ed-h">${esc(mine ? t('Your bag') : t('{who}’s bag', { who: '@' + (owner.handle || '') }))}</h3>
      <div id="own-details"></div>
      <label>${esc(t('Photo'))}<input name="photo" type="file" accept="image/*"></label>
      <div class="preview">${safeImg(bag.image_url) ? `<img src="${esc(bag.image_url)}" alt="${esc(t('Bag photo preview'))}">` : `<span class="note" id="photo-status">${esc(t('No photo yet. Choose one, or copy one and paste it. A plain backdrop gives the cleanest cutout.'))}</span>`}</div>
      <label>${esc(t('Nickname (optional)'))}<input name="nickname" maxlength="40" value="${esc(bag.nickname || '')}" placeholder="${esc(t('Old Faithful'))}"></label>
      <label>${esc(t('Places it’s been'))}<div id="places-field"></div></label>
      ${visibilityField(isPrivate(bag), 'bag')}
    </div>
    <div class="ed-move" hidden></div>`,
  async (f) => {
    if (busy) return t('Still preparing the photo');
    if (canShared && !f.brand.value.trim() || canShared && !f.model.value.trim()) return t('Brand and model are required');
    const tagsNow = tags.values.join(','), sharedNow = { brand_name: f.brand.value.trim(), model_name: f.model.value.trim(), category: f.category.value, material: shared.values.material, capacity_l: shared.values.capacity_l, style_tags: tagsNow, new_usd: +f.new_usd.value || '', zipper_brand: f.zipper_brand.value.trim(), zipper_material: f.zipper_material.value, zipper_gauge: f.zipper_gauge.value };
    const sharedWas = { brand_name: br.name || '', model_name: m.name || '', category: m.category || '', material: m.material || '', capacity_l: m.capacity_l ? +m.capacity_l : '', style_tags: tagsOfModel(m).join(','), new_usd: +m.new_usd || '', zipper_brand: m.zipper_brand || '', zipper_material: m.zipper_material || '', zipper_gauge: String(m.zipper_gauge || '') };
    const changed = canShared && Object.keys(sharedNow).some((k) => String(sharedNow[k]).toUpperCase() !== String(sharedWas[k]).toUpperCase());
    const own = { id: bag.id, color: own_.values.color, nickname: f.nickname.value, places: JSON.stringify(places.values), private: !!f.private.value, ...(removePhoto ? { remove_photo: true } : photo ? { image_data: photo } : {}) };
    if (changed) {
      try { await call('updateModel', { model_id: m.id, ...sharedNow }); }
      catch (e) {
        if (!e.exists) throw e;
        // The new name is another bag already in the catalog: offer to move just this copy there.
        const other = M.get(e.exists) || {}, box = $('.ed-move', form);
        box.hidden = false;
        box.innerHTML = `<p class="note">${esc(e.message)}</p><button type="button" class="small primary">${esc(t('Move this bag to {bag}', { bag: `${(B.get(other.brand_id) || {}).name || ''} ${other.name || ''}`.trim() }))}</button>`;
        $('button', box).addEventListener('click', async () => {
          try { await call('updateBag', { ...own, model_id: e.exists }); $('#modal').close(); render(); if (mx.open) renderMatrix(); toast(t('Bag updated')); }
          catch (e2) { $('.err', $('#modal')).textContent = e2.message; }
        });
        return ' ';
      }
    }
    await call('updateBag', own);
    render(); if (mx.open) renderMatrix(); toast(t('Bag updated'));
  }, { admin: !mine });
  const shared = detailsField($('#shared-details', form), { material: m.material || '', capacity_l: m.capacity_l || '' }); shared.show(['material', 'capacity']);
  const own_ = detailsField($('#own-details', form), { color: bag.color || '' }); own_.show(['color']);
  const tags = tagField($('#tag-field', form), tagsOfModel(m), () => []);
  const places = placesField($('#places-field', form), placesOf(bag));
  if (!canShared) form.querySelectorAll('.ed-shared input, .ed-shared select, .ed-shared button').forEach((x) => { x.disabled = true; });
  removablePhoto(form, form.photo, () => { photo = null; removePhoto = !!safeImg(bag.image_url); },
    safeImg(bag.image_url) ? `<span class="note">${esc(t('The photo will be removed when you save. Choose or paste another to replace it.'))}</span>` : `<span class="note" id="photo-status">${esc(t('No photo yet. Choose one, or copy one and paste it. A plain backdrop gives the cleanest cutout.'))}</span>`);
  form.photo.addEventListener('change', async () => {
    const file = form.photo.files[0], box = $('.preview', form); if (!file) return;
    busy = true; removePhoto = false; box.innerHTML = `<span class="note" id="photo-status">${esc(t('Looks great, sprucing it up a bit…'))}</span>`;
    const status = $('#photo-status', form), line = t('Looks great, sprucing it up a bit…');
    const loop = startScanLoop(box, file, (pct) => { status.textContent = `${line} ${pct}%`; });
    try {
      const r = await prepareBagPhoto(file, { cutout: true, model: cfg().cutout_model, bgMatch: cfg().cutout_bg_match, edge: cfg().cutout_edge, onProgress: (p) => loop && loop.setProgress(p) });
      if (loop) await loop.finish();
      if (!r.cut) throw new Error(NO_CUT());
      photo = r.dataUrl; box.innerHTML = `<img src="${r.dataUrl}" alt="${esc(t('Bag photo preview'))}">`;
    } catch (e) { if (loop) loop.stop(); photo = null; box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    busy = false;
  });
  pastePhoto(form, form.photo);
}

function openSchlepForm(editId) {
  if (!needMe()) return;
  const m = me(), bags = bagsOf(m.id), home = { label: m.home_city, lat: m.home_lat, lng: m.home_lng };
  const ed = editId ? world.schleps.find((x) => x.id === editId && x.schleper_id === m.id) : null;
  const edStops = ed ? stopsOf(ed) : [], edDests = edStops.filter((x) => !x.return), edRet = edStops.find((x) => x.return);
  const edBags = new Set(ed ? String(ed.bag_ids || '').split(',').filter(Boolean) : []);
  const form = openForm(`<h2>${esc(ed ? t('Edit schlep') : t('Log a schlep'))}</h2>
    <label class="date-only">${esc(t('Start'))}<input type="date" name="start"></label>
    <label>${esc(t('From'))}<div id="from-pick"></div></label>
    <div class="route">
      <div class="route-label">${esc(t('Destinations'))}</div>
      <div class="stop-cols"><span>${esc(t('City'))}</span><span>${esc(t('Arrive'))}</span></div>
      <div id="stops"></div>
    </div>
    <div class="route return">
      <div class="route-label">${esc(t('Return'))}</div>
      <div class="stop-row return-row"><div class="stop-pick" id="return-pick"></div><input type="date" name="end" class="mini-date" aria-label="${esc(t('Return date'))}"></div>
      <div class="hint">${esc(t('Assumes you head home. Change the city if the trip ends somewhere else, or clear it for a one-way trip.'))}</div>
    </div>
    ${bags.length ? `<label>${esc(t('Bags carried'))}</label><div class="bag-picks">${bags.map((b) => `<label class="bag-pick" title="${esc(bagName(b))}"><input type="checkbox" name="bag" value="${esc(b.id)}"${edBags.has(b.id) ? ' checked' : ''}><span class="bp-img">${bagPic(b)}</span><span class="bp-name">${esc(bagName(b))}</span><span class="bp-check" aria-hidden="true">✓</span></label>`).join('')}</div>` : `<p class="note">${esc(t('Add a bag to your trunk first if you want to tag what you carried.'))}</p>`}
    <div class="trip-pins">
      <div class="route-label h-ico">${ICONS.pin}${esc(t('Pins along the way'))}</div>
      <div class="hint">${esc(t('Places worth remembering. Stores also go on the map as outposts.'))}</div>
      <div id="pin-rows"></div>
      <div class="pin-adds">${PIN_CATEGORIES.map((c) => `<button type="button" class="chip" data-addpin="${c}">+ ${PINCAT[c].icon} ${esc(t(PINCAT[c].label))}</button>`).join('')}</div>
    </div>
    <label>${esc(t('Notes'))}<textarea name="notes" maxlength="500"></textarea></label>
    ${visibilityField(!!(ed && isPrivate(ed)), 'schlep')}
    <label class="auto-title">${esc(t('Title'))}<input name="title" maxlength="80" placeholder="SFO → LIS · 1 BAG"><span class="hint">${esc(t('Made from the airports on your route and the bags you carried. Type over it to name it yourself.'))}</span></label>`,
  async (f) => {
    const a = from.value;
    if (pins.some((x) => !x.picker.value && x.picker.text)) return t('Pick each pin’s place from the list, or remove it');
    if (!a) return t('Pick where the schlep starts');
    if (stops.some((x) => !x.picker.value)) return stops.length > 1 ? t('Pick a city for every stop, or remove the empty one') : t('Pick a destination');
    if (!ret.value && ret.text) return t('Pick the return city from the list, or clear it for a one-way trip');
    const arrivals = stops.map((x) => x.date.value);
    const dates = [f.start.value, ...arrivals, f.end.value].filter(Boolean);
    for (let i = 1; i < dates.length; i++) if (dates[i] < dates[i - 1]) return t('Dates need to run in order');
    const route = stops.map((x, i) => ({ label: x.picker.value.label, lat: x.picker.value.lat, lng: x.picker.value.lng, start: x.date.value || (i ? '' : f.start.value) }));
    const last = route[route.length - 1], before = new Set(world.schleps.map((s) => s.id)), r = ret.value;
    const tripPins = pins.filter((x) => x.picker.value).map((x) => { const v = x.picker.value, near = [...route].sort((p1, p2) => nearKm(p1, v) - nearKm(p2, v))[0];
      return { id: x.id || undefined, phone: (x.contact || {}).phone || '', website: (x.contact || {}).website || '', category: x.cat, name: v.name || String(v.label).split(' · ')[0], place: v.label, address: String(v.label).split(' · ')[1] || '', lat: v.lat, lng: v.lng, cc: v.cc || '', city: near ? near.label : '', note: x.note.value, date: x.id ? x.date0 : (near ? near.start : '') }; });
    clearInterval(titleTimer);
    await call(ed ? 'updateSchlep' : 'addSchlep', { id: ed ? ed.id : undefined, pins: tripPins, title: f.title.value || autoTitle(), origin_city: a.label, origin_lat: a.lat, origin_lng: a.lng, dest_city: last.label, dest_lat: last.lat, dest_lng: last.lng,
      stops: route, return: r ? { label: r.label, lat: r.lat, lng: r.lng } : null,
      start_date: f.start.value, end_date: f.end.value, bag_ids: [...f.querySelectorAll('[name=bag]:checked')].map((x) => x.value).join(','), notes: f.notes.value, private: !!f.private.value });
    const made = ed || world.schleps.find((s) => !before.has(s.id));
    select(world.me, made ? made.id : null); toast(ed ? t('Schlep updated') : t('Schlep logged'));
  });
  if (ed) {
    form.start.value = ed.start_date || ''; form.end.value = ed.end_date || ''; form.notes.value = ed.notes || '';
    if (form.title) form.title.value = ed.title || '';
  }

  // Return defaults to where the trip started (home) and follows From until it's edited.
  let returnTouched = false;
  const ret = cityPicker($('#return-pick', form), home, () => { returnTouched = true; });
  $('#return-pick', form).addEventListener('edited', () => { returnTouched = true; });
  const from = cityPicker($('#from-pick', form), ed ? { label: ed.origin_city, lat: +ed.origin_lat, lng: +ed.origin_lng } : home, (c) => { if (!returnTouched) ret.setValue(c); });
  if (ed) { returnTouched = true; ret.setValue(edRet ? { label: edRet.label, lat: edRet.lat, lng: edRet.lng } : null); }

  // Destinations. Single city: just "To". Multi-city: each row has its arrival date, a + to
  // add a stop right below it, and a remove button. An arrival ends the stop before it.
  const box = $('#stops', form), stops = [];
    const prevDate = (i) => { for (let k = i - 1; k >= 0; k--) if (stops[k].date.value) return stops[k].date.value; return form.start.value; };
  const syncDates = () => {
    stops.forEach((x, i) => { x.date.min = prevDate(i) || ''; });
    form.end.min = prevDate(stops.length) || '';
  };
  const makeRow = (at) => {
    const row = document.createElement('div');
    row.className = 'stop-row' + (at === 0 ? ' first' : '');
    row.innerHTML = `<div class="stop-pick"></div>
      <input type="date" class="mini-date" aria-label="${esc(t('Arrival date'))}" title="${esc(t('Arrival date. It also ends the stop above.'))}">
      <button type="button" class="stop-btn add" aria-label="${esc(t('Add a stop after this one'))}" title="${esc(t('Add a stop'))}">+</button>
      ${at === 0 ? '<span></span>' : `<button type="button" class="stop-btn del" aria-label="${esc(t('Remove this stop'))}" title="${esc(t('Remove'))}">✕</button>`}`;
    const entry = { row, picker: cityPicker($('.stop-pick', row), null), date: $('.mini-date', row) };
    entry.date.value = prevDate(at) || '';
    entry.date.addEventListener('change', syncDates);
    $('.add', row).addEventListener('click', () => {
      if (stops.length >= 12) return toast(t('A schlep can have up to 12 stops'));
      const i = stops.indexOf(entry) + 1, next = makeRow(i);
      stops.splice(i, 0, next); row.after(next.row); syncDates();
      $('.stop-pick input', next.row).focus();
    });
    const del = $('.del', row);
    if (del) del.addEventListener('click', () => { stops.splice(stops.indexOf(entry), 1); row.remove(); syncDates(); });
    return entry;
  };
  const first = makeRow(0);
  stops.push(first); box.appendChild(first.row);
  if (ed) {
    const list = edDests.length ? edDests : [{ label: ed.dest_city, lat: +ed.dest_lat, lng: +ed.dest_lng, start: ed.start_date }];
    list.forEach((x, i) => {
      const e = i === 0 ? first : makeRow(i);
      if (i) { stops.push(e); box.appendChild(e.row); }
      e.picker.setValue({ label: x.label, lat: +x.lat, lng: +x.lng }); e.date.value = x.start || '';
    });
  }
  form.start.addEventListener('change', () => { if (!first.date.value || first.date.value < form.start.value) first.date.value = form.start.value; syncDates(); });
  form.end.addEventListener('change', syncDates);
  syncDates();

  // Pins along the way: one row per pin, with its category, a place search and a note.
  const pins = [], pinBox = $('#pin-rows', form);
  // Tapping a pin's icon cycles its category. Pins already on the schlep (when editing) load in here too.
  const catBtn = (cat) => { const c = PINCAT[cat]; return c ? `${c.icon}` : ICO('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>'); };
  const addPin = (cat, mo) => {
    const row = document.createElement('div');
    row.className = 'pin-row';
    row.innerHTML = `<button type="button" class="pin-cat" title="${esc(cat ? t(PINCAT[cat].label) + ' · ' + t('tap to change') : t('Pick a category'))}">${catBtn(cat)}</button><div class="stop-pick"></div><input class="pin-note" maxlength="300" placeholder="${esc(t('Note'))}"><button type="button" class="stop-btn del" aria-label="${esc(t('Remove this pin'))}">✕</button>`;
    const last = stops.map((x) => x.picker.value).filter(Boolean).pop();
    const init = mo && isFinite(+mo.lat) && mo.lat !== '' ? { label: mo.place || mo.title, name: mo.title, lat: +mo.lat, lng: +mo.lng, cc: mo.pin_cc || '' } : null;
    const entry = { cat, row, id: mo ? mo.id : null, date0: mo ? mo.date : '', contact: {}, picker: cityPicker($('.stop-pick', row), init, async (v) => { entry.contact = {}; if (v && v.placeId && mapApi && mapApi.placeContact) entry.contact = await mapApi.placeContact(v.placeId); }, { places: cfg().place_search !== false, near: last ? { lat: last.lat, lng: last.lng } : null }), note: $('.pin-note', row) };
    if (mo) entry.note.value = mo.note || '';
    $('.pin-cat', row).addEventListener('click', () => {
      const i = PIN_CATEGORIES.indexOf(entry.cat); entry.cat = PIN_CATEGORIES[(i + 1) % PIN_CATEGORIES.length];
      const b = $('.pin-cat', row); b.innerHTML = catBtn(entry.cat); b.title = t(PINCAT[entry.cat].label) + ' · ' + t('tap to change');
    });
    $('.del', row).addEventListener('click', () => { pins.splice(pins.indexOf(entry), 1); row.remove(); });
    pins.push(entry); pinBox.appendChild(row);
    return entry;
  };
  form.querySelectorAll('[data-addpin]').forEach((btn) => btn.addEventListener('click', () => {
    if (pins.length >= 12) return toast(t('Up to 12 pins per schlep'));
    const e = addPin(btn.dataset.addpin); $('.stop-pick input', e.row).focus();
  }));
  if (ed) (world.moments || []).filter((mo) => mo.schlep_id === ed.id && mo.kind === 'pin').slice(0, 12).forEach((mo) => addPin(PINCAT[mo.category] ? mo.category : '', mo));

  // Title: airport codes along the route plus the bag count, until the schleper types their own.
  let titleTouched = !!(ed && ed.title);
  const autoTitle = () => {
    const pts = [from.value, ...stops.map((x) => x.picker.value), ret.value].filter(Boolean);
    const codes = pts.map((c) => airportCode(c.label, c.lat, c.lng)).filter((c, i, a) => i === 0 || c !== a[i - 1]);
    const n = form.querySelectorAll('[name=bag]:checked').length;
    return codes.length > 1 ? codes.join(' → ') + (n ? ' · ' + (n === 1 ? t('1 BAG') : t('{n} BAGS', { n })) : '') : '';
  };
  form.title.addEventListener('input', () => { titleTouched = !!form.title.value.trim(); });
  const titleTimer = setInterval(() => { if (!form.isConnected) return clearInterval(titleTimer); if (!titleTouched) { const v = autoTitle(); if (form.title.value !== v) form.title.value = v; } }, 300);
}

// Outposts: search for the place first (that fills in the name and address), then what kind it is.
function openOutpostForm(near) {
  if (!needMe()) return;
  const c = near || (state.flat && mapApi && mapApi.center() ? { lng: mapApi.center()[0], lat: mapApi.center()[1] } : (globe && zoomedIn() ? { lng: globe.center()[0], lat: globe.center()[1] } : null));
  const form = openForm(`<h2>${esc(t('Save an outpost'))}</h2>
    <p class="note">${esc(t('A bag or gear shop, a repair place or luggage storage worth knowing about. Other schleppers can vote it up or down.'))}</p>
    <label>${esc(t('Find the place'))}<div id="op-pick"></div></label>
    <label>${esc(t('Name'))}<input name="name" maxlength="80"></label>
    <label>${esc(t('Kind'))}</label><div class="pin-adds" role="radiogroup" aria-label="${esc(t('Kind'))}">${OUTPOST_KINDS.map((k, i) => `<label class="chip catchip"><input type="radio" name="kind" value="${k}" ${i ? '' : 'checked'}> ${KIND[k].icon} ${esc(t(KIND[k].label))}</label>`).join('')}</div>
    <div class="contact mono op-contact" hidden></div>
    <label>${esc(t('Why it’s good'))}<textarea name="note" maxlength="300" placeholder="${esc(t('Fixed my zipper while I waited.'))}"></textarea></label>`,
  async (f) => {
    const v = pick.value;
    if (!v) return t('Find the outpost on the map first');
    if (!f.name.value.trim()) return t('Give the outpost a name');
    const nc = nearestCity(v.lat, v.lng);
    await call('addOutpost', { name: f.name.value, kind: f.querySelector('[name=kind]:checked').value, address: String(v.label).split(' · ')[1] || '', city: nc ? nc.label : '', cc: v.cc || (nc ? nc.cc : ''), lat: v.lat, lng: v.lng, note: f.note.value, phone: contact.phone || '', website: contact.website || '' });
    state.tab = 'outposts'; render(); toast(t('Outpost saved. +{n} pts', { n: P().outpost_added }));
  });
  let contact = {};
  const pick = cityPicker($('#op-pick', form), null, async (v) => {
    if (!form.name.value.trim() || form.name.dataset.auto) { form.name.value = v.name || String(v.label).split(' · ')[0].split(',')[0]; form.name.dataset.auto = '1'; }
    // phone and website from Google, when the place came from a Google search
    contact = {}; const box = $('.op-contact', form); box.hidden = true;
    if (v && v.placeId && mapApi && mapApi.placeContact) { const got = await mapApi.placeContact(v.placeId); if (pick.value === v) { contact = got; const html = contactLine(got); box.innerHTML = html ? html.replace(/^<div class="contact mono">|<\/div>$/g, '') : ''; box.hidden = !html; } }
  }, { places: cfg().place_search !== false, near: c });
  form.name.addEventListener('input', () => { delete form.name.dataset.auto; });
  $('#op-pick input', form).focus();
}

function openMomentForm(schlepId) {
  let photo = null, titleTouched = false, proof = null, pinPhoto = null;
  const sch = world.schleps.find((x) => x.id === schlepId), C = cfg();
  const form = openForm(`<h2>${esc(t('Add to this schlep'))}</h2>
    <label>${esc(t('Type'))}<select name="kind"><option value="pin">${esc(t('Pin on the map'))}</option><option value="note">${esc(t('Note'))}</option><option value="pic">${esc(t('Picture'))}</option><option value="date">${esc(t('Significant date'))}</option></select></label>
    <label id="place-row">${esc(t('Place'))}<div id="place-pick"></div></label>
    <div id="cat-row" class="pin-adds" role="radiogroup" aria-label="${esc(t('Pin category'))}">${PIN_CATEGORIES.map((c) => `<label class="chip catchip"><input type="radio" name="category" value="${c}"> ${PINCAT[c].icon} ${esc(t(PINCAT[c].label))}</label>`).join('')}</div>
    <div id="proof-row" class="proof">
      <div class="proof-head">${STAMP}<div><b>${esc(t('Prove you were there'))}</b><div class="note">${esc(t('{hi} points if your phone or photo puts you in the pin’s country, {lo} otherwise.', { hi: P().pin_verified, lo: P().pin_unverified }))}</div></div></div>
      <div class="proof-btns"><button type="button" data-proof="gps">◎ ${esc(t('Use where I am now'))}</button><label class="filebtn">▣ ${esc(t('Photo with location'))}<input type="file" name="proofphoto" accept="image/jpeg,image/jpg" hidden></label></div>
      <div class="note" id="proof-status"></div>
    </div>
    <label id="pic-row" hidden>${esc(t('Picture'))}<input type="file" name="photo" accept="image/*"></label>
    <label>${esc(t('Title'))}<input name="title" maxlength="80"></label>
    <label>${esc(t('Date'))}<input type="date" name="date" value="${today()}"></label>
    <label>${esc(t('Note'))}<textarea name="note" maxlength="500"></textarea></label>`,
  async (f) => {
    const kind = f.kind.value, p = place.value;
    if (kind === 'pin' && !p) return t('Pick a place for the pin');
    if (kind === 'pic' && !photo) return t('Choose a picture');
    if (kind === 'date' && !f.date.value) return t('Pick the date');
    if (!f.title.value.trim() && !f.note.value.trim() && kind !== 'pic') return t('Add a title or a note');
    const pinCc = p ? p.cc || ccFromPlace(p.label) || ccNear(p.lat, p.lng) : '';
    const before = new Set(world.moments.map((m) => m.id));
    const catPick = f.querySelector('[name=category]:checked');
    await call('addMoment', { schlep_id: schlepId, kind, category: kind === 'pin' && catPick ? catPick.value : '', title: f.title.value, note: f.note.value, date: f.date.value,
      place: p && kind === 'pin' ? p.label : '', lat: p && kind === 'pin' ? p.lat : '', lng: p && kind === 'pin' ? p.lng : '', pin_cc: kind === 'pin' ? pinCc : '',
      proof: kind === 'pin' && proof ? { ...proof, cc: ccNear(proof.lat, proof.lng) } : null,
      image_data: kind === 'pic' ? photo : kind === 'pin' ? pinPhoto || '' : '' });
    render();
    const made = world.moments.find((m) => !before.has(m.id));
    if (made && made.kind === 'pin') {
      const before2 = world.moments.filter((m) => m !== made && isVerified(m) && m.pin_cc === made.pin_cc && world.schleps.some((x) => x.id === m.schlep_id && x.schleper_id === world.me)).length;
      const bonus = isVerified(made) && !before2 ? P().new_country : 0;
      toast(isVerified(made) ? t('+{n} points · verified in {country}', { n: pinPts(made) + bonus, country: countryName(made.pin_cc) }) + (bonus ? ' · ' + t('new country!') : '') : t('+{n} points · pin dropped', { n: pinPts(made) }));
    }
    else toast(t('Added'));
  });
  form.title.addEventListener('input', () => { titleTouched = !!form.title.value.trim(); });
  const status = (msg, ok) => { const el = $('#proof-status', form); el.textContent = msg; el.classList.toggle('ok', !!ok); };
  // Picking a place fills in the title, unless the schleper already wrote one.
  const place = cityPicker($('#place-pick', form), null, (c) => { if (!titleTouched) form.title.value = c.name || city(c.label); },
    { places: C.place_search, near: sch ? { lat: sch.dest_lat, lng: sch.dest_lng } : null });
  const sync = () => { const k = form.kind.value; $('#place-row', form).hidden = k !== 'pin'; $('#cat-row', form).hidden = k !== 'pin'; $('#proof-row', form).hidden = k !== 'pin'; $('#pic-row', form).hidden = k !== 'pic'; };
  form.kind.addEventListener('change', sync); sync();
  $('[data-proof="gps"]', form).addEventListener('click', () => {
    if (!navigator.geolocation) return status(t('This browser can’t share its location.'));
    status(t('Asking your browser for your location…'));
    navigator.geolocation.getCurrentPosition(
      (pos) => { proof = { source: 'gps', lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) }; status(t('Location captured. Points are confirmed when you save.'), true); },
      () => status(t('Location wasn’t shared. You can still drop the pin, or use a photo with location.')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  });
  form.proofphoto.addEventListener('change', async () => {
    const file = form.proofphoto.files[0]; if (!file) return;
    status(t('Reading the photo’s location…'));
    const gps = await photoGps(file).catch(() => null);
    try { pinPhoto = (await prepareBagPhoto(file, { cutout: false })).dataUrl; } catch (e) { pinPhoto = null; }
    if (!gps) return status(t('This photo has no location in it. Sharing apps often strip it; try the original from your camera roll.'));
    proof = { source: 'photo', ...gps };
    if (!place.value && !titleTouched) status(t('Photo location captured. Pick the place it shows.'), true);
    else status(t('Photo location captured. Points are confirmed when you save.'), true);
  });
  setTimeout(() => $('#place-pick input', form).focus(), 0);
  form.photo.addEventListener('change', async () => { try { photo = (await prepareBagPhoto(form.photo.files[0], { cutout: false })).dataUrl; } catch (e) { photo = null; $('.err', form).textContent = e.message; } });
  removablePhoto(form, form.photo, () => { photo = null; });
}

const REPAIR_METHODS = ['Hand stitched', 'Machine sewn', 'Patched', 'Zipper replaced', 'Zipper pull swapped', 'Buckle or hardware replaced', 'Strap replaced', 'Glued or seam sealed', 'Re-waxed or re-proofed', 'Professional repair', 'Warranty repair', 'Other'];
function openRepairForm(bagId) {
  const bag = G.get(bagId); if (!bag) return;
  const C = cfg();
  let photo = null;
  const form = openForm(`<h2>${esc(t('Log a repair'))}</h2><div class="mono bagname">${esc(bagName(bag))}</div>
    <p class="note">${esc(P().repair_no_photo ? t('{n} points with a photo of the fix, {m} without.', { n: P().repair_with_photo, m: P().repair_no_photo }) : t('{n} points with a photo of the fix. No photo, no points.', { n: P().repair_with_photo }))}</p>
    <label>${esc(t('What broke'))}<input name="title" maxlength="80" placeholder="${esc(t('Blown zipper on day three'))}"></label>
    <div class="two"><label>${esc(t('How you fixed it'))}<select name="method">${REPAIR_METHODS.map((m) => `<option value="${esc(m)}">${esc(t(m))}</option>`).join('')}</select></label>
    <label>${esc(t('Date'))}<input type="date" name="date" value="${today()}"></label></div>
    <label>${esc(t('Parts added'))}<div id="parts-field"></div></label>
    <label>${esc(t('The story'))}<textarea name="story" maxlength="1000" placeholder="${esc(t('Where it happened, who helped, what you’d do next time'))}"></textarea></label>
    <label>${esc(t('Picture proof'))} <span class="req">${esc(t('needed for points'))}</span><input type="file" name="photo" accept="image/*"></label>
    <div class="preview" hidden></div>`,
  async (f) => {
    if (!f.title.value.trim() && !f.story.value.trim()) return t('Add what broke or tell the story');
    await call('addRepair', { bag_id: bag.id, title: f.title.value, method: f.method.value, date: f.date.value, parts: parts.values, story: f.story.value, image_data: photo || '' });
    select(world.me); toast(photo || P().repair_no_photo ? t('+{n} points · repair logged', { n: photo ? P().repair_with_photo : P().repair_no_photo }) : t('Repair logged. Add a photo next time for points.'));
  });
  const parts = chipInput($('#parts-field', form), { key: (x) => x.toLowerCase(), parse: (x) => x.slice(0, 40), chip: (x) => esc(x), max: 10,
    placeholder: t('YKK #10 slider, Cordura patch…'), hint: t('Comma or semicolon adds a part.'), suggest: () => [] });
  form.photo.addEventListener('change', async () => {
    const box = $('.preview', form); box.hidden = false; box.innerHTML = `<span class="note">${esc(t('Looks great, sprucing it up a bit…'))}</span>`;
    try { photo = (await prepareBagPhoto(form.photo.files[0], { cutout: false })).dataUrl; box.innerHTML = `<img src="${photo}" alt="${esc(t('Repair photo preview'))}">`; }
    catch (e) { photo = null; box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
  });
  removablePhoto(form, form.photo, () => { photo = null; });
}

/* ---------------- search ---------------- */
function runSearch(q) {
  const pop = $('#q-results'); q = q.trim().toLowerCase();
  if (!q) { pop.hidden = true; return; }
  const out = [];
  world.schlepers.filter((s) => (s.handle + ' ' + s.display_name).toLowerCase().includes(q)).slice(0, 4).forEach((s) => out.push([`@${s.handle}`, t('schlepper'), `data-act="open-schleper" data-id="${esc(s.id)}"`]));
  world.brands.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 3).forEach((b) => out.push([b.name, t('brand'), `data-act="filter" data-t="brand" data-v="${esc(b.id)}"`]));
  world.models.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 4).forEach((m) => out.push([bagName({ model_id: m.id }), t('bag'), `data-act="filter" data-t="model" data-v="${esc(m.id)}"`]));
  [...new Set(world.models.flatMap(tagsOfModel))].filter((x) => x.includes(q.replace('#', ''))).slice(0, 3).forEach((x) => out.push(['#' + x, t('style tag'), `data-act="filter" data-t="tag" data-v="${esc(x)}"`]));
  searchCities(q, 3).forEach((c) => out.push([c.label, t('city'), `data-act="fly-city" data-lat="${c.lat}" data-lng="${c.lng}"`]));
  pop.innerHTML = out.map(([l, k, attrs]) => `<button ${attrs}><span>${esc(l)}</span><span class="mono">${esc(k)}</span></button>`).join('') || `<div class="empty">${esc(t('Nothing found'))}</div>`;
  pop.hidden = false;
}

/* ---------------- events ---------------- */
document.addEventListener('input', (e) => { const ta = e.target.closest && e.target.closest('.note-input'); if (ta) { state.noteDrafts[ta.dataset.id] = ta.value; const er = ta.closest('.note-compose').querySelector('.note-err'); if (er) er.textContent = ''; } });
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!e.target.closest('.search')) $('#q-results').hidden = true;
  if (!e.target.closest('#lang-pop') && !e.target.closest('[data-act="lang-menu"]')) closeLangMenu();
  if (!el) return;
  const d = el.dataset;
  if (el.closest('#q-results')) { $('#q-results').hidden = true; $('#q').value = ''; }
  switch (d.act) {
    case 'world': goWorld(); break;
    case 'noop': break;
    case 'toggle-notes': state.openNotes.has(d.id) ? state.openNotes.delete(d.id) : state.openNotes.add(d.id); render(); break;
    case 'heart-note': if (needMe()) act('vote', { target_type: 'note', target_id: d.id, value: 1 }).then(voteHint); break;
    case 'delete-note': if (confirm(t('Delete your note?'))) act('deleteOutpostNote', { id: d.id }, t('Note deleted')); break;
    case 'note-fmt': {
      const ta = document.querySelector(`.note-input[data-id="${CSS.escape(d.id)}"]`); if (!ta) break;
      const a = ta.selectionStart, b = ta.selectionEnd, v = ta.value, sel = v.slice(a, b);
      let next, ca, cb;
      if (d.f === 'ul') {
        const ls = v.lastIndexOf('\n', a - 1) + 1, le = v.indexOf('\n', b) < 0 ? v.length : v.indexOf('\n', b), block = v.slice(ls, le);
        const on = block.split('\n').every((l) => /^\s*-\s/.test(l));
        const nb = block.split('\n').map((l) => (on ? l.replace(/^\s*-\s/, '') : '- ' + l)).join('\n');
        next = v.slice(0, ls) + nb + v.slice(le); ca = ls; cb = ls + nb.length;
      } else {
        const m = d.f === 'i' ? '*' : '__', word = sel || t('text');
        next = v.slice(0, a) + m + word + m + v.slice(b); ca = a + m.length; cb = ca + word.length;
      }
      ta.value = next.slice(0, 600); state.noteDrafts[d.id] = ta.value; ta.focus(); ta.setSelectionRange(ca, cb);
      break;
    }
    case 'post-note': {
      if (!needMe()) break;
      const ta = document.querySelector(`.note-input[data-id="${CSS.escape(d.id)}"]`), err = ta && ta.closest('.note-compose').querySelector('.note-err');
      const body = ta ? ta.value.trim() : '';
      if (!body) { if (err) err.textContent = t('Write something first'); break; }
      if (LINKISH.test(body)) { if (err) err.textContent = t('Links aren’t allowed in notes'); break; }
      const mine = (world.outpostnotes || []).some((n) => n.schleper_id === world.me && n.outpost_id === d.id), op = (world.outposts || []).find((o) => o.id === d.id);
      const ok = await act('addOutpostNote', { outpost_id: d.id, body });
      if (ok !== false) { delete state.noteDrafts[d.id]; render(); toast(op && op.schleper_id !== world.me && !mine ? t('Note posted. +{n} pts', { n: P().outpost_note || 0 }) : t('Note posted')); }
      break;
    }
    case 'tab': state.tab = d.tab; renderFeed(); break;
    case 'people-scope': state.peopleScope = d.k; renderFeed(); break;
    case 'tp-toggle': state.tp[d.k] = !state.tp[d.k]; state.tab = 'trading'; renderFeed(); break;
    case 'toggle-feed': document.body.classList.toggle('feed-open'); syncFeedBtn(); break;
    case 'theme': setTheme(state.theme === 'night' ? 'paper' : 'night'); break;
    case 'lang-menu': if ($('#lang-pop').hidden) openLangMenu(); else closeLangMenu(); break;
    case 'set-lang': chooseLanguage(d.code); break;
    case 'flip-tr': e.stopPropagation(); if (state.orig.has(d.k)) state.orig.delete(d.k); else state.orig.add(d.k); render(); break;
    case 'sign-in': signIn(); break;
    case 'sign-out': signOut(); break;
    case 'mode': if ((d.demo === '1') !== DEMO) setDemoMode(d.demo === '1'); break;
    case 'reset-demo': resetDemo(); state.sel = state.hot = null; state.signedIn = false; await act('world', {}, t('Demo reset')); break;
    case 'my-trunk': select(world.me); break;
    case 'edit-profile': openProfileForm(); break;
    case 'set-open': { e.stopPropagation(); const bg = world.bags.find((x) => x.id === d.id);
      // Trading or selling needs a full condition report (the same check the server makes); if it's missing or
      // incomplete, the condition form opens first and saving it also sets trade/sell.
      if (d.v && bg && !cleanCondition(bg.condition)) { openConditionForm(d.id, d.v); break; }
      // Turning Sell on (already open to trade or not) opens the sell form with the condition filled in from what's on
      // file, so all that's left is the price: asking price, with the suggestion from price new.
      if (bg && (d.v === 'sell' || d.v === 'both') && !(+bg.asking_usd >= 1 && (openTo(bg) === 'sell' || openTo(bg) === 'both'))) { openConditionForm(d.id, d.v); break; }
      // Saving takes a moment on the live site: show it working in the button you pressed until it's done.
      const btn = e.target.closest('[data-act="set-open"]'), group = btn && btn.parentElement ? [...btn.parentElement.querySelectorAll('[data-act="set-open"]')] : [];
      if (btn) { btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); group.forEach((x) => { x.disabled = true; }); }
      const undo = () => { if (btn) { btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); group.forEach((x) => { x.disabled = false; }); } };
      try { await call('setOpenTo', { id: d.id, open_to: d.v }); undo(); render(); toast(d.v ? t(OPEN_LABEL[d.v]) : t('Keeping it')); }
      catch (err) { undo(); if (/condition/i.test(err.message) && d.v) openConditionForm(d.id, d.v); else toast(err.message); }
      break; }
    case 'edit-condition': { e.stopPropagation(); const bg = world.bags.find((x) => x.id === d.id); if (bg) openConditionForm(d.id, openTo(bg)); break; }
    case 'ask-deal': e.stopPropagation(); openDealForm(d.id); break;
    case 'open-bag': mx.pick = null;
      // A model whose only bags are private has no public profile.
      if (!matrixModels().some((q) => q.m.id === d.id)) { toast(t('This bag is private, so it has no shared profile.')); break; }
      openBagProfile(d.id, false, d.color || ''); break;
    case 'deal-respond': await act('respondDeal', { id: d.id, accept: d.ok === '1' }, d.ok === '1' ? t('Accepted') : t('Declined')); break;
    case 'deal-cancel': if (confirm(t('Cancel this deal?'))) await act('cancelDeal', { id: d.id }, t('Deal cancelled')); break;
    case 'deal-done': await act('completeDeal', { id: d.id }, t('Marked done')); break;
    case 'deal-rate': openRateForm(d.id); break;
    case 'ship-address': openAddressForm(d.id); break;
    case 'ship-sample': openSampleLabel(d.id); break;
    case 'ship-quote': { const w = document.querySelector(`.ship-w[data-id="${CSS.escape(d.id)}"]`), bx = document.querySelector(`.ship-b[data-id="${CSS.escape(d.id)}"]`);
      el.disabled = true; el.textContent = t('Getting rates…'); await act('shipQuote', { id: d.id, weight_lb: +w.value, box: bx.value }); break; }
    case 'ship-buy': el.disabled = true; await act('buyLabel', { id: d.id, rate_id: d.rate }, t('Label ready')); break;
    case 'deal-msg': { const inp = document.querySelector(`.msg-input[data-id="${CSS.escape(d.id)}"]`); if (inp && inp.value.trim()) await act('sendDealMessage', { id: d.id, body: inp.value.trim() }); break; }
    case 'set-private': e.stopPropagation(); await act('setPrivate', { kind: d.kind, id: d.id, private: d.private === '1' }, d.private === '1' ? t('Private now. Only you can see it.') : t('Public now.')); break;
    case 'open-city': { const c = cityTable().find((x) => x.key === d.key); if (c) openCity({ label: c.label, lat: c.lat, lng: c.lng }); break; }
    case 'okind': state.okind = d.k; renderFeed(); break;
    case 'add-outpost': openOutpostForm(d.lat ? { lat: +d.lat, lng: +d.lng } : null); break;
    case 'fly-outpost': { if (e.target.closest('.vote, [data-act="delete-outpost"]')) break; focusOutpost(d.id); break; }
    case 'op-help': { const box = el.closest('.op-section'), p = box && box.querySelector('.op-help'); if (p) { p.hidden = !p.hidden; el.setAttribute('aria-expanded', String(!p.hidden)); } break; }
    case 'delete-outpost': if (confirm(t('Delete this outpost?'))) await act('deleteOutpost', { id: d.id }, t('Outpost deleted')); break;
    case 'open-matrix': if (!mx.open) openMatrix(); break;
    case 'view-globe': if (mx.open) closeMatrix(); break;
    case 'bp-color': bp.color = d.k; openBagProfile(bp.id, true); break;
    case 'heart-photo': if (needMe()) act('vote', { target_type: 'photo', target_id: d.id, value: 1 }).then((ok) => { if (isBagProfile()) openBagProfile(bp.id, true); voteHint(ok); }); break;
    case 'studio-add': if (needMe() && world.admin) openStudioForm(d.id, d.color); break;
    case 'photo-promote': { const bag = world.bags.find((q) => q.id === d.id); if (bag) openPromoteForm(bag); break; }
    case 'delete-demo-bag': { const bag = world.bags.find((q) => q.id === d.id); if (!bag) break;
      adminConfirm(t('Delete this sample bag?'), t('“{bag}” is removed from the sample data for everyone, and taken off any sample schlep that carried it. This can’t be undone from here.', { bag: bagName(bag) }), t('Delete'),
        async () => { await call('deleteDemoBag', { id: d.id }); toast(t('Sample bag deleted')); },
        d.back ? () => { if (matrixModels().some((q) => q.m.id === d.back)) openBagProfile(d.back, true); } : null);
      break; }
    case 'studio-remove': { const back = bp.id;
      backToBag(adminConfirm(t('Remove this studio shot?'), t('The bag goes back to its outline, or to another colour’s shot, until someone adds a new one.'), t('Remove'),
        async () => { await call('removeStudioShot', { id: d.id }); toast(t('Studio shot removed')); }, () => openBagProfile(back, true)), back);
      break; }
    case 'bp-person': $('#modal').close(); closeMatrix(); select(d.id); break;
    case 'bp-schlep': { $('#modal').close(); closeMatrix(); const sc = world.schleps.find((q) => q.id === d.id); if (sc) select(sc.schleper_id, sc.id); break; }
    case 'bp-globe': { $('#modal').close(); closeMatrix(); state.filter = { t: 'model', v: d.id }; state.sel = state.hot = null; if (state.flat) leaveFlat(globe.center(), 3); render(); const pts = world.schlepers.filter((q) => matches(q.id, state.filter)).map((q) => [q.home_lng, q.home_lat]); globe.fit(pts); toast(t('{n} schleppers carry {what}', { n: pts.length, what: filterLabel(state.filter) })); break; }
    case 'kin-help': { const p = $('#kin-help'); p.hidden = !p.hidden; el.setAttribute('aria-expanded', String(!p.hidden)); break; }
    case 'add-bag': openBagForm(); break;
    case 'edit-bag': openEditBagForm(d.id); break;
    case 'add-repair': openRepairForm(d.id); break;
    case 'find-photo': openPhotoPicker(d.id); break;
    case 'delete-repair': if (confirm(t('Delete this repair log?'))) act('deleteRepair', { id: d.id }, t('Repair deleted')); break;
    case 'add-schlep': openSchlepForm(); break;
    case 'add-moment': e.stopPropagation(); openMomentForm(d.id); break;
    case 'close-modal': if (isBagProfile()) zoomBagModal(false); else $('#modal').close(); break;
    case 'close-drawer': state.sel = state.hot = state.city = null; render(); break;
    case 'open-schleper': document.body.classList.remove('feed-open'); syncFeedBtn(); select(d.id); break;
    case 'open-schlep': { const s = world.schleps.find((x) => x.id === d.id); document.body.classList.remove('feed-open'); syncFeedBtn(); if (s) select(s.schleper_id, s.id); break; }
    case 'hot-schlep': select(state.sel, state.hot === d.id ? null : d.id); break;
    case 'fly-home': { const s = S.get(d.id); globe.flyTo([s.home_lng, s.home_lat], globe.baseScale * 2 ** (ENTER_FLAT + 1.4 - zoomForScale(globe.baseScale, s.home_lat)), 1500); break; }
    case 'fly-city': globe.flyTo([+d.lng, +d.lat], globe.baseScale * 6, 1500); break;
    case 'filter': state.filter = state.filter && state.filter.t === d.t && state.filter.v === d.v ? null : { t: d.t, v: d.v }; state.sel = state.hot = null; if (state.flat) leaveFlat(globe.center(), 3); render(); if (state.filter) { const pts = world.schlepers.filter((s) => matches(s.id, state.filter)).map((s) => [s.home_lng, s.home_lat]); globe.fit(pts); toast(t('{n} schleppers carry {what}', { n: pts.length, what: filterLabel(state.filter) })); } break;
    case 'clear-filter': state.filter = null; render(); break;
    case 'vote': e.stopPropagation(); if (needMe()) act('vote', { target_type: d.type, target_id: d.id, value: +d.v }).then(voteHint); break;
    case 'follow': e.stopPropagation(); if (needMe()) act('follow', { followee_id: d.id }); break;
    case 'set-banned': { e.stopPropagation(); const who = S.get(d.id), on = !!d.on;
      adminConfirm(on ? t('Suspend @{handle}?', { handle: who ? who.handle : '' }) : t('Restore @{handle}?', { handle: who ? who.handle : '' }),
        on ? t('The account disappears for everyone else, along with its bags, schleps, votes and points, and it can no longer act. You can undo this.') : t('The account and everything it made become visible again, and its votes count once more.'),
        on ? t('Suspend') : t('Restore'), async () => { await call('setBanned', { schleper_id: d.id, banned: on }); toast(on ? t('Account suspended') : t('Account restored')); });
      break; }
    case 'delete-bag': if (confirm(t('Remove this bag from your trunk?'))) act('deleteBag', { id: d.id }, t('Bag removed')); break;
    case 'edit-schlep': e.stopPropagation(); openSchlepForm(d.id); break;
    case 'delete-schlep': e.stopPropagation(); if (confirm(t('Delete this schlep and everything attached to it?'))) { state.hot = null; act('deleteSchlep', { id: d.id }, t('Schlep deleted')); } break;
    case 'tag-model': { const x = prompt(t('Add a style tag for everyone who carries this model (for example: ultralight, heritage, techwear)')); if (x && x.trim()) act('tagModel', { model_id: d.id, tag: x }, t('Tag added')); break; }
    case 'zoom-in': state.flat ? mapApi.zoomBy(1) : globe.zoomBy(1.8); break;
    case 'zoom-out': state.flat ? mapApi.zoomBy(-1) : globe.zoomBy(1 / 1.8); break;
  }
});
$('#modal').addEventListener('cancel', (e) => { if ($('#modal').dataset.saving) e.preventDefault(); });
// Date boxes act as date pickers: a click anywhere opens the calendar instead of editing the digits.
document.addEventListener('click', (e) => {
  const inp = e.target.closest && e.target.closest('input[type="date"]');
  if (inp && !inp.disabled && typeof inp.showPicker === 'function') { try { inp.showPicker(); } catch (err) { /* not allowed here: the field still works */ } }
});
$('#q').addEventListener('input', (e) => runSearch(e.target.value));
$('#q').addEventListener('focus', (e) => runSearch(e.target.value));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('#modal').open) return;
  if (!$('#lang-pop').hidden) { closeLangMenu(); $('[data-act="lang-menu"]').focus(); return; }
  $('#q-results').hidden = true;
  if (state.sel || state.city) { state.sel = state.hot = state.city = null; render(); }
});

function onPick(p) {
  if (!p) return;
  if (p.kind === 'home') {
    if (p.members.length === 1) select(p.members[0]);
    else { const f = S.get(p.members[0]); state.sel = state.hot = null; state.city = { label: f.home_city, lat: f.home_lat, lng: f.home_lng, members: p.members }; render(); }
  } else if (p.kind === 'outpost') { const o = (world.outposts || []).find((x) => x.id === p.id.slice(3)); if (o) { state.hotOutpost = o.id; openCity({ label: o.city || nearestCity(o.lat, o.lng).label, lat: +o.lat, lng: +o.lng }, true); scrollToOutpost(o.id); } }
  else if (p.schlep) select(state.sel, p.schlep);
}
function openCity(c, stay) { state.sel = state.hot = null; state.city = c; render(); if (stay) return; if (state.flat && mapApi) mapApi.panTo([c.lng, c.lat]); else globe.flyTo([c.lng, c.lat], globe.baseScale * 3); }
// Picking an outpost (in a list or on the map) highlights its row and its pin, and centres it.
function focusOutpost(id) {
  const o = (world.outposts || []).find((x) => x.id === id); if (!o) return;
  state.hotOutpost = id; render();
  if (state.flat && mapApi) mapApi.panTo([+o.lng, +o.lat], 15); else globe.flyTo([+o.lng, +o.lat], Math.max(globe.scale, globe.baseScale * 6));
  scrollToOutpost(id);
}
function scrollToOutpost(id) { requestAnimationFrame(() => document.querySelectorAll(`[data-outpost="${CSS.escape(id)}"]`).forEach((r) => r.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))); }

function setTheme(th) {
  state.theme = th; document.documentElement.dataset.theme = th;
  if (logo) logo.refresh();
  try { localStorage.setItem('schlep.theme', th); } catch (e) { /* ignore */ }
  globe.setTheme(); renderTop();
  if (mapApi) { const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    mapApi.setTheme(th, v('--neon'), { home: v('--c-schleper'), dest: v('--c-schlep'), pin: v('--c-pin'), outpost: v('--c-outpost'), rings: [1, 2, 3, 4, 5, 6].map((i) => v('--ring-' + i)) }); const l = layers(); mapApi.setData(l.points, l.arcs); }
}

/* ---------------- boot ---------------- */
// While the world loads, the stats box says what's happening, with ". . ." dots.
function showLoading() {
  const steps = [t('Waking up the globe'), DEMO ? t('Fetching schleppers and samples') : t('Fetching schleppers'), t('Unpacking trunks'), t('Plotting schleps')];
  let i = 0; state.loading = true;
  const el = $('#boot-status'), show = () => { el.innerHTML = `<span class="loading-line">${esc(steps[Math.min(i, steps.length - 1)])}<span class="dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span>`; };
  el.setAttribute('aria-busy', 'true'); show();
  const timer = setInterval(() => { i++; if (i < steps.length) show(); }, 1300);
  return () => { clearInterval(timer); state.loading = false; el.removeAttribute('aria-busy'); el.innerHTML = ''; };
}
async function boot() {
  try { logo = mountLogo($('#logo-mark')); } catch (e) { /* the mark is decoration */ }
  // Light ("paper") or dark ("night"): saved choice first, then the system setting.
  let saved = null; try { saved = localStorage.getItem('schlep.theme'); } catch (e) { /* ignore */ }
  state.theme = saved || (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'paper' : 'night');
  document.documentElement.dataset.theme = state.theme;
  // Language: saved choice, else the browser's. A signed-in schlepper's profile language replaces it after load.
  setUiLang(savedLang() || fromBrowser(navigator.language));
  onTranslated(() => { if (globe) render(); });
  globe = createGlobe($('#globe'), {
    // Same centre as the bag matrix's sphere, so switching Globe / Matrix doesn't shift the picture.
    // The matrix sits right of its 260px filter column and under its 76px size bar (see #matrix in the css).
    // Centre and radius of the matrix's sphere at full size: the space right of its filter column, under the header.
    centre: (W, H) => { if (window.innerWidth < 901) return null; const tb = $('#top'), top = tb ? tb.getBoundingClientRect().bottom : 0, w = W - MX_LEFT, h = H - top; return [MX_LEFT + w / 2, top + h / 2, 0, Math.min(w, h) / 2 - MX_MARGIN]; },
    topInset: () => { const tb = $('#top'), c = $('#globe'); return tb && c ? tb.getBoundingClientRect().bottom - c.getBoundingClientRect().top : 0; },
    onPick, autoRotate: () => !state.sel && !state.filter && !state.city && !$('#modal').open,
    maxZoom: () => (mapApi ? ENTER_FLAT + 0.4 : 8),
    onZoom: (z, c) => { if (mapApi && !state.flat && z >= ENTER_FLAT) enterFlat(c, z); },
  });
  index(); renderTop();
  if (!LOCAL) { try { const tok = sessionStorage.getItem('schlep.t') || localStorage.getItem('schlep.s'); if (tok) setToken(tok); } catch (e) { /* ignore */ } }
  const stopLoading = showLoading(); globe.setLoading(true);
  try { await call('world'); }
  catch (e) {
    let ok = false;
    if (hasToken()) { setToken(null); try { sessionStorage.removeItem('schlep.t'); localStorage.removeItem('schlep.s'); await call('world'); ok = true; } catch (e2) { /* fall through */ } }
    // Backend unreachable: default to the built-in demo world instead of an empty globe.
    if (!ok) { fallbackToDemo(); await call('world'); toast(t('Couldn’t reach Schlepping.Earth, so you’re seeing the demo world.')); }
  }
  stopLoading(); globe.setLoading(false);
  state.signedIn = !!world.signedIn;
  adoptProfileLang();
  render();
  // Data's in: let the left panel slide in (two frames so the hidden state paints first).
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('booting')));
  if (CFG.MAPS_API_KEY) {
    createMap($('#gmap'), CFG.MAPS_API_KEY, { exitZoom: EXIT_FLAT, onPick: (p) => onPick(p), onExit: (c, z) => leaveFlat(c, z) })
      .then((m) => { mapApi = m; setTheme(state.theme); })
      .catch((e) => toast(e.message + '. ' + t('Staying on the globe.')));
  }
  window.__schlep = { state, world, globe, select, setLanguage, mx }; // handy in the console
}
boot();
