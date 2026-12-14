// "Pixel build" save animation for the bag modal.
// The bag (its photo, or its category's outline if there's no photo) assembles block by
// block while the save runs, then sharpens to full resolution and stamps SAVED.
//
//   const anim = startPixelSave(dialogEl, { image: dataUrlOrNull, glyph: svgInnerMarkup, label });
//   await call(...); await anim.finish();   // or anim.fail() on error
//
// Saving is one request, so progress is paced: blocks fill quickly to about 85%, then creep
// slowly toward 97% while the server works (so a slow upload doesn't look frozen), then the
// rest snap in. While waiting it redraws only a few times a second, to leave the page smooth.
const GRID = 18, SIZE = 216, CELL = SIZE / GRID;

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    // Photos from other sites can only be read pixel by pixel if they allow it (CORS).
    if (!/^data:/.test(src)) i.crossOrigin = 'anonymous';
    i.onload = () => res(i); i.onerror = rej; i.src = src;
  });
}
function glyphImage(glyph, ink) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${SIZE}" height="${SIZE}" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round">${glyph}</svg>`;
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
}
// Fit the source inside the square, keeping its proportions.
function drawContain(ctx, img, n) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = Math.min(n / w, n / h);
  ctx.clearRect(0, 0, n, n);
  ctx.drawImage(img, (n - w * s) / 2, (n - h * s) / 2, w * s, h * s);
}

export function startPixelSave(host, { image, glyph, label = 'PACKING', slowNote = '' } = {}) {
  const css = getComputedStyle(document.documentElement);
  const neon = css.getPropertyValue('--neon').trim() || '#39ff14';
  const ink = css.getPropertyValue('--ink').trim() || '#e8efe9';
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Sits over the form inside the modal (not the whole app), covering whatever is scrolled into view.
  const wrap = document.createElement('div');
  wrap.className = 'pixel-save';
  wrap.style.top = host.scrollTop + 'px';
  wrap.style.height = host.clientHeight + 'px';
  host.classList.add('is-saving');
  wrap.setAttribute('role', 'status');
  wrap.innerHTML = `<canvas width="${SIZE}" height="${SIZE}" aria-hidden="true"></canvas><div class="ps-label">${label} 0%</div><div class="ps-note" hidden></div>`;
  host.appendChild(wrap);
  const cv = wrap.querySelector('canvas'), ctx = cv.getContext('2d'), lab = wrap.querySelector('.ps-label'), note = wrap.querySelector('.ps-note');
  ctx.imageSmoothingEnabled = false;

  let src = null, cells = [], shown = 0, raf = 0, done = false, serverDone = false, dead = false, t0 = performance.now();
  let resolveFinish;
  const finished = new Promise((r) => { resolveFinish = r; });

  // Sample the source into GRID x GRID blocks; transparent blocks stay empty (cutout photos).
  const sample = (img) => {
    const small = document.createElement('canvas'); small.width = small.height = GRID;
    const sctx = small.getContext('2d'); drawContain(sctx, img, GRID);
    return sctx.getImageData(0, 0, GRID, GRID).data; // throws if the image is from a site that doesn't allow reading it
  };
  const ready = (async () => {
    let d = null;
    try { if (image) { src = await loadImage(image); d = sample(src); } } catch (e) { src = null; d = null; }
    // No readable photo: build the category outline instead.
    if (!d) { try { src = await glyphImage(glyph || '', ink); d = sample(src); } catch (e) { src = null; return; } }
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const k = (y * GRID + x) * 4;
      if (d[k + 3] > 40) cells.push({ x, y, c: `rgba(${d[k]},${d[k + 1]},${d[k + 2]},${(d[k + 3] / 255).toFixed(2)})` });
    }
    // Build from the bottom up with a little scatter, like packing a bag.
    cells.sort((a, b) => (b.y + Math.random() * 4) - (a.y + Math.random() * 4));
  })();

  // The newest few blocks glow; while waiting, a few random ones take turns, so it reads as busy.
  let glow = new Set();
  function draw() {
    ctx.clearRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < shown; i++) {
      const p = cells[i], fresh = glow.has(i) || (i >= shown - 5 && shown < cells.length);
      ctx.fillStyle = fresh ? neon : p.c;
      ctx.fillRect(p.x * CELL + 1, p.y * CELL + 1, CELL - 2, CELL - 2);
    }
  }
  let lastDraw = 0, lastShown = -1;
  function tick(now) {
    if (dead) return;
    const total = cells.length || 1, secs = (now - t0) / 1000;
    // Paced: up to 85% over ~1.6 s, then a slow creep toward 97% while waiting; the rest once the server answers.
    const waitShare = secs < 1.6 ? (secs / 1.6) * 0.85 : 0.85 + 0.12 * (1 - Math.exp(-(secs - 1.6) / 10));
    const target = serverDone ? total : Math.min(total - 1, Math.floor(total * waitShare));
    if (shown < target) shown = Math.min(target, shown + Math.max(1, Math.ceil(total / (serverDone ? 12 : 60))));
    // Redraw when something changed, or a few times a second for the shimmer. Not every frame.
    const waiting = !serverDone && secs >= 1.6;
    if (shown !== lastShown || now - lastDraw > 380) {
      if (waiting && shown > 6) { glow = new Set(); for (let i = 0; i < 4; i++) glow.add(Math.floor(Math.random() * shown)); } else glow = new Set();
      draw(); lastDraw = now; lastShown = shown;
      lab.textContent = `${label} ${Math.round((shown / total) * 100)}%`;
      if (slowNote && waiting && secs > 5 && note.hidden) { note.textContent = slowNote; note.hidden = false; }
    }
    if (serverDone && shown >= total) { note.hidden = true; glow = new Set(); draw(); sharpen(); return; }
    raf = requestAnimationFrame(tick);
  }
  // Blocks resolve into the real picture: 18 → 36 → 72 → full.
  async function sharpen() {
    if (src) {
      for (const n of [GRID * 2, GRID * 4]) {
        const tmp = document.createElement('canvas'); tmp.width = tmp.height = n;
        drawContain(tmp.getContext('2d'), src, n);
        ctx.clearRect(0, 0, SIZE, SIZE); ctx.imageSmoothingEnabled = false; ctx.drawImage(tmp, 0, 0, SIZE, SIZE);
        await new Promise((r) => setTimeout(r, reduce ? 0 : 110));
      }
      ctx.imageSmoothingEnabled = true; drawContain(ctx, src, SIZE);
    }
    lab.textContent = 'SAVED ✓'; wrap.classList.add('saved');
    await new Promise((r) => setTimeout(r, reduce ? 150 : 650));
    done = true; resolveFinish();
  }

  ready.then(() => {
    if (dead) return;
    if (reduce || !cells.length) { lab.textContent = `${label}…`; return; }
    raf = requestAnimationFrame(tick);
  });

  return {
    // Resolves with { image, rect } (the finished picture and where it sits) for the flight home.
    async finish() {
      await ready;
      if (reduce || !cells.length) { serverDone = true; shown = cells.length; draw(); await sharpen(); }
      else { serverDone = true; await finished; }
      let image = null; try { image = cv.toDataURL('image/png'); } catch (e) { image = null; }
      const rect = cv.getBoundingClientRect();
      wrap.remove(); host.classList.remove('is-saving');
      return { image, rect };
    },
    fail() { dead = true; cancelAnimationFrame(raf); wrap.remove(); host.classList.remove('is-saving'); },
  };
}
