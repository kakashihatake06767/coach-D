/* lift-motion.js
 * An illustrated lifter doing bench press reps, driven by a progress value (scroll position) so the reps play
 * forward as the page scrolls down and backward as it scrolls up. The LensD lens is drawn over it: tracking box,
 * joints, bar path, live elbow angle, and a fault call-out on one scripted rep.
 * This is an illustration with scripted numbers, not a measurement of a real person.
 */
(function (g) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (x) => x * x * (3 - 2 * x);
  const inout = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  // body lengths in cm
  const L = { upper: 30, fore: 26, torso: 52, thigh: 44, shin: 43, bench: 46, plate: 22 };
  const REPS = 3;
  // scripted checks: weight, when in the rep it resolves, and the status on each rep
  const CHECKS = [
    { id: 'depth', label: 'Depth', w: 20, at: 0.5, st: ['pass', 'pass', 'pass'] },
    { id: 'lockout', label: 'Lockout', w: 16, at: 0.985, st: ['warn', 'pass', 'pass'] },
    { id: 'forearm', label: 'Forearms', w: 24, at: 0.52, st: ['pass', 'pass', 'warn'] },
    { id: 'hips', label: 'Hips', w: 35, at: 0.86, st: ['pass', 'fail', 'pass'] },
    { id: 'control', label: 'Control', w: 5, at: 0.46, st: ['pass', 'pass', 'pass'] }
  ];
  const PEN = { pass: 0, warn: 0.25, fail: 0.75 };

  function ik(a, b, l1, l2, sign) {
    const dx = b.x - a.x, dy = b.y - a.y, d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
    const th = Math.atan2(dy, dx), ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), A = Math.acos(ca);
    return { x: a.x + l1 * Math.cos(th + sign * A), y: a.y + l1 * Math.sin(th + sign * A) };
  }
  // 0 at the top of the press, 1 with the bar on the chest
  function phase(u) {
    if (u < 0.46) return inout(u / 0.46);
    if (u < 0.56) return 1;
    return 1 - inout((u - 0.56) / 0.44);
  }

  const SH = L.bench + 13;
  const TOP = { x: 5, y: SH + 55 }, BOT = { x: 16, y: L.bench + 25.5 };
  function pose(P) {
    P = clamp(P, 0, REPS);
    const rep = Math.min(REPS - 1, Math.floor(P)), u = clamp(P - rep, 0, 1), s = phase(u);
    const S = { x: 0, y: SH };
    const W = { x: lerp(TOP.x, BOT.x, smooth(clamp((s - 0.15) / 0.85, 0, 1))), y: lerp(TOP.y, BOT.y, s) };
    const E = ik(S, W, L.upper, L.fore, -1);
    const lift = rep === 1 && u > 0.52 ? 14 * Math.sin(Math.PI * clamp((u - 0.52) / 0.46, 0, 1)) : 0;
    const phi = Math.atan2(-3, 52) + Math.asin(clamp(lift / L.torso, -1, 1));
    const H = { x: S.x + L.torso * Math.cos(phi), y: S.y + L.torso * Math.sin(phi) };
    const A = { x: 94, y: 9 };
    const K = ik(H, A, L.thigh, L.shin, 1);
    const toe = { x: A.x + 14, y: 3 }, heel = { x: A.x - 8, y: 2 };
    const head = { x: -28, y: L.bench + 11 };
    // elbow angle in degrees
    const v1 = { x: S.x - E.x, y: S.y - E.y }, v2 = { x: W.x - E.x, y: W.y - E.y };
    const elbow = Math.acos(clamp((v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y)), -1, 1)) * 180 / Math.PI;
    return { rep, u, s, S, W, E, H, K, A, toe, heel, head, elbow, lift };
  }
  function status(rep, c) { return c.st[rep]; }
  function scoreAt(rep, u) {
    let sc = 100; CHECKS.forEach((c) => { if (u >= c.at) sc -= c.w * PEN[status(rep, c)]; });
    return Math.round(sc);
  }
  function repScore(rep) { return scoreAt(rep, 1); }
  // bar speed in m/s, assuming 2.6 s per rep
  function speedAt(P) {
    const a = pose(P - 0.004), b = pose(P + 0.004);
    return Math.abs(b.W.y - a.W.y) / 100 / (0.008 * 2.6);
  }
  function waveform(n) {
    const out = []; for (let i = 0; i <= n; i++) { const p = pose(i / n * REPS - 1e-6), t = (p.W.y - BOT.y) / (TOP.y - BOT.y); out.push(clamp(t, 0, 1)); }
    return out;
  }

  // ---------- drawing ----------
  function cap(c, x1, y1, r1, x2, y2, r2) {
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1e-6, a = Math.atan2(dy, dx), k = Math.acos(clamp((r1 - r2) / d, -1, 1));
    c.beginPath(); c.arc(x1, y1, r1, a + k, a - k + TAU); c.arc(x2, y2, r2, a - k, a + k); c.closePath();
  }
  function rect(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }

  function create(canvas, o) {
    o = Object.assign({ rim: '#c6ff00', hud: '#c6ff00', base: '#070102', arm: '#1d1516', glow: '79,140,255', soft: 1, onUpdate: null, hudScale: 1 }, o || {});
    const c = canvas.getContext('2d'); o.glow = '255,255,255';
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cw = 0, ch = 0, dpr = 1, sc = 1, oy = 0, ox = 0, slot = null;
    let cur = 0, target = 0, idle = false, raf = 0, last = 0, visible = true, dir = 1, box = null, t0 = performance.now();
    const wave = waveform(120);

    function resize() {
      const r = canvas.getBoundingClientRect(); if (!r.width || !r.height) return;
      dpr = Math.min(2, window.devicePixelRatio || 1); cw = r.width; ch = r.height;
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      const S = slot || { x: 0, y: 0, w: cw, h: ch };
      sc = Math.min(S.w / 166, (S.h * 0.95) / 142); ox = S.x + S.w / 2 - 32 * sc; oy = S.y + S.h * 0.97;
      box = null; draw(cur);
    }
    const X = (x) => ox + x * sc, Y = (y) => oy - y * sc;

    function flat(path, bbox, rimW, base) {
      const arm = base === o.arm;
      c.save(); path(); c.fillStyle = arm ? 'rgba(255,255,255,0.20)' : 'rgba(255,255,255,0.08)'; c.fill();
      c.lineWidth = 0.55; c.strokeStyle = arm ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.5)'; c.lineJoin = 'round'; c.stroke(); c.restore();
    }
    function part(path, bbox, rimW, base) { return flat(path, bbox, rimW, base); }
    function partOld(path, bbox, rimW, base) {
      // fill with the rim colour, then the dark body shifted down and left, which leaves a lit edge on the upper right
      c.save(); c.shadowColor = o.rim; c.shadowBlur = 16 * dpr * o.soft; c.fillStyle = o.rim; path(); c.fill(); c.restore();
      c.save(); path(); c.clip();
      c.fillStyle = o.rim; path(); c.fill();
      const r = rimW || 1.5; c.translate(-r, -r * 1.1);
      c.fillStyle = base || o.base; path(); c.fill();
      c.translate(r, r * 1.1);
      if (bbox) { const gr = c.createLinearGradient(bbox[2], bbox[1], bbox[0], bbox[3]); gr.addColorStop(0, 'rgba(198,255,0,0.16)'); gr.addColorStop(0.55, 'rgba(198,255,0,0)'); c.fillStyle = gr; path(); c.fill(); }
      c.restore();
    }
    const bb = (pts, pad) => { const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); return [Math.min.apply(0, xs) - pad, Math.min.apply(0, ys) - pad, Math.max.apply(0, xs) + pad, Math.max.apply(0, ys) + pad]; };

    function draw(P, dirHint) {
      if (!cw) return;
      const p = pose(P);
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cw, ch);
      // ambient light behind the lifter and a floor glow
      let g1 = c.createRadialGradient(X(35), Y(70), 0, X(35), Y(70), 130 * sc);
      g1.addColorStop(0, 'rgba(' + o.glow + ',' + (0.26 * o.soft).toFixed(3) + ')'); g1.addColorStop(1, 'rgba(' + o.glow + ',0)');
      c.fillStyle = g1; c.fillRect(0, 0, cw, ch);
      const fg = c.createLinearGradient(0, 0, cw, 0); fg.addColorStop(0, 'rgba(255,255,255,0)'); fg.addColorStop(0.5, 'rgba(255,255,255,0.2)'); fg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = fg; c.fillRect(0, oy, cw, 1.5);
      c.save(); c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,0.04)'; c.beginPath();
      const gs = 10 * sc;
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.beginPath();
      for (let k = 0; k <= 100; k += 10) { const tx = Math.round(X(k)) + 0.5; c.moveTo(tx, oy); c.lineTo(tx, oy + (k % 50 ? 6 : 11)); }
      c.stroke(); c.restore();
      const fg2 = c.createRadialGradient(X(40), oy, 0, X(40), oy, 120 * sc); fg2.addColorStop(0, 'rgba(' + o.glow + ',' + (0.22 * o.soft).toFixed(3) + ')'); fg2.addColorStop(1, 'rgba(' + o.glow + ',0)');
      c.save(); c.translate(0, oy); c.scale(1, 0.12); c.translate(0, -oy); c.fillStyle = fg2; c.fillRect(0, oy - 130 * sc, cw, 260 * sc); c.restore();

      // body, drawn in centimetres (y up)
      c.setTransform(dpr * sc, 0, 0, -dpr * sc, dpr * ox, dpr * oy);
      const rimW = 1.7;
      // bench
      [[-30, 5], [70, 5]].forEach((l) => part(() => rect(c, l[0], 0, l[1], L.bench - 6, 1.5), null, 1.2));
      part(() => rect(c, -46, L.bench - 8, 132, 8, 4), [-46, L.bench - 8, 86, L.bench], 1.4);
      // torso, hips and head
      const T0 = { x: p.S.x, y: p.S.y - 1.5 };
      part(() => cap(c, T0.x, T0.y, 12, p.H.x, p.H.y, 11), bb([T0, p.H], 13), rimW);
      part(() => { c.beginPath(); c.arc(p.H.x - 5, p.H.y - 1.5, 11, 0, TAU); }, null, rimW);
      part(() => cap(c, p.head.x + 8, p.head.y - 1, 4.6, p.S.x - 5, p.S.y - 2, 5.2), null, 1.1);
      part(() => { c.beginPath(); c.arc(p.head.x, p.head.y, 10.2, 0, TAU); }, null, rimW);
      // leg
      part(() => cap(c, p.H.x, p.H.y, 9, p.K.x, p.K.y, 6.8), bb([p.H, p.K], 9), rimW);
      part(() => cap(c, p.K.x, p.K.y, 6.4, p.A.x, p.A.y, 4.2), bb([p.K, p.A], 7), rimW);
      part(() => cap(c, p.heel.x, p.heel.y + 2, 3.2, p.toe.x, p.toe.y + 1.5, 3), bb([p.heel, p.toe], 4), 1.1);
      // arm
      const ARM = o.arm;
      part(() => cap(c, p.S.x, p.S.y, 6.4, p.E.x, p.E.y, 4.9), bb([p.S, p.E], 6), 2, ARM);
      part(() => cap(c, p.E.x, p.E.y, 4.9, p.W.x, p.W.y, 3.9), bb([p.E, p.W], 5), 2, ARM);
      part(() => { c.beginPath(); c.arc(p.W.x, p.W.y, 4.6, 0, TAU); }, null, 1.4, ARM);
      // plate seen end on, like a lens
      c.save();
      c.shadowColor = o.rim; c.shadowBlur = 26 * dpr * o.soft;
      const pg = c.createRadialGradient(p.W.x - 6, p.W.y + 7, 2, p.W.x, p.W.y, L.plate);
      pg.addColorStop(0, 'rgba(' + o.glow + ',0.3)'); pg.addColorStop(1, 'rgba(8,8,8,0.86)');
      c.fillStyle = pg; c.beginPath(); c.arc(p.W.x, p.W.y, L.plate, 0, TAU); c.fill(); c.restore();
      c.strokeStyle = o.rim; c.lineWidth = 1.5; c.beginPath(); c.arc(p.W.x, p.W.y, L.plate - 0.8, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 0.7; c.beginPath(); c.arc(p.W.x, p.W.y, 15, 0, TAU); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.22)'; c.beginPath(); c.arc(p.W.x, p.W.y, 9, 0, TAU); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.9)'; c.beginPath(); c.arc(p.W.x, p.W.y, 2.2, 0, TAU); c.fill();
      c.save(); c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1; c.beginPath(); c.arc(p.W.x, p.W.y, L.plate - 3, 0.35 * Math.PI, 0.85 * Math.PI); c.stroke(); c.restore();

      // the lens, in screen pixels
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const hs = o.hudScale, pt = (q) => [X(q.x), Y(q.y)];
      const dr = dirHint || dir;
      // bar trail
      c.save(); c.lineCap = 'round'; c.shadowColor = o.hud; c.shadowBlur = 12; c.lineWidth = 3 * hs;
      let prev = pt(p.W);
      for (let k = 1; k <= 16; k++) {
        const q = pose(P - dr * k * 0.014).W, xy = pt(q);
        c.strokeStyle = 'rgba(198,255,0,' + (0.8 * (1 - k / 17)).toFixed(2) + ')'; c.beginPath(); c.moveTo(prev[0], prev[1]); c.lineTo(xy[0], xy[1]); c.stroke(); prev = xy;
      }
      c.restore();
      // skeleton
      c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 1.7 * hs; c.strokeStyle = 'rgba(255,255,255,0.7)';
      [[p.S, p.E, p.W], [p.S, p.H, p.K, p.A, p.toe]].forEach((ch2) => { c.beginPath(); ch2.forEach((q, k) => { const xy = pt(q); if (k) c.lineTo(xy[0], xy[1]); else c.moveTo(xy[0], xy[1]); }); c.stroke(); });
      [p.S, p.E, p.W, p.H, p.K, p.A].forEach((q) => { const xy = pt(q); c.fillStyle = '#fff'; c.strokeStyle = '#0a0a0a'; c.lineWidth = 1.4; c.beginPath(); c.arc(xy[0], xy[1], 3.4 * hs, 0, TAU); c.fill(); c.stroke(); });
      c.restore();
      // bar marker
      const wp = pt(p.W);
      c.save(); c.strokeStyle = o.hud; c.lineWidth = 2.4 * hs; c.shadowColor = o.hud; c.shadowBlur = 14; c.beginPath(); c.arc(wp[0], wp[1], 8 * hs, 0, TAU); c.stroke(); c.restore();
      // elbow angle arc and label
      const ep = pt(p.E), a1 = Math.atan2(-(p.S.y - p.E.y), p.S.x - p.E.x), a2 = Math.atan2(-(p.W.y - p.E.y), p.W.x - p.E.x);
      c.save(); c.strokeStyle = o.hud; c.lineWidth = 2 * hs; c.beginPath();
      let da = a2 - a1; while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
      c.arc(ep[0], ep[1], 17 * hs, a1, a1 + da, da < 0); c.stroke(); c.restore();
      pill(c, Math.round(p.elbow) + '\u00B0', ep[0] + 26 * hs, ep[1] + 4 * hs, o.hud, hs);
      // fault call-out on the scripted rep
      if (p.rep === 1 && p.u > 0.6 && p.u < 0.98 && p.lift > 3) {
        const hp = pt(p.H), pulse = (performance.now() / 700) % 1;
        c.save(); c.strokeStyle = '#ff8a8a'; c.shadowColor = '#ff8a8a'; c.shadowBlur = 14; c.lineWidth = 2.6 * hs;
        c.beginPath(); c.arc(hp[0], hp[1], (13 + pulse * 9) * hs, 0, TAU); c.globalAlpha = 1 - pulse * 0.6; c.stroke(); c.restore();
        pill(c, 'Hips', hp[0] + 22 * hs, hp[1] - 26 * hs, '#ff8a8a', hs, true);
      }
      // tracking box locked on the lifter
      const ptsAll = [p.S, p.E, p.W, p.H, p.K, p.A, p.head].map(pt), r = L.plate * sc;
      let x0 = Math.min(wp[0] - r, ...ptsAll.map((q) => q[0])) - 18, x1 = Math.max(...ptsAll.map((q) => q[0] + 14), wp[0] + r) + 18, y0 = Math.min(wp[1] - r, ...ptsAll.map((q) => q[1])) - 16, y1 = Math.max(...ptsAll.map((q) => q[1])) + 22;
      const tg = [x0, y0, x1, y1];
      if (!box) box = [cw * 0.02, ch * 0.02, cw * 0.98, ch * 0.98];
      box = box.map((v, k) => v + (tg[k] - v) * 0.2);
      
      return p;
    }
    function pill(c2, text, x, y, col, hs, solid) {
      c2.save(); c2.font = '800 ' + Math.round(12 * hs) + 'px "Manrope",system-ui,sans-serif';
      const w = c2.measureText(text).width + 16 * hs, h2 = 22 * hs;
      c2.fillStyle = solid ? col : 'rgba(10,10,10,0.78)'; c2.beginPath(); c2.roundRect ? c2.roundRect(x, y - h2 / 2, w, h2, h2 / 2) : c2.rect(x, y - h2 / 2, w, h2); c2.fill();
      if (!solid) { c2.strokeStyle = col; c2.lineWidth = 1.2; c2.stroke(); }
      c2.fillStyle = solid ? '#0a0a0a' : '#fff'; c2.textBaseline = 'middle'; c2.fillText(text, x + 8 * hs, y + 0.5); c2.restore();
    }
    function corners(c2, x, y, w, h, len, lw, col) {
      c2.save(); c2.strokeStyle = col; c2.lineWidth = lw; c2.lineCap = 'round'; c2.lineJoin = 'round'; c2.shadowColor = col; c2.shadowBlur = 8;
      [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach((q) => { c2.beginPath(); c2.moveTo(q[0], q[1] + q[3] * len); c2.lineTo(q[0], q[1]); c2.lineTo(q[0] + q[2] * len, q[1]); c2.stroke(); });
      c2.restore();
    }

    function snapshot(P) {
      const p = pose(P), rep = p.rep, u = p.u;
      return {
        P, rep, u, reps: REPS, score: scoreAt(rep, u), elbow: Math.round(p.elbow), speed: speedAt(P), height: clamp((p.W.y - BOT.y) / (TOP.y - BOT.y), 0, 1),
        checks: CHECKS.map((k) => ({ id: k.id, label: k.label, state: u >= k.at ? status(rep, k) : 'wait' })),
        repScores: [0, 1, 2].map(repScore), lift: p.lift
      };
    }
    function frame(now) {
      raf = 0;
      if (!visible) return;
      const dt = Math.min(0.06, (now - last) / 1000 || 0.016); last = now;
      if (idle) target = ((now - t0) / 1000 / 5.2) % 1;
      const prevCur = cur;
      cur += (target - cur) * (reduce ? 1 : 1 - Math.pow(0.0005, dt));
      if (Math.abs(target - cur) < 0.0004) cur = target;
      const moved = cur - prevCur; if (Math.abs(moved) > 1e-5) dir = moved > 0 ? 1 : -1;
      draw(cur, dir);
      if (o.onUpdate) o.onUpdate(snapshot(cur));
      raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) start(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } }, { rootMargin: '120px' }) : null;
    if (io) io.observe(canvas);
    window.addEventListener('resize', resize);
    resize(); start();
    return {
      setTarget(P) { idle = false; target = clamp(P, 0, REPS); start(); },
      setSlot(r) { slot = r && r.w > 0 && r.h > 0 ? r : null; resize(); },
      setIdle(on) { idle = false; if (on) target = 0; start(); },
      resize, snapshot, waveform: wave, REPS, CHECKS,
      destroy() { if (raf) cancelAnimationFrame(raf); if (io) io.disconnect(); window.removeEventListener('resize', resize); }
    };
  }

  g.LiftMotion = { create, pose, scoreAt, repScore, REPS, CHECKS };
})(window);
