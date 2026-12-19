/* report.js
 * Draws the shareable LensD report card for a graded set onto a canvas and returns a PNG blob.
 * Same look as the site: cobalt gradient, frosted glass tiles, a glossy lime call-to-action.
 */
(function (global) {
  'use strict';
  const B = window.Brand;
  const COL = { bg: B.color('bg'), txt: B.color('txt'), mut: B.color('mut'), accent: B.color('accent'), pass: B.color('good'), warn: B.color('warn'), fail: B.color('bad') };
  const DISP = '{w} {s}px ' + window.BRAND.fonts.disp;
  const BODY = '{w} {s}px ' + window.BRAND.fonts.body;
  const dw = (s, w) => (s >= 200 ? 250 : s >= 90 ? 300 : (w && w < 700) ? 400 : 500);
  const disp = (s, w) => DISP.replace('{s}', s).replace('{w}', dw(s, w));
  const body = (s, w) => BODY.replace('{s}', s).replace('{w}', w || 500);

  function rr(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function wrap(x, text, maxW, lineH, px, py, maxLines) {
    const words = text.split(' '); let line = '', y = py, n = 0;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (x.measureText(test).width > maxW && line) { x.fillText(line, px, y); y += lineH; line = w; if (++n >= maxLines) return y; }
      else line = test;
    }
    if (line) { x.fillText(line, px, y); y += lineH; }
    return y;
  }
  const scoreColor = (s) => (s >= 90 ? COL.pass : s >= 75 ? COL.warn : COL.fail);

  // a frosted glass panel: translucent fill, lit top edge, thin rim
  function glass(x, a, b, w, h, r) {
    x.save();
    x.shadowColor = 'rgba(19,6,7,0.55)'; x.shadowBlur = 36; x.shadowOffsetY = 14;
    const g = x.createLinearGradient(0, b, 0, b + h); g.addColorStop(0, 'rgba(255,255,255,0.17)'); g.addColorStop(1, 'rgba(255,255,255,0.05)');
    x.fillStyle = g; rr(x, a, b, w, h, r); x.fill(); x.restore();
    x.save(); rr(x, a, b, w, h, r); x.clip();
    const top = x.createLinearGradient(0, b, 0, b + 3); top.addColorStop(0, 'rgba(255,255,255,0.55)'); top.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = top; x.fillRect(a, b, w, 3); x.restore();
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 2; rr(x, a + 1, b + 1, w - 2, h - 2, r); x.stroke();
  }
  // the LensD mark: a lens ring, a D, and a glint
  function mark(x, cx, cy, s) {
    x.save(); x.translate(cx - s / 2, cy - s / 2); x.scale(s / 32, s / 32);
    x.strokeStyle = COL.txt; x.fillStyle = COL.txt; x.lineWidth = 2.2;
    x.beginPath(); x.arc(16, 16, 13, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(12.5, 10); x.lineTo(12.5, 22); x.lineTo(15.7, 22); x.arc(15.7, 16, 6, Math.PI / 2, -Math.PI / 2, true); x.lineTo(12.5, 10); x.fill();
    x.fillStyle = COL.accent; x.beginPath(); x.arc(23, 9.5, 1.9, 0, Math.PI * 2); x.fill();
    x.restore();
  }

  async function render(res, meta, brand) {
    try { await Promise.all([document.fonts.load(disp(80)), document.fonts.load(disp(40, 600)), document.fonts.load(body(30, 500)), document.fonts.load(body(30, 600)), document.fonts.load(body(30, 700)), document.fonts.load(body(30, 800))]); } catch (e) {}
    const W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d');
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b0304'); bg.addColorStop(0.5, '#0f0809'); bg.addColorStop(1, '#170b0d');
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    let rg = x.createRadialGradient(W - 80, -40, 0, W - 80, -40, 760); rg.addColorStop(0, 'rgba(247,103,1,0.22)'); rg.addColorStop(1, 'rgba(247,103,1,0)');
    x.fillStyle = rg; x.fillRect(0, 0, W, H);
    rg = x.createRadialGradient(-60, 120, 0, -60, 120, 560); rg.addColorStop(0, 'rgba(184,74,0,0.2)'); rg.addColorStop(1, 'rgba(184,74,0,0)');
    x.fillStyle = rg; x.fillRect(0, 0, W, H);

    // header
    x.textBaseline = 'alphabetic'; x.textAlign = 'left';
    mark(x, 64 + 38, 96, 76);
    x.font = disp(62); x.fillStyle = COL.txt; x.fillText(brand.name[0], 160, 118);
    const lw = x.measureText(brand.name[0]).width; x.fillStyle = COL.accent; x.fillText(brand.name[1], 160 + lw, 118);
    x.font = body(26, 600); x.fillStyle = COL.mut; x.textAlign = 'right';
    x.fillText(new Date(meta.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), W - 64, 114);
    x.textAlign = 'left';

    // lift + score
    x.font = disp(76, 600); x.fillStyle = COL.txt; x.fillText(res.cfg.name, 64, 262);
    x.font = body(30, 600); x.fillStyle = COL.mut;
    const sub = [res.summary.reps + (res.summary.reps === 1 ? ' rep' : ' reps'), meta.loadKg ? meta.loadKg + ' kg' : null, 'side view'].filter(Boolean).join(', ');
    x.fillText(sub, 64, 314);
    const sc = res.summary.score;
    x.save(); x.shadowColor = scoreColor(sc); x.shadowBlur = 50;
    x.font = disp(250); x.fillStyle = scoreColor(sc); x.fillText(String(sc), 64, 572); x.restore();
    x.font = disp(250); const sw = x.measureText(String(sc)).width;
    x.font = disp(54, 600); x.fillStyle = COL.mut; x.fillText('/100', 64 + sw + 16, 572);

    // rep tiles
    const reps = res.reps, n = reps.length, gap = 14, tw = Math.min(160, (W - 128 - gap * (n - 1)) / n);
    const startX = 64, ty = 624;
    reps.forEach((rep, i) => {
      const tx = startX + i * (tw + gap);
      glass(x, tx, ty, tw, 160, 28);
      x.font = body(22, 700); x.fillStyle = COL.mut; x.fillText('Rep ' + rep.n, tx + 20, ty + 42);
      x.font = disp(46); x.fillStyle = scoreColor(rep.score); x.fillText(String(rep.score), tx + 20, ty + 106);
      const scored = rep.checks.filter((k) => k.type === 'score'), sw2 = (tw - 40 - 4 * (scored.length - 1)) / scored.length;
      scored.forEach((k, j) => { x.fillStyle = k.status === 'pass' ? COL.pass : k.status === 'warn' ? COL.warn : COL.fail; rr(x, tx + 20 + j * (sw2 + 4), ty + 128, sw2, 8, 4); x.fill(); });
    });

    // stats
    const stats = [['Peak bar speed', res.summary.peakSpeed.toFixed(2), ' m/s'], ['Speed drop', String(res.summary.velLoss), '%'], ['Best rep', '#' + res.summary.bestRep, '']];
    const cw = (W - 128 - 2 * gap) / 3;
    stats.forEach((s, i) => {
      const sx = 64 + i * (cw + gap), sy = 824;
      glass(x, sx, sy, cw, 138, 28);
      x.font = body(22, 600); x.fillStyle = COL.mut; x.fillText(s[0], sx + 24, sy + 44);
      x.font = disp(38); x.fillStyle = COL.txt; x.fillText(s[1], sx + 24, sy + 104);
      if (s[2]) { const vw = x.measureText(s[1]).width; x.font = body(24, 700); x.fillStyle = COL.mut; x.fillText(s[2], sx + 24 + vw + 4, sy + 104); }
    });

    // fix next
    x.font = body(24, 700); x.fillStyle = COL.accent; x.fillText('Fix this first', 64, 1032);
    const issues = res.summary.topIssues.slice(0, 1);
    let y = 1080;
    if (!issues.length) {
      x.font = body(34, 700); x.fillStyle = COL.pass; x.fillText('Clean set. No form flags on any rep.', 64, y);
    } else {
      issues.forEach((it) => {
        x.fillStyle = it.worst === 'fail' ? COL.fail : COL.warn; rr(x, 64, y - 30, 8, 64, 4); x.fill();
        x.font = body(34, 800); x.fillStyle = COL.txt; x.fillText(it.label, 92, y);
        x.font = body(26, 500); x.fillStyle = COL.mut;
        y = wrap(x, it.cue + ' (' + it.count + ' of ' + res.summary.reps + ' reps)', W - 92 - 64, 36, 92, y + 40, 2) + 22;
      });
    }

    // footer
    x.font = body(19, 500); x.fillStyle = COL.mut; x.textAlign = 'left';
    x.fillText('Scaled to ' + res.heightCm + ' cm height. Angles in the camera plane. Bar speed estimated from body tracking.', 64, H - 28);
    // call to action: orange glass pill
    const sy = H - 160, ch = 88;
    const lg = x.createLinearGradient(0, sy, 0, sy + ch); lg.addColorStop(0, 'rgba(255,130,48,0.96)'); lg.addColorStop(1, 'rgba(247,103,1,0.92)');
    x.fillStyle = lg; rr(x, 64, sy, W - 128, ch, ch / 2); x.fill();
    x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,0.28)'; rr(x, 64, sy, W - 128, ch, ch / 2); x.stroke();
    x.fillStyle = '#0b0304'; x.textAlign = 'left'; x.font = disp(38, 400);
    x.fillText(brand.ctaLabel || 'Book a call', 108, sy + 56);
    x.textAlign = 'right'; x.font = disp(30, 400); x.fillStyle = 'rgba(11,3,4,0.78)'; x.fillText('WhatsApp ' + brand.whatsappShown, W - 108, sy + 55);
    x.textAlign = 'left';

    return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
  }
  global.Report = { render };
})(window);
