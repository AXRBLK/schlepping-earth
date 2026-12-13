// Bag cutouts admin page (/cutouts/). Reads photos from the repo's bag-photos/ folder on this
// computer, cuts the background out in the browser (same pipeline as a schlepper's own bag photo),
// and writes assets/bags/<key>.webp plus js/data/cutouts.js back into the repo folder.
// Needs the File System Access API (Chrome, Edge). Nothing is uploaded anywhere.
import { prepareBagPhoto } from './cutout.js';
import { slug } from './data/catalog.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PALETTE = { black: [21, 21, 21], grey: [138, 138, 138], white: [244, 244, 242], navy: [29, 43, 79], blue: [47, 111, 214], green: [47, 143, 91], olive: [107, 112, 56], tan: [200, 169, 126], brown: [110, 74, 47], red: [200, 53, 46], orange: [232, 116, 42], yellow: [233, 196, 58], pink: [229, 143, 180], purple: [125, 79, 196] };
const IMG = /\.(jpe?g|png|webp|avif|gif|bmp|heic)$/i, HEAD = "// Cutout photos for bag models, written by the /cutouts/ page. Do not edit by hand.\n// key: slug(brand) + '_' + slug(model)  ->  { src, page, credit, color }\nexport const CUTOUTS = ";

let root = null, bags = [], cutouts = {}, photos = new Map(), urls = new Map(), failed = new Map(), busy = false, filter = 'all';
const status = (m) => { $('#cx-status').textContent = m; };

// ---- folder access ----
async function dir(path, create = false) { let d = root; for (const p of path.split('/')) d = await d.getDirectoryHandle(p, { create }); return d; }
async function readText(path) { const parts = path.split('/'), name = parts.pop(); const d = parts.length ? await dir(parts.join('/')) : root; return (await (await d.getFileHandle(name)).getFile()).text(); }
async function writeFile(path, data) { const parts = path.split('/'), name = parts.pop(); const d = await dir(parts.join('/'), true); const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close(); }
async function removeFile(path) { const parts = path.split('/'), name = parts.pop(); try { await (await dir(parts.join('/'))).removeEntry(name); } catch (e) { /* already gone */ } }
const saveList = () => writeFile('js/data/cutouts.js', HEAD + JSON.stringify(Object.fromEntries(Object.keys(cutouts).sort().map((k) => [k, cutouts[k]])), null, 1) + ';\n');

async function pick() {
  if (!window.showDirectoryPicker) return status('This browser can’t edit a folder. Open this page in Chrome or Edge.');
  try { root = await window.showDirectoryPicker({ mode: 'readwrite' }); } catch (e) { return; }
  try {
    bags = JSON.parse(await readText('tools/bag-images/bags.json'));
    const js = await readText('js/data/cutouts.js'), m = js.match(/export const CUTOUTS = (\{[\s\S]*\});?\s*$/);
    cutouts = m ? JSON.parse(m[1]) : {};
  } catch (e) { root = null; return status('That doesn’t look like the schlepping-earth repo folder (it should contain js/ and tools/). Choose again.'); }
  await scan();
}

