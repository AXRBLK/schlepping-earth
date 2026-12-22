/**
 * Schleping.Net API: a Google Apps Script web app in front of the
 * "Schleping.Net Database" spreadsheet and the "Bag Images" Drive folder.
 *
 * Deploy: Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone.
 * Script property required: GOOGLE_CLIENT_ID (the OAuth web client ID the site signs in with).
 *
 * Every request is POST {action, payload, idToken}; every answer is {ok, world} or {ok:false, error}.
 * The rules here mirror the demo backend in js/api.js. Change both together.
 */
const SHEET_ID = '1wS0zwwYd-dQtFZ83-Dz3olk-oUqwnZm8HY7bqsJyOu0';
const IMAGE_FOLDER_ID = '1nEgIZNB6hZ2sYyYePi5XkkON7C66zidl';
const CONFIG_SHEET_ID = '11aVf89o-azMI-vKy37d0sjyR2nmYhztc7n6s2EA4NmQ'; // "Schleping.Net Config": settings, levels, demo data
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const COLS = {
  Schlepers: ['id', 'google_sub', 'email', 'handle', 'display_name', 'avatar_url', 'bio', 'home_city', 'home_lat', 'home_lng', 'created_at', 'lang', 'home_cc', 'scheme', 'banned'],
  Brands: ['id', 'name', 'created_by', 'created_at'],
  Models: ['id', 'brand_id', 'name', 'category', 'style_tags', 'created_by', 'created_at', 'image_url', 'image_thumb', 'image_page', 'image_credit', 'material', 'capacity_l', 'new_usd', 'updated_by', 'updated_at', 'zipper_brand', 'zipper_material', 'zipper_gauge'],
  Bags: ['id', 'schleper_id', 'model_id', 'nickname', 'notes', 'image_url', 'image_file_id', 'created_at', 'places', 'private', 'color', 'material', 'capacity_l', 'open_to', 'condition', 'asking_usd', 'new_usd'],
  Deals: ['id', 'bag_id', 'seller_id', 'buyer_id', 'kind', 'message', 'offer_usd', 'status', 'seller_done', 'buyer_done', 'created_at', 'updated_at', 'ship'],
  Sessions: ['id', 'token_hash', 'email', 'created_at', 'expires_at'],
  DealMessages: ['id', 'deal_id', 'sender_id', 'body', 'created_at'],
  DealRatings: ['id', 'deal_id', 'rater_id', 'ratee_id', 'communication', 'accuracy', 'shipping', 'comment', 'created_at'],
  Schleps: ['id', 'schleper_id', 'title', 'origin_city', 'origin_lat', 'origin_lng', 'dest_city', 'dest_lat', 'dest_lng', 'start_date', 'end_date', 'bag_ids', 'notes', 'created_at', 'stops', 'private'],
  Moments: ['id', 'schlep_id', 'kind', 'title', 'note', 'date', 'place', 'lat', 'lng', 'image_url', 'image_file_id', 'created_at', 'proof', 'proof_cc', 'pin_cc', 'points', 'category'],
  // One studio shot per bag model and colour: the picture shown for that bag across the site.
  StudioShots: ['id', 'model_id', 'color', 'image_url', 'image_file_id', 'schleper_id', 'created_at'],
  Repairs: ['id', 'bag_id', 'schleper_id', 'date', 'title', 'story', 'method', 'parts', 'image_url', 'image_file_id', 'points', 'created_at'],
  Votes: ['id', 'schleper_id', 'target_type', 'target_id', 'value', 'created_at'],
  Follows: ['id', 'follower_id', 'followee_id', 'created_at'],
  Translations: ['key', 'text', 'created_at'],
  Outposts: ['id', 'schleper_id', 'name', 'kind', 'address', 'city', 'cc', 'lat', 'lng', 'note', 'created_at', 'phone', 'website'],
  OutpostNotes: ['id', 'outpost_id', 'schleper_id', 'body', 'created_at'],
};
// Columns that never leave the server.
const PRIVATE = { Schlepers: ['google_sub', 'email', 'banned'], StudioShots: ['image_file_id'], Bags: ['image_file_id'], Moments: ['image_file_id'], Repairs: ['image_file_id'] };

function doGet() { return json_(handle_({ action: 'world' })); }
let WITH_SAMPLES_ = true;
function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }
  // Live shows real schlepers only; Demo (the default) mixes in the sample world from the config sheet.
  WITH_SAMPLES_ = req.samples !== false;
  try { return json_(handle_(req)); } catch (err) { return json_({ ok: false, error: String(err && err.message || err) }); }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- auth: verify the Google ID token on every signed-in request ---------- */
function verify_(idToken) {
  if (!idToken) return null;
  if (String(idToken).indexOf('se_') === 0) return session_(idToken);
  const clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!clientId) throw new Error('Backend is missing the GOOGLE_CLIENT_ID script property');
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Sign in again (session expired)');
  const t = JSON.parse(res.getContentText());
  const issOk = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
  if (t.aud !== clientId || !issOk || Number(t.exp) * 1000 < Date.now()) throw new Error('Sign in again (token not valid for this site)');
  const who = { sub: t.sub, email: String(t.email_verified) === 'false' ? '' : (t.email || ''), name: t.name || '', picture: t.picture || '' };
  const ttl = Math.max(1, Math.min(300, Math.floor(Number(t.exp) - Date.now() / 1000)));
  cache.put(key, JSON.stringify(who), ttl);
  return who;
}

/* ---------- email sign-in: a 6-digit code by email, then a 30-day session ----------
 * Codes live in the script cache for 10 minutes (hashed). Sessions are rows in the Sessions tab (hashed token). */
