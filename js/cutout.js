// Bag photo pipeline, all in the browser: downscale, cut the background out,
// trim to the bag, re-encode small. The photo never leaves the device until saved.
//
// Cutout uses @imgly/background-removal (AGPL-3.0), loaded on demand from a CDN.
// First use downloads the model (tens of MB), then the browser caches it.
const LIB = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
let libPromise = null;

function loadBitmap(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image the browser can read')); };
    img.src = url;
  });
}
function toCanvas(img, max) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; // an image or a canvas
  const s = Math.min(1, max / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(iw * s)); c.height = Math.max(1, Math.round(ih * s));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
// Crop transparent margins so every bag fills its card the same way.
function trim(c) {
  const ctx = c.getContext('2d'), { width: w, height: h } = c, d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return c;
  const pad = 8, o = document.createElement('canvas');
  o.width = x1 - x0 + 1 + pad * 2; o.height = y1 - y0 + 1 + pad * 2;
  o.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, pad, pad, x1 - x0 + 1, y1 - y0 + 1);
  return o;
}
// Clean-up after the model. It often keeps background that shows through gaps in the bag
// (the wall inside a handle loop) and leaves a faint haze at the edges.
//   bgMatch (0-100): how close to the backdrop colour a leftover patch must be to be removed. 0 = off.
//   edge (0-127):    alpha below this becomes fully clear, above 255-edge fully solid. 0 = off.
// toCanvas() reads naturalWidth/naturalHeight, so give the refined canvas those too.
function refineCutoutImg(src, cutImg, opts) { const c = refineCutout(src, cutImg, opts); return Object.assign(c, { naturalWidth: c.width, naturalHeight: c.height }); }
export function refineCutout(src, cut, { bgMatch = 22, edge = 40 } = {}) {
  const w = cut.naturalWidth || cut.width, h = cut.naturalHeight || cut.height, out = document.createElement('canvas');
  out.width = w; out.height = h;
  const octx = out.getContext('2d'); octx.drawImage(cut, 0, 0, w, h);
  const img = octx.getImageData(0, 0, w, h), d = img.data;
  const sc = document.createElement('canvas'); sc.width = w; sc.height = h;
  const sctx = sc.getContext('2d'); sctx.drawImage(src, 0, 0, w, h);
  const o = sctx.getImageData(0, 0, w, h).data, n = w * h;
  if (bgMatch > 0) {
    // 1. The backdrop colour: the average of what the model already removed.
    let r = 0, g = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) if (d[i * 4 + 3] < 16) { r += o[i * 4]; g += o[i * 4 + 1]; b += o[i * 4 + 2]; c++; }
    if (c > n * 0.03) {
      r /= c; g /= c; b /= c;
      const tol = bgMatch * 2.2; // 0-100 -> 0-220 on a 0-255 colour-distance scale
      const like = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (d[i * 4 + 3] >= 16) {
        const dr = o[i * 4] - r, dg = o[i * 4 + 1] - g, db = o[i * 4 + 2] - b;
        if (Math.sqrt((dr * dr + dg * dg + db * db) / 3) < tol) like[i] = 1;
      }
      // 2. Remove only sizeable connected patches of backdrop colour, so small bag details that
      //    happen to share the colour (a zip pull, a logo) stay put.
      const seen = new Uint8Array(n), minArea = Math.max(40, n * 0.002), stack = [];
      for (let i = 0; i < n; i++) {
        if (!like[i] || seen[i]) continue;
        const comp = []; stack.push(i); seen[i] = 1;
        while (stack.length) {
          const j = stack.pop(); comp.push(j); const x = j % w, y = (j - x) / w;
          if (x > 0 && like[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1); }
          if (x < w - 1 && like[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1); }
          if (y > 0 && like[j - w] && !seen[j - w]) { seen[j - w] = 1; stack.push(j - w); }
          if (y < h - 1 && like[j + w] && !seen[j + w]) { seen[j + w] = 1; stack.push(j + w); }
        }
        if (comp.length >= minArea) for (const j of comp) d[j * 4 + 3] = 0;
      }
    }
  }
  if (edge > 0) for (let i = 3; i < d.length; i += 4) { if (d[i] < edge) d[i] = 0; else if (d[i] > 255 - edge) d[i] = 255; }
  octx.putImageData(img, 0, 0);
  return out;
}
// Pictures are never large, whatever the original, and nothing is turned away for its size: the picture is at most
// 720px on the long side (set by the callers), then squeezed to about 300 KB. Quality steps down first; if that
// isn't enough the picture itself is scaled down, a step at a time, until it fits. A cutout is WebP (PNG-style
// transparency at a fraction of the size); browsers that can't write WebP get PNG.
const MAX_CHARS = Math.ceil(300 * 1024 * 4 / 3); // base64 characters for ~300 KB
const shrink = (c, k) => { const n = document.createElement('canvas'); n.width = Math.max(1, Math.round(c.width * k)); n.height = Math.max(1, Math.round(c.height * k)); n.getContext('2d').drawImage(c, 0, 0, n.width, n.height); return n; };
function encode(c, alpha) {
  const webp = alpha && c.toDataURL('image/webp', 0.9).startsWith('data:image/webp');
  const type = !alpha ? 'image/jpeg' : webp ? 'image/webp' : 'image/png';
  const steps = !alpha ? [0.85, 0.75, 0.65] : webp ? [0.9, 0.82, 0.74, 0.66, 0.58] : [1]; // PNG has no quality setting
  let cur = c, out = '';
  for (let i = 0; i < 12; i++) {
    for (const q of steps) { out = cur.toDataURL(type, q); if (out.length <= MAX_CHARS) return out; }
    if (Math.max(cur.width, cur.height) <= 240) break; // small enough that it can only be noise; keep what we have
    cur = shrink(cur, 0.85);
  }
  return out;
}
// Share of a canvas that is see-through (0..1), sampled on a coarse grid.
function clearShare(c) {
  const w = Math.min(96, c.width), h = Math.min(96, c.height), t = document.createElement('canvas'); t.width = w; t.height = h;
  const x = t.getContext('2d'); x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 24) n++;
  return n / (w * h);
}
/** @returns {Promise<{dataUrl:string, cut:boolean, error?:string}>} */
export async function prepareBagPhoto(file, { cutout = true, onStatus = () => {}, onProgress = () => {}, model = 'isnet', bgMatch = 22, edge = 40 } = {}) {
  if (!/^image\//.test(file.type)) throw new Error('Choose an image file');
  onStatus('Looks great, sprucing it up a bit…');
  const small = toCanvas(await loadBitmap(file), 1024);
  if (cutout) {
    try {
      onStatus('Looks great, sprucing it up a bit…');
      libPromise = libPromise || import(/* @vite-ignore */ LIB);
      const lib = await libPromise, removeBackground = lib.removeBackground || lib.default;
      const src = await new Promise((res) => small.toBlob(res, 'image/png'));
      // If the cutout stalls (slow or blocked model download), keep the original photo after 60 s.
      // Real progress only exists for the model download (first use); it fills the first half.
      const files = new Map();
      const progress = (key, cur, total) => {
        if (!/^fetch/.test(key) || !total) return;
        files.set(key, cur / total);
        onProgress(0.5 * ([...files.values()].reduce((a, b) => a + b, 0) / files.size));
      };
      // Run the model in a web worker so the page (and the form) keeps scrolling while it works.
      // If the browser can't start the worker, fall back to running it on the page.
      const opts = { progress, model: ['isnet', 'isnet_fp16', 'isnet_quint8'].includes(model) ? model : 'isnet' };
      const run = async () => { try { return await removeBackground(src, { ...opts, proxyToWorker: true }); } catch (e) { return removeBackground(src, opts); } };
      const out = await Promise.race([run(), new Promise((_, rej) => setTimeout(() => rej(new Error('Background cleanup timed out')), 60000))]);
      const refined = toCanvas(refineCutoutImg(small, await loadBitmap(out), { bgMatch, edge }), 1024);
      // A result with (almost) nothing cleared isn't a cutout: the backdrop is still there. Measured before trimming,
      // so a boxy bag that fills its own outline still passes.
      if (clearShare(refined) < 0.04) throw new Error('The background could not be removed');
      // Trim to the bag first, then size: the bag itself is up to 720px on its long side, however small it sat in the frame.
      const cutCanvas = toCanvas(trim(refined), 720);
      return { dataUrl: encode(cutCanvas, true), cut: true };
    } catch (e) {
      libPromise = null;
      return { dataUrl: encode(toCanvas(await loadBitmap(file), 720), false), cut: false, error: e.message || String(e) };
    }
  }
  return { dataUrl: encode(toCanvas(await loadBitmap(file), 720), false), cut: false };
}
