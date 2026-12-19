/* charts.js
 * Canvas charts: bar height and bar speed with a playhead (replay), and score history.
 * Past data draws bright, future data draws dim, and the playhead carries an emphasised dot.
 */
(function (global) {
  'use strict';
  const B = window.Brand;
  const C = { txt: B.color('txt'), mut: B.color('mut'), dim: B.color('dim'), grid: 'rgba(255,255,255,0.09)', band: 'rgba(255,255,255,0.04)', up: B.color('up'), down: B.color('down'), accent: B.color('accent'), bg: B.color('s1') };
  const FONT = '600 12px ' + window.BRAND.fonts.body;

  function niceCeil(v, steps) {
    steps = steps || [1, 2, 2.5, 5, 10];
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-6))));
    for (const s of steps) if (v <= s * mag) return s * mag;
    return 10 * mag;
  }
  function fit(canvas, cssH) {
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const w = Math.max(120, canvas.clientWidth || canvas.parentElement.clientWidth || 300);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.height = cssH + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h: cssH, dpr };
  }
  function offscreen(w, h, dpr) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, x };
  }

  /** Replay chart. kind: 'height' | 'speed'. */
  function timeChart(canvas, res, kind) {
    const H = kind === 'height' ? 128 : 112;
    const pad = { l: 34, r: 10, t: 16, b: 18 };
    const dur = res.ts[res.n - 1] || 1;
    let box, stat, dim, bright;
    const vals = kind === 'height' ? Array.from(res.sig, (v) => v - res.sigBase) : Array.from(res.vel, (v) => v / 100);
    const peak = Math.max.apply(null, vals.map(Math.abs).concat([0.01]));
    const ymax = kind === 'height' ? niceCeil(Math.max(peak, 10)) : niceCeil(Math.max(peak, 0.2), [1, 1.5, 2, 3, 5, 10]);
    const ymin = kind === 'height' ? 0 : -ymax;
    let X, Y;

    function paintStatic(x, w) {
      x.strokeStyle = C.grid; x.lineWidth = 1; x.font = FONT; x.fillStyle = C.mut;
      const lines = kind === 'height' ? [0, ymax] : [-ymax, 0, ymax];
      lines.forEach((v) => { const y = Math.round(Y(v)) + 0.5; x.beginPath(); x.moveTo(pad.l, y); x.lineTo(w - pad.r, y); x.stroke(); });
      x.textAlign = 'right'; x.textBaseline = 'middle';
      lines.forEach((v) => {
        const lab = kind === 'height' ? String(v) : (v === 0 ? '0' : (v > 0 ? '+' : '\u2212') + Math.abs(v));
        x.fillText(lab, pad.l - 6, Y(v));
      });
      x.textAlign = 'left'; x.textBaseline = 'alphabetic';
      x.fillText('0 s', pad.l, H - 4);
      x.textAlign = 'right'; x.fillText(dur.toFixed(1) + ' s', w - pad.r, H - 4);
      x.textAlign = 'left'; x.fillText(kind === 'speed' ? 'm/s' : 'cm', 2, 10);
      res.reps.forEach((rep, k) => {
        if (k % 2 === 0) { x.fillStyle = C.band; x.fillRect(X(rep.t0), pad.t, X(rep.t1) - X(rep.t0), H - pad.t - pad.b); }
        x.fillStyle = C.mut; x.textAlign = 'center'; x.fillText(String(rep.n), (X(rep.t0) + X(rep.t1)) / 2, pad.t - 3);
      });
    }
    function paint(x, w, alpha, past) {
      if (kind === 'height') {
        const col = past ? C.txt : C.dim;
        const g = x.createLinearGradient(0, pad.t, 0, H - pad.b);
        g.addColorStop(0, past ? 'rgba(255,255,255,0.20)' : 'rgba(150,150,150,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.beginPath(); x.moveTo(X(res.ts[0]), Y(0));
        for (let i = 0; i < res.n; i++) x.lineTo(X(res.ts[i]), Y(vals[i]));
        x.lineTo(X(res.ts[res.n - 1]), Y(0)); x.closePath(); x.fillStyle = g; x.fill();
        x.beginPath();
        for (let i = 0; i < res.n; i++) { const px = X(res.ts[i]), py = Y(vals[i]); if (i) x.lineTo(px, py); else x.moveTo(px, py); }
        x.strokeStyle = col; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
      } else {
        const zero = Y(0);
        const areas = [['up', C.up, (v) => v > 0], ['down', C.down, (v) => v < 0]];
        areas.forEach(([name, color, test]) => {
          x.save(); x.beginPath();
          if (name === 'up') x.rect(pad.l, pad.t, w - pad.l - pad.r, zero - pad.t); else x.rect(pad.l, zero, w - pad.l - pad.r, H - pad.b - zero);
          x.clip();
          x.beginPath(); x.moveTo(X(res.ts[0]), zero);
          for (let i = 0; i < res.n; i++) x.lineTo(X(res.ts[i]), Y(vals[i]));
          x.lineTo(X(res.ts[res.n - 1]), zero); x.closePath();
          x.globalAlpha = alpha * 0.55; x.fillStyle = color; x.fill();
          x.globalAlpha = alpha; x.lineWidth = 1.5; x.strokeStyle = color;
          x.beginPath(); for (let i = 0; i < res.n; i++) { const px = X(res.ts[i]), py = Y(vals[i]); if (i) x.lineTo(px, py); else x.moveTo(px, py); }
          x.stroke(); x.restore();
          void test;
        });
        x.strokeStyle = 'rgba(255,255,255,0.28)'; x.lineWidth = 1; x.beginPath(); x.moveTo(pad.l, Math.round(zero) + 0.5); x.lineTo(w - pad.r, Math.round(zero) + 0.5); x.stroke();
      }
    }

    function layout() {
      box = fit(canvas, H);
      X = (t) => pad.l + (t / dur) * (box.w - pad.l - pad.r);
      Y = (v) => pad.t + (1 - (v - ymin) / (ymax - ymin)) * (H - pad.t - pad.b);
      stat = offscreen(box.w, H, box.dpr); dim = offscreen(box.w, H, box.dpr); bright = offscreen(box.w, H, box.dpr);
      paintStatic(stat.x, box.w);
      paint(dim.x, box.w, 0.3, false);
      paint(bright.x, box.w, 1, true);
    }
    function draw(t) {
      if (!box) return;
      const x = box.ctx, px = X(Math.max(0, Math.min(dur, t)));
      x.clearRect(0, 0, box.w, H);
      x.drawImage(stat.c, 0, 0, box.w, H);
      x.drawImage(dim.c, 0, 0, box.w, H);
      x.save(); x.beginPath(); x.rect(0, 0, px, H); x.clip(); x.drawImage(bright.c, 0, 0, box.w, H); x.restore();
      // playhead
      x.strokeStyle = C.accent; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px, pad.t - 2); x.lineTo(px, H - pad.b); x.stroke();
      const i = Math.max(0, Math.min(res.n - 1, Math.round(t / res.dt)));
      const py = Y(vals[i]);
      x.fillStyle = C.bg; x.beginPath(); x.arc(px, py, 6, 0, 6.2832); x.fill();
      x.fillStyle = C.accent; x.beginPath(); x.arc(px, py, 4, 0, 6.2832); x.fill();
    }
    function timeAt(clientX) {
      const r = canvas.getBoundingClientRect();
      const f = (clientX - r.left - pad.l) / (r.width - pad.l - pad.r);
      return Math.max(0, Math.min(dur, f * dur));
    }
    return { layout, draw, timeAt };
  }

  /** Line chart of set score by saved date. points: [{ts, score}] oldest first. */
  function historyChart(canvas, points) {
    const H = 150, pad = { l: 34, r: 12, t: 12, b: 22 };
    const b = fit(canvas, H), x = b.ctx, w = b.w;
    x.clearRect(0, 0, w, H);
    x.font = FONT; x.fillStyle = C.mut; x.strokeStyle = C.grid; x.lineWidth = 1;
    const Y = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
    [0, 50, 100].forEach((v) => { const y = Math.round(Y(v)) + 0.5; x.beginPath(); x.moveTo(pad.l, y); x.lineTo(w - pad.r, y); x.stroke(); x.textAlign = 'right'; x.textBaseline = 'middle'; x.fillText(String(v), pad.l - 6, Y(v)); });
    if (!points.length) { x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('No saved sets for this lift yet', w / 2, H / 2); return; }
    const n = points.length;
    const X = (i) => n === 1 ? (pad.l + w - pad.r) / 2 : pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
    x.beginPath(); points.forEach((p, i) => { if (i) x.lineTo(X(i), Y(p.score)); else x.moveTo(X(i), Y(p.score)); });
    x.strokeStyle = C.txt; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
    points.forEach((p, i) => {
      const last = i === n - 1;
      x.fillStyle = C.bg; x.beginPath(); x.arc(X(i), Y(p.score), last ? 6 : 5, 0, 6.2832); x.fill();
      x.fillStyle = last ? C.accent : C.txt; x.beginPath(); x.arc(X(i), Y(p.score), last ? 4 : 3, 0, 6.2832); x.fill();
    });
    const last = points[n - 1];
    x.fillStyle = C.txt; x.font = '700 13px ' + window.BRAND.fonts.body; x.textAlign = n === 1 ? 'center' : 'right'; x.textBaseline = 'bottom';
    x.fillText(String(last.score), X(n - 1) + (n === 1 ? 0 : 0), Y(last.score) - 9);
    x.font = FONT; x.fillStyle = C.mut; x.textBaseline = 'alphabetic';
    const fmt = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    x.textAlign = 'left'; x.fillText(fmt(points[0].ts), pad.l, H - 5);
    if (n > 1) { x.textAlign = 'right'; x.fillText(fmt(last.ts), w - pad.r, H - 5); }
  }

  global.Charts = { timeChart, historyChart, colors: C };
})(window);
