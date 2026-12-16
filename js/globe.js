// Wireframe globe on a 2D canvas (orthographic projection via d3-geo).
// Layers: graticule, coastlines + borders, schlep arcs, schleper/destination points.
/* global d3 */
const RAD = Math.PI / 180;
const LAND_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json';

// Minimal TopoJSON decode: every arc becomes one line (coastlines and borders).
export function topoArcsToLines(topo) {
  const [sx, sy] = topo.transform ? topo.transform.scale : [1, 1];
  const [tx, ty] = topo.transform ? topo.transform.translate : [0, 0];
  return topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => (topo.transform ? [(x += dx) * sx + tx, (y += dy) * sy + ty] : [dx, dy]));
  });
}

// Google Maps zoom level that matches a globe scale k (px per radian) at a latitude.
export const zoomForScale = (k, lat) => Math.log2((k * 2 * Math.PI * Math.cos(lat * RAD)) / 256);
export const scaleForZoom = (z, lat) => (256 * 2 ** z) / (2 * Math.PI * Math.cos(lat * RAD));

export function createGlobe(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const projection = d3.geoOrthographic().clipAngle(90).precision(0.4);
  const path = d3.geoPath(projection, ctx);
  const graticule = d3.geoGraticule().step([15, 15])();
  const fine = d3.geoGraticule().step([5, 5])();
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let W = 0, H = 0, CX = 0, CY = 0, refK = 200, dpr = 1, baseK = 200, k = 200, rot = [20, -18];
  let land = null, points = [], arcs = [], hoverId = null, theme = {};
  // The ripple starts with the globe itself and runs until the page's data AND the coastlines are in, and for at least
  // one full pulse, so a fast load (the demo world is instant) still shows it rather than a blink.
  let loadOn = true, loadT0 = performance.now(), loadOff = 0, lastRipple = 0, dataIn = false, landIn = false;
  const MIN_RIPPLE_MS = 2600;
  const maybeStop = (now) => { if (loadOn && dataIn && landIn && now - loadT0 >= MIN_RIPPLE_MS) { loadOn = false; loadOff = now; } };
  let dirty = true, lastInput = 0, lastSpin = 0, idleFrom = 0, anim = null, arcT0 = performance.now(), running = true;
  const maxZoom = () => (opts.maxZoom ? opts.maxZoom() : 7.5);

  const colorOf = (p) => (p.kind === 'home' ? theme.home : p.kind === 'pin' ? theme.pin : p.kind === 'outpost' ? theme.outpost : p.kind === 'bag' ? theme.bag : theme.route);
  function readTheme() {
    const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    theme = { wire: v('--wire'), wireFine: v('--wire-fine'), land: v('--land'), sphere: v('--sphere'), rim: v('--rim'), ripple: v('--ripple') || 'rgba(160,160,165,.5)', neon: v('--neon'), home: v('--c-schleper') || v('--neon'), route: v('--c-schlep') || v('--neon'), pin: v('--c-pin') || v('--neon'), outpost: v('--c-outpost') || v('--neon'), bag: v('--neon'), rings: [1, 2, 3, 4, 5, 6].map((i) => v('--ring-' + i)), glow: Number.isFinite(parseFloat(v('--glow'))) ? parseFloat(v('--glow')) : 1, ink: v('--ink'), dim: v('--dim'), bg: v('--bg'), font: v('--mono') };
    dirty = true;
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const first = W === 0;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    // centre the globe in the space under the header, so it doesn't crowd the search bar
    const top = Math.max(0, Math.min(H * 0.25, opts.topInset ? opts.topInset() : 0));
    CX = W / 2; CY = top + (H - top) / 2;
    // The page can pin the centre elsewhere (it lines the globe up with the bag matrix).
    const c = opts.centre ? opts.centre(W, H) : null;
    if (c && isFinite(c[0]) && isFinite(c[1])) { CX = Math.max(0, Math.min(W, c[0])); CY = Math.max(0, Math.min(H, c[1])); }
    let nb = Math.min(W, H - top, 2 * Math.min(CX, W - CX) / 0.92, 2 * Math.min(CY - top, H - CY) / 0.92) * 0.44;
    refK = nb; // the size it would be without the bottom margin; "zoomed in" is judged against this
    if (c && c[2] > 0) nb = Math.max(80, Math.min(nb, H - CY - c[2])); // keep clear of the bar along the bottom
    if (c && c[3] > 0) nb = Math.max(80, c[3]); // or an exact radius
    k = first ? nb : (k / baseK) * nb;
    baseK = nb; dirty = true;
  }
  const center = () => [-rot[0], -rot[1]];
  const visible = (lng, lat) => d3.geoDistance([lng, lat], center()) < Math.PI / 2 - 0.02;
  const kMax = () => scaleForZoom(maxZoom(), -rot[1]);
  const clampK = (v) => Math.max(baseK * 0.8, Math.min(kMax(), v));

  function draw(now) {
    const zoomRatio = k / baseK;
    projection.translate([CX, CY]).scale(k).rotate([rot[0], rot[1], 0]);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = theme.sphere; ctx.fill();
    if (zoomRatio > 3) { ctx.beginPath(); path(fine); ctx.strokeStyle = theme.wireFine; ctx.lineWidth = 0.5; ctx.stroke(); }
    ctx.beginPath(); path(graticule); ctx.strokeStyle = theme.wire; ctx.lineWidth = 0.7; ctx.stroke();
    if (land) { ctx.beginPath(); path(land); ctx.strokeStyle = theme.land; ctx.lineWidth = 0.9; ctx.stroke(); }
    ctx.beginPath(); path({ type: 'Sphere' }); ctx.strokeStyle = theme.rim; ctx.lineWidth = 1.4; ctx.stroke();
    ripples(now);

    // arcs: faint for the whole world, glowing and drawn-in for the focused schleper
    const t = reduceMotion ? 1 : Math.min(1, (now - arcT0) / 1100);
    for (const a of arcs) {
      const interp = d3.geoInterpolate(a.from, a.to), n = 48, upto = a.strong ? Math.max(1, Math.round(n * easeOut(t))) : n;
      const coords = []; for (let i = 0; i <= upto; i++) coords.push(interp(i / n));
      ctx.beginPath(); path({ type: 'LineString', coordinates: coords });
      if (a.strong) {
        ctx.save(); ctx.strokeStyle = theme.route; ctx.shadowColor = theme.route; ctx.shadowBlur = (a.hot ? 18 : 10) * theme.glow; ctx.lineWidth = a.hot ? 2.6 : 1.7; ctx.stroke(); ctx.restore();
      } else { ctx.save(); ctx.globalAlpha = 0.28; ctx.strokeStyle = theme.route; ctx.lineWidth = 0.8; ctx.stroke(); ctx.restore(); }
    }
    if (t < 1 && arcs.some((a) => a.strong)) dirty = true;

    // points
    for (const p of points) {
      if (!visible(p.lng, p.lat)) { p._xy = null; continue; }
      const xy = projection([p.lng, p.lat]); p._xy = xy;
      const r = p.r || 4, hot = p.id === hoverId || p.selected, col = colorOf(p);
      ctx.save(); ctx.globalAlpha = p.dim ? 0.22 : 1;
      if (p.kind === 'home') {
        if (p.rings && p.rings.length) {
          // one concentric ring per bag in the trunk(s) at this home base
          p.rings.forEach((ri, i) => { ctx.beginPath(); ctx.arc(xy[0], xy[1], r + 3.2 + i * 2.7 + (hot ? 1.5 : 0), 0, 7); ctx.strokeStyle = theme.rings[ri % 6] || col; ctx.lineWidth = 1.4; ctx.globalAlpha = (p.dim ? 0.22 : 1) * (hot ? 1 : 0.85); ctx.stroke(); });
        } else { ctx.beginPath(); ctx.arc(xy[0], xy[1], r + (hot ? 5 : 3), 0, 7); ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.globalAlpha *= hot ? 0.9 : 0.45; ctx.stroke(); }
        ctx.globalAlpha = p.dim ? 0.22 : 1;
        ctx.beginPath(); ctx.arc(xy[0], xy[1], r, 0, 7); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = (hot ? 16 : 8) * theme.glow; ctx.fill();
      } else if (p.kind === 'pin' && p.verified) {
        // verified on the spot: a solid glowing star
        ctx.beginPath();
        for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? 3.2 : 7.5; ctx.lineTo(xy[0] + rr * Math.cos(a), xy[1] + rr * Math.sin(a)); }
        ctx.closePath(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 12 * theme.glow; ctx.fill();
      } else if (p.kind === 'outpost') {
        // outposts: a small diamond
        ctx.beginPath(); ctx.moveTo(xy[0], xy[1] - 5); ctx.lineTo(xy[0] + 5, xy[1]); ctx.lineTo(xy[0], xy[1] + 5); ctx.lineTo(xy[0] - 5, xy[1]); ctx.closePath();
        ctx.fillStyle = theme.bg; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = hot ? 2.2 : 1.6; ctx.stroke();
        if (p.selected) {
          // the picked outpost: filled, with a pulsing halo so it's easy to spot
          ctx.fillStyle = col; ctx.fill();
          const pulse = reduceMotion ? 0.5 : (Math.sin(performance.now() / 260) + 1) / 2;
          ctx.beginPath(); ctx.arc(xy[0], xy[1], 10 + pulse * 5, 0, 7); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.globalAlpha = 0.9 - pulse * 0.6; ctx.stroke();
          dirty = true;
        }
      } else if (p.kind === 'pin') {
        ctx.beginPath(); ctx.rect(xy[0] - 3.5, xy[1] - 3.5, 7, 7); ctx.fillStyle = theme.bg; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(xy[0], xy[1], r, 0, 7); ctx.fillStyle = theme.bg; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
      }
      ctx.restore();
      if (p.label && (hot || p.showLabel || (zoomRatio > 2.2 && !p.dim))) {
        ctx.font = `${hot ? 600 : 500} 11px ${theme.font}`;
        const tw = ctx.measureText(p.label).width, lx = xy[0] + r + 8 + (p.rings ? p.rings.length * 2.7 : 0), ly = xy[1] + 4;
        ctx.fillStyle = theme.bg; ctx.globalAlpha = 0.78; ctx.fillRect(lx - 4, ly - 12, tw + 8, 17); ctx.globalAlpha = 1;
        ctx.fillStyle = hot ? colorOf(p) : theme.ink; ctx.fillText(p.label, lx, ly);
      }
    }
  }
  const easeOut = (x) => 1 - (1 - x) ** 3;
  // While the world's data loads: soft grey copies of the outline drift out from the edge and fade, one every 1.4 s.
  // When loading ends the last ones finish fading over about a second instead of vanishing.
  const RIPPLE_MS = 4200, RIPPLES = 3, FADE_MS = 1100;
  function ripples(now) {
    if (!loadOn && !loadOff) return;
    const fade = loadOn ? Math.min(1, (now - loadT0) / 400) : Math.max(0, 1 - (now - loadOff) / FADE_MS);
    if (!loadOn && fade <= 0) { loadOff = 0; return; }
    ctx.save(); ctx.strokeStyle = theme.ripple;
    const RIPPLE_OPACITY = 0.05; // rings peak at 5% opacity, both themes, both versions
    for (let i = 0; i < RIPPLES; i++) {
      if (reduceMotion) {
        // Reduced motion: the rings stay put and only breathe (opacity), nothing moves outward.
        const u = (i + 1) / (RIPPLES + 1), breathe = 0.5 + 0.5 * Math.sin((now - loadT0) / 700 - i * 0.9);
        ctx.globalAlpha = RIPPLE_OPACITY * fade * (1 - u) * (0.35 + 0.65 * breathe);
        ctx.beginPath(); ctx.arc(CX, CY, k * (1 + 0.3 * u), 0, Math.PI * 2); ctx.lineWidth = 1.2; ctx.stroke();
        continue;
      }
      const u = (((now - loadT0) / RIPPLE_MS) + i / RIPPLES) % 1, e = easeOut(u);
      ctx.globalAlpha = RIPPLE_OPACITY * Math.min(1, fade * Math.sin(Math.PI * Math.min(1, u * 1.25)) * (1 - u) * 1.9); // eases in, then thins out as it spreads
      if (ctx.globalAlpha < 0.01) continue;
      ctx.beginPath(); ctx.arc(CX, CY, k * (1.01 + 0.38 * e), 0, Math.PI * 2); ctx.lineWidth = 1.8 - 1 * e; ctx.stroke();
    }
    ctx.restore();
  }

  function frame(now) {
    if (!running) return;
    if (anim) {
      const u = Math.min(1, (now - anim.t0) / anim.ms), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      const c = anim.path(e); rot = [-c[0], -c[1]];
      k = Math.exp(anim.k0 + (anim.k1 - anim.k0) * e);
      dirty = true;
      if (u >= 1) { const done = anim.done; anim = null; emitZoom(); if (done) done(); }
    } else if (!reduceMotion && opts.autoRotate && opts.autoRotate() && now - lastInput > 5000 && k < baseK * 1.3) {
      // Idle spin, kept cheap: the whole window is repainted each step, so it runs at about 20 steps a second
      // (same turning speed), only while this window is in front, and rests after two minutes without input.
      const idle = now - Math.max(lastInput, idleFrom);
      if (idle < 120000 && document.hasFocus() && now - lastSpin >= 48) { rot[0] += 0.0021 * Math.min(100, now - (lastSpin || now - 48)); lastSpin = now; dirty = true; }
    }
    maybeStop(now);
    if ((loadOn || loadOff) && now - lastRipple >= 40) { lastRipple = now; dirty = true; } // ~25 fps is plenty for a slow pulse
    if (dirty) { dirty = false; draw(now); }
    requestAnimationFrame(frame);
  }

  function emitZoom() { if (opts.onZoom) opts.onZoom(zoomForScale(k, -rot[1]), center()); }

  function hit(x, y) {
    let best = null, bd = 1e9;
    for (const p of points) {
      if (!p._xy || p.kind === 'dest' && !p.pick) continue;
      const d = Math.hypot(p._xy[0] - x, p._xy[1] - y);
      if (d < Math.max((p.r || 4) + 7, 13) && d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // ---- input: drag to spin, wheel / pinch to zoom, click to pick ----
  const ptrs = new Map(); let moved = 0, pinch0 = null;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; anim = null; lastInput = performance.now(); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k }; } });
  canvas.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) { const p = hit(e.offsetX, e.offsetY), id = p ? p.id : null; if (id !== hoverId) { hoverId = id; canvas.style.cursor = p ? 'pointer' : 'grab'; dirty = true; } return; }
    lastInput = performance.now();
    if (ptrs.size === 2 && pinch0) {
      ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
      const [a, b] = [...ptrs.values()];
      k = clampK(pinch0.k * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0.d)); dirty = true; emitZoom(); return;
    }
    const dx = e.offsetX - prev[0], dy = e.offsetY - prev[1]; moved += Math.abs(dx) + Math.abs(dy);
    rot[0] += (dx / k) / RAD; rot[1] = Math.max(-85, Math.min(85, rot[1] - (dy / k) / RAD));
    ptrs.set(e.pointerId, [e.offsetX, e.offsetY]); dirty = true;
  });
  const up = (e) => {
    const had = ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null;
    if (had && moved < 6 && e.type === 'pointerup') { const p = hit(e.offsetX, e.offsetY); if (opts.onPick) opts.onPick(p || null); }
    if (had) emitZoom();
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); anim = null; lastInput = performance.now();
    // a sideways trackpad swipe spins the globe; up/down (and pinch, which arrives as ctrl+wheel) zooms
    const side = !e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (side) rot[0] -= (e.deltaX / k) / RAD;
    else k = clampK(k * Math.exp(-e.deltaY * 0.0016));
    dirty = true; emitZoom();
  }, { passive: false });
  canvas.addEventListener('dblclick', (e) => { const ll = projection.invert([e.offsetX, e.offsetY]); if (ll && isFinite(ll[0])) api.flyTo(ll, k * 2.2, 600); });
  new ResizeObserver(resize).observe(canvas);

  const api = {
    setData(p, a) { points = p; arcs = a; arcT0 = performance.now(); dirty = true; },
    setTheme: readTheme,
    flyTo(lngLat, k1, ms = 1300, done) {
      lastInput = performance.now();
      const dist = d3.geoDistance(center(), lngLat);
      anim = { t0: performance.now(), ms: reduceMotion ? 1 : Math.max(450, ms * Math.min(1, 0.35 + dist / 2)), path: d3.geoInterpolate(center(), lngLat), k0: Math.log(k), k1: Math.log(clampK(k1 || k)), done };
    },
    setView(lngLat, zoom) { rot = [-lngLat[0], -lngLat[1]]; k = clampK(scaleForZoom(zoom, lngLat[1])); anim = null; dirty = true; },
    home(done) { api.flyTo(center(), baseK, 900, done); },
    zoomBy(f) { api.flyTo(center(), k * f, 350); },
    fit(lngLats) {
      if (!lngLats.length) return;
      const c = d3.geoCentroid({ type: 'MultiPoint', coordinates: lngLats });
      const far = Math.max(...lngLats.map((p) => d3.geoDistance(c, p)));
      const want = far > 1.25 ? baseK : Math.min(baseK * 3.2, (Math.min(W, H) * 0.36) / Math.max(Math.sin(far), 0.12));
      api.flyTo(isFinite(c[0]) ? c : lngLats[0], Math.max(baseK, want));
    },
    // Page coordinates of a [lng, lat] point, or null if it's on the far side of the globe.
    project(lngLat) {
      if (!visible(lngLat[0], lngLat[1])) return null;
      projection.translate([CX, CY]).scale(k).rotate([rot[0], rot[1], 0]);
      const xy = projection(lngLat), r = canvas.getBoundingClientRect();
      return xy ? [r.left + xy[0], r.top + xy[1]] : null;
    },
    // Is [lng, lat] on the visible face of the globe and inside the canvas?
    inView(lngLat) {
      if (!visible(lngLat[0], lngLat[1])) return false;
      projection.translate([CX, CY]).scale(k).rotate([rot[0], rot[1], 0]);
      const xy = projection(lngLat); return !!xy && xy[0] >= 0 && xy[1] >= 0 && xy[0] <= W && xy[1] <= H;
    },
    // Loading ripple around the edge: on while the world's data is on its way.
    setLoading(on) { const now = performance.now(); if (on) { dataIn = false; if (!loadOn) { loadOn = true; loadT0 = now; loadOff = 0; } } else { dataIn = true; maybeStop(now); } dirty = true; },
    get loading() { return loadOn; },
    get baseScale() { return baseK; },
    get refScale() { return refK; },
    get scale() { return k; },
    resize,
    center,
    pause(v) { const was = running; running = !v; if (!was && running) { dirty = true; lastSpin = 0; requestAnimationFrame(frame); } },
    redraw() { dirty = true; },
  };

  window.addEventListener('focus', () => { idleFrom = performance.now(); lastSpin = 0; });
  readTheme(); resize(); requestAnimationFrame(frame);
  fetch(LAND_URL).then((r) => r.json()).then((topo) => { land = { type: 'MultiLineString', coordinates: topoArcsToLines(topo) }; landIn = true; dirty = true; })
    .catch(() => { landIn = true; /* no coastlines: the graticule globe still works */ });
  return api;
}
