// The header mark: a line-drawn helmet tote that slowly spins, and on hover spins itself
// into a wireframe globe (and back). Both shapes are the same set of 3D polylines, so the
// bag's lines bend into meridians and parallels rather than cross-fading.
const M = 48; // points per line

function resample(pts, n = M) {
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const total = seg[seg.length - 1] || 1, out = [];
  for (let k = 0; k < n; k++) {
    const d = (k / (n - 1)) * total; let i = 1;
    while (i < seg.length - 1 && seg[i] < d) i++;
    const a = pts[i - 1], b = pts[i], u = (d - seg[i - 1]) / ((seg[i] - seg[i - 1]) || 1);
    out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]);
  }
  return out;
}
const rect = (x0, y0, x1, y1, z, r = 0) => {
  // rounded bottom corners only (a soft bag base), square top
  const p = [[x0, y0, z], [x1, y0, z]];
  const arc = (cx, cy, a0, a1) => { for (let i = 0; i <= 6; i++) { const a = a0 + ((a1 - a0) * i) / 6; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a), z]); } };
  if (r) { p.push([x1, y1 - r, z]); arc(x1 - r, y1 - r, 0, Math.PI / 2); p.push([x0 + r, y1, z]); arc(x0 + r, y1 - r, Math.PI / 2, Math.PI); }
  else p.push([x1, y1, z], [x0, y1, z]);
  p.push([x0, y0, z]);
  return p;
};
const arch = (x0, x1, yBase, rise, z, steps = 16) => { const p = []; for (let i = 0; i <= steps; i++) { const u = i / steps; p.push([x0 + (x1 - x0) * u, yBase - rise * Math.sin(Math.PI * u), z]); } return p; };
const line = (a, b) => [a, b];

// Helmet tote, y grows downward. Body 1.0 wide, 1.0 tall, 0.26 deep.
const W = 0.5, T = -0.3, B = 0.72, D = 0.13;
const BAG = [
  rect(-W, T, W, B, D, 0.14),                                   // front panel
  rect(-W, T, W, B, -D, 0.14),                                  // back panel
  rect(-0.44, -0.16, -0.04, 0.6, D + 0.035, 0.04),              // big left pocket
  rect(0.04, -0.16, 0.44, 0.2, D + 0.035, 0.04),                // upper right pocket
  rect(0.04, 0.27, 0.44, 0.6, D + 0.035, 0.04),                 // lower right pocket
  line([0, T, D], [0, B, D]),                                    // centre zip
  arch(-0.17, 0.17, T, 0.3, D * 0.4),                           // front handle
  arch(-0.17, 0.17, T, 0.3, -D * 0.4),                          // back handle
  arch(-W, W, T, 0.5, 0, 24),                                   // shoulder strap
  [[-W, T, D], [-W, T, -D], [-W, B - 0.14, -D], [-W, B - 0.14, D]], // left side
  [[W, T, D], [W, T, -D], [W, B - 0.14, -D], [W, B - 0.14, D]],    // right side
].map((p) => resample(p));

// Wireframe globe: six meridians, the equator and four parallels. Centre lifted to match the bag.
const R = 0.64, CY = -0.04; // both shapes share the same centre
const circle = (f) => { const p = []; for (let i = 0; i <= 40; i++) p.push(f((i / 40) * Math.PI * 2)); return p; };
const GLOBE = [
  ...[0, 30, 60, 90, 120, 150].map((deg) => { const l = (deg * Math.PI) / 180; return circle((a) => [R * Math.sin(a) * Math.cos(l), CY - R * Math.cos(a), R * Math.sin(a) * Math.sin(l)]); }),
  ...[0, 30, -30, 60, -60].map((deg) => { const la = (deg * Math.PI) / 180, r = R * Math.cos(la), y = CY - R * Math.sin(la); return circle((a) => [r * Math.cos(a), y, r * Math.sin(a)]); }),
].map((p) => resample(p));

export function mountLogo(canvas) {
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let angle = -0.5, t = 0, target = 0, last = performance.now(), color = '#fff', raf = 0;
  const readColor = () => { color = getComputedStyle(canvas).color || '#fff'; };
  const hoverHost = canvas.closest('button') || canvas;
  hoverHost.addEventListener('pointerenter', () => { target = 1; wake(); });
  hoverHost.addEventListener('pointerleave', () => { target = 0; wake(); });
  hoverHost.addEventListener('focus', () => { target = 1; wake(); });
  hoverHost.addEventListener('blur', () => { target = 0; wake(); });
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function draw(now) {
    // About 30 frames a second is plenty for a small mark; while it morphs (hover) it runs at full rate.
    if (t === target && now - last < 30) { raf = requestAnimationFrame(draw); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    // spins gently; speeds up while it morphs
    if (!reduce) angle += dt * (0.9 + 5 * Math.sin(Math.PI * t));
    t += Math.sign(target - t) * Math.min(Math.abs(target - t), dt / 0.7);
    const dpr = window.devicePixelRatio || 1, size = canvas.clientWidth || 34;
    if (canvas.width !== Math.round(size * dpr)) { canvas.width = canvas.height = Math.round(size * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, size, size);
    const e = ease(t), s = size * 0.6, cx = size / 2, cy = size / 2 + 0.04 * s;
    const ca = Math.cos(angle), sa = Math.sin(angle), tilt = 0.28 * (1 - e) + 0.35 * e, ct = Math.cos(tilt), st = Math.sin(tilt);
    ctx.strokeStyle = color; ctx.lineWidth = 1.15; ctx.lineJoin = ctx.lineCap = 'round';
    for (let k = 0; k < BAG.length; k++) {
      const a = BAG[k], b = GLOBE[k];
      ctx.beginPath();
      for (let i = 0; i < M; i++) {
        let x = a[i][0] + (b[i][0] - a[i][0]) * e, y = a[i][1] + (b[i][1] - a[i][1]) * e, z = a[i][2] + (b[i][2] - a[i][2]) * e;
        const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;   // spin around the vertical axis
        const y1 = (y + 0.04) * ct - z1 * st - 0.04;           // tip it toward the viewer a little
        const px = cx + x1 * s, py = cy + y1 * s;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.globalAlpha = k >= 9 && e < 0.5 ? 0.75 : 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (reduce && t === target) { raf = 0; return; }
    raf = requestAnimationFrame(draw);
  }
  function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); } }
  // pause when the tab is hidden
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
  readColor(); wake();
  return { refresh: () => { readColor(); wake(); } };
}
