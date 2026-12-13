// Translation for Schlepping.Earth, through the Apps Script backend (Google Translate).
//
// t('English text')  App text. Missing translations are collected, fetched in one batch,
//                    cached in the browser, then onTranslated() fires so the UI re-renders.
// contentFor(...)    Other schlepers' posts. Same batching; the server looks the text up by id.
import { translateUi, translateContent, LOCAL, CAN_GO_LIVE } from './api.js';
import { htmlLang } from './data/locales.js';

let lang = 'en', table = {}, tried = new Set(), pending = new Set(), timer = null, listener = () => {};
let offline = !CAN_GO_LIVE; // demo mode still translates; only a missing backend URL turns it off
const store = (l) => 'schlep.ui.' + l;
const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();

export const getLang = () => lang;
export const translationOn = () => !offline;
export const onTranslated = (fn) => { listener = fn; };
// Busy signal for the loader: true while interface text for the chosen language is on its way.
let busyFn = () => {}, inflight = 0;
export const onTranslating = (fn) => { busyFn = fn; };
const busy = (d) => { inflight = Math.max(0, inflight + d); busyFn(inflight > 0); };

export function setUiLang(l) {
  if (l === lang && Object.keys(table).length) return;
  lang = l; shown.clear(); tried = new Set(); pending.clear(); cPending.clear(); cTried = new Set();
  try { table = JSON.parse(localStorage.getItem(store(l)) || '{}'); } catch (e) { table = {}; }
  document.documentElement.lang = htmlLang(l);
}

export function t(s, vars) {
  let out = s;
  if (lang !== 'en') {
    const tr = table[s];
    // Use a translation only if it kept every {placeholder}; otherwise fall back to English.
    if (typeof tr === 'string' && tr && holes(tr) === holes(s)) out = tr;
    else if (tr === undefined && !tried.has(s) && !offline) { pending.add(s); if (!timer) timer = setTimeout(flush, 50); }
  }
  const done = vars ? out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : out;
  // Remember English that went on screen untranslated, so patchDom() can swap it once the translation lands.
  if (lang !== 'en' && out === s && !offline && table[s] === undefined) { if (shown.size > 4000) shown.clear(); shown.set(done.trim(), [s, vars]); }
  return done;
}

/* Open dialogs and other parts that are not redrawn (forms keep what was typed) get their text swapped in place. */
const shown = new Map(), ATTRS = ['placeholder', 'title', 'aria-label', 'data-label'];
function swap(text) {
  let core = text.trim(), hit = core && shown.get(core);
  // "Find it new ↗", "Repairs:" and the like: try again without the trailing mark.
  if (!hit && core) { const m = core.match(/^(.*?\p{L}[^\p{L}\p{N}]*?)\s*[↗→:*✱…]+$/u); if (m && shown.get(m[1].trim())) { core = m[1].trim(); hit = shown.get(core); } }
  if (!hit) return null;
  const tr = table[hit[0]];
  if (typeof tr !== 'string' || !tr || holes(tr) !== holes(hit[0])) return null;
  const out = hit[1] ? tr.replace(/\{(\w+)\}/g, (m, k) => (k in hit[1] ? hit[1][k] : m)) : tr;
  return out === core ? null : text.replace(core, out);
}
export function patchDom(root = document.body) {
  if (lang === 'en' || !root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
  while (w.nextNode()) { const p = w.currentNode.parentElement; if (p && !/^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName) && !p.isContentEditable) nodes.push(w.currentNode); }
  nodes.forEach((n) => { const x = swap(n.nodeValue); if (x !== null) n.nodeValue = x; });
  root.querySelectorAll(ATTRS.map((a) => `[${a}]`).join()).forEach((el) => ATTRS.forEach((a) => { const v = el.getAttribute(a); if (v) { const x = swap(v); if (x !== null) el.setAttribute(a, x); } }));
}
export const plural = (n, one, many) => (n === 1 ? t(one, { n }) : t(many, { n }));

async function flush() {
  timer = null;
  const l = lang, want = [...pending].filter((s) => !tried.has(s));
  pending.clear();
  if (!want.length) return;
  want.forEach((s) => tried.add(s));
  let got = false;
  busy(1);
  try {
    for (let i = 0; i < want.length; i += 150) {
      let res = null;
      try { res = await translateUi(l, want.slice(i, i + 150)); } catch (e) { res = null; }
      if (res === null) { offline = true; break; }
      if (l !== lang) return;
      Object.assign(table, res); got = true;
    }
  } finally { busy(-1); }
  if (!got) return;
  try { localStorage.setItem(store(l), JSON.stringify(table)); } catch (e) { /* storage full or blocked */ }
  listener();
  patchDom();
  // Swapped text can itself call for more (a redraw queues new strings); those arrive in the next flush.
}

/* ---------- other schlepers' posts ---------- */
const content = new Map();
const cPending = new Map();
let cTried = new Set(), cTimer = null;

/** item = {type, id, field}. Returns {text, same} once known, else null (and queues it). */
export function contentFor(item, text) {
  const k = `${lang}|${item.type}:${item.id}:${item.field}|${text}`;
  if (content.has(k)) return content.get(k);
  if (!offline && !cTried.has(k)) { cPending.set(k, item); if (!cTimer) cTimer = setTimeout(cFlush, 80); }
  return null;
}
async function cFlush() {
  cTimer = null;
  const l = lang, entries = [...cPending];
  cPending.clear();
  entries.forEach(([k]) => cTried.add(k));
  let got = false;
  for (let i = 0; i < entries.length; i += 40) {
    const chunk = entries.slice(i, i + 40);
    let res = null;
    try {
      if (LOCAL) {
        // Demo posts live only in this browser, so send their text rather than an id.
        const texts = chunk.map(([k]) => k.slice(k.indexOf('|', k.indexOf('|') + 1) + 1).replace(/\s*\n\s*/g, ' ').slice(0, 300));
        const tr = await translateUi(l, texts);
        res = tr === null ? null : texts.map((x) => (tr[x] ? { text: tr[x], same: tr[x].trim() === x.trim() } : null));
      } else res = await translateContent(l, chunk.map(([, it]) => it));
    } catch (e) { res = null; }
    if (res === null) { offline = true; break; }
    if (l !== lang) return;
    res.forEach((r, j) => { if (r && typeof r.text === 'string') { content.set(chunk[j][0], { text: r.text, same: !!r.same }); got = true; } });
  }
  if (got) listener();
}
