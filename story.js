/* story.js
 * Renders the LensD Story video: the lifter's own clip in 9:16 with the lens overlay (tracking box, joints,
 * bar path, live angle), a live fix caption at the moment a fault happens, a score for every rep, and an end card
 * with the result and the LensD name. Frames are drawn to a canvas, encoded with WebCodecs (H.264) and written
 * to an MP4 with mp4-muxer. Everything runs on the device. Nothing is uploaded.
 */
(function (global) {
  'use strict';
  const B = window.Brand, BR = window.BRAND;
  const W = 1080, H = 1920, FPS = 30, END_S = 3.6, MAX_CLIP = 52, BITRATE = 6000000;
  const CODECS = ['avc1.64002A', 'avc1.640028', 'avc1.4D0028', 'avc1.42E028'];

  const dw = (s, w) => (s >= 200 ? 250 : s >= 90 ? 300 : (w && w < 700) ? 400 : 500);
  const DISP = (s, w) => dw(s, w) + ' ' + s + 'px ' + BR.fonts.disp;
  const BODY = (s, w) => (w || 500) + ' ' + s + 'px ' + BR.fonts.body;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (x) => 1 - Math.pow(1 - x, 3);
  const back = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  const SHORT = {
    bench: { depth: 'Depth', lockout: 'Lockout', forearm: 'Forearms', hips: 'Hips', control: 'Control' },
    squat: { depth: 'Depth', barpath: 'Bar path', heels: 'Heels', rise: 'Rise', control: 'Control' },
    deadlift: { lockout: 'Lockout', close: 'Bar close', rise: 'Rise', lean: 'Lean', control: 'Control' }
  };
  // where on the body each check is marked when it fails ('bar' is the bar marker)
  const JOINT = {
    bench: { depth: 'bar', lockout: 'E', forearm: 'W', hips: 'H', control: 'bar' },
    squat: { depth: 'H', barpath: 'bar', heels: 'HEEL', rise: 'H', control: 'bar' },
    deadlift: { lockout: 'H', close: 'bar', rise: 'H', lean: 'S', control: 'bar' }
  };
  const ANGLE_AT = { bench: 'E', squat: 'K', deadlift: 'H' };
  const BODY_PTS = ['S', 'E', 'W', 'H', 'K', 'A', 'HEEL', 'FOOT'];

  const colors = () => ({ txt: B.color('txt'), mut: B.color('mut'), accent: B.color('accent'), on: B.color('on-accent'), pass: B.color('good'), warn: B.color('warn'), fail: B.color('bad') });
  const scoreColor = (C, s) => (s >= 90 ? C.pass : s >= 75 ? C.warn : C.fail);
  const statusColor = (C, s) => (s === 'pass' ? C.pass : s === 'warn' ? C.warn : C.fail);

  function supported() { return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function' && !!window.Mp4Muxer; }
  async function pickCodec() {
    for (const codec of CODECS) {
      try { const r = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: BITRATE, framerate: FPS }); if (r && r.supported) return codec; } catch (e) {}
    }
    return null;
  }

  // ---------- drawing helpers ----------
  function rr(x, a, b, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function wrap(x, text, maxW, lineH, px, py, maxLines) {
    const words = String(text).split(' '); let line = '', y = py, n = 0;
    for (let k = 0; k < words.length; k++) {
      const test = line ? line + ' ' + words[k] : words[k];
      if (x.measureText(test).width > maxW && line) {
        n++;
        if (n >= maxLines) { x.fillText(line + (k < words.length ? '...' : ''), px, y); return y + lineH; }
        x.fillText(line, px, y); y += lineH; line = words[k];
      } else line = test;
    }
    if (line) { x.fillText(line, px, y); y += lineH; }
    return y;
  }
  function glass(x, a, b, w, h, r, strength) {
    const s = strength == null ? 1 : strength;
    x.save();
    x.shadowColor = 'rgba(19,6,7,' + (0.5 * s) + ')'; x.shadowBlur = 30; x.shadowOffsetY = 10;
    const g = x.createLinearGradient(0, b, 0, b + h); g.addColorStop(0, 'rgba(30,30,30,' + (0.78 * s) + ')'); g.addColorStop(1, 'rgba(14,14,14,' + (0.82 * s) + ')');
    x.fillStyle = g; rr(x, a, b, w, h, r); x.fill(); x.restore();
    x.save(); rr(x, a, b, w, h, r); x.clip();
    const top = x.createLinearGradient(0, b, 0, b + 3); top.addColorStop(0, 'rgba(255,255,255,0.5)'); top.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = top; x.fillRect(a, b, w, 3); x.restore();
    x.strokeStyle = 'rgba(255,255,255,0.24)'; x.lineWidth = 2; rr(x, a + 1, b + 1, w - 2, h - 2, r); x.stroke();
  }
  function mark(x, C, cx, cy, s) {
    x.save(); x.translate(cx - s / 2, cy - s / 2); x.scale(s / 32, s / 32);
    x.strokeStyle = C.txt; x.fillStyle = C.txt; x.lineWidth = 2.2;
    x.beginPath(); x.arc(16, 16, 13, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(12.5, 10); x.lineTo(12.5, 22); x.lineTo(15.7, 22); x.arc(15.7, 16, 6, Math.PI / 2, -Math.PI / 2, true); x.lineTo(12.5, 10); x.fill();
    x.fillStyle = C.accent; x.beginPath(); x.arc(23, 9.5, 1.9, 0, Math.PI * 2); x.fill();
    x.restore();
  }
  function wordmark(x, C, px, py, size) {
    x.font = DISP(size, 700); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    x.fillStyle = C.txt; x.fillText(BR.name[0], px, py);
    const w = x.measureText(BR.name[0]).width; x.fillStyle = C.accent; x.fillText(BR.name[1], px + w, py);
    return w + x.measureText(BR.name[1]).width;
  }
  function corners(x, bx, by, bw, bh, len, lw, color, glow) {
    x.save(); x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = lw; x.strokeStyle = color;
    if (glow) { x.shadowColor = color; x.shadowBlur = glow; }
    [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]].forEach((c) => {
      x.beginPath(); x.moveTo(c[0], c[1] + c[3] * len); x.lineTo(c[0], c[1]); x.lineTo(c[0] + c[2] * len, c[1]); x.stroke();
    });
    x.restore();
  }

  // ---------- one frame of the lifter's clip ----------
  function makeScene(o) {
    const r = o.res, cfg = r.cfg, C = colors(), reps = r.reps, lift = r.lift, M = r.side;
    const first = reps[0];
    const sc = Math.min(W / o.vw, H / o.vh), rw = o.vw * sc, rh = o.vh * sc;
    const rect = { x: (W - rw) / 2, y: (H - rh) / 2, w: rw, h: rh };
    const full = rect.w >= W - 1 && rect.h >= H - 1;
    const K = clamp(rect.w / 390, 1.4, 2.8);
    const bg = document.createElement('canvas'); bg.width = 54; bg.height = 96;
    const bgx = bg.getContext('2d');
    const st = { lastRep: 0, box: null, lastScore: null };
    const scored = (rep) => rep.checks.filter((c) => c.type === 'score');

    function drawBackground(g, v) {
      g.fillStyle = '#0b0304'; g.fillRect(0, 0, W, H);
      if (!full) {
        const va = o.vw / o.vh, ba = bg.width / bg.height;
        let sw = o.vw, sh = o.vh, sx = 0, sy = 0;
        if (va > ba) { sw = o.vh * ba; sx = (o.vw - sw) / 2; } else { sh = o.vw / ba; sy = (o.vh - sh) / 2; }
        try { bgx.drawImage(v, sx, sy, sw, sh, 0, 0, bg.width, bg.height); } catch (e) {}
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(bg, 0, 0, W, H);
        g.fillStyle = 'rgba(18,6,8,0.58)'; g.fillRect(0, 0, W, H);
      }
      try { g.drawImage(v, rect.x, rect.y, rect.w, rect.h); } catch (e) {}
    }

    function drawLens(g, i, tt, since) {
      const P = (name) => { const p = r.px(M[name], i); return [rect.x + p[0] / r.width * rect.w, rect.y + p[1] / r.height * rect.h]; };
      const barPt = () => [rect.x + r.bX[i] / r.width * rect.w, rect.y + r.bY[i] / r.height * rect.h];
      const sh = P('S');
      // reference line
      g.save(); g.setLineDash([14 * K / 2.8, 14 * K / 2.8]); g.lineWidth = 2 * K / 2.8 + 1; g.strokeStyle = 'rgba(255,255,255,0.38)'; g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = BODY(22 * K / 2.8 + 8, 600); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
      if (lift === 'bench') { g.beginPath(); g.moveTo(rect.x, sh[1]); g.lineTo(rect.x + rect.w, sh[1]); g.stroke(); g.setLineDash([]); g.fillText('shoulder line', rect.x + rect.w - 190 * K / 2.8, sh[1] - 12); }
      else { const mf = (P('HEEL')[0] + P('FOOT')[0]) / 2; g.beginPath(); g.moveTo(mf, rect.y); g.lineTo(mf, rect.y + rect.h); g.stroke(); g.setLineDash([]); g.fillText('mid-foot', mf + 12, rect.y + Math.max(80, rect.h - 440)); }
      g.restore();
      // bar trail
      const a = Math.max(0, i - 24);
      g.save(); g.lineCap = 'round'; g.lineWidth = 5.5 * K / 2.8 + 1.5; g.shadowColor = C.accent; g.shadowBlur = 16;
      for (let k = a + 1; k <= i; k++) {
        g.strokeStyle = B.rgba('accent', (0.12 + 0.88 * (k - a) / (i - a + 1)).toFixed(2));
        g.beginPath(); g.moveTo(rect.x + r.bX[k - 1] / r.width * rect.w, rect.y + r.bY[k - 1] / r.height * rect.h); g.lineTo(rect.x + r.bX[k] / r.width * rect.w, rect.y + r.bY[k] / r.height * rect.h); g.stroke();
      }
      g.restore();
      // skeleton
      g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,0.65)'; g.shadowBlur = 10; g.lineWidth = 2.7 * K; g.strokeStyle = 'rgba(255,255,255,0.94)';
      [['S', 'E', 'W'], ['S', 'H', 'K', 'A', 'FOOT'], ['A', 'HEEL', 'FOOT']].forEach((chain) => {
        g.beginPath(); chain.forEach((n, k) => { const p = P(n); if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke();
      });
      g.shadowBlur = 0; g.fillStyle = '#fff';
      BODY_PTS.forEach((n) => { const p = P(n); g.beginPath(); g.arc(p[0], p[1], 3.5 * K, 0, 6.2832); g.fill(); });
      g.restore();
      // bar marker
      const bp = barPt();
      g.save(); g.strokeStyle = C.accent; g.lineWidth = 3.2 * K; g.shadowColor = C.accent; g.shadowBlur = 18; g.beginPath(); g.arc(bp[0], bp[1], 9.5 * K, 0, 6.2832); g.stroke(); g.restore();
      // live angle
      if (r.live) {
        const p = P(ANGLE_AT[lift]), txt = Math.round(r.live[i][0]) + '\u00B0';
        g.font = BODY(14 * K, 800); const tw = g.measureText(txt).width + 22 * K / 2.8 * 1.4, ph = 24 * K;
        const px = clamp(p[0] + 16 * K, rect.x + 8, rect.x + rect.w - tw - 8), py = clamp(p[1] - 34 * K, rect.y + 8, rect.y + rect.h - ph - 8);
        g.fillStyle = 'rgba(18,6,8,0.72)'; rr(g, px, py, tw, ph, ph / 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2; rr(g, px, py, tw, ph, ph / 2); g.stroke();
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, px + tw / 2, py + ph / 2 + 1); g.textAlign = 'left';
      }
      // tracking box that locks onto the lifter
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      BODY_PTS.forEach((n) => { const p = P(n); x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
      x0 = Math.min(x0, bp[0]); x1 = Math.max(x1, bp[0]); y0 = Math.min(y0, bp[1]); y1 = Math.max(y1, bp[1]);
      const pad = 62 * K / 2.8 + 18;
      let tgt = [Math.max(rect.x + 18, x0 - pad), Math.max(rect.y + 18, y0 - pad), Math.min(rect.x + rect.w - 18, x1 + pad), Math.min(rect.y + rect.h - 18, y1 + pad)];
      if (tgt[2] - tgt[0] < 300) { const c = (tgt[0] + tgt[2]) / 2; tgt[0] = c - 150; tgt[2] = c + 150; }
      if (tgt[3] - tgt[1] < 300) { const c = (tgt[1] + tgt[3]) / 2; tgt[1] = c - 150; tgt[3] = c + 150; }
      if (!st.box) st.box = [rect.x + 24, rect.y + 24, rect.x + rect.w - 24, rect.y + rect.h - 24];
      st.box = st.box.map((v, k) => v + (tgt[k] - v) * 0.16);
      const bx = st.box;
      const lock = ease(clamp(since / 0.9, 0, 1));
      corners(g, bx[0], bx[1], bx[2] - bx[0], bx[3] - bx[1], 54 * K / 2.8 + 8, 6 * K / 2.8 + 1.5, B.rgba('accent', (0.35 + 0.65 * lock).toFixed(2)), 14);
      // intro scan line
      const su = (since - 0.1) / 1.2;
      if (su > 0 && su < 1) {
        const y = rect.y + rect.h * ease(su), gr = g.createLinearGradient(0, y - 150, 0, y);
        gr.addColorStop(0, 'rgba(247,103,1,0)'); gr.addColorStop(1, 'rgba(247,103,1,0.30)');
        g.save(); g.globalAlpha = Math.sin(Math.PI * su); g.fillStyle = gr; g.fillRect(rect.x, y - 150, rect.w, 150);
        g.fillStyle = C.accent; g.shadowColor = C.accent; g.shadowBlur = 24; g.fillRect(rect.x, y - 2, rect.w, 4); g.restore();
      }
      return { P, barPt };
    }

    function drawFault(g, env, rep, tt) {
      const live = rep.cues.filter((c) => c.id && tt >= c.t && tt < c.t + 2.1);
      live.forEach((c) => {
        const where = (JOINT[lift] || {})[c.id] || 'bar';
        const p = where === 'bar' ? env.barPt() : env.P(where);
        const col = c.level === 'bad' ? C.fail : C.warn, u = (tt - c.t) / 2.1;
        const pulse = (tt - c.t) * 3.2 % 1;
        g.save(); g.strokeStyle = col; g.lineWidth = 4 * K / 2.8 + 2; g.shadowColor = col; g.shadowBlur = 20;
        g.globalAlpha = clamp(1 - u * 0.4, 0, 1);
        g.beginPath(); g.arc(p[0], p[1], (30 + pulse * 22) * K / 2.8 + 10, 0, 6.2832); g.stroke();
        g.globalAlpha *= 0.55; g.beginPath(); g.arc(p[0], p[1], 24 * K / 2.8 + 8, 0, 6.2832); g.stroke();
        g.restore();
        const label = (SHORT[lift] || {})[c.id] || c.id, fs = 15 * K;
        g.font = BODY(fs, 800); const tw = g.measureText(label).width + 30, ph = fs + 22;
        const lx = clamp(p[0] + 40 * K / 2.8, rect.x + 8, rect.x + rect.w - tw - 8), ly = clamp(p[1] - 70 * K / 2.8 - ph, rect.y + 300, rect.y + rect.h - ph - 380);
        g.save(); g.globalAlpha = clamp(Math.min(1, (tt - c.t) / 0.15, (c.t + 2.1 - tt) / 0.3), 0, 1);
        g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(lx + 14, ly + ph / 2); g.stroke();
        g.fillStyle = col; rr(g, lx, ly, tw, ph, ph / 2); g.fill();
        g.fillStyle = '#120608'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(label, lx + 15, ly + ph / 2 + 1);
        g.restore();
      });
    }

    function drawHud(g, i, tt, rep, cur) {
      // top and bottom shading so the text always reads
      let gr = g.createLinearGradient(0, 0, 0, 470); gr.addColorStop(0, 'rgba(15,5,6,0.72)'); gr.addColorStop(1, 'rgba(15,5,6,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, 470);
      gr = g.createLinearGradient(0, 1180, 0, H); gr.addColorStop(0, 'rgba(15,5,6,0)'); gr.addColorStop(0.55, 'rgba(15,5,6,0.78)'); gr.addColorStop(1, 'rgba(15,5,6,0.92)');
      g.fillStyle = gr; g.fillRect(0, 1180, W, H - 1180);
      // brand chip
      glass(g, 48, 268, 318, 84, 42, 0.9);
      mark(g, C, 48 + 48, 310, 50);
      wordmark(g, C, 48 + 86, 324, 34);
      g.font = BODY(30, 700); g.fillStyle = C.txt; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillText(cfg.name, 52, 398);
      g.font = BODY(26, 600); g.fillStyle = 'rgba(255,246,246,0.72)';
      g.fillText('Rep ' + rep.n + ' of ' + reps.length + (o.meta && o.meta.loadKg ? ', ' + o.meta.loadKg + '\u00A0kg' : ''), 52, 436);
      // running score
      let show = null;
      if (tt >= first.t0) show = tt >= rep.t1 ? rep.score : Analysis.repScore(rep.checks, tt);
      if (show != null) {
        g.save(); g.textAlign = 'right'; g.shadowColor = scoreColor(C, show); g.shadowBlur = 26;
        g.font = DISP(112, 700); g.fillStyle = scoreColor(C, show); g.fillText(String(show), W - 48 - 96, 352);
        g.shadowBlur = 0; g.font = DISP(34, 600); g.fillStyle = 'rgba(255,246,246,0.7)'; g.fillText('/100', W - 48, 352);
        g.font = BODY(26, 600); g.fillText('Rep score', W - 48, 398); g.restore();
      }
      // checks row for the current rep
      const sc = scored(rep), n = sc.length, gap = 10, cw = (W - 96 - gap * (n - 1)) / n, cy = 1392, chh = 58;
      sc.forEach((c, k) => {
        const done = tt >= c.at && tt >= rep.t0, cx = 48 + k * (cw + gap);
        const pop = done ? 1 + 0.1 * Math.sin(Math.PI * clamp((tt - c.at) / 0.3, 0, 1)) : 1;
        const col = done ? statusColor(C, c.status) : 'rgba(255,246,246,0.4)';
        g.save(); g.translate(cx + cw / 2, cy + chh / 2); g.scale(pop, pop); g.translate(-cw / 2, -chh / 2);
        g.fillStyle = done ? 'rgba(27,10,12,0.82)' : 'rgba(255,255,255,0.1)'; rr(g, 0, 0, cw, chh, chh / 2); g.fill();
        g.strokeStyle = done ? col : 'rgba(255,255,255,0.2)'; g.lineWidth = 2.5; rr(g, 1, 1, cw - 2, chh - 2, chh / 2); g.stroke();
        g.fillStyle = col; g.beginPath(); g.arc(24, chh / 2, 8, 0, 6.2832); g.fill();
        g.font = BODY(25, 700); g.fillStyle = done ? '#fff' : 'rgba(255,246,246,0.62)'; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText((SHORT[lift] || {})[c.id] || c.label, 42, chh / 2 + 1);
        g.restore();
      });
      // caption card
      const ph = r.phase[i];
      let text, level = '', label;
      const done = rep.cues.filter((c) => c.t <= tt);
      if (tt < rep.t0) { text = cur === 0 && tt < first.t0 ? 'Lens locked on. Watch the form.' : 'Ready for rep ' + rep.n; label = 'LensD'; }
      else if (done.length && tt < rep.t1 + 1.0) { const c = done[done.length - 1]; text = c.text; level = c.level; label = 'Fix this'; }
      else if (tt >= rep.t1) { text = rep.cueGood || 'Clean rep'; level = 'good'; label = 'Rep ' + rep.n + ' scored ' + rep.score; }
      else { text = ph >= 0 ? cfg.phases[ph] : 'Rep ' + rep.n; label = 'Rep ' + rep.n + ' of ' + reps.length; }
      const bar = level === 'bad' ? C.fail : level === 'warn' ? C.warn : level === 'good' ? C.pass : C.accent;
      glass(g, 48, 1468, W - 96, 184, 44, 1);
      g.fillStyle = bar; rr(g, 78, 1498, 10, 124, 5); g.fill();
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.font = BODY(26, 700); g.fillStyle = bar; g.fillText(label, 112, 1534);
      g.font = BODY(40, 700); g.fillStyle = '#fff';
      wrap(g, text, W - 96 - 112 - 30, 48, 112, 1584, 2);
    }

    function drawToast(g, rep, tt) {
      const u = (tt - rep.t1) / 1.7;
      if (u < 0 || u > 1) return;
      const p = back(clamp(u / 0.16, 0, 1)), a = clamp(Math.min(1, (1 - u) / 0.2), 0, 1);
      const col = scoreColor(C, rep.score), cx = W / 2, cy = 520;
      g.save(); g.globalAlpha = a; g.translate(cx, cy); g.scale(0.6 + 0.4 * p, 0.6 + 0.4 * p);
      glass(g, -190, -96, 380, 192, 52, 1);
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.font = BODY(28, 700); g.fillStyle = 'rgba(255,246,246,0.78)'; g.fillText('Rep ' + rep.n + ' score', 0, -42);
      g.shadowColor = col; g.shadowBlur = 30; g.font = DISP(100, 700); g.fillStyle = col; g.fillText(String(rep.score), 0, 58);
      g.restore();
    }

    function frame(g, v, tt, since) {
      const i = clamp(Math.round(tt / r.dt), 0, r.n - 1);
      const ri = r.repAt[i]; if (ri >= 0) st.lastRep = ri;
      const cur = ri >= 0 ? ri : st.lastRep, rep = reps[cur];
      drawBackground(g, v);
      const env = drawLens(g, i, tt, since);
      drawFault(g, env, rep, tt);
      drawHud(g, i, tt, rep, cur);
      reps.forEach((rp) => drawToast(g, rp, tt));
    }

    // ---------- end card ----------
    function endCard(g, s) {
      const sum = r.summary, final = sum.score, col = scoreColor(C, final);
      const bgg = g.createLinearGradient(0, 0, 0, H); bgg.addColorStop(0, '#0b0304'); bgg.addColorStop(0.5, '#0f0809'); bgg.addColorStop(1, '#170b0d');
      g.fillStyle = bgg; g.fillRect(0, 0, W, H);
      let rg = g.createRadialGradient(W - 60, 120, 0, W - 60, 120, 900); rg.addColorStop(0, 'rgba(247,103,1,0.22)'); rg.addColorStop(1, 'rgba(247,103,1,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
      rg = g.createRadialGradient(40, 1500, 0, 40, 1500, 800); rg.addColorStop(0, 'rgba(247,103,1,0.16)'); rg.addColorStop(1, 'rgba(247,103,1,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
      const at = (d, len) => ease(clamp((s - d) / (len || 0.5), 0, 1));
      const rise = (d, fn) => { const a = at(d); g.save(); g.globalAlpha = a; g.translate(0, (1 - a) * 28); fn(); g.restore(); };

      rise(0, () => {
        mark(g, C, 48 + 62, 296, 124); wordmark(g, C, 48 + 156, 336, 108);
        g.font = BODY(32, 600); g.fillStyle = 'rgba(255,246,246,0.7)'; g.textAlign = 'left'; g.fillText('by ' + BR.coachName, 48 + 158, 398);
      });
      rise(0.1, () => {
        g.font = DISP(66, 600); g.fillStyle = C.txt; g.textAlign = 'left'; g.fillText(cfg.name, 48, 540);
        g.font = BODY(30, 600); g.fillStyle = 'rgba(255,246,246,0.72)';
        g.fillText([sum.reps + (sum.reps === 1 ? ' rep' : ' reps'), o.meta && o.meta.loadKg ? o.meta.loadKg + '\u00A0kg' : null, 'side view'].filter(Boolean).join(', '), 48, 590);
      });
      const cnt = Math.round(final * ease(clamp((s - 0.2) / 1.1, 0, 1)));
      rise(0.2, () => {
        g.save(); g.shadowColor = col; g.shadowBlur = 50; g.font = DISP(290, 700); g.fillStyle = col; g.textAlign = 'left'; g.fillText(String(cnt), 48, 860); g.restore();
        g.font = DISP(290, 700); const sw = g.measureText(String(final)).width;
        g.font = DISP(52, 600); g.fillStyle = 'rgba(255,246,246,0.7)'; g.fillText('/100', 48 + sw + 18, 860);
      });
      rise(0.55, () => {
        const n = reps.length, gap = 12, tw = Math.min(152, (W - 96 - gap * (n - 1)) / n);
        reps.forEach((rep, k) => {
          const tx = 48 + k * (tw + gap), ty = 920;
          glass(g, tx, ty, tw, 142, 28, 0.9);
          g.font = BODY(21, 700); g.fillStyle = 'rgba(255,246,246,0.7)'; g.textAlign = 'left'; g.fillText('Rep ' + rep.n, tx + 18, ty + 38);
          g.font = DISP(44, 700); g.fillStyle = scoreColor(C, rep.score); g.fillText(String(rep.score), tx + 18, ty + 92);
          const sc = scored(rep), sw2 = (tw - 36 - 4 * (sc.length - 1)) / sc.length;
          sc.forEach((c, j) => { g.fillStyle = statusColor(C, c.status); rr(g, tx + 18 + j * (sw2 + 4), ty + 112, sw2, 8, 4); g.fill(); });
        });
      });
      rise(0.85, () => {
        const top = sum.topIssues[0];
        g.textAlign = 'left';
        if (!top) {
          g.font = BODY(30, 800); g.fillStyle = C.pass; g.fillText('Clean set', 48, 1150);
          g.font = BODY(34, 600); g.fillStyle = '#fff'; wrap(g, 'No form flags on any rep. Add load or reps and film it again to track progress.', W - 96, 44, 48, 1206, 3);
          return;
        }
        g.font = BODY(26, 800); g.fillStyle = C.accent; g.fillText('Fix this first', 48, 1136);
        g.fillStyle = top.worst === 'fail' ? C.fail : C.warn; rr(g, 48, 1166, 9, 92, 4.5); g.fill();
        g.font = BODY(44, 800); g.fillStyle = '#fff'; g.fillText(top.label, 76, 1204);
        g.font = BODY(29, 500); g.fillStyle = 'rgba(255,246,246,0.78)';
        wrap(g, top.cue + ' (' + top.count + ' of ' + sum.reps + ' reps)', W - 96 - 28, 38, 76, 1246, 2);
        if (o.fix && o.fix.drill) {
          g.font = BODY(28, 700); g.fillStyle = '#fff'; g.fillText('Try this', 48, 1362);
          g.font = BODY(28, 500); g.fillStyle = 'rgba(255,246,246,0.78)';
          wrap(g, o.fix.drill, W - 96, 38, 48, 1404, 3);
        }
      });
      rise(1.2, () => {
        const sy = 1490, ch = 134;
        const lg = g.createLinearGradient(0, sy, 0, sy + ch); lg.addColorStop(0, 'rgba(255,130,48,0.96)'); lg.addColorStop(1, 'rgba(247,103,1,0.92)');
        g.fillStyle = lg; rr(g, 48, sy, W - 96, ch, ch / 2); g.fill();
        g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.28)'; rr(g, 48, sy, W - 96, ch, ch / 2); g.stroke();
        g.fillStyle = '#0b0304'; g.textAlign = 'center'; g.font = DISP(46, 400); g.fillText('Check your form free on ' + BR.product, W / 2, sy + 62);
        g.font = DISP(27, 400); g.fillStyle = 'rgba(11,3,4,0.78)'; g.fillText((BR.siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')) + '/lensd', W / 2, sy + 106);
        g.textAlign = 'left';
      });
    }
    return { frame, endCard, rect };
  }

  // ---------- encode ----------
  function once(el, ev, ms) {
    return new Promise((resolve, reject) => {
      let done = false; const f = () => { if (done) return; done = true; clearTimeout(to); el.removeEventListener(ev, f); resolve(); };
      const to = setTimeout(() => { if (done) return; done = true; el.removeEventListener(ev, f); reject(new Error('timeout')); }, ms);
      el.addEventListener(ev, f);
    });
  }
  function seekTo(v, t) {
    return new Promise((resolve) => {
      t = Math.min(t, Math.max(0, v.duration - 0.001));
      if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) { resolve(); return; }
      let done = false;
      const f = () => { if (done) return; done = true; clearTimeout(to); v.removeEventListener('seeked', f); resolve(); };
      const to = setTimeout(f, 5000);
      v.addEventListener('seeked', f);
      v.currentTime = t;
    });
  }
  async function loadFonts() {
    try { await Promise.all([document.fonts.load(DISP(80, 700)), document.fonts.load(DISP(40, 600)), document.fonts.load(BODY(30, 500)), document.fonts.load(BODY(30, 600)), document.fonts.load(BODY(30, 700)), document.fonts.load(BODY(30, 800))]); } catch (e) {}
  }

  function plan(res) {
    const f = res.reps[0], l = res.reps[res.reps.length - 1], dur = res.ts[res.n - 1];
    const t0 = Math.max(0, f.t0 - 1.4); let t1 = Math.min(dur, l.t1 + 1.1);
    if (t1 - t0 > MAX_CLIP) t1 = t0 + MAX_CLIP;
    return { t0, t1, seconds: (t1 - t0) + END_S };
  }

  // o: { res, url, vw, vh, meta, fix: {drill}, onProgress(p, text), cancelled() }
  async function render(o) {
    if (!supported()) throw new Error('unsupported');
    const codec = await pickCodec();
    if (!codec) throw new Error('unsupported');
    await loadFonts();
    const cancelled = o.cancelled || (() => false), prog = o.onProgress || (() => {});
    const scene = makeScene(o), res = o.res;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d', { alpha: false });
    const last = document.createElement('canvas'); last.width = W; last.height = H; const lg = last.getContext('2d');

    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    v.style.cssText = 'position:fixed;left:-9999px;top:0;width:8px;height:8px;opacity:0.01;pointer-events:none';
    document.body.appendChild(v);

    let enc = null, failure = null;
    try {
      v.src = o.url;
      await once(v, 'loadeddata', 20000);
      const p = plan(res);
      p.t1 = Math.min(p.t1, v.duration);
      const clipN = Math.max(1, Math.round((p.t1 - p.t0) * FPS)), endN = Math.round(END_S * FPS), total = clipN + endN;
      const target = new Mp4Muxer.ArrayBufferTarget();
      const muxer = new Mp4Muxer.Muxer({ target, video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
      enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
      enc.configure({ codec, width: W, height: H, bitrate: BITRATE, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } });
      const t0 = performance.now();
      for (let n = 0; n < total; n++) {
        if (cancelled()) throw new Error('cancel');
        if (failure) throw failure;
        if (n < clipN) {
          const tt = p.t0 + n / FPS;
          await seekTo(v, tt);
          scene.frame(g, v, tt, n / FPS);
          if (n === clipN - 1) lg.drawImage(cv, 0, 0);
        } else {
          const s = (n - clipN) / FPS;
          scene.endCard(g, s);
          if (s < 0.4) { g.save(); g.globalAlpha = 1 - ease(s / 0.4); g.drawImage(last, 0, 0); g.restore(); }
        }
        const vf = new VideoFrame(cv, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: n % (FPS * 2) === 0 });
        vf.close();
        while (enc.encodeQueueSize > 6) { if (failure) throw failure; await new Promise((r) => setTimeout(r, 4)); }
        if (n % 4 === 0 || n === total - 1) {
          const per = (performance.now() - t0) / (n + 1), left = Math.max(0, Math.round(per * (total - n - 1) / 1000));
          prog((n + 1) / total, 'Frame ' + (n + 1) + ' of ' + total + (n > 20 ? ', about ' + left + ' s left' : ''));
          await tick();
        }
      }
      await enc.flush();
      if (failure) throw failure;
      muxer.finalize();
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const name = 'LensD-' + res.lift + '-' + (() => { const d = new Date(o.meta && o.meta.ts ? o.meta.ts : Date.now()), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })() + '.mp4';
      return { blob, name, seconds: total / FPS, codec };
    } finally {
      try { if (enc && enc.state !== 'closed') enc.close(); } catch (e) {}
      v.removeAttribute('src'); try { v.load(); } catch (e) {} v.remove();
    }
  }

  global.Story = { supported, render, plan, W, H, FPS };
})(window);