// ---- match photos in bag-photos/ to bags by name ----
const norm = (s) => slug(String(s).replace(/\.[a-z0-9]+$/i, ''));
async function scan() {
  photos = new Map(); const unmatched = [], index = new Map();
  for (const b of bags) { index.set(slug(b.key), b.key); index.set(slug(b.brand + ' ' + b.model), b.key); }
  let folder; try { folder = await dir('bag-photos', true); } catch (e) { return status('Couldn’t open bag-photos/: ' + e.message); }
  for await (const [name, h] of folder.entries()) {
    if (h.kind !== 'file' || !IMG.test(name)) continue;
    const key = index.get(norm(name));
    if (key && !photos.has(key)) photos.set(key, h); else unmatched.push(name);
  }
  // previews of cutouts already in the repo
  for (const u of urls.values()) URL.revokeObjectURL(u); urls = new Map();
  for (const k of Object.keys(cutouts)) { try { urls.set(k, URL.createObjectURL(await (await (await dir('assets/bags')).getFileHandle(cutouts[k].src.split('/').pop())).getFile())); } catch (e) { delete cutouts[k]; } }
  const u = $('#cx-unmatched'); u.hidden = !unmatched.length;
  u.textContent = unmatched.length ? `${unmatched.length} photo${unmatched.length > 1 ? 's' : ''} in bag-photos/ didn’t match a bag name (or repeat one): ${unmatched.slice(0, 12).join(', ')}${unmatched.length > 12 ? '…' : ''}` : '';
  $('#cx-filter').hidden = false; $('#cx-rescan').disabled = false;
  render();
}

const stateOf = (k) => (failed.has(k) ? 'failed' : cutouts[k] && !(photos.has(k) && $('#cx-redo').checked) ? 'done' : photos.has(k) ? 'waiting' : cutouts[k] ? 'done' : 'missing');
const todo = () => bags.filter((b) => photos.has(b.key) && (!cutouts[b.key] || $('#cx-redo').checked));
function render() {
  const q = slug($('#cx-q').value || ''), n = { done: 0, waiting: 0, missing: 0, failed: 0 };
  const cards = bags.map((b) => {
    const st = stateOf(b.key); n[st]++;
    if ((filter !== 'all' && st !== filter && !(filter === 'waiting' && st === 'failed')) || (q && !slug(b.brand + ' ' + b.model).includes(q))) return '';
    const label = { done: `Has cutout${cutouts[b.key] && cutouts[b.key].color ? ' · ' + cutouts[b.key].color : ''}`, waiting: 'Photo waiting', missing: 'Nothing yet', failed: 'Failed: ' + failed.get(b.key) }[st];
    return `<div class="cx-card" data-key="${esc(b.key)}" data-state="${st}">
      <div class="cx-pic">${urls.has(b.key) ? `<img alt="" src="${urls.get(b.key)}">` : 'Drop a photo here'}</div>
      <div class="cx-name">${esc(b.brand)} ${esc(b.model)}</div>
      <div class="cx-state">${esc(label)}</div>
      <div class="cx-acts"><button data-do="copy">Copy name</button>${cutouts[b.key] ? '<button data-do="remove">Remove cutout</button>' : ''}</div>
    </div>`;
  }).join('');
  $('#cx-grid').innerHTML = cards || '<p class="dim">No bags match.</p>';
  const t = todo().length;
  $('#cx-run').disabled = busy || !t; $('#cx-run').textContent = t ? `Cut out ${t} photo${t > 1 ? 's' : ''}` : 'Cut out';
  if (!busy) status(`${bags.length} bags: ${n.done} with a cutout, ${n.waiting + n.failed} photo${n.waiting + n.failed === 1 ? '' : 's'} waiting, ${n.missing} with nothing yet.`);
}