function sha_(v) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(v))); }
function email_(v) { v = String(v || '').trim().toLowerCase(); return v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? v : ''; }
function emailCode_(raw) {
  const email = email_(raw);
  if (!email) return { ok: false, error: 'Enter a valid email address' };
  const cache = CacheService.getScriptCache(), sentKey = 'sent_' + sha_(email), sent = Number(cache.get(sentKey) || 0);
  if (sent >= 3) return { ok: false, error: 'Too many codes requested. Try again in a few minutes.' };
  const code = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 10), 16) % 1000000).padStart(6, '0');
  cache.put('code_' + sha_(email), JSON.stringify({ h: sha_(email + ':' + code), tries: 0 }), 600);
  cache.put(sentKey, String(sent + 1), 600);
  MailApp.sendEmail({ to: email, subject: code + ' is your Schlepping.Earth sign-in code', name: 'Schlepping.Earth',
    body: 'Your sign-in code is ' + code + '\n\nIt works for 10 minutes. If you didn’t ask for it, ignore this email.\n\nhttps://www.schlepping.earth' });
  return { ok: true, sent: true };
}
function emailVerify_(raw, code) {
  const email = email_(raw), cache = CacheService.getScriptCache(), key = 'code_' + sha_(email), hit = cache.get(key);
  if (!email || !hit) return { ok: false, error: 'That code has expired. Ask for a new one.' };
  const rec = JSON.parse(hit);
  if (rec.tries >= 5) { cache.remove(key); return { ok: false, error: 'Too many tries. Ask for a new code.' }; }
  if (rec.h !== sha_(email + ':' + String(code || '').replace(/\D/g, ''))) { rec.tries++; cache.put(key, JSON.stringify(rec), 600); return { ok: false, error: 'That code isn’t right' }; }
  cache.remove(key);
  const token = 'se_' + Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  append_('Sessions', { id: uid_('se'), token_hash: sha_(token), email: email, created_at: now_(), expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
  return { ok: true, token: token };
}
function session_(token) {
  const cache = CacheService.getScriptCache(), h = sha_(token), key = 'ses_' + h, hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const row = rows_('Sessions').filter(function (r) { return r.token_hash === h; })[0];
  if (!row || new Date(row.expires_at).getTime() < Date.now()) throw new Error('Sign in again (session expired)');
  const who = { sub: '', email: String(row.email).toLowerCase(), name: '', picture: '' };
  cache.put(key, JSON.stringify(who), 300);
  return who;
}
// One profile per person: matched by Google account, or by the same verified email whichever way they signed in.
function mine_(schlepers, who) {
  if (!who) return null;
  const email = String(who.email || '').toLowerCase();
  return (who.sub && schlepers.filter(function (s) { return s.google_sub === who.sub; })[0])
    || (email && schlepers.filter(function (s) { return String(s.email || '').toLowerCase() === email; })[0]) || null;
}

/* ---------- sheet helpers ---------- */
let ss_ = null;
function sheet_(name) {
  ss_ = ss_ || SpreadsheetApp.openById(SHEET_ID);
  let sh = ss_.getSheetByName(name);
  if (!sh && COLS[name]) { sh = ss_.insertSheet(name); sh.appendRow(COLS[name]); sh.setFrozenRows(1); } // a new table creates its own tab
  return sh;
}
function rows_(name) {
  const sh = sheet_(name), last = sh.getLastRow(), cols = COLS[name];
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols.length).getDisplayValues().map(function (r, i) {
    const o = { _row: i + 2 };
    cols.forEach(function (c, j) { o[c] = r[j]; });
    return o;
  });
}
// Stop user text from ever being read as a formula, and keep everything as text.
function cell_(v) { v = v == null ? '' : String(v); return /^[=+\-@']/.test(v) || /^\d/.test(v) ? "'" + v : v; }
function append_(name, o) { sheet_(name).appendRow(COLS[name].map(function (c) { return cell_(o[c]); })); }
function update_(name, o) { sheet_(name).getRange(o._row, 1, 1, COLS[name].length).setValues([COLS[name].map(function (c) { return cell_(o[c]); })]); }
function remove_(name, pred) { rows_(name).filter(pred).map(function (r) { return r._row; }).sort(function (a, b) { return b - a; }).forEach(function (n) { sheet_(name).deleteRow(n); }); }

const uid_ = function (p) { return p + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); };
const now_ = function () { return new Date().toISOString(); };
const str_ = function (v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); };
const num_ = function (v) { return v !== '' && v != null && isFinite(v); };
const geo_ = function (lat, lng) { return num_(lat) && num_(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180; };
function slug_(s) { return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
function tags_(v) {
  const seen = {}, out = [];
  String(v || '').split(',').map(slug_).forEach(function (t) { if (t && !seen[t] && out.length < 8) { seen[t] = 1; out.push(t.slice(0, 24)); } });
  return out.join(',');
}

/* ---------- images: data URL in, public Drive thumbnail URL out ---------- */
// Does this PNG or WebP carry transparency? A cutout always does; a plain photo (JPEG, or an opaque WebP) doesn't.
function hasAlpha_(mime, bytes) {
  const u = function (i) { return bytes[i] & 255; }, cc = function (i) { return String.fromCharCode(u(i), u(i + 1), u(i + 2), u(i + 3)); };
  if (bytes.length < 30) return false;
  if (mime === 'image/png') return u(25) === 6 || u(25) === 4; // colour type: RGBA or grey + alpha
  if (mime === 'image/webp') {
    if (cc(12) === 'VP8X') return (u(20) & 0x10) !== 0;        // extended format: the alpha flag
    if (cc(12) === 'VP8L') return ((u(24) >> 4) & 1) === 1;    // lossless: the alpha_is_used bit
  }
  return false;
}
// Readable Drive names: what the picture is of, then the row id it belongs to, e.g.
//   studio_porter-yoshida-co_tanker-daypack_black_ss_3ae27b01adf5.webp
//   bag_goruck_gr1-26l_tan_axrblk_bag_b24e618a1e14.webp
function imageName_(kind, brand, model, color, handle, id) {
  return [kind, slug_(brand || ''), slug_(model || ''), color || 'nocolour', handle ? slug_(handle) : '', id].filter(String).join('_').slice(0, 140);
}
function brandModel_(model) {
  const b = model && rows_('Brands').filter(function (x) { return x.id === model.brand_id; })[0];
  return { brand: b ? b.name : String((model && model.brand_id) || '').replace(/^demo_br_/, ''), model: model ? model.name : '' };
}
// opts.cutout: this is a bag picture (a schlepper's bag photo or a studio shot). Those are only ever saved as
// cutouts, with a transparent background. The site shrinks and compresses them before sending (about 300 KB), so
// size is not policed here beyond the general limit. opts.note is stored as the Drive file's description.
function saveImage_(dataUrl, name, opts) {
  if (!dataUrl) return { url: '', id: '' };
  opts = opts || {};
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new Error('Unsupported image');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('Image is too large (3 MB max after processing)');
  if (opts.cutout) {
    if (!hasAlpha_(m[1], bytes)) throw new Error('Bag pictures are saved as cutouts only, and this one still has its background');
  }
  const file = DriveApp.getFolderById(IMAGE_FOLDER_ID).createFile(Utilities.newBlob(bytes, m[1], name + '.' + m[1].split('/')[1]));
  if (opts.note) file.setDescription(opts.note);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { url: 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1000', id: file.getId() };
}
// Speed limits per account (admins are exempt). Votes are counted in the cache by the hour; the rest by what was added in the last 24 hours.
function overLimit_(me, action) {
  if (!me || admin_(me)) return ''; // admins have no limits
  const st = config_().settings, lim = function (k) { return Math.max(0, Number(st[k]) || 0); };
  // Neither do established members: the limits are there to slow down brand-new accounts.
  const days = lim('limit_exempt_days'), joined = new Date(me.created_at).getTime();
  if (days > 0 && joined && Date.now() - joined > days * 864e5) return '';
  const recent = function (names) { const since = Date.now() - 864e5; let n = 0; names.forEach(function (name) { rows_(name).forEach(function (r) { if (r.schleper_id === me.id && new Date(r.created_at).getTime() > since) n++; }); }); return n; };
  if (action === 'vote') {
    const max = lim('limit_votes_hour'); if (!max) return '';
    const cache = CacheService.getScriptCache(), key = 'rl_v_' + me.id + '_' + Math.floor(Date.now() / 36e5), n = Number(cache.get(key) || 0);
    if (n >= max) return 'That’s a lot of votes in one hour. Try again a little later.';
    cache.put(key, String(n + 1), 3600);
    return '';
  }
  const rule = { addBag: ['limit_bags_day', ['Bags', 'StudioShots'], 'bags'], addStudioShot: ['limit_bags_day', ['Bags', 'StudioShots'], 'bags'], addSchlep: ['limit_schleps_day', ['Schleps'], 'schleps'],
    addOutpost: ['limit_outposts_day', ['Outposts', 'OutpostNotes'], 'outposts and notes'], addOutpostNote: ['limit_outposts_day', ['Outposts', 'OutpostNotes'], 'outposts and notes'] }[action];
  if (!rule) return '';
  const max = lim(rule[0]);
  return max && recent(rule[1]) >= max ? 'You’ve added ' + max + ' ' + rule[2] + ' in the last day, which is the limit. Try again tomorrow.' : '';
}
// One-time tidy-up, run by hand from the Apps Script editor (choose renameBagImages, press Run): gives every
// existing bag photo and studio shot in Drive its readable name and description. Safe to run again.
function renameBagImages() {
  const models = {}, people = {}; let n = 0;
  rows_('Models').forEach(function (m) { models[m.id] = m; }); rows_('Schlepers').forEach(function (x) { people[x.id] = x; });
  const label = function (modelId) { const m = models[modelId]; return m ? brandModel_(m) : { brand: '', model: String(modelId).replace(/^demo_md_/, '') }; };
  const fix = function (fileId, name, note) { if (!fileId) return; try { const f = DriveApp.getFileById(fileId), ext = String(f.getName()).split('.').pop() || 'webp'; f.setName(name + '.' + ext); f.setDescription(note); n++; } catch (e) { /* file gone */ } };
  rows_('Bags').forEach(function (b) { const l = label(b.model_id), who = people[b.schleper_id] || {}, col = bagDetails_(b).color;
    fix(b.image_file_id, imageName_('bag', l.brand, l.model, col, who.handle, b.id), 'Bag photo · ' + l.brand + ' ' + l.model + (col ? ' · ' + col : '') + ' · @' + (who.handle || '') + ' · bag ' + b.id + ' · model ' + b.model_id); });
  rows_('StudioShots').forEach(function (x) { const l = label(x.model_id);
    fix(x.image_file_id, imageName_('studio', l.brand, l.model, x.color, '', x.id), 'Studio shot · ' + l.brand + ' ' + l.model + ' · ' + x.color + ' · model ' + x.model_id); });
  Logger.log('Renamed ' + n + ' pictures');
  return n;
}
// Site admins (script property ADMIN_EMAILS, comma separated) can replace or remove a studio shot.
function admin_(me) {
  const list = String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS') || '').toLowerCase().split(/[\s,]+/).filter(String);
  return !!me && !!me.email && list.indexOf(String(me.email).toLowerCase()) >= 0;
}
function trashImage_(id) { if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ } } }

/* ---------- the world snapshot every response carries ---------- */
const isPriv_ = function (v) { return v === true || /^(true|1|yes)$/i.test(String(v || '')); };
function world_(meId, signedIn) {
  const w = {};
  ['Schlepers', 'Brands', 'Models', 'Bags', 'Schleps', 'Moments', 'Follows', 'Repairs', 'Outposts', 'OutpostNotes', 'DealRatings', 'StudioShots'].forEach(function (name) {
    const hide = PRIVATE[name] || [];
    w[name.toLowerCase()] = rows_(name).map(function (r) {
      const o = {};
      COLS[name].forEach(function (c) { if (hide.indexOf(c) < 0) o[c] = r[c]; });
      return o;
    });
  });
  // Suspended accounts (marked as bots by an admin) vanish for everyone else, with everything they made.
  // An admin still sees them, flagged, so the mark can be undone. Their votes never count.
  const all = rows_('Schlepers'), isAdmin = !!meId && admin_(all.filter(function (x) { return x.id === meId; })[0]);
  const banned = {}; all.forEach(function (x) { if (isPriv_(x.banned)) banned[x.id] = 1; });
  if (isAdmin) w.schlepers.forEach(function (x) { if (banned[x.id]) x.banned = true; });
  else if (Object.keys(banned).length) {
    const gone = function (id) { return !banned[id]; };
    const outGone = {}; w.outposts.forEach(function (o) { if (banned[o.schleper_id]) outGone[o.id] = 1; });
    w.schlepers = w.schlepers.filter(function (x) { return gone(x.id); });
    ['bags', 'schleps', 'repairs', 'outposts', 'studioshots'].forEach(function (k) { w[k] = w[k].filter(function (r) { return gone(r.schleper_id); }); });
    w.outpostnotes = w.outpostnotes.filter(function (n) { return gone(n.schleper_id) && !outGone[n.outpost_id]; });
    w.follows = w.follows.filter(function (f) { return gone(f.follower_id) && gone(f.followee_id); });
    w.dealratings = w.dealratings.filter(function (r) { return gone(r.rater_id) && gone(r.ratee_id); });
    const live = {}; w.schleps.forEach(function (x) { live[x.id] = 1; });
    w.moments = w.moments.filter(function (m) { return live[m.schlep_id]; });
  }
  // A vote counts once the voter has some real activity of their own: bags + schleps, private ones included.
  const minAct = Number(config_().settings.vote_min_activity) || 0, activity = {};
  if (minAct > 0) ['Bags', 'Schleps'].forEach(function (name) { rows_(name).forEach(function (r) { activity[r.schleper_id] = (activity[r.schleper_id] || 0) + 1; }); });
  const counts = function (id) { return !banned[id] && (minAct <= 0 || (activity[id] || 0) >= minAct); };
  // Private schleps and bags are seen only by their owner, along with their pins, repairs and votes.
  const hidden = {};
  w.bags = w.bags.filter(function (b) { const h = isPriv_(b.private) && b.schleper_id !== meId; if (h) hidden['bag:' + b.id] = 1; return !h; });
  w.schleps = w.schleps.filter(function (s) { const h = isPriv_(s.private) && s.schleper_id !== meId; if (h) hidden['schlep:' + s.id] = 1; return !h; });
  w.moments = w.moments.filter(function (m) { return !hidden['schlep:' + m.schlep_id]; });
  w.repairs = w.repairs.filter(function (r) { return !hidden['bag:' + r.bag_id]; });
  w.schleps.forEach(function (s) { if (s.bag_ids) s.bag_ids = String(s.bag_ids).split(',').filter(function (id) { return !hidden['bag:' + id]; }).join(','); });
  w.scores = {}; w.myVotes = {};
  rows_('Votes').forEach(function (v) {
    const k = v.target_type + ':' + v.target_id;
    if (hidden[k]) return;
    if (counts(v.schleper_id)) w.scores[k] = (w.scores[k] || 0) + Number(v.value);
    if (meId && v.schleper_id === meId) w.myVotes[k] = Number(v.value);
  });
  // Deals and their messages are seen only by the two parties.
  w.deals = !meId ? [] : rows_('Deals').filter(function (d) { return d.seller_id === meId || d.buyer_id === meId; }).map(function (d) {
    const o = {}; COLS.Deals.forEach(function (c) { o[c] = d[c]; });
    o.ship = shipView_(d, meId);
    return o;
  });
  const mineDeals = {}; w.deals.forEach(function (d) { mineDeals[d.id] = 1; });
  w.dealmessages = !meId ? [] : rows_('DealMessages').filter(function (m) { return mineDeals[m.deal_id]; }).map(function (m) { const o = {}; COLS.DealMessages.forEach(function (c) { o[c] = m[c]; }); return o; });
  w.me = meId || null; w.signedIn = !!signedIn;
  w.admin = isAdmin; w.voteCounts = !!meId && counts(meId);
  const cfg = config_();
  w.config = cfg.public;
  if (cfg.settings.demo_mode && WITH_SAMPLES_) mergeDemo_(w);
  // A studio shot added to a sample-only model carries that model's sample id. Once a real schlepper adds the
  // same bag, the model gets a real id: follow it there, so the shot isn't orphaned.
  if (w.studioshots.some(function (x) { return /^demo_md_/.test(x.model_id); })) {
    const have = {}, alias = {}, bname = {};
    w.brands.forEach(function (b) { bname[b.id] = b.name; });
    w.models.forEach(function (m) { have[m.id] = 1; alias['demo_md_' + slug_((bname[m.brand_id] || '') + ' ' + m.name)] = m.id; });
    w.studioshots.forEach(function (x) { if (!have[x.model_id] && alias[x.model_id]) x.model_id = alias[x.model_id]; });
  }
  return w;
}

/* ---------- config sheet: settings, levels, demo data (cached for a minute) ---------- */
const DEFAULTS = { demo_mode: true, show_demo_switch: false, translation: true, place_search: true, leaderboard: true, repairs: true, product_photos: true,
  scheme: 'tron', tagline: '', announcement: '', cutout_model: 'isnet', cutout_bg_match: 22, cutout_edge: 40,
  // suggested used price = price new x wear % x life %; offers under lowball_pct of the asking price get a nudge
  used_wear_pct: '90,75,60,45,30', used_life_pct: '100,95,85,65', lowball_pct: 70,
  // Keeping rankings honest. A vote or heart counts only once the voter has this many bags + schleps (0 = always).
  vote_min_activity: 1,
  // Per-account speed limits (0 = no limit).
  limit_votes_hour: 60, limit_bags_day: 10, limit_schleps_day: 10, limit_outposts_day: 20,
  // Accounts older than this many days are no longer speed-limited (0 = the limits always apply).
  limit_exempt_days: 7 };
const SCHEMES = ['tron', 'flight', 'canopy'];
const OUTPOST_KINDS = ['shop', 'repair', 'storage'];
// Bag details for the matrix. Colour is the schleper's own bag; material and capacity prefill from
// the model (the first schleper to enter them sets the model's defaults) and can be changed per bag.
const BAG_COLORS = ['black', 'grey', 'white', 'navy', 'blue', 'green', 'olive', 'tan', 'brown', 'red', 'orange', 'yellow', 'pink', 'purple', 'multi'];
const MATERIALS = ['nylon', 'ballistic nylon', 'cordura', 'x-pac', 'dyneema', 'polyester', 'canvas', 'waxed canvas', 'leather', 'polycarbonate', 'aluminum', 'other'];
/* ---------- one shared record per bag model ----------
   Two entries are the same bag when the brand and model match (ignoring case, spaces and punctuation), and their
   capacity doesn't disagree. "GR1 26 L" is "GR1 26L"; "GR1" in 21 L and "GR1" in 26 L are two different bags. */
function norm_(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ''); }
function capIn_(name) { const m = String(name || '').match(/(\d{1,3}(?:\.\d)?)\s*(?:l|lt|liters?|litres?)\b/i); return m ? Math.round(Number(m[1])) : ''; }
function baseName_(name) { return norm_(String(name || '').replace(/(\d{1,3}(?:\.\d)?)\s*(?:l|lt|liters?|litres?)\b/ig, ' ')); }
function sameModel_(m, brandId, name, cap) {
  if (m.brand_id !== brandId) return false;
  const mc = Number(m.capacity_l) || capIn_(m.name), c = Number(cap) || capIn_(name);
  if (mc && c && mc !== c) return false;
  return norm_(m.name) === norm_(name) || (!!mc && !!c && baseName_(m.name) === baseName_(name));
}
function findBrand_(name) { const k = norm_(name); return rows_('Brands').filter(function (b) { return norm_(b.name) === k; })[0]; }
function findModel_(brandId, name, cap, exceptId) { return rows_('Models').filter(function (m) { return m.id !== exceptId && sameModel_(m, brandId, name, cap); })[0]; }
function carries_(meId, modelId) { return rows_('Bags').some(function (b) { return b.schleper_id === meId && b.model_id === modelId; }); }
// Sample bags live in the config sheet ("Demo Bags"): set columns on the rows picked by test(row).
function setDemoRows_(test, values) {
  const book = SpreadsheetApp.openById(CONFIG_SHEET_ID), sh = book.getSheetByName('Demo Bags');
  if (!sh) return 0;
  const v = sh.getDataRange().getDisplayValues(), head = v[0].map(function (h) { return String(h).trim(); }); let n = 0;
  for (let i = 1; i < v.length; i++) {
    const row = {}; head.forEach(function (h, j) { row[h] = v[i][j]; });
    if (!test(row)) continue; n++;
    Object.keys(values).forEach(function (k) { const j = head.indexOf(k); if (j >= 0) sh.getRange(i + 1, j + 1).setValue(values[k]); });
  }
  if (n) { try { CacheService.getScriptCache().remove('config_v1'); } catch (e) { /* ignore */ } cfg_ = null; }
  return n;
}

// Optional zipper details for a bag: brand (free text), material and gauge (fixed lists).
const ZIP_MATERIALS = ['coil', 'metal', 'molded', 'water_resistant'], ZIP_GAUGES = ['3', '4.5', '5', '8', '10'];
function zipper_(p) { return { zipper_brand: str_(p.zipper_brand, 40), zipper_material: ZIP_MATERIALS.indexOf(String(p.zipper_material || '')) >= 0 ? String(p.zipper_material) : '', zipper_gauge: ZIP_GAUGES.indexOf(String(p.zipper_gauge || '').replace('#', '')) >= 0 ? String(p.zipper_gauge).replace('#', '') : '' }; }

function bagDetails_(p) {
  const cap = Math.round(Number(p.capacity_l));
  return { color: BAG_COLORS.indexOf(p.color) >= 0 ? p.color : '', material: MATERIALS.indexOf(p.material) >= 0 ? p.material : '', capacity_l: cap >= 1 && cap <= 200 ? cap : '' };
}
const PIN_CATEGORIES = ['restaurant', 'cafe', 'fun', 'store'];
/* ---------- shipping labels (Shippo) ----------
 * Script property SHIPPO_TOKEN holds the API token. A shippo_test_ token gives free sample rates and labels.
 * Addresses live in the deal's `ship` cell: each party sees their own in full, and only city, state and ZIP of the other's. */
const SHIP_BOXES = { small: [14, 10, 4], medium: [18, 14, 6], large: [24, 16, 10] };
function shippoToken_() { const t = PropertiesService.getScriptProperties().getProperty('SHIPPO_TOKEN'); return /^shippo_(test|live)_/.test(String(t || '')) ? t : ''; }
function shippoTest_() { return /^shippo_test_/.test(shippoToken_()); }
function shippo_(path, body) {
  const tok = shippoToken_();
  if (!tok) return { error: 'Shipping labels aren’t set up yet' };
  try {
    const res = UrlFetchApp.fetch('https://api.goshippo.com/' + path, { method: 'post', contentType: 'application/json', headers: { Authorization: 'ShippoToken ' + tok }, payload: JSON.stringify(body), muteHttpExceptions: true });
    const code = res.getResponseCode(), out = JSON.parse(res.getContentText() || '{}');
    if (code >= 300) { console.error('Shippo ' + path + ' -> ' + code + ' ' + res.getContentText().slice(0, 300)); return { error: 'The shipping service refused that (' + code + '). Check the addresses.' }; }
    return out;
  } catch (e) { console.error('Shippo ' + path + ': ' + e.message); return { error: 'Couldn’t reach the shipping service. Try again.' }; }
}
function addr_(a) {
  if (!a) return null;
  const o = { name: str_(a.name, 60), street1: str_(a.street1, 80), street2: str_(a.street2, 60), city: str_(a.city, 50), state: String(a.state || '').trim().toUpperCase(), zip: String(a.zip || '').trim() };
  return o.name && o.street1 && o.city && /^[A-Z]{2}$/.test(o.state) && /^\d{5}$/.test(o.zip) ? o : null;
}
function shippoAddr_(a) { return { name: a.name, street1: a.street1, street2: a.street2 || '', city: a.city, state: a.state, zip: a.zip, country: 'US' }; }
function shipParse_(v) { let o = null; try { o = JSON.parse(v || 'null'); } catch (e) { o = null; } o = o || {}; o.addr = o.addr || {}; o.legs = o.legs || {}; return o; }
function shipView_(d, meId) {
  const ship = shipParse_(d.ship), role = d.seller_id === meId ? 'seller' : 'buyer', other = role === 'seller' ? 'buyer' : 'seller', oa = ship.addr[other];
  const leg = function (who) { const l = ship.legs[who]; if (!l) return null;
    const pub = { carrier: l.carrier || '', service: l.service || '', tracking: l.tracking || '', tracking_url: l.tracking_url || '', labelled: !!l.label_url, test: !!l.test };
    return who === role ? Object.assign({}, l, pub) : pub; };
  return { my_address: ship.addr[role] || null, other_place: oa ? oa.city + ', ' + oa.state + ' ' + oa.zip : '', mine: leg(role), theirs: leg(other), labels_test_only: shippoTest_(), ready: !!shippoToken_() };
}
function money_(v) { const n = Math.round(Number(v)); return n >= 1 && n <= 100000 ? n : ''; }
// A bag on offer must state its condition: wear, life left, funk factor, permanent stains, repairs. All five are
// required, and anything other than "none" / "no" on the last three needs a comment.
function cond_(c) {
  try { if (typeof c === 'string') c = JSON.parse(c || 'null'); } catch (e) { return ''; }
  if (!c) return '';
  const wear = Math.round(Number(c.wear)), funk = c.funk || c.smell; // (smell: the field's earlier name)
  const stains = c.stains === undefined && c.smell ? false : c.stains, repairs = c.repairs === undefined && c.smell ? false : c.repairs;
  if (!(wear >= 1 && wear <= 5) || ['none', 'faint', 'strong'].indexOf(funk) < 0 || typeof stains !== 'boolean' || typeof repairs !== 'boolean' || ['long', 'years', 'short', 'last'].indexOf(c.life) < 0) return '';
  const o = { wear: wear, life: c.life, funk: funk, stains: stains, repairs: repairs };
  const note = function (k, need) { const v = str_(c[k + '_note'], 200); if (need && !v) return false; if (need) o[k + '_note'] = v; return true; };
  if (!note('funk', funk !== 'none') || !note('stains', stains) || !note('repairs', repairs)) return '';
  if (LINKISH.test([o.funk_note, o.stains_note, o.repairs_note].join(' '))) return '';
  return JSON.stringify(o);
}
// Contact details from Google Places, kept only if they look like a phone number / a web address.
function phone_(v) { v = str_(v, 40); return /^[+0-9 ().\-]{5,40}$/.test(v) ? v : ''; }
function site_(v) { v = str_(v, 200); return /^https?:\/\/[^\s<>"]+$/i.test(v) ? v : ''; }
// Outpost notes: bullets ("- "), *italics* and __underline__; no links.
const LINKISH = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|app|dev|me|ly|gg|xyz|info|biz|shop|store|link|site)\b)/i;
function addOutpost_(me, p) {
  const name = str_(p.name, 80), kind = OUTPOST_KINDS.indexOf(p.kind) >= 0 ? p.kind : '';
  if (!name) return { error: 'Give the outpost a name' };
  if (!kind) return { error: 'Pick what kind of outpost it is' };
  if (!geo_(p.lat, p.lng)) return { error: 'Find the outpost on the map first' };
  const lat = Math.round(Number(p.lat) * 1e5) / 1e5, lng = Math.round(Number(p.lng) * 1e5) / 1e5;
  // one entry per place: the same name within ~150 m is a duplicate
  const dupe = rows_('Outposts').filter(function (o) { return o.name.toLowerCase() === name.toLowerCase() && Math.abs(o.lat - lat) < 0.0015 && Math.abs(o.lng - lng) < 0.0015; })[0];
  if (dupe) return { error: 'That outpost is already saved. Upvote it instead.', id: dupe.id };
  let cc = /^[A-Z]{2}$/.test(p.cc || '') ? p.cc : '';
  if (!cc) { try { cc = countryOf_(lat, lng) || ''; } catch (e) { /* fine without */ } }
  const id = uid_('op');
  append_('Outposts', { id: id, schleper_id: me.id, name: name, kind: kind, address: str_(p.address, 160), city: str_(p.city, 80), cc: cc, lat: lat, lng: lng, note: str_(p.note, 300), created_at: now_(), phone: phone_(p.phone), website: site_(p.website) });
  return { id: id };
}
// Pins dropped while logging a schlep: a category, a place and a note. Store pins also save an outpost.
function addTripPins_(me, schlepId, pins) {
  (Array.isArray(pins) ? pins : []).slice(0, 12).forEach(function (x) {
    if (!x || !geo_(x.lat, x.lng) || PIN_CATEGORIES.indexOf(x.category) < 0) return;
    let cc = /^[A-Z]{2}$/.test(x.cc || '') ? x.cc : '';
    try { cc = countryOf_(x.lat, x.lng) || cc; } catch (e) { /* keep the browser's guess */ }
    append_('Moments', { id: uid_('mo'), schlep_id: schlepId, kind: 'pin', category: x.category, title: str_(x.name || x.place, 80), note: str_(x.note, 500), date: date_(x.date), place: str_(x.place, 80),
      lat: Number(x.lat), lng: Number(x.lng), image_url: '', image_file_id: '', created_at: now_(), proof: '', proof_cc: '', pin_cc: cc, points: '' });
    if (x.category === 'store') addOutpost_(me, { name: x.name || x.place, kind: 'shop', address: x.address, city: x.city, cc: cc, lat: x.lat, lng: x.lng, note: x.note, phone: x.phone, website: x.website });
  });
}
// Points tab: every way to earn points. Scores are worked out in the browser from these
// numbers and the facts in the database, so editing a value re-scores everyone.
const DEFAULT_POINTS = { pin_verified: 100, pin_unverified: 10, new_country: 250, repair_with_photo: 150, repair_no_photo: 0,
  schlep_logged: 25, bag_added: 15, upvote_received: 5, per_100_km: 1, outpost_added: 20, outpost_note: 5 };
let cfg_ = null;
function config_() {
  if (cfg_) return cfg_;
  const cache = CacheService.getScriptCache(), hit = cache.get('config_v1');
  if (hit) { cfg_ = JSON.parse(hit); return cfg_; }
  const settings = JSON.parse(JSON.stringify(DEFAULTS)), points = JSON.parse(JSON.stringify(DEFAULT_POINTS)), levels = [], demo = { schlepers: [], bags: [], schleps: [] };
  try {
    const book = SpreadsheetApp.openById(CONFIG_SHEET_ID);
    const table = function (name) {
      const sh = book.getSheetByName(name); if (!sh || sh.getLastRow() < 2) return [];
      const v = sh.getDataRange().getDisplayValues(), head = v[0].map(function (h) { return String(h).trim(); });
      return v.slice(1).filter(function (r) { return r.join('').trim(); }).map(function (r) { const o = {}; head.forEach(function (h, i) { o[h] = String(r[i]).trim(); }); return o; });
    };
    table('Settings').forEach(function (r) {
      const k = r.key; if (!(k in DEFAULTS)) return;
      const d = DEFAULTS[k], v = r.value;
      settings[k] = typeof d === 'boolean' ? /^(true|yes|on|1)$/i.test(v) : typeof d === 'number' ? (isFinite(v) && v !== '' ? Number(v) : d) : str_(v, 300);
    });
    table('Points').forEach(function (r) { if (r.rule in DEFAULT_POINTS && r.points !== '' && isFinite(r.points)) points[r.rule] = Number(r.points); });
    table('Levels').forEach(function (r) { if (r.level && isFinite(r.min_points)) levels.push({ name: str_(r.level, 40), min: Number(r.min_points) }); });
    demo.schlepers = table('Demo Schlepers'); demo.bags = table('Demo Bags'); demo.schleps = table('Demo Schleps');
  } catch (e) { /* config sheet unreachable: run on defaults */ }
  if (!levels.length) levels.push({ name: 'Schlepper', min: 0 });
  levels.sort(function (a, b) { return a.min - b.min; });
  cfg_ = { settings: settings, demo: demo, public: Object.assign({}, settings, { levels: levels, points: points }) };
  try { cache.put('config_v1', JSON.stringify(cfg_), 60); } catch (e) { /* too big to cache: fine */ }
  return cfg_;
}

// Sample schlepers, bags and schleps from the config sheet, marked sample: true.
// They can't be voted on or followed; real data always wins on id clashes.
function mergeDemo_(w) {
  const d = config_().demo, num = function (v) { return isFinite(v) && v !== '' ? Number(v) : ''; };
  const ids = {}; w.schlepers.forEach(function (s) { ids[s.id] = 1; });
  d.schlepers.forEach(function (r) {
    if (!r.id || ids[r.id] || !geo_(num(r.home_lat), num(r.home_lng))) return;
    w.schlepers.push({ id: r.id, handle: r.handle, display_name: r.display_name || r.handle, avatar_url: '', bio: r.bio || '', home_city: r.home_city,
      home_lat: num(r.home_lat), home_lng: num(r.home_lng), home_cc: r.home_cc || '', lang: r.lang || 'en', created_at: '', sample: true });
  });
  const brandBy = {}, modelBy = {};
  w.brands.forEach(function (b) { brandBy[b.name.toLowerCase()] = b; });
  w.models.forEach(function (m) { modelBy[m.brand_id + '|' + m.name.toLowerCase()] = m; });
  d.bags.forEach(function (r) {
    if (!r.id || !r.brand || !r.model) return;
    let b = brandBy[r.brand.toLowerCase()];
    if (!b) { b = { id: 'demo_br_' + slug_(r.brand), name: r.brand, created_by: 'sample', created_at: '', sample: true }; brandBy[r.brand.toLowerCase()] = b; w.brands.push(b); }
    let m = modelBy[b.id + '|' + r.model.toLowerCase()];
    const dm = bagDetails_(r);
    if (!m) { m = { id: 'demo_md_' + slug_(r.brand + ' ' + r.model), brand_id: b.id, name: r.model, category: r.category || 'other', style_tags: tags_(r.style_tags), created_by: 'sample', created_at: '', sample: true, material: dm.material, capacity_l: dm.capacity_l, new_usd: num(r.new_usd), zipper_brand: r.zipper_brand || '', zipper_material: r.zipper_material || '', zipper_gauge: r.zipper_gauge || '' }; modelBy[b.id + '|' + r.model.toLowerCase()] = m; w.models.push(m); }
    const places = String(r.places || '').split(';').map(function (x) { return x.trim(); }).filter(String).map(function (label) { return { label: label, cc: '' }; });
    const img = /^https:\/\//.test(String(r.image_url || '')) ? String(r.image_url) : ''; // a sample bag's photo is a link to the shop's own image, with credit
    w.bags.push({ id: r.id, schleper_id: r.schleper_id, model_id: m.id, nickname: r.nickname || '', notes: '', image_url: img, image_page: img && /^https:\/\//.test(String(r.image_page || '')) ? String(r.image_page) : '', image_credit: img ? str_(r.image_credit, 40) : '', new_usd: money_(r.new_usd), created_at: '', places: JSON.stringify(places), sample: true,
      color: dm.color, material: dm.material || m.material || '', capacity_l: dm.capacity_l || m.capacity_l || '', open_to: ['trade', 'sell', 'both'].indexOf(r.open_to) >= 0 ? r.open_to : '' });
  });
  d.schleps.forEach(function (r) {
    if (!r.id || !geo_(num(r.origin_lat), num(r.origin_lng)) || !geo_(num(r.dest_lat), num(r.dest_lng))) return;
    w.schleps.push({ id: r.id, schleper_id: r.schleper_id, title: r.title, origin_city: r.origin_city, origin_lat: num(r.origin_lat), origin_lng: num(r.origin_lng),
      dest_city: r.dest_city, dest_lat: num(r.dest_lat), dest_lng: num(r.dest_lng), start_date: r.start_date || '', end_date: r.end_date || '', bag_ids: r.bag_ids || '', notes: r.notes || '', created_at: '', sample: true });
  });
}

/* ---------- where in the world: country code for a point (Apps Script's built-in Google Maps) ---------- */
function countryOf_(lat, lng) {
  if (!geo_(lat, lng)) return '';
  const key = 'cc_' + Number(lat).toFixed(2) + '_' + Number(lng).toFixed(2), cache = CacheService.getScriptCache(), hit = cache.get(key);
  if (hit != null) return hit;
  let cc = '';
  try {
    const res = Maps.newGeocoder().reverseGeocode(Number(lat), Number(lng));
    (res.results || []).some(function (r) { return (r.address_components || []).some(function (c) { if (c.types.indexOf('country') >= 0) { cc = c.short_name; return true; } return false; }); });
  } catch (e) { cc = ''; }
  cache.put(key, cc, 21600);
  return cc;
}

function handle_(req) {
  const action = String(req.action || ''), p = req.payload || {};
  // Translation needs no sign-in, so visitors get the app in their language too.
  if (action === 'translateUi' || action === 'translateContent') {
    if (!config_().settings.translation) return { ok: true, translations: {}, results: [] };
    if (action === 'translateUi') return { ok: true, translations: translateUi_(p.lang, p.strings) };
    return { ok: true, results: translateContent_(p.lang, p.items) };
  }
  if (action === 'newPreview') return newPreview_(p.model_id, p.color);
  if (action === 'emailCode') return emailCode_(p.email);
  if (action === 'emailVerify') return emailVerify_(p.email, p.code);
  if (action === 'signOutSession') { const h = sha_(req.idToken || ''); remove_('Sessions', function (r) { return r.token_hash === h; }); CacheService.getScriptCache().remove('ses_' + h); return { ok: true }; }
  const who = verify_(req.idToken);
  if (action === 'world') {
    const mine = mine_(rows_('Schlepers'), who);
    if (mine && isPriv_(mine.banned)) return { ok: true, world: world_(null, false) }; // suspended: sees the site signed out
    return { ok: true, world: world_(mine && mine.id, !!who) };
  }
  if (!who) return { ok: false, error: 'Sign in first' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const schlepers = rows_('Schlepers');
    let me = mine_(schlepers, who);
    if (me && who.sub && !me.google_sub) { me.google_sub = who.sub; update_('Schlepers', me); } // same email, now also signed in with Google
    if (!me && action !== 'saveProfile') return { ok: false, error: 'Set your home base first' };
    const fail = function (error) { return { ok: false, error: error }; };
    if (me && isPriv_(me.banned)) return fail('This account is suspended');
    const slow = overLimit_(me, action);
    if (slow) return fail(slow);

    switch (action) {
      case 'saveProfile': {
        const handle = str_(p.handle, 20).toLowerCase();
        if (!/^[a-z0-9_]{3,20}$/.test(handle)) return fail('Handle must be 3 to 20 letters, numbers or underscores');
        if (schlepers.some(function (s) { return s.handle === handle && (!me || s.id !== me.id); })) return fail('That handle is taken');
        if (!str_(p.home_city, 80) || !geo_(p.home_lat, p.home_lng)) return fail('Pick a home base');
        const patch = { handle: handle, display_name: str_(p.display_name, 40) || handle, bio: str_(p.bio, 200), home_city: str_(p.home_city, 80), home_lat: Number(p.home_lat), home_lng: Number(p.home_lng),
          lang: LANG_RE.test(p.lang || '') ? p.lang : ((me && me.lang) || 'en'), home_cc: /^[A-Z]{2}$/.test(p.home_cc || '') ? p.home_cc : '', scheme: SCHEMES.indexOf(p.scheme) >= 0 ? p.scheme : ((me && me.scheme) || '') };
        if (me) { Object.assign(me, patch); update_('Schlepers', me); }
        else { me = Object.assign({ id: uid_('s'), google_sub: who.sub, email: who.email, avatar_url: who.picture, created_at: now_() }, patch); append_('Schlepers', me); }
        break;
      }
      case 'setLang': {
        if (!LANG_RE.test(p.lang || '')) return fail('Unknown language');
        me.lang = p.lang; update_('Schlepers', me);
        break;
      }
      case 'addBag': {
        const bn = str_(p.brand_name, 60), mn = str_(p.model_name, 80);
        if (!bn || !mn) return fail('Brand and model are required');
        // The schlepper picked an existing bag from the suggestions: use it. Otherwise match by brand, model and size,
        // and only make a new catalog entry when nothing matches.
        let model = p.model_id ? rows_('Models').filter(function (m) { return m.id === p.model_id; })[0] : null;
        let brand = model ? rows_('Brands').filter(function (b) { return b.id === model.brand_id; })[0] : findBrand_(bn);
        if (!brand) { brand = { id: uid_('br'), name: bn, created_by: me.id, created_at: now_() }; append_('Brands', brand); }
        if (!model) model = findModel_(brand.id, mn, bagDetails_(p).capacity_l || capIn_(mn));
        if (!model) {
          const dm = bagDetails_(p);
          model = { id: uid_('md'), brand_id: brand.id, name: mn, category: str_(p.category, 30) || 'other', style_tags: tags_(p.style_tags), created_by: me.id, created_at: now_(), material: dm.material, capacity_l: dm.capacity_l || capIn_(mn) };
          Object.assign(model, photoFields_(p.photo_pick, me.id, bn, mn) || {}); // a new model takes its photo before it's written
          append_('Models', model);
        }
        else {
          let changed = false;
          if (tags_(p.style_tags)) { const merged = tags_(model.style_tags + ',' + p.style_tags); if (merged !== model.style_tags) { model.style_tags = merged; changed = true; } }
          const dm = bagDetails_(p); // the first schleper to say what a model is made of, or how big it is, sets its defaults
          if (!model.material && dm.material) { model.material = dm.material; changed = true; }
          if (!model.capacity_l && dm.capacity_l) { model.capacity_l = dm.capacity_l; changed = true; }
          if (changed) update_('Models', model);
        }
        if (p.photo_pick && model._row) setModelPhoto_(model, p.photo_pick, me.id, bn, mn);
        const id = uid_('bag'), col = bagDetails_(p).color;
        const img = saveImage_(p.image_data, imageName_('bag', bn, mn, col, me.handle, id), { cutout: true, note: 'Bag photo · ' + bn + ' ' + mn + (col ? ' · ' + col : '') + ' · @' + me.handle + ' · bag ' + id + ' · model ' + model.id });
        append_('Bags', { id: id, schleper_id: me.id, model_id: model.id, nickname: str_(p.nickname, 40), notes: str_(p.notes, 300), image_url: img.url, image_file_id: img.id, created_at: now_(), places: places_(p.places), private: p.private ? 'TRUE' : '', color: bagDetails_(p).color, material: bagDetails_(p).material, capacity_l: bagDetails_(p).capacity_l });
        break;
      }
      case 'updateBag': {
        // Your own copy: colour, photo, nickname, places, public or private. Admins can edit anyone's.
        // Size and material belong to the shared bag (updateModel), so they aren't set here.
        const isAdmin = admin_(me);
        const bag = rows_('Bags').filter(function (b) { return b.id === p.id && (b.schleper_id === me.id || isAdmin); })[0];
        if (!bag) {
          if (isAdmin && /^demo_/.test(String(p.id))) { // a sample bag: its row in the config sheet
            const v = {}; if ('nickname' in p) v.nickname = str_(p.nickname, 40); if ('color' in p) v.color = bagDetails_(p).color;
            if ('places' in p) v.places = JSON.parse(places_(p.places) || '[]').map(function (x) { return x.label; }).join('; ');
            if (!setDemoRows_(function (r) { return r.id === String(p.id); }, v)) return fail('That isn’t a sample bag');
            break;
          }
          return fail('You can only edit bags in your own trunk');
        }
        if ('nickname' in p) bag.nickname = str_(p.nickname, 40);
        if ('places' in p) bag.places = places_(p.places);
        if ('private' in p) bag.private = p.private ? 'TRUE' : '';
        if ('color' in p) bag.color = bagDetails_(p).color;
        if (p.model_id && p.model_id !== bag.model_id) { // filed under the wrong bag: move just this copy
          if (!rows_('Models').some(function (m) { return m.id === p.model_id; })) return fail('That bag isn’t in the catalog');
          bag.model_id = p.model_id;
        }
        if (p.remove_photo) { trashImage_(bag.image_file_id); bag.image_url = ''; bag.image_file_id = ''; }
        else if (p.image_data) {
          const md = rows_('Models').filter(function (m) { return m.id === bag.model_id; })[0] || {}, br = rows_('Brands').filter(function (b) { return b.id === md.brand_id; })[0] || {}, owner = rows_('Schlepers').filter(function (x) { return x.id === bag.schleper_id; })[0] || me;
          const img = saveImage_(p.image_data, imageName_('bag', br.name, md.name, bag.color, owner.handle, bag.id), { cutout: true, note: 'Bag photo · ' + br.name + ' ' + md.name + (bag.color ? ' · ' + bag.color : '') + ' · @' + owner.handle + ' · bag ' + bag.id + ' · model ' + md.id });
          if (img.url) { trashImage_(bag.image_file_id); bag.image_url = img.url; bag.image_file_id = img.id; }
        }
        update_('Bags', bag);
        break;
      }
      case 'updateModel': {
        // The shared record for a bag: anyone who carries it, or an admin. Last edit wins.
        const isAdmin = admin_(me), id = String(p.model_id || '');
        const bn = str_(p.brand_name, 60), mn = str_(p.model_name, 80), dm = bagDetails_(p);
        if (!bn || !mn) return fail('Brand and model are required');
        const nu = Math.round(Number(p.new_usd)), newUsd = nu >= 1 && nu <= 100000 ? nu : '';
        if (/^demo_md_/.test(id)) { // a sample bag's model: rewrite its rows in the config sheet
          if (!isAdmin) return fail('Only an admin can edit sample bags');
          const w = world_(me.id, true), m = w.models.filter(function (x) { return x.id === id; })[0]; if (!m) return fail('That bag isn’t in the catalog');
          const ob = (w.brands.filter(function (b) { return b.id === m.brand_id; })[0] || {}).name || '';
          const n = setDemoRows_(function (r) { return norm_(r.brand) === norm_(ob) && norm_(r.model) === norm_(m.name); },
            Object.assign({ brand: bn, model: mn, category: str_(p.category, 30) || m.category, style_tags: tags_(p.style_tags), material: dm.material, capacity_l: dm.capacity_l, new_usd: newUsd }, zipper_(p)));
          if (!n) return fail('That bag isn’t in the config sheet');
          const nid = 'demo_md_' + slug_(bn + ' ' + mn); // the sample model's id follows its name: keep its studio shots with it
          if (nid !== id) rows_('StudioShots').filter(function (x) { return x.model_id === id; }).forEach(function (x) { x.model_id = nid; update_('StudioShots', x); });
          break;
        }
        const model = rows_('Models').filter(function (m) { return m.id === id; })[0];
        if (!model) return fail('That bag isn’t in the catalog');
        if (!isAdmin && !carries_(me.id, model.id)) return fail('Only people who carry this bag can edit it');
        let brand = findBrand_(bn);
        if (!brand) { brand = { id: uid_('br'), name: bn, created_by: me.id, created_at: now_() }; append_('Brands', brand); }
        const clash = findModel_(brand.id, mn, dm.capacity_l || capIn_(mn), model.id);
        if (clash) return { ok: false, error: 'That bag is already in the catalog as ' + brand.name + ' ' + clash.name + (clash.capacity_l ? ' (' + clash.capacity_l + 'L)' : '') + '.', exists: clash.id };
        Object.assign(model, { brand_id: brand.id, name: mn, category: str_(p.category, 30) || model.category, style_tags: tags_(p.style_tags), material: dm.material, capacity_l: dm.capacity_l || capIn_(mn), new_usd: newUsd, updated_by: me.id, updated_at: now_() }, zipper_(p));
        update_('Models', model);
        break;
      }
      case 'deleteBag': {
        const bag = rows_('Bags').filter(function (b) { return b.id === p.id && b.schleper_id === me.id; })[0];
        if (bag) {
          trashImage_(bag.image_file_id); sheet_('Bags').deleteRow(bag._row);
          remove_('Votes', function (v) { return v.target_type === 'bag' && v.target_id === bag.id; });
          rows_('Repairs').filter(function (r) { return r.bag_id === bag.id; }).forEach(function (r) { trashImage_(r.image_file_id); });
          remove_('Repairs', function (r) { return r.bag_id === bag.id; });
        }
        break;
      }
      case 'findBagPhotos': {
        const r = findBagPhotos_(str_(p.brand, 60), str_(p.model, 80), me.id);
        if (r.error) return fail(r.error);
        return { ok: true, photos: r.photos };
      }
      case 'setModelPhoto': {
        const model = rows_('Models').filter(function (m) { return m.id === p.model_id; })[0];
        if (!model) return fail('Unknown model');
        const brand = rows_('Brands').filter(function (b) { return b.id === model.brand_id; })[0] || { name: '' };
        if (!setModelPhoto_(model, p.photo_pick, me.id, brand.name, model.name)) return fail('Pick one of the photos that were found');
        break;
      }
      case 'tagModel': {
        const model = rows_('Models').filter(function (m) { return m.id === p.model_id; })[0];
        if (!model) return fail('Unknown model');
        if (!rows_('Bags').some(function (b) { return b.model_id === model.id && b.schleper_id === me.id; })) return fail('You can only tag models in your own trunk');
        model.style_tags = tags_(model.style_tags + ',' + p.tag); update_('Models', model);
        break;
      }
      case 'addSchlep': {
        if (!geo_(p.origin_lat, p.origin_lng) || !str_(p.origin_city, 80)) return fail('Pick where the schlep starts');
        const route = stops_(p);
        if (route.error) return fail(route.error);
        const dests = route.stops.filter(function (x) { return !x.return; }), last = dests[dests.length - 1];
        const mine = {}; rows_('Bags').forEach(function (b) { if (b.schleper_id === me.id) mine[b.id] = 1; });
        const schId = uid_('sch');
        append_('Schleps', { id: schId, schleper_id: me.id, title: str_(p.title, 80) || (str_(p.origin_city, 80) + ' to ' + last.label), origin_city: str_(p.origin_city, 80), origin_lat: Number(p.origin_lat), origin_lng: Number(p.origin_lng),
          dest_city: last.label, dest_lat: last.lat, dest_lng: last.lng, start_date: date_(p.start_date), end_date: date_(p.end_date), bag_ids: String(p.bag_ids || '').split(',').filter(function (id) { return mine[id]; }).join(','), notes: str_(p.notes, 500), created_at: now_(),
          stops: route.stops.length > 1 ? JSON.stringify(route.stops) : '', private: p.private ? 'TRUE' : '' });
        addTripPins_(me, schId, p.pins);
        break;
      }
      case 'updateSchlep': {
        const s = rows_('Schleps').filter(function (x) { return x.id === p.id && x.schleper_id === me.id; })[0];
        if (!s) return fail('You can only edit your own schleps');
        if (!geo_(p.origin_lat, p.origin_lng) || !str_(p.origin_city, 80)) return fail('Pick where the schlep starts');
        const route = stops_(p);
        if (route.error) return fail(route.error);
        const dests = route.stops.filter(function (x) { return !x.return; }), last = dests[dests.length - 1];
        const mine = {}; rows_('Bags').forEach(function (b) { if (b.schleper_id === me.id) mine[b.id] = 1; });
        s.title = str_(p.title, 80) || (str_(p.origin_city, 80) + ' to ' + last.label);
        s.origin_city = str_(p.origin_city, 80); s.origin_lat = Number(p.origin_lat); s.origin_lng = Number(p.origin_lng);
        s.dest_city = last.label; s.dest_lat = last.lat; s.dest_lng = last.lng; s.start_date = date_(p.start_date); s.end_date = date_(p.end_date);
        s.bag_ids = String(p.bag_ids || '').split(',').filter(function (id) { return mine[id]; }).join(','); s.notes = str_(p.notes, 500);
        s.stops = route.stops.length > 1 ? JSON.stringify(route.stops) : ''; s.private = p.private ? 'TRUE' : '';
        update_('Schleps', s);
        // Pins: ones sent with an id are edited in place, ones no longer sent are removed, the rest are new.
        const sent = Array.isArray(p.pins) ? p.pins.slice(0, 12) : [], keep = {};
        sent.forEach(function (x) { if (x && x.id) keep[x.id] = x; });
        rows_('Moments').filter(function (m) { return m.schlep_id === s.id && m.kind === 'pin'; }).forEach(function (m) {
          const x = keep[m.id];
          if (!x) return;
          if (!geo_(x.lat, x.lng)) return;
          m.category = PIN_CATEGORIES.indexOf(x.category) >= 0 ? x.category : m.category;
          m.title = str_(x.name || x.place, 80); m.place = str_(x.place, 80); m.note = str_(x.note, 500);
          if (Number(m.lat) !== Number(x.lat) || Number(m.lng) !== Number(x.lng)) { m.lat = Number(x.lat); m.lng = Number(x.lng); try { m.pin_cc = countryOf_(x.lat, x.lng) || m.pin_cc; } catch (e) { /* keep */ } }
          update_('Moments', m);
        });
        rows_('Moments').filter(function (m) { return m.schlep_id === s.id && m.kind === 'pin' && !keep[m.id]; }).forEach(function (m) { trashImage_(m.image_file_id); });
        remove_('Moments', function (m) { return m.schlep_id === s.id && m.kind === 'pin' && !keep[m.id]; });
        addTripPins_(me, s.id, sent.filter(function (x) { return x && !x.id; }));
        break;
      }
      case 'requestDeal': {
        const bag = rows_('Bags').filter(function (r) { return r.id === p.bag_id; })[0];
        if (!bag || isPriv_(bag.private)) return fail('That bag isn’t available');
        if (bag.schleper_id === me.id) return fail('That’s your own bag');
        const kind = p.kind === 'trade' ? 'trade' : 'buy', need = kind === 'trade' ? 'trade' : 'sell';
        if (bag.open_to !== need && bag.open_to !== 'both') return fail('That bag isn’t open to that');
        if (!p.agreed) return fail('Please accept the play-nice terms first');
        if (rows_('Deals').some(function (d) { return d.bag_id === bag.id && d.buyer_id === me.id && (d.status === 'requested' || d.status === 'accepted'); })) return fail('You already asked about this bag');
        append_('Deals', { id: uid_('dl'), bag_id: bag.id, seller_id: bag.schleper_id, buyer_id: me.id, kind: kind, message: str_(p.message, 500), offer_usd: money_(p.offer_usd), status: 'requested', seller_done: '', buyer_done: '', created_at: now_(), updated_at: now_() });
        break;
      }
      case 'sendDealMessage': {
        const d = rows_('Deals').filter(function (x) { return x.id === p.id && (x.seller_id === me.id || x.buyer_id === me.id); })[0];
        if (!d) return fail('Deal not found');
        if (d.status !== 'requested' && d.status !== 'accepted') return fail('This deal is closed');
        const body = str_(p.body, 500);
        if (!body) return fail('Write something first');
        if (rows_('DealMessages').filter(function (m) { return m.deal_id === d.id; }).length >= 200) return fail('This thread is full');
        append_('DealMessages', { id: uid_('dm'), deal_id: d.id, sender_id: me.id, body: body, created_at: now_() });
        d.updated_at = now_(); update_('Deals', d);
        break;
      }
      case 'respondDeal': case 'cancelDeal': case 'completeDeal': {
        const d = rows_('Deals').filter(function (x) { return x.id === p.id && (x.seller_id === me.id || x.buyer_id === me.id); })[0];
        if (!d) return fail('Deal not found');
        const seller = d.seller_id === me.id;
        if (action === 'respondDeal') { if (!seller || d.status !== 'requested') return fail('Only the owner can answer a new request'); d.status = p.accept ? 'accepted' : 'declined'; }
        else if (action === 'cancelDeal') { if (d.status !== 'requested' && d.status !== 'accepted') return fail('This deal is already closed'); d.status = 'cancelled'; }
        else {
          if (d.status !== 'accepted') return fail('The deal has to be accepted first');
          if (seller) d.seller_done = 'TRUE'; else d.buyer_done = 'TRUE';
          if (d.seller_done && d.buyer_done) {
            d.status = 'done';
            const bag = rows_('Bags').filter(function (r) { return r.id === d.bag_id; })[0];
            if (bag) { bag.open_to = ''; update_('Bags', bag); } // it changed hands (or was swapped): off the market
          }
        }
        d.updated_at = now_(); update_('Deals', d);
        break;
      }
      case 'setShipAddress': case 'shipQuote': case 'buyLabel': {
        const d = rows_('Deals').filter(function (x) { return x.id === p.id && (x.seller_id === me.id || x.buyer_id === me.id); })[0];
        if (!d) return fail('Deal not found');
        if (d.status !== 'accepted') return fail('Shipping opens once the deal is accepted');
        const role = d.seller_id === me.id ? 'seller' : 'buyer', other = role === 'seller' ? 'buyer' : 'seller';
        const ship = shipParse_(d.ship);
        if (action === 'setShipAddress') {
          const a = addr_(p.address); if (!a) return fail('Fill in name, street, city, state and a 5-digit ZIP (US only)');
          ship.addr[role] = a; ship.legs = {}; // a new address makes old quotes stale
        } else {
          if (role !== 'seller' && d.kind !== 'trade') return fail('Only the person shipping can do this');
          if (!ship.addr[role] || !ship.addr[other]) return fail('Both of you need to add a shipping address first');
          if (action === 'shipQuote') {
            const box = SHIP_BOXES[p.box], lb = Math.round(Number(p.weight_lb) * 10) / 10;
            if (!box || !(lb >= 0.1 && lb <= 70)) return fail('Pick a box size and a weight up to 70 lb');
            const res = shippo_('shipments/', { address_from: shippoAddr_(ship.addr[role]), address_to: shippoAddr_(ship.addr[other]), parcels: [{ length: String(box[0]), width: String(box[1]), height: String(box[2]), distance_unit: 'in', weight: String(lb), mass_unit: 'lb' }], async: false });
            if (res.error) return fail(res.error);
            const rates = (res.rates || []).map(function (r) { return { id: r.object_id, carrier: r.provider, service: (r.servicelevel || {}).name || '', amount: Number(r.amount), days: r.estimated_days || '' }; })
              .filter(function (r) { return r.id && r.amount > 0; }).sort(function (a, b) { return a.amount - b.amount; }).slice(0, 6);
            if (!rates.length) return fail('No carrier returned a rate. Check both addresses.');
            ship.legs[role] = { weight_lb: lb, box: p.box, rates: rates, quoted_at: now_() };
          } else {
            const leg = ship.legs[role] || {}, rate = (leg.rates || []).filter(function (r) { return r.id === p.rate_id; })[0];
            if (!rate) return fail('Get rates first, then pick one');
            if (leg.label_url) return fail('This shipment already has a label');
            // Until checkout exists, only test labels can be made (they are free and not valid postage).
            if (!shippoTest_()) return fail('Buying real labels turns on with checkout. Rates are live; labels are test-only for now.');
            const tx = shippo_('transactions/', { rate: rate.id, label_file_type: 'PDF', async: false });
            if (tx.error || tx.status !== 'SUCCESS') return fail(tx.error || ((tx.messages || [])[0] || {}).text || 'The carrier could not make that label');
            leg.label_url = tx.label_url; leg.tracking = tx.tracking_number || ''; leg.tracking_url = tx.tracking_url_provider || ''; leg.carrier = rate.carrier; leg.service = rate.service; leg.amount = rate.amount; leg.test = true; leg.bought_at = now_();
            ship.legs[role] = leg;
          }
        }
        d.ship = JSON.stringify(ship); d.updated_at = now_(); update_('Deals', d);
        break;
      }
      case 'rateDeal': {
        const d = rows_('Deals').filter(function (x) { return x.id === p.id && (x.seller_id === me.id || x.buyer_id === me.id); })[0];
        if (!d || d.status !== 'done') return fail('You can rate once both of you mark the deal done');
        if (rows_('DealRatings').some(function (r) { return r.deal_id === d.id && r.rater_id === me.id; })) return fail('You already rated this deal');
        const sc = ['communication', 'accuracy', 'shipping'].map(function (k) { return Math.round(Number(p[k])); });
        if (sc.some(function (n) { return !(n >= 1 && n <= 5); })) return fail('Give all three scores, 1 to 5');
        const comment = str_(p.comment, 300);
        if (LINKISH.test(comment)) return fail('Links aren’t allowed in comments');
        append_('DealRatings', { id: uid_('dr'), deal_id: d.id, rater_id: me.id, ratee_id: d.seller_id === me.id ? d.buyer_id : d.seller_id, communication: sc[0], accuracy: sc[1], shipping: sc[2], comment: comment, created_at: now_() });
        break;
      }
      case 'setOpenTo': {
        // '' = keeping it, or open to 'trade', 'sell' or 'both'
        const bag = rows_('Bags').filter(function (r) { return r.id === p.id && r.schleper_id === me.id; })[0];
        if (!bag) return fail('You can only change your own bags');
        const v = ['trade', 'sell', 'both'].indexOf(p.open_to) >= 0 ? p.open_to : '';
        if (v && String(bag.private).toUpperCase() === 'TRUE') return fail('Make the bag public first');
        if (p.condition) { const c = cond_(p.condition); if (!c) return fail('Fill in all five condition fields, with a comment wherever the answer isn’t none or no'); bag.condition = c; }
        if (v && !cond_(bag.condition)) return fail('Describe the bag’s condition first');
        if ('asking_usd' in p) bag.asking_usd = money_(p.asking_usd);
        if ('new_usd' in p) {
          bag.new_usd = money_(p.new_usd);
          // Price new is the bag's, not the listing's: share it so the next seller doesn't type it again.
          const md = bag.new_usd && rows_('Models').filter(function (m) { return m.id === bag.model_id; })[0];
          if (md && String(md.new_usd) !== String(bag.new_usd)) { md.new_usd = bag.new_usd; md.updated_by = me.id; md.updated_at = now_(); update_('Models', md); }
        }
        bag.open_to = v; update_('Bags', bag);
        break;
      }
      case 'setPrivate': {
        const table = p.kind === 'bag' ? 'Bags' : p.kind === 'schlep' ? 'Schleps' : '';
        if (!table) return fail('Unknown item');
        const row = rows_(table).filter(function (r) { return r.id === p.id && r.schleper_id === me.id; })[0];
        if (!row) return fail('You can only change your own ' + p.kind + 's');
        row.private = p.private ? 'TRUE' : ''; if (p.private && p.kind === 'bag') row.open_to = ''; // a private bag can't be on offer
        update_(table, row);
        break;
      }
      case 'deleteSchlep': {
        const s = rows_('Schleps').filter(function (x) { return x.id === p.id && x.schleper_id === me.id; })[0];
        if (s) {
          sheet_('Schleps').deleteRow(s._row);
          rows_('Moments').filter(function (m) { return m.schlep_id === s.id; }).forEach(function (m) { trashImage_(m.image_file_id); });
          remove_('Moments', function (m) { return m.schlep_id === s.id; });
          remove_('Votes', function (v) { return v.target_type === 'schlep' && v.target_id === s.id; });
        }
        break;
      }
      case 'addMoment': {
        const s = rows_('Schleps').filter(function (x) { return x.id === p.schlep_id && x.schleper_id === me.id; })[0];
        if (!s) return fail('You can only add to your own schleps');
        if (['note', 'pic', 'pin', 'date'].indexOf(p.kind) < 0) return fail('Unknown moment type');
        const hasPt = geo_(p.lat, p.lng);
        if (p.kind === 'pin' && !hasPt) return fail('A pin needs a place');
        const id = uid_('mo'), img = saveImage_(p.kind === 'pic' || p.kind === 'pin' ? p.image_data : '', id);
        // Record the proof (phone location or a photo's GPS) and both countries; a pin is verified
        // when they match. Points come from the Points tab of the config sheet, scored live.
        let proof = '', proofCc = '', pinCc = '', points = '';
        if (p.kind === 'pin') {
          const pr = p.proof || {};
          pinCc = countryOf_(p.lat, p.lng) || (/^[A-Z]{2}$/.test(p.pin_cc || '') ? p.pin_cc : '');
          if ((pr.source === 'gps' || pr.source === 'photo') && geo_(pr.lat, pr.lng)) { proof = pr.source; proofCc = countryOf_(pr.lat, pr.lng); }
        }
        append_('Moments', { id: id, schlep_id: s.id, kind: p.kind, title: str_(p.title, 80), note: str_(p.note, 500), date: date_(p.date), place: str_(p.place, 80), lat: hasPt ? Number(p.lat) : '', lng: hasPt ? Number(p.lng) : '', image_url: img.url, image_file_id: img.id, created_at: now_(), proof: proof, proof_cc: proofCc, pin_cc: pinCc, points: points,
          category: p.kind === 'pin' && PIN_CATEGORIES.indexOf(p.category) >= 0 ? p.category : '' });
        if (p.kind === 'pin' && p.category === 'store') addOutpost_(me, { name: p.title || p.place, kind: 'shop', city: p.place, cc: pinCc, lat: p.lat, lng: p.lng, note: p.note, phone: p.phone, website: p.website });
        break;
      }
      case 'addRepair': {
        const cfg = config_().settings;
        if (!cfg.repairs) return fail('Repair logs are switched off right now');
        const bag = rows_('Bags').filter(function (b) { return b.id === p.bag_id && b.schleper_id === me.id; })[0];
        if (!bag) return fail('You can only log repairs on bags in your own trunk');
        if (!str_(p.title, 80) && !str_(p.story, 1000)) return fail('Add a title or tell the story');
        const parts = (Array.isArray(p.parts) ? p.parts : String(p.parts || '').split(/[,;]/)).map(function (x) { return str_(x, 40); }).filter(String).slice(0, 10).join(', ');
        const id = uid_('rp'), img = saveImage_(p.image_data, id);
        append_('Repairs', { id: id, bag_id: bag.id, schleper_id: me.id, date: date_(p.date), title: str_(p.title, 80), story: str_(p.story, 1000), method: str_(p.method, 40), parts: parts,
          image_url: img.url, image_file_id: img.id, points: '', created_at: now_() });
        break;
      }
      case 'deleteRepair': {
        const r = rows_('Repairs').filter(function (x) { return x.id === p.id && x.schleper_id === me.id; })[0];
        if (r) { trashImage_(r.image_file_id); sheet_('Repairs').deleteRow(r._row); }
        break;
      }
      case 'vote': {
        const value = Number(p.value);
        const heartOnly = p.target_type === 'note' || p.target_type === 'photo';
        if (['bag', 'schlep', 'outpost', 'note', 'photo'].indexOf(p.target_type) < 0 || (value !== 1 && value !== -1) || (heartOnly && value !== 1)) return fail('Bad vote');
        // A community photo is a schlepper's own picture of their bag; the vote is filed under the bag's id.
        if (p.target_type === 'photo' && !rows_('Bags').some(function (b) { return b.id === p.target_id && b.image_url && b.schleper_id !== me.id; })) return fail('You can’t heart that photo');
        if (p.target_type === 'note' && rows_('OutpostNotes').some(function (n) { return n.id === p.target_id && n.schleper_id === me.id; })) return fail('You can’t heart your own note');
        const table = { bag: 'Bags', schlep: 'Schleps', outpost: 'Outposts', note: 'OutpostNotes', photo: 'Bags' }[p.target_type];
        if (!rows_(table).some(function (r) { return r.id === p.target_id && (!isPriv_(r.private) || r.schleper_id === me.id); })) return fail('That no longer exists');
        const prev = rows_('Votes').filter(function (v) { return v.schleper_id === me.id && v.target_type === p.target_type && v.target_id === p.target_id; })[0];
        // One vote per schleper per item. Same arrow again clears it; the other arrow flips it.
        if (prev && Number(prev.value) === value) sheet_('Votes').deleteRow(prev._row);
        else if (prev) { prev.value = value; update_('Votes', prev); }
        else append_('Votes', { id: uid_('v'), schleper_id: me.id, target_type: p.target_type, target_id: str_(p.target_id, 40), value: value, created_at: now_() });
        break;
      }
      // Studio shots are set by admins only: add, replace, remove, or promote a schlepper's own photo.
      case 'addStudioShot': {
        if (!admin_(me)) return fail('Only an admin can set a studio shot');
        // The model may be a real one, or a sample-only one (Demo mode), which lives in the config sheet, not in Models.
        const model = rows_('Models').filter(function (m) { return m.id === p.model_id; })[0]
          || (/^demo_md_/.test(String(p.model_id)) && world_(me.id, true).models.filter(function (m) { return m.id === p.model_id; })[0]);
        if (!model) return fail('That bag no longer exists');
        const color = BAG_COLORS.indexOf(p.color) >= 0 ? p.color : '';
        if (!color) return fail('Pick the colour this photo shows');
        if (!p.image_data) return fail('Add a photo');
        const prev = rows_('StudioShots').filter(function (x) { return x.model_id === model.id && x.color === color; })[0];
        const id = uid_('ss'), bm = brandModel_(model);
        const img = saveImage_(p.image_data, imageName_('studio', bm.brand, bm.model, color, '', id), { cutout: true, note: 'Studio shot · ' + bm.brand + ' ' + bm.model + ' · ' + color + ' · model ' + model.id + ' · set by @' + me.handle });
        if (prev) { trashImage_(prev.image_file_id); sheet_('StudioShots').deleteRow(prev._row); }
        append_('StudioShots', { id: id, model_id: model.id, color: color, image_url: img.url, image_file_id: img.id, schleper_id: me.id, created_at: now_() });
        break;
      }
      // Admin: make a schlepper's own bag photo the studio shot for a colour. The Drive file is copied, so the
      // studio shot survives the bag being edited or deleted; the schlepper keeps the credit.
      case 'promotePhoto': {
        if (!admin_(me)) return fail('Only an admin can do that');
        const bag = rows_('Bags').filter(function (b) { return b.id === p.bag_id; })[0];
        if (!bag || !bag.image_file_id) return fail('That photo is no longer there');
        const color = BAG_COLORS.indexOf(p.color) >= 0 ? p.color : '';
        if (!color) return fail('Pick the colour this photo shows');
        const id = uid_('ss'), src = DriveApp.getFileById(bag.image_file_id);
        const pm = rows_('Models').filter(function (x) { return x.id === bag.model_id; })[0], pbm = brandModel_(pm);
        const copy = src.makeCopy(imageName_('studio', pbm.brand, pbm.model, color, '', id) + '.' + (String(src.getName()).split('.').pop() || 'webp'), DriveApp.getFolderById(IMAGE_FOLDER_ID));
        copy.setDescription('Studio shot · ' + pbm.brand + ' ' + pbm.model + ' · ' + color + ' · model ' + bag.model_id + ' · from bag ' + bag.id + ' · promoted by @' + me.handle);
        copy.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        const prev = rows_('StudioShots').filter(function (x) { return x.model_id === bag.model_id && x.color === color; })[0];
        if (prev) { trashImage_(prev.image_file_id); sheet_('StudioShots').deleteRow(prev._row); }
        append_('StudioShots', { id: id, model_id: bag.model_id, color: color, image_url: 'https://lh3.googleusercontent.com/d/' + copy.getId() + '=w1000', image_file_id: copy.getId(), schleper_id: bag.schleper_id, created_at: now_() });
        break;
      }
      // Admin: delete a sample bag. Sample data lives in the config sheet's Demo Bags tab, so the row is removed
      // there, and the bag is taken off any sample schlep that listed it.
      case 'deleteDemoBag': {
        if (!admin_(me)) return fail('Only an admin can do that');
        const book = SpreadsheetApp.openById(CONFIG_SHEET_ID), sh = book.getSheetByName('Demo Bags');
        if (!sh) return fail('There is no Demo Bags tab in the config sheet');
        const v = sh.getDataRange().getDisplayValues(), col = v[0].map(function (h) { return String(h).trim(); }).indexOf('id');
        let rowAt = -1; for (let i = 1; i < v.length; i++) if (String(v[i][col]).trim() === String(p.id)) { rowAt = i + 1; break; }
        if (col < 0 || rowAt < 0) return fail('That isn’t a sample bag');
        sh.deleteRow(rowAt);
        const ss = book.getSheetByName('Demo Schleps');
        if (ss && ss.getLastRow() > 1) {
          const sv = ss.getDataRange().getDisplayValues(), bc = sv[0].map(function (h) { return String(h).trim(); }).indexOf('bag_ids');
          if (bc >= 0) for (let i = 1; i < sv.length; i++) {
            const ids = String(sv[i][bc]).split(',').map(function (x) { return x.trim(); }).filter(String), kept = ids.filter(function (x) { return x !== String(p.id); });
            if (kept.length !== ids.length) ss.getRange(i + 1, bc + 1).setValue(kept.join(','));
          }
        }
        CacheService.getScriptCache().remove('config_v1'); cfg_ = null;
        break;
      }
      // Admin: mark an account as a bot (or undo it). See world_ for what that hides.
      case 'setBanned': {
        if (!admin_(me)) return fail('Only an admin can do that');
        const target = schlepers.filter(function (x) { return x.id === p.schleper_id; })[0];
        if (!target) return fail('That schlepper no longer exists');
        if (target.id === me.id) return fail('You can’t suspend yourself');
        target.banned = p.banned ? 'TRUE' : ''; update_('Schlepers', target);
        break;
      }
      case 'removeStudioShot': {
        if (!admin_(me)) return fail('Only an admin can remove a studio shot');
        const shot = rows_('StudioShots').filter(function (x) { return x.id === p.id; })[0];
        if (shot) { trashImage_(shot.image_file_id); sheet_('StudioShots').deleteRow(shot._row); }
        break;
      }
      // Outposts: shops, repair places and luggage storage that schlepers save for each city.
      case 'addOutpost': {
        const r = addOutpost_(me, p);
        if (r.error) return fail(r.error);
        break;
      }
      case 'addOutpostNote': {
        const body = str_(p.body, 600);
        if (!body) return fail('Write something first');
        if (LINKISH.test(body)) return fail('Links aren’t allowed in notes');
        const known = rows_('Outposts').some(function (o) { return o.id === p.outpost_id; }) || (config_().settings.demo_mode && (config_().demo.outposts || []).some(function (o) { return o.id === p.outpost_id; }));
        if (!known) return fail('That outpost no longer exists');
        if (rows_('OutpostNotes').filter(function (n) { return n.outpost_id === p.outpost_id && n.schleper_id === me.id; }).length >= 3) return fail('Up to 3 notes per outpost');
        append_('OutpostNotes', { id: uid_('on'), outpost_id: str_(p.outpost_id, 40), schleper_id: me.id, body: body, created_at: now_() });
        break;
      }
      case 'deleteOutpostNote': {
        const n = rows_('OutpostNotes').filter(function (x) { return x.id === p.id && x.schleper_id === me.id; })[0];
        if (n) { sheet_('OutpostNotes').deleteRow(n._row); remove_('Votes', function (v) { return v.target_type === 'note' && v.target_id === n.id; }); }
        break;
      }
      case 'deleteOutpost': {
        const o = rows_('Outposts').filter(function (x) { return x.id === p.id && x.schleper_id === me.id; })[0];
        if (o) { sheet_('Outposts').deleteRow(o._row); remove_('Votes', function (v) { return v.target_type === 'outpost' && v.target_id === o.id; }); remove_('OutpostNotes', function (n) { return n.outpost_id === o.id; }); }
        break;
      }
      case 'follow': {
        if (p.followee_id === me.id) return fail('You cannot follow yourself');
        // sample schlepers can be followed too, while demo mode is on
        if (!schlepers.some(function (s) { return s.id === p.followee_id; }) && !(config_().settings.demo_mode && config_().demo.schlepers.some(function (s) { return s.id === p.followee_id; }))) return fail('Unknown schlepper');
        const prev = rows_('Follows').filter(function (f) { return f.follower_id === me.id && f.followee_id === p.followee_id; })[0];
        if (prev) sheet_('Follows').deleteRow(prev._row);
        else append_('Follows', { id: uid_('f'), follower_id: me.id, followee_id: p.followee_id, created_at: now_() });
        break;
      }
      default: return fail('Unknown action');
    }
    SpreadsheetApp.flush();
    return { ok: true, world: world_(me.id, true) };
  } finally { lock.releaseLock(); }
}
const LANG_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/* ---------- product photos for bags without one (Brave Search image API) ---------- */
// Script property BRAVE_API_KEY. Photos stay on their original site: the catalog stores the
// image's address, Brave's thumbnail as a fallback, and the page it came from for the credit.
function findBagPhotos_(brand, model, meId) {
  if (!config_().settings.product_photos) return { error: 'Product photos are switched off right now' };
  const key = PropertiesService.getScriptProperties().getProperty('BRAVE_API_KEY');
  if (!key) return { error: 'Photo search isn’t set up yet' };
  if (!brand || !model) return { error: 'Brand and model are required' };
  const q = brand + ' ' + model + ' bag product photo white background';
  const cache = CacheService.getScriptCache(), ck = 'img_' + hash_(q.toLowerCase());
  let photos = null;
  const hit = cache.get(ck);
  if (hit) photos = JSON.parse(hit);
  else {
    const res = UrlFetchApp.fetch('https://api.search.brave.com/res/v1/images/search?count=20&safesearch=strict&search_lang=en&q=' + encodeURIComponent(q),
      { headers: { 'X-Subscription-Token': key, Accept: 'application/json' }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { error: 'Photo search is unavailable right now (' + res.getResponseCode() + ')' };
    const data = JSON.parse(res.getContentText());
    photos = (data.results || []).map(function (r) {
      const url = r.properties && r.properties.url, thumb = r.thumbnail && r.thumbnail.src;
      if (!/^https:\/\//.test(url || '') || !/^https:\/\//.test(thumb || '')) return null;
      return { url: url, thumb: thumb, page: /^https?:\/\//.test(r.url || '') ? r.url : '', credit: str_(r.source || (r.meta_url && r.meta_url.netloc) || '', 60), title: str_(r.title, 120),
        w: (r.properties && r.properties.width) || 0, h: (r.properties && r.properties.height) || 0 };
    }).filter(Boolean)
      // squarer, larger product shots first
      .sort(function (a, b) { const s = function (x) { return (x.w && x.h ? -Math.abs(Math.log(x.w / x.h)) : -0.5) + (x.w >= 600 ? 0.3 : 0); }; return s(b) - s(a); })
      .slice(0, 6);
    cache.put(ck, JSON.stringify(photos), 21600);
  }
  // Remember what this schleper was shown, so only those photos can be picked.
  cache.put('shown_' + meId + '_' + hash_((brand + '|' + model).toLowerCase()), JSON.stringify(photos.map(function (x) { return x.url; })), 3600);
  return { photos: photos };
}
// "Find it new": the first image result for a bag model in a colour, shown as a small preview on the bag's profile.
// Open to signed-out visitors, so it is fenced in: only a model and colour that some bag actually has, cached for
// six hours, and never copied: the page shows the search service's thumbnail and links out.
function newPreview_(modelId, color) {
  const none = { ok: true, preview: null };
  if (!config_().settings.product_photos) return none;
  const key = PropertiesService.getScriptProperties().getProperty('BRAVE_API_KEY');
  if (!key) return none;
  color = BAG_COLORS.indexOf(color) >= 0 && color !== 'multi' ? color : '';
  const cache = CacheService.getScriptCache(), idKey = 'newm_' + hash_(String(modelId) + '|' + color);
  const quick = cache.get(idKey);
  if (quick) return { ok: true, preview: JSON.parse(quick) };
  // Real models are in the Models tab; sample-only ones (Demo mode) exist only in the merged world.
  let model = rows_('Models').filter(function (m) { return m.id === modelId; })[0], brand = '', bags = null;
  if (model) { brand = (rows_('Brands').filter(function (b) { return b.id === model.brand_id; })[0] || {}).name || ''; bags = rows_('Bags'); }
  else if (/^demo_md_[a-z0-9-]+$/.test(String(modelId))) {
    const w = world_(null, false); model = w.models.filter(function (m) { return m.id === modelId; })[0];
    if (model) { brand = (w.brands.filter(function (b) { return b.id === model.brand_id; })[0] || {}).name || ''; bags = w.bags; }
  }
  if (!model) return none;
  if (color && !bags.some(function (b) { return b.model_id === model.id && b.color === color; })) color = '';
  const q = (brand + ' ' + model.name + (color ? ' ' + color : '')).trim();
  const ck = 'new_' + hash_(q.toLowerCase());
  const hit = cache.get(ck);
  if (hit) { cache.put(idKey, hit, 21600); return { ok: true, preview: JSON.parse(hit) }; }
  let preview = null;
  try {
    const res = UrlFetchApp.fetch('https://api.search.brave.com/res/v1/images/search?count=5&safesearch=strict&search_lang=en&q=' + encodeURIComponent(q + ' buy new'),
      { headers: { 'X-Subscription-Token': key, Accept: 'application/json' }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      const first = (JSON.parse(res.getContentText()).results || []).filter(function (r) { return /^https:\/\//.test((r.thumbnail && r.thumbnail.src) || '') && /^https?:\/\//.test(r.url || ''); })[0];
      if (first) preview = { thumb: first.thumbnail.src, page: first.url, credit: str_(first.source || (first.meta_url && first.meta_url.netloc) || '', 60), title: str_(first.title, 120) };
    }
  } catch (e) { preview = null; }
  const ttl = preview ? 21600 : 900; // a miss is retried sooner
  cache.put(ck, JSON.stringify(preview), ttl); cache.put(idKey, JSON.stringify(preview), ttl);
  return { ok: true, preview: preview };
}
// Only a photo this schleper was just shown counts. Returns the model's photo fields, or null.
function photoFields_(pick, meId, brand, modelName) {
  if (!pick || !pick.url) return null;
  const shown = CacheService.getScriptCache().get('shown_' + meId + '_' + hash_((brand + '|' + modelName).toLowerCase()));
  if (!shown || JSON.parse(shown).indexOf(pick.url) < 0) return null;
  return { image_url: str_(pick.url, 500), image_thumb: /^https:\/\//.test(pick.thumb || '') ? str_(pick.thumb, 500) : '',
    image_page: /^https?:\/\//.test(pick.page || '') ? str_(pick.page, 500) : '', image_credit: str_(pick.credit, 60) };
}
// First pick per existing model wins.
function setModelPhoto_(model, pick, meId, brand, modelName) {
  if (model.image_url) return false;
  const f = photoFields_(pick, meId, brand, modelName);
  if (!f) return false;
  Object.assign(model, f);
  update_('Models', model);
  return true;
}

/** "Places it's been": up to 40 countries or cities, stored as JSON [{label, cc, lat, lng}]. */
function places_(v) {
  let list = [];
  try { list = typeof v === 'string' ? JSON.parse(v || '[]') : (v || []); } catch (e) { list = []; }
  if (!Array.isArray(list)) return '[]';
  const seen = {}, out = [];
  list.forEach(function (x) {
    const label = str_(x && x.label, 60);
    if (!label || seen[label.toLowerCase()] || out.length >= 40) return;
    seen[label.toLowerCase()] = 1;
    const o = { label: label, cc: /^[A-Z]{2}$/.test(x.cc || '') ? x.cc : '' };
    if (geo_(x.lat, x.lng)) { o.lat = Math.round(Number(x.lat) * 1e4) / 1e4; o.lng = Math.round(Number(x.lng) * 1e4) / 1e4; }
    out.push(o);
  });
  return JSON.stringify(out);
}

/* ---------- translation (Apps Script's built-in Google Translate) ---------- */
// Every translation is cached in the Translations tab, keyed by kind|language|hash of the
// source text, so each string is translated once. Edited text gets a new hash.
const hash_ = function (s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))).slice(0, 22); };
const unhtml_ = function (s) { return String(s).replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(Number(n)); }).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&'); };
const enhtml_ = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
let trCache_ = null;
function trLoad_() {
  if (trCache_) return trCache_;
  trCache_ = {};
  rows_('Translations').forEach(function (r) { trCache_[r.key] = r.text; });
  return trCache_;
}
function trSave_(rows) {
  if (!rows.length) return;
  const sh = sheet_('Translations');
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 3).setValues(rows.map(function (r) { return [cell_(r[0]), cell_(r[1]), now_()]; }));
}
function gt_(text, lang, html) {
  return html ? LanguageApp.translate(text, '', lang, { contentType: 'html' }) : LanguageApp.translate(text, '', lang);
}

/** App text. {placeholders} are fenced off with translate="no" so Google leaves them alone. */
function translateUi_(lang, strings) {
  if (!LANG_RE.test(lang || '') || lang === 'en') return {};
  strings = (Array.isArray(strings) ? strings : []).slice(0, 200).map(function (x) { return String(x).slice(0, 300); }).filter(function (x) { return x && x.indexOf('\n') < 0; });
  const cache = trLoad_(), out = {}, miss = [], fresh = [];
  strings.forEach(function (x) { const k = 'ui|' + lang + '|' + hash_(x); if (cache[k] != null) out[x] = cache[k]; else miss.push(x); });
  const fence = function (x) { return enhtml_(x).replace(/\{(\w+)\}/g, '<span translate="no">{$1}</span>'); };
  const unfence = function (h) { return unhtml_(String(h).replace(/<span[^>]*>\s*(\{\w+\})\s*<\/span>/gi, '$1').replace(/<[^>]+>/g, '')).trim(); };
  let i = 0;
  try {
    while (i < miss.length) {
      // Batch many strings into one call as <p> paragraphs; fall back to one call each if the count comes back wrong.
      const chunk = []; let len = 0;
      while (i < miss.length && (len < 3500 || !chunk.length)) { chunk.push(miss[i]); len += miss[i].length + 20; i++; }
      let res = null;
      const html = gt_(chunk.map(function (x) { return '<p>' + fence(x) + '</p>'; }).join(''), lang, true);
      const parts = []; String(html).replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, function (m, x) { parts.push(x); return m; });
      if (parts.length === chunk.length) res = parts.map(unfence);
      else res = chunk.map(function (x) { return unfence(gt_(fence(x), lang, true)); });
      chunk.forEach(function (x, j) { if (res[j]) { out[x] = res[j]; fresh.push(['ui|' + lang + '|' + hash_(x), res[j]]); } });
    }
  } catch (e) { /* daily quota or a Translate outage: return what we have; the rest stays English */ }
  trSave_(fresh);
  return out;
}

/** Schlepers' posts, looked up by id so only text already in the sheet can be translated. */
const TR_FIELDS = { schleper: ['Schlepers', ['bio']], schlep: ['Schleps', ['title', 'notes']], moment: ['Moments', ['title', 'note']], bag: ['Bags', ['notes']], repair: ['Repairs', ['title', 'story']], outpost: ['Outposts', ['note']] };
// Translation runs before sign-in, so it never touches text from private schleps or bags.
function privateRow_(type, row, get) {
  if (type === 'bag' || type === 'schlep') return isPriv_(row.private);
  if (type === 'moment') { const s = get('Schleps')[row.schlep_id]; return !s || isPriv_(s.private); }
  if (type === 'repair') { const b = get('Bags')[row.bag_id]; return !b || isPriv_(b.private); }
  return false;
}
function translateContent_(lang, items) {
  if (!LANG_RE.test(lang || '')) return [];
  items = (Array.isArray(items) ? items : []).slice(0, 40);
  const base = function (l) { return String(l || '').split('-')[0]; };
  const DEMO_TAB = { Schlepers: 'schlepers', Bags: 'bags', Schleps: 'schleps' };
  const tables = {}, get = function (name) {
    if (!tables[name]) {
      tables[name] = {};
      // Sample rows from the config sheet's Demo tabs translate too; real rows win on id clashes.
      if (DEMO_TAB[name] && config_().settings.demo_mode && WITH_SAMPLES_) (config_().demo[DEMO_TAB[name]] || []).forEach(function (r) { if (r.id) tables[name][r.id] = r; });
      rows_(name).forEach(function (r) { tables[name][r.id] = r; });
    }
    return tables[name];
  };
  const authorOf = function (type, row) {
    if (type === 'schleper') return row;
    if (type === 'moment') { const s = get('Schleps')[row.schlep_id]; return s ? get('Schlepers')[s.schleper_id] : null; }
    return get('Schlepers')[row.schleper_id];
  };
  const cache = trLoad_(), fresh = [];
  let calls = 0;
  const results = items.map(function (it) {
    const spec = it && TR_FIELDS[it.type];
    if (!spec || spec[1].indexOf(it.field) < 0) return null;
    const row = get(spec[0])[it.id];
    const text = row && row[it.field];
    if (!text || privateRow_(it.type, row, get)) return null;
    const author = authorOf(it.type, row);
    if (author && author.lang && base(author.lang) === base(lang)) return { text: text, same: true };
    const k = 'c|' + lang + '|' + hash_(text);
    let tr = cache[k];
    if (tr == null) {
      if (calls >= 25) return null; // keep each request quick; the client asks again later
      try { tr = String(gt_(text, lang, false)); calls++; } catch (e) { return null; }
      cache[k] = tr; fresh.push([k, tr]);
    }
    const norm = function (x) { return String(x).trim().toLowerCase(); };
    return { text: tr, same: norm(tr) === norm(text) };
  });
  trSave_(fresh);
  return results;
}

/**
 * Route. p.stops = [{label, lat, lng, start}] in order, where start is the arrival date (the
 * first stop defaults to the trip's start date). Each arrival ends the stop before it; the
 * return date ends the last one. p.return = {label, lat, lng}: where the trip ends, usually
 * home; leave it out for a one-way trip. It's stored as a final stop marked return: true.
 * A one-stop trip may also come as dest_city/dest_lat/dest_lng. Mirrored in js/api.js.
 */
function stops_(p) {
  let list = Array.isArray(p.stops) && p.stops.length ? p.stops : [{ label: p.dest_city, lat: p.dest_lat, lng: p.dest_lng }];
  if (list.length > 12) return { error: 'A schlep can have up to 12 stops' };
  const start = date_(p.start_date), end = date_(p.end_date), out = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i] || {};
    if (!str_(x.label, 80) || !geo_(x.lat, x.lng)) return { error: i ? 'Pick a city for every stop, or remove the empty one' : 'Pick a destination' };
    out.push({ label: str_(x.label, 80), lat: Math.round(Number(x.lat) * 1e4) / 1e4, lng: Math.round(Number(x.lng) * 1e4) / 1e4, start: date_(x.start) || (i ? '' : start), end: '' });
  }
  for (let i = 0; i < out.length; i++) out[i].end = i < out.length - 1 ? out[i + 1].start : end;
  const dates = [start].concat(out.map(function (x) { return x.start; }), [end]).filter(String);
  for (let i = 1; i < dates.length; i++) if (dates[i] < dates[i - 1]) return { error: 'Dates need to run in order' };
  const r = p.return;
  if (r && (r.label || r.lat !== undefined)) {
    if (!str_(r.label, 80) || !geo_(r.lat, r.lng)) return { error: 'Pick where the trip ends, or clear it for a one-way trip' };
    out.push({ label: str_(r.label, 80), lat: Math.round(Number(r.lat) * 1e4) / 1e4, lng: Math.round(Number(r.lng) * 1e4) / 1e4, start: end, end: end, return: true });
  }
  return { stops: out };
}

function date_(v) { v = str_(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''; }

/** Run once from the editor to grant Sheets, Drive and external-request permissions. */
function authorize() {
  SpreadsheetApp.openById(SHEET_ID).getName();
  DriveApp.getFolderById(IMAGE_FOLDER_ID).getName();
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  Logger.log('Translate check: ' + LanguageApp.translate('Where did your bag go?', 'en', 'es'));
  Logger.log('Config sheet: ' + SpreadsheetApp.openById(CONFIG_SHEET_ID).getName());
  Logger.log('Maps check (should be JP): ' + countryOf_(35.68, 139.69));
  Logger.log('Authorized. Sheets: ' + Object.keys(COLS).join(', '));
}