// ---- cut out ----
function nearestColour(img) {
  const c = document.createElement('canvas'); c.width = c.height = 48; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  if (!n) return ''; r /= n; g /= n; b /= n;
  return Object.keys(PALETTE).sort((p, q) => ((PALETTE[p][0] - r) ** 2 + (PALETTE[p][1] - g) ** 2 + (PALETTE[p][2] - b) ** 2) - ((PALETTE[q][0] - r) ** 2 + (PALETTE[q][1] - g) ** 2 + (PALETTE[q][2] - b) ** 2))[0];
}
async function cutOne(key, file) {
  const r = await prepareBagPhoto(file, { cutout: true });
  if (!r.cut) throw new Error(r.error || 'the background could not be removed');
  const blob = await (await fetch(r.dataUrl)).blob(), ext = blob.type === 'image/png' ? 'png' : 'webp';
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('could not read the cutout')); i.src = r.dataUrl; });
  if (cutouts[key] && cutouts[key].src !== `assets/bags/${key}.${ext}`) await removeFile(cutouts[key].src);
  await writeFile(`assets/bags/${key}.${ext}`, blob);
  cutouts[key] = { src: `assets/bags/${key}.${ext}`, page: (cutouts[key] && cutouts[key].page) || '', credit: (cutouts[key] && cutouts[key].credit) || '', color: nearestColour(img) };
  if (urls.has(key)) URL.revokeObjectURL(urls.get(key)); urls.set(key, URL.createObjectURL(blob)); failed.delete(key);
}
async function run(list) {
  if (busy || !list.length) return; busy = true; render(); let ok = 0;
  for (let i = 0; i < list.length; i++) {
    const [key, file] = list[i];
    status(`Cutting out ${i + 1} of ${list.length}: ${key}${i === 0 ? ' (the first one downloads the model and takes longer)' : ''}`);
    try { await cutOne(key, typeof file.getFile === 'function' ? await file.getFile() : file); ok++; } catch (e) { failed.set(key, e.message || String(e)); }
    if (ok && (i % 5 === 4 || i === list.length - 1)) { try { await saveList(); } catch (e) { busy = false; return status('Couldn’t write js/data/cutouts.js: ' + e.message); } }
    render();
  }
  busy = false; $('#cx-redo').checked = false; render();
  status(`Done: ${ok} cut out${list.length - ok ? `, ${list.length - ok} failed` : ''}. Check them below, then commit assets/bags/ and js/data/cutouts.js.`);
}

// ---- events ----
$('#cx-pick').addEventListener('click', pick);
$('#cx-rescan').addEventListener('click', () => root && !busy && scan());
$('#cx-run').addEventListener('click', () => run(todo().map((b) => [b.key, photos.get(b.key)])));
$('#cx-redo').addEventListener('change', render);
$('#cx-q').addEventListener('input', render);
$('#cx-filter').addEventListener('click', (e) => { const b = e.target.closest('button[data-f]'); if (!b) return; filter = b.dataset.f; document.querySelectorAll('#cx-filter button').forEach((x) => x.classList.toggle('on', x === b)); render(); });
$('#cx-grid').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-do]'), card = e.target.closest('.cx-card'); if (!b || !card || busy) return;
  const key = card.dataset.key, bag = bags.find((x) => x.key === key);
  if (b.dataset.do === 'copy') { try { await navigator.clipboard.writeText(`${bag.brand} ${bag.model}`.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy name'; }, 1200); } catch (err) { status('Couldn’t copy. The name is: ' + bag.brand + ' ' + bag.model); } }
  if (b.dataset.do === 'remove' && cutouts[key]) { await removeFile(cutouts[key].src); delete cutouts[key]; if (urls.has(key)) { URL.revokeObjectURL(urls.get(key)); urls.delete(key); } await saveList(); render(); }
});
// Dropping a photo on a bag cuts it out straight away; no file name needed.
const grid = $('#cx-grid');
grid.addEventListener('dragover', (e) => { const c = e.target.closest('.cx-card'); if (!c || !root) return; e.preventDefault(); document.querySelectorAll('.cx-card.over').forEach((x) => x !== c && x.classList.remove('over')); c.classList.add('over'); });
grid.addEventListener('dragleave', (e) => { const c = e.target.closest('.cx-card'); if (c && !c.contains(e.relatedTarget)) c.classList.remove('over'); });
grid.addEventListener('drop', (e) => { const c = e.target.closest('.cx-card'); if (!c || !root) return; e.preventDefault(); c.classList.remove('over'); const f = [...e.dataTransfer.files].find((x) => /^image\//.test(x.type)); if (f) run([[c.dataset.key, f]]); });
window.addEventListener('dragover', (e) => e.preventDefault()); window.addEventListener('drop', (e) => e.preventDefault());
