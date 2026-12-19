/* analysis.js
 * Turns per-frame pose landmarks into reps, form checks, bar speed and scores for bench, squat and deadlift.
 * Pure functions: no DOM. Runs in the browser and in Node (for tests).
 * All thresholds are coaching heuristics and live in the LIFTS table at the bottom of this file.
 */
(function (root) {
  'use strict';

  // ---------- small helpers ----------
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const DEG = 180 / Math.PI;
  function median(a) {
    if (!a.length) return 0;
    const s = Array.from(a).sort((p, q) => p - q);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function percentile(a, p) {
    if (!a.length) return 0;
    const s = Array.from(a).sort((x, y) => x - y);
    const idx = clamp(p * (s.length - 1), 0, s.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }
  function mean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function std(a) { const m = mean(a); let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return a.length ? Math.sqrt(s / a.length) : 0; }
  function argmax(a, i0, i1) { let b = i0; for (let i = i0; i <= i1; i++) if (a[i] > a[b]) b = i; return b; }
  function argmin(a, i0, i1) { let b = i0; for (let i = i0; i <= i1; i++) if (a[i] < a[b]) b = i; return b; }
  function gaussKernel(sigma) {
    const r = Math.max(1, Math.ceil(sigma * 3));
    const k = new Float64Array(2 * r + 1);
    let sum = 0;
    for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma)); sum += k[i + r]; }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    return k;
  }
  function smooth(a, sigma) {
    const n = a.length;
    if (!sigma || n < 3) return Float64Array.from(a);
    const k = gaussKernel(sigma), r = (k.length - 1) >> 1;
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += a[clamp(i + j, 0, n - 1)] * k[j + r];
      out[i] = s;
    }
    return out;
  }
  // angle at b (degrees) formed by points a-b-c, in pixel space
  function angleAt(a, b, c) {
    const v1x = a[0] - b[0], v1y = a[1] - b[1], v2x = c[0] - b[0], v2y = c[1] - b[1];
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (d < 1e-9) return 0;
    return Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * DEG;
  }
  // signed angle of the vector a->b from straight up, degrees; positive leans toward +x (image right)
  function fromVertical(a, b) { return Math.atan2(b[0] - a[0], -(b[1] - a[1])) * DEG; }

  // ---------- landmark map ----------
  const SIDES = {
    L: { S: 11, E: 13, W: 15, H: 23, K: 25, A: 27, HEEL: 29, FOOT: 31, EAR: 7 },
    R: { S: 12, E: 14, W: 16, H: 24, K: 26, A: 28, HEEL: 30, FOOT: 32, EAR: 8 }
  };
  // fraction of standing height (Drillis and Contini segment ratios)
  const SEGMENTS = [['S', 'H', 0.288], ['H', 'K', 0.245], ['K', 'A', 0.246], ['S', 'E', 0.186], ['E', 'W', 0.146]];

  // ---------- gap filling ----------
  function fillChannel(x, y, v, minVis) {
    const n = x.length;
    const ok = new Uint8Array(n);
    let any = false;
    for (let i = 0; i < n; i++) { ok[i] = v[i] >= minVis ? 1 : 0; if (ok[i]) any = true; }
    if (!any) return;
    let first = 0; while (!ok[first]) first++;
    for (let i = 0; i < first; i++) { x[i] = x[first]; y[i] = y[first]; }
    let prev = first;
    for (let i = first + 1; i < n; i++) {
      if (ok[i]) {
        if (i - prev > 1) {
          for (let j = prev + 1; j < i; j++) {
            const f = (j - prev) / (i - prev);
            x[j] = x[prev] + (x[i] - x[prev]) * f;
            y[j] = y[prev] + (y[i] - y[prev]) * f;
          }
        }
        prev = i;
      }
    }
    for (let i = prev + 1; i < n; i++) { x[i] = x[prev]; y[i] = y[prev]; }
  }

  // ---------- rep detection ----------
  // alternating peaks and valleys using a prominence threshold
  function zigzag(s, minProm) {
    const n = s.length, ext = [];
    let mode = 0, maxI = 0, minI = 0;
    for (let i = 0; i < n; i++) {
      if (s[i] > s[maxI]) maxI = i;
      if (s[i] < s[minI]) minI = i;
      if (mode === 0) {
        if (maxI < i && s[maxI] - s[i] >= minProm) { ext.push({ i: maxI, type: 'peak' }); mode = -1; minI = i; }
        else if (minI < i && s[i] - s[minI] >= minProm) { ext.push({ i: minI, type: 'valley' }); mode = 1; maxI = i; }
      } else if (mode === -1) {
        if (s[i] < s[minI]) minI = i;
        if (s[i] - s[minI] >= minProm) { ext.push({ i: minI, type: 'valley' }); mode = 1; maxI = i; }
      } else {
        if (s[i] > s[maxI]) maxI = i;
        if (s[maxI] - s[i] >= minProm) { ext.push({ i: maxI, type: 'peak' }); mode = -1; minI = i; }
      }
    }
    // a final peak that the series ends on
    if (mode === 1) {
      const lastValley = ext.length ? ext[ext.length - 1] : null;
      if (lastValley && lastValley.type === 'valley' && s[maxI] - s[lastValley.i] >= minProm) ext.push({ i: maxI, type: 'peak' });
    }
    return ext;
  }

  // Typical size of one rep. The 5-95 percentile range is inflated when the clip also holds a
  // rack, a step off the bench or a walk-out, so rep size is taken from the swings in the signal.
  function repRange(sig, R0) {
    const e = zigzag(sig, 0.2 * R0);
    const amps = [];
    for (let j = 1; j < e.length; j++) amps.push(Math.abs(sig[e[j].i] - sig[e[j - 1].i]));
    if (amps.length < 2) return R0;
    return Math.min(R0, median(amps));
  }

  function detectReps(sig, R, centered, dt, minDur) {
    const n = sig.length;
    const ext = zigzag(sig, 0.4 * R);
    const reps = [];
    if (centered === 'valley') {
      for (let j = 0; j < ext.length; j++) {
        if (ext[j].type !== 'valley') continue;
        const v = ext[j].i;
        let p0 = j > 0 && ext[j - 1].type === 'peak' ? ext[j - 1].i : -1;
        let p1 = j + 1 < ext.length && ext[j + 1].type === 'peak' ? ext[j + 1].i : -1;
        if (p0 < 0) { p0 = argmax(sig, 0, v); if (sig[p0] - sig[v] < 0.6 * R) continue; }
        if (p1 < 0) { p1 = argmax(sig, v, n - 1); if (sig[p1] - sig[v] < 0.6 * R) continue; }
        if ((p1 - p0) * dt < minDur) continue;
        reps.push({ i0: p0, ib: v, i1: p1 });
      }
    } else {
      for (let j = 0; j < ext.length; j++) {
        if (ext[j].type !== 'peak') continue;
        const p = ext[j].i;
        let v0 = j > 0 && ext[j - 1].type === 'valley' ? ext[j - 1].i : -1;
        let v1 = j + 1 < ext.length && ext[j + 1].type === 'valley' ? ext[j + 1].i : -1;
        if (v0 < 0) { v0 = argmin(sig, 0, p); if (sig[p] - sig[v0] < 0.6 * R) continue; }
        if (v1 < 0) { v1 = argmin(sig, p, n - 1); if (sig[p] - sig[v1] < 0.6 * R) continue; }
        if ((v1 - v0) * dt < minDur) continue;
        reps.push({ i0: v0, ib: p, i1: v1 });
      }
    }
    return reps;
  }

  // ---------- check evaluation ----------
  // status: 'pass' | 'warn' | 'fail' | 'info'
  function grade(value, passMax, warnMax, higherIsBetter) {
    if (higherIsBetter) return value >= passMax ? 'pass' : value >= warnMax ? 'warn' : 'fail';
    return value <= passMax ? 'pass' : value <= warnMax ? 'warn' : 'fail';
  }
  const PENALTY = { pass: 0, warn: 0.25, fail: 0.75, info: 0 };
  function repScore(checks, revealT) {
    let s = 100;
    for (const c of checks) {
      if (c.type !== 'score') continue;
      if (revealT != null && c.at > revealT) continue;
      s -= c.weight * PENALTY[c.status];
    }
    return Math.round(clamp(s, 0, 100));
  }

  // how much faster the hips rise than the shoulders between two frames (1 = together)
  function riseRatio(ctx, ia, ib) {
    const hip = ctx.hipUp[ib] - ctx.hipUp[ia], sh = ctx.shUp[ib] - ctx.shUp[ia];
    if (sh > 1.5) return Math.max(0, hip) / sh;
    return hip > 3 ? 4 : 1;
  }
  const fx = (v) => f1(v) + '\u00D7';

  // ---------- main ----------
  function analyze(input) {
    const lift = input.lift, cfg = LIFTS[lift];
    if (!cfg) throw new Error('Unknown lift: ' + lift);
    const frames = input.frames, n = frames.length;
    const W = input.width, Hh = input.height, heightCm = input.heightCm || 175;
    if (n < 20) return { ok: false, error: 'The clip is too short to analyse. Record at least 5 seconds.' };

    const ts = new Float64Array(n);
    for (let i = 0; i < n; i++) ts[i] = frames[i].t;
    const dts = []; for (let i = 1; i < n; i++) dts.push(ts[i] - ts[i - 1]);
    const dt = median(dts) || 1 / 15;

    // channels in pixels
    const X = [], Y = [], V = [];
    for (let k = 0; k < 33; k++) { X.push(new Float64Array(n)); Y.push(new Float64Array(n)); V.push(new Float64Array(n)); }
    let detected = 0;
    for (let i = 0; i < n; i++) {
      const lm = frames[i].lm;
      if (lm) detected++;
      for (let k = 0; k < 33; k++) {
        if (lm) { X[k][i] = lm[k][0] * W; Y[k][i] = lm[k][1] * Hh; V[k][i] = lm[k][3]; }
      }
    }
    if (detected < n * 0.5) return { ok: false, error: 'No person found in most of the clip. Film from the side with the whole body in frame.' };
    for (let k = 0; k < 33; k++) fillChannel(X[k], Y[k], V[k], 0.3);

    const sigmaPose = input.smoothSigma || 1.3;
    const SX = [], SY = [];
    for (let k = 0; k < 33; k++) { SX.push(smooth(X[k], sigmaPose)); SY.push(smooth(Y[k], sigmaPose)); }

    // choose the side facing the camera
    const sideScore = (s) => {
      const m = SIDES[s]; let t = 0;
      for (const j of ['S', 'E', 'W', 'H', 'K', 'A']) t += mean(V[m[j]]);
      return t / 6;
    };
    const sideKey = sideScore('L') >= sideScore('R') ? 'L' : 'R';
    const M = SIDES[sideKey];
    const trackQuality = Math.round(100 * sideScore(sideKey));

    // facing direction from nose vs hip, +1 = facing image right
    const dirs = [];
    for (let i = 0; i < n; i += 2) dirs.push(SX[0][i] - SX[M.H][i]);
    const dir = median(dirs) >= 0 ? 1 : -1;

    // scale: pixels per centimetre from body segment lengths
    const ratios = [];
    for (const [a, b, frac] of SEGMENTS) {
      const lens = [];
      for (let i = 0; i < n; i++) {
        if (V[M[a]][i] < 0.5 || V[M[b]][i] < 0.5) continue;
        lens.push(Math.hypot(SX[M[a]][i] - SX[M[b]][i], SY[M[a]][i] - SY[M[b]][i]));
      }
      if (lens.length > 5) ratios.push(percentile(lens, 0.9) / (frac * heightCm));
    }
    if (ratios.length < 2) return { ok: false, error: 'Could not see enough of the body to measure. Film from the side with the whole body in frame.' };
    const scale = median(ratios); // px per cm

    // front-on warning: shoulder width relative to torso length
    const torsoPx = [], shW = [];
    for (let i = 0; i < n; i += 3) {
      torsoPx.push(Math.hypot(SX[M.S][i] - SX[M.H][i], SY[M.S][i] - SY[M.H][i]));
      shW.push(Math.abs(SX[11][i] - SX[12][i]));
    }
    const widthRatio = median(shW) / Math.max(1, median(torsoPx));
    const notes = [];
    if (widthRatio > 0.55) notes.push('The camera looks front-on or angled. Film from the side for accurate angles.');
    if (trackQuality < 60) notes.push('Tracking confidence is low. Use brighter light and keep the full body in frame.');

    const pt = (k, i) => [SX[k][i], SY[k][i]];
    const up = (px) => -px / scale; // image y (px) to height in cm

    // bar proxy
    const barX = new Float64Array(n), barY = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (cfg.bar === 'shoulder') { barX[i] = SX[M.S][i]; barY[i] = SY[M.S][i]; }
      else { barX[i] = SX[M.W][i]; barY[i] = SY[M.W][i]; } // the wrist on the camera-facing side
    }
    const bX = smooth(barX, 1.0), bY = smooth(barY, 1.0);

    // primary signal (cm, up is positive)
    const sig = new Float64Array(n);
    for (let i = 0; i < n; i++) sig[i] = cfg.signal === 'aboveShoulder' ? (SY[M.S][i] - bY[i]) / scale : up(bY[i]);
    const sigS = smooth(sig, 1.2);
    const R = percentile(sigS, 0.95) - percentile(sigS, 0.05);
    if (R < cfg.minRange) {
      return { ok: false, error: 'No clear reps found. The bar moved only ' + Math.round(R) + ' cm. Check the lift selection and film from the side.', notes };
    }

    // velocity (cm/s), positive = upward
    const vel = new Float64Array(n);
    const sv = smooth(sig, 1.6);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      vel[i] = (sv[b] - sv[a]) / ((b - a) * dt);
    }

    // joint angles and per-frame live values
    const elbow = new Float64Array(n), knee = new Float64Array(n), hipAng = new Float64Array(n);
    const forearmV = new Float64Array(n), torsoV = new Float64Array(n);
    const hipUp = new Float64Array(n), kneeUp = new Float64Array(n), shUp = new Float64Array(n), pitch = new Float64Array(n);
    const midFootX = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const S = pt(M.S, i), E = pt(M.E, i), Wr = pt(M.W, i), H = pt(M.H, i), K = pt(M.K, i), A = pt(M.A, i);
      elbow[i] = angleAt(S, E, Wr);
      knee[i] = angleAt(H, K, A);
      hipAng[i] = angleAt(S, H, K);
      forearmV[i] = Math.abs(fromVertical(E, Wr)); if (forearmV[i] > 90) forearmV[i] = 180 - forearmV[i];
      torsoV[i] = fromVertical(H, S); // signed
      hipUp[i] = up(H[1]); kneeUp[i] = up(K[1]); shUp[i] = up(S[1]);
      pitch[i] = (SY[M.FOOT][i] - SY[M.HEEL][i]) / scale; // heel above toe in cm, positive when heel is raised
      midFootX[i] = (SX[M.HEEL][i] + SX[M.FOOT][i]) / 2;
    }
    const torsoLean = new Float64Array(n); // degrees from vertical, positive = leaning in the facing direction
    for (let i = 0; i < n; i++) torsoLean[i] = torsoV[i] * dir;

    const ctx = { n, dt, ts, scale, dir, R, sig: sigS, vel, elbow, knee, hipAng, forearmV, torsoLean, hipUp, kneeUp, shUp, pitch, midFootX, bX, bY, SX, SY, M, up, pt };

    // reps
    const rawReps = detectReps(sigS, repRange(sigS, R), cfg.centered, dt, cfg.minRepSeconds);
    if (!rawReps.length) {
      return { ok: false, error: 'No complete reps found. Make sure the clip shows full reps from the side.', notes };
    }
    const reps = [];
    rawReps.forEach((rr, idx) => {
      const rep = cfg.buildRep(ctx, rr, idx);
      reps.push(rep);
    });
    // peak concentric speed relative to rep 1
    const v1 = reps[0].peakUp || 1e-6;
    reps.forEach((rep, ri) => {
      rep.speedVsFirst = Math.round(100 * (rep.peakUp / v1 - 1));
      const last = rep.numbers[rep.numbers.length - 1];
      last.value = ri === 0 ? 'baseline' : (rep.speedVsFirst > 0 ? '+' : '') + rep.speedVsFirst + '%';
    });

    // per-frame phase and rep index
    const phase = new Int8Array(n).fill(-1), repAt = new Int16Array(n).fill(-1);
    reps.forEach((rep, ri) => {
      for (let i = rep.i0; i <= rep.i1; i++) { repAt[i] = ri; phase[i] = cfg.phaseAt(ctx, rep, i); }
    });

    // live panel values per frame
    const live = cfg.liveAt ? new Array(n) : null;
    const globalHipBase = percentile(hipUp, 0.05);
    if (live) for (let i = 0; i < n; i++) {
      const ri = repAt[i];
      live[i] = cfg.liveAt(ctx, i, { hipBase: ri >= 0 && reps[ri].hipBase != null ? reps[ri].hipBase : globalHipBase });
    }

    // set summary
    const scores = reps.map((r) => r.score);
    const peakSpeeds = reps.map((r) => r.peakUp);
    const velLoss = reps.length > 1 ? Math.max(0, Math.round(100 * (1 - peakSpeeds[reps.length - 1] / peakSpeeds[0]))) : 0;
    const issues = {};
    reps.forEach((rep) => rep.checks.forEach((c) => {
      if (c.type !== 'score' || c.status === 'pass') return;
      const o = issues[c.id] || (issues[c.id] = { id: c.id, label: c.label, count: 0, weight: 0, worst: 'warn', cue: c.cue, reps: [] });
      o.count++; o.weight += c.weight * PENALTY[c.status]; o.reps.push(rep.n);
      if (c.status === 'fail') o.worst = 'fail';
    }));
    const topIssues = Object.values(issues).sort((a, b) => b.weight - a.weight);
    const setScore = Math.round(mean(scores));
    const consistency = Math.round(clamp(100 - 4 * std(reps.map((r) => r.metricDepth)), 0, 100));

    return {
      ok: true, lift, cfg: { name: cfg.name, phases: cfg.phases, liveLabels: cfg.liveLabels, checkDefs: cfg.checkDefs.map((c) => ({ id: c.id, label: c.label, type: c.type })), barLabel: cfg.barLabel },
      n, dt, fps: 1 / dt, scale, dir, sideKey, side: M, width: W, height: Hh, heightCm, trackQuality, notes,
      reps, repAt, phase, live, sig: sigS, vel, ts, bX, bY, R,
      sigBase: percentile(sigS, 0.02),
      summary: { score: setScore, reps: reps.length, velLoss, consistency, bestRep: scores.indexOf(Math.max.apply(null, scores)) + 1, worstRep: scores.indexOf(Math.min.apply(null, scores)) + 1, topIssues, peakSpeed: Math.max.apply(null, peakSpeeds) },
      px: (k, i) => [SX[k][i], SY[k][i]]
    };
  }

  // ---------- lift definitions ----------
  function bandIdx(s, i0, i1, level, fromEnd) {
    // first index (or last, if fromEnd) in [i0,i1] where s >= level
    if (fromEnd) { for (let i = i1; i >= i0; i--) if (s[i] >= level) return i; return i0; }
    for (let i = i0; i <= i1; i++) if (s[i] >= level) return i;
    return i1;
  }
  function makeCheck(def, value, extra) {
    const status = def.type === 'info' ? 'info' : def.grade(value);
    const c = { id: def.id, label: def.label, type: def.type, weight: def.weight || 0, value, status, at: extra.at, display: def.fmt(value) };
    if (status !== 'pass' && status !== 'info') c.cue = def.cue(value);
    return c;
  }
  function finishRep(ctx, rep, defs, values, ats, cfg) {
    rep.checks = defs.map((d) => makeCheck(d, values[d.id], { at: ats[d.id] }));
    rep.score = repScore(rep.checks);
    rep.cues = [];
    rep.checks.forEach((c) => {
      if (c.type === 'score' && c.status !== 'pass') rep.cues.push({ t: c.at, id: c.id, text: c.cue, level: c.status === 'fail' ? 'bad' : 'warn' });
    });
    rep.cues.sort((a, b) => a.t - b.t);
    rep.cueGood = cfg.goodCue;
    return rep;
  }
  function baseRep(ctx, rr, idx) {
    const t = ctx.ts;
    return { n: idx + 1, i0: rr.i0, ib: rr.ib, i1: rr.i1, t0: t[rr.i0], tb: t[rr.ib], t1: t[rr.i1] };
  }
  const f1 = (v) => (Math.round(v * 10) / 10).toString();
  const fdeg = (v) => Math.round(v) + '\u00B0';
  const fcm = (v) => f1(v) + ' cm';
  const fsec = (v) => f1(v) + ' s';

  // ----- bench press -----
  const BENCH_DEFS = [
    { id: 'depth', label: 'Depth', type: 'score', weight: 25, grade: (v) => grade(v, 95, 110, false), fmt: fdeg, cue: (v) => 'Lower deeper. The elbow only reached ' + fdeg(v) + ' at the bottom.' },
    { id: 'lockout', label: 'Full lockout', type: 'score', weight: 20, grade: (v) => grade(v, 165, 155, true), fmt: fdeg, cue: (v) => 'Lock out fully. The elbow reached ' + fdeg(v) + ' at the top.' },
    { id: 'forearm', label: 'Forearms vertical at the bottom', type: 'score', weight: 15, grade: (v) => grade(v, 10, 18, false), fmt: fdeg, cue: (v) => 'Stack the wrist over the elbow. The forearm is ' + fdeg(v) + ' off vertical at the bottom.' },
    { id: 'hips', label: 'Hips stay down', type: 'score', weight: 20, grade: (v) => grade(v, 2.5, 5, false), fmt: fcm, cue: (v) => 'Keep the hips on the bench. They rose ' + fcm(v) + '.' },
    { id: 'control', label: 'Lowering control', type: 'score', weight: 20, grade: (v) => grade(v, 1.2, 0.8, true), fmt: fsec, cue: (v) => 'Lower slower. ' + fsec(v) + ' down, aim for 1.5 s.' },
    { id: 'pause', label: 'Pause on the chest', type: 'info', fmt: fsec },
    { id: 'press', label: 'Press time', type: 'info', fmt: fsec }
  ];
  function benchBuild(ctx, rr, idx) {
    const { sig, dt, ts, R } = ctx;
    const rep = baseRep(ctx, rr, idx);
    const topBand = 0.08 * R, pauseBand = Math.max(1.5, 0.04 * R);
    const bottom = sig[rr.ib];
    // lowering: from leaving the top to first reaching the bottom band
    const lowStart = bandIdx(sig, rr.i0, rr.ib, sig[rr.i0] - topBand, true);
    let lowEnd = rr.ib; for (let i = lowStart; i <= rr.ib; i++) if (sig[i] <= bottom + pauseBand) { lowEnd = i; break; }
    let pa = rr.ib, pb = rr.ib;
    while (pa > rr.i0 && sig[pa - 1] <= bottom + pauseBand) pa--;
    while (pb < rr.i1 && sig[pb + 1] <= bottom + pauseBand) pb++;
    const pressEnd = bandIdx(sig, pb, rr.i1, sig[rr.i1] - topBand, false);
    // hips rest on the bench at the top of the rep: use the lower of the start and end hip heights as the baseline
    const med3 = (a, b) => median(Array.from(ctx.hipUp.slice(Math.max(0, a), Math.min(ctx.n, b + 1))));
    const hipBase = Math.min(med3(rr.i0, rr.i0 + 2), med3(rr.i1 - 2, rr.i1));
    rep.hipBase = hipBase;
    let elbowMin = 999, elbowMax = 0, hipMax = 0;
    for (let i = rr.i0; i <= rr.i1; i++) { elbowMin = Math.min(elbowMin, ctx.elbow[i]); elbowMax = Math.max(elbowMax, ctx.elbow[i]); hipMax = Math.max(hipMax, ctx.hipUp[i] - hipBase); }
    const w = (a, b) => { let s = 0, c = 0; for (let i = Math.max(rr.i0, a); i <= Math.min(rr.i1, b); i++) { s += ctx.forearmV[i]; c++; } return c ? s / c : 0; };
    const forearmBottom = w(rr.ib - 2, rr.ib + 2);
    const lowering = (ts[lowEnd] - ts[lowStart]) + dt;
    const pauseT = (pb - pa) * dt;
    const pressT = (ts[pressEnd] - ts[pb]);
    const values = { depth: elbowMin, lockout: elbowMax, forearm: forearmBottom, hips: Math.max(0, hipMax), control: lowering, pause: pauseT, press: pressT };
    const ats = { depth: ts[rr.ib], lockout: ts[rr.i1], forearm: ts[rr.ib], hips: ts[rr.i1], control: ts[lowEnd], pause: ts[pb], press: ts[rr.i1] };
    let peakUp = 0; for (let i = pb; i <= rr.i1; i++) peakUp = Math.max(peakUp, ctx.vel[i]);
    rep.peakUp = peakUp / 100; // m/s
    rep.metricDepth = elbowMin;
    rep.marks = { lowStart, lowEnd, pa, pb, pressEnd };
    rep.numbers = [
      { label: 'Lowering time', value: fsec(lowering) }, { label: 'Press time', value: fsec(pressT) }, { label: 'Peak speed up', value: f1(rep.peakUp * 100) / 100 + ' m/s' },
      { label: 'Elbow at the bottom', value: fdeg(elbowMin) }, { label: 'Pause on the chest', value: fsec(pauseT) }, { label: 'Peak speed vs rep 1', value: '' }
    ];
    return finishRep(ctx, rep, BENCH_DEFS, values, ats, LIFTS.bench);
  }

  // ----- squat -----
  const SQUAT_DEFS = [
    { id: 'depth', label: 'Depth', type: 'score', weight: 30, grade: (v) => grade(v, 2, 7, false), fmt: (v) => (v <= 0 ? 'below knee ' + f1(-v) + ' cm' : 'above knee ' + f1(v) + ' cm'), cue: (v) => 'Squat deeper. The hips stayed ' + fcm(v) + ' above the knees.' },
    { id: 'barpath', label: 'Bar over mid-foot', type: 'score', weight: 20, grade: (v) => grade(v, 8, 13, false), fmt: fcm, cue: (v) => 'The bar drifted ' + fcm(v) + ' from mid-foot at the bottom. Keep it over the middle of the foot.' },
    { id: 'heels', label: 'Heels stay down', type: 'score', weight: 15, grade: (v) => grade(v, 1.5, 3, false), fmt: fcm, cue: (v) => 'The heels rose ' + fcm(v) + '. Keep the whole foot on the floor.' },
    { id: 'rise', label: 'Chest and hips rise together', type: 'score', weight: 20, grade: (v) => grade(v, 1.3, 1.7, false), fmt: fx, cue: (v) => 'The hips shot up first, ' + fx(v) + ' faster than the chest. Drive the chest up with the hips.' },
    { id: 'control', label: 'Lowering control', type: 'score', weight: 15, grade: (v) => grade(v, 1.2, 0.8, true), fmt: fsec, cue: (v) => 'Lower under control. ' + fsec(v) + ' down, aim for 1.5 s or more.' },
    { id: 'lean', label: 'Torso angle at the bottom', type: 'info', fmt: fdeg },
    { id: 'ascent', label: 'Ascent time', type: 'info', fmt: fsec }
  ];
  function squatBuild(ctx, rr, idx) {
    const { sig, dt, ts, R } = ctx;
    const rep = baseRep(ctx, rr, idx);
    const topBand = 0.08 * R;
    const lowStart = bandIdx(sig, rr.i0, rr.ib, sig[rr.i0] - topBand, true);
    const ascEnd = bandIdx(sig, rr.ib, rr.i1, sig[rr.i1] - topBand, false);
    const ib = rr.ib;
    const hipVsKnee = ctx.hipUp[ib] - ctx.kneeUp[ib];
    const barOff = Math.abs(ctx.bX[ib] - ctx.midFootX[ib]) / ctx.scale;
    const pitchBase = median(Array.from(ctx.pitch.slice(Math.max(0, rr.i0 - 2), rr.i0 + 3)));
    let heelRise = 0; for (let i = Math.max(rr.i0, ib - 4); i <= Math.min(rr.i1, ib + 4); i++) heelRise = Math.max(heelRise, ctx.pitch[i] - pitchBase);
    // one third of the way up
    const target = sig[ib] + (sig[rr.i1] - sig[ib]) / 3;
    let i3 = ib; for (let i = ib; i <= rr.i1; i++) if (sig[i] >= target) { i3 = i; break; }
    const rise = riseRatio(ctx, ib, i3);
    const lowering = ts[ib] - ts[lowStart];
    const ascent = ts[ascEnd] - ts[ib];
    const values = { depth: hipVsKnee, barpath: barOff, heels: Math.max(0, heelRise), rise: rise, control: lowering, lean: Math.abs(ctx.torsoLean[ib]), ascent };
    const ats = { depth: ts[ib], barpath: ts[ib], heels: ts[ib], rise: ts[i3], control: ts[ib], lean: ts[ib], ascent: ts[rr.i1] };
    let peakUp = 0; for (let i = ib; i <= rr.i1; i++) peakUp = Math.max(peakUp, ctx.vel[i]);
    rep.peakUp = peakUp / 100;
    rep.metricDepth = hipVsKnee;
    rep.marks = { lowStart, ascEnd, i3 };
    rep.numbers = [
      { label: 'Lowering time', value: fsec(lowering) }, { label: 'Ascent time', value: fsec(ascent) }, { label: 'Peak speed up', value: f1(rep.peakUp * 100) / 100 + ' m/s' },
      { label: 'Knee angle at the bottom', value: fdeg(ctx.knee[ib]) }, { label: 'Torso angle at the bottom', value: fdeg(Math.abs(ctx.torsoLean[ib])) }, { label: 'Peak speed vs rep 1', value: '' }
    ];
    return finishRep(ctx, rep, SQUAT_DEFS, values, ats, LIFTS.squat);
  }

  // ----- deadlift -----
  const DEAD_DEFS = [
    { id: 'lockout', label: 'Full lockout', type: 'score', weight: 25, grade: (v) => grade(v, 170, 162, true), fmt: fdeg, cue: (v) => 'Finish standing tall. The hips opened to ' + fdeg(v) + '.' },
    { id: 'close', label: 'Bar stays close', type: 'score', weight: 25, grade: (v) => grade(v, 5, 9, false), fmt: fcm, cue: (v) => 'The bar drifted ' + fcm(v) + ' from its starting line. Keep it dragging up the legs.' },
    { id: 'rise', label: 'Hips and chest rise together', type: 'score', weight: 25, grade: (v) => grade(v, 1.4, 2.0, false), fmt: fx, cue: (v) => 'The hips rose ' + fx(v) + ' faster than the shoulders off the floor. Push the floor away with the chest up.' },
    { id: 'lean', label: 'Shoulders over hips at lockout', type: 'score', weight: 10, grade: (v) => grade(v, 6, 12, false), fmt: fdeg, cue: (v) => 'Stop leaning back at the top, ' + fdeg(v) + ' behind the hips.' },
    { id: 'control', label: 'Lowering control', type: 'score', weight: 15, grade: (v) => grade(v, 0.9, 0.5, true), fmt: fsec, cue: (v) => 'Control the lowering. ' + fsec(v) + ' down is close to dropping the bar.' },
    { id: 'start', label: 'Torso angle at the start', type: 'info', fmt: fdeg },
    { id: 'pull', label: 'Pull time', type: 'info', fmt: fsec }
  ];
  function deadBuild(ctx, rr, idx) {
    const { sig, dt, ts, R } = ctx;
    const rep = baseRep(ctx, rr, idx);
    const i0 = rr.i0, it = rr.ib, i1 = rr.i1; // floor, lockout, floor
    const topBand = 0.08 * R;
    let hipMax = 0; for (let i = Math.max(i0, it - 4); i <= Math.min(i1, it + 4); i++) hipMax = Math.max(hipMax, ctx.hipAng[i]);
    let dev = 0; for (let i = i0; i <= it; i++) dev = Math.max(dev, Math.abs(ctx.bX[i] - ctx.bX[i0]) / ctx.scale);
    const target = sig[i0] + 0.3 * (sig[it] - sig[i0]);
    let i3 = i0; for (let i = i0; i <= it; i++) if (sig[i] >= target) { i3 = i; break; }
    const rise = riseRatio(ctx, i0, i3);
    let lean = 0; for (let i = Math.max(i0, it - 2); i <= Math.min(i1, it + 2); i++) lean = Math.max(lean, -ctx.torsoLean[i]);
    const lowStart = bandIdx(sig, it, i1, sig[it] - topBand, true);
    const lowering = ts[i1] - ts[lowStart];
    const pull = ts[bandIdx(sig, i0, it, sig[it] - topBand, false)] - ts[i0];
    const values = { lockout: hipMax, close: dev, rise: rise, lean: Math.max(0, lean), control: lowering, start: Math.abs(ctx.torsoLean[i0]), pull };
    const ats = { lockout: ts[it], close: ts[it], rise: ts[i3], lean: ts[it], control: ts[i1], start: ts[i0], pull: ts[it] };
    let peakUp = 0; for (let i = i0; i <= it; i++) peakUp = Math.max(peakUp, ctx.vel[i]);
    rep.peakUp = peakUp / 100;
    rep.metricDepth = Math.abs(ctx.torsoLean[i0]);
    rep.marks = { lowStart, i3 };
    rep.numbers = [
      { label: 'Pull time', value: fsec(pull) }, { label: 'Lowering time', value: fsec(lowering) }, { label: 'Peak speed up', value: f1(rep.peakUp * 100) / 100 + ' m/s' },
      { label: 'Torso angle at the start', value: fdeg(Math.abs(ctx.torsoLean[i0])) }, { label: 'Hip angle at the top', value: fdeg(hipMax) }, { label: 'Peak speed vs rep 1', value: '' }
    ];
    return finishRep(ctx, rep, DEAD_DEFS, values, ats, LIFTS.deadlift);
  }

  const LIFTS = {
    bench: {
      name: 'Bench press', bar: 'wrist', signal: 'aboveShoulder', centered: 'valley', minRange: 18, minRepSeconds: 1.2,
      phases: ['Lockout', 'Lower', 'Chest', 'Press'], barLabel: 'Bar height above the shoulder',
      liveLabels: [['Elbow', '\u00B0'], ['Forearm tilt', '\u00B0'], ['Hips lift', ' cm'], ['Bar over shoulder', ' cm']],
      checkDefs: BENCH_DEFS, goodCue: 'Full lockout',
      buildRep: benchBuild,
      phaseAt: (ctx, rep, i) => {
        const m = rep.marks;
        if (i <= m.lowStart || i >= m.pressEnd) return 0;
        if (i < m.pa) return 1;
        if (i <= m.pb) return 2;
        return 3;
      },
      liveAt: (ctx, i, o) => [ctx.elbow[i], ctx.forearmV[i], Math.max(0, ctx.hipUp[i] - o.hipBase), ctx.sig[i]]
    },
    squat: {
      name: 'Squat', bar: 'shoulder', signal: 'height', centered: 'valley', minRange: 25, minRepSeconds: 1.6,
      phases: ['Standing', 'Descent', 'Bottom', 'Ascent'], barLabel: 'Bar height',
      liveLabels: [['Knee angle', '\u00B0'], ['Hip vs knee', ' cm'], ['Torso from vertical', '\u00B0'], ['Bar from mid-foot', ' cm']],
      checkDefs: SQUAT_DEFS, goodCue: 'Good depth and a strong drive',
      buildRep: squatBuild,
      phaseAt: (ctx, rep, i) => {
        const m = rep.marks, s = ctx.sig, b = s[rep.ib] + Math.max(2, 0.05 * ctx.R);
        if (i <= m.lowStart || i >= m.ascEnd) return 0;
        if (i < rep.ib && s[i] > b) return 1;
        if (i >= rep.ib && s[i] > b) return 3;
        return 2;
      },
      liveAt: (ctx, i) => [ctx.knee[i], ctx.hipUp[i] - ctx.kneeUp[i], ctx.torsoLean[i], (ctx.bX[i] - ctx.midFootX[i]) / ctx.scale * ctx.dir]
    },
    deadlift: {
      name: 'Deadlift', bar: 'wrist', signal: 'height', centered: 'peak', minRange: 25, minRepSeconds: 1.8,
      phases: ['Setup', 'Pull', 'Lockout', 'Lower'], barLabel: 'Bar height',
      liveLabels: [['Hip angle', '\u00B0'], ['Knee angle', '\u00B0'], ['Torso from vertical', '\u00B0'], ['Bar from mid-foot', ' cm']],
      checkDefs: DEAD_DEFS, goodCue: 'Clean pull, full lockout',
      buildRep: deadBuild,
      phaseAt: (ctx, rep, i) => {
        const s = ctx.sig, band = Math.max(2, 0.06 * ctx.R);
        if (i < rep.ib) return s[i] <= s[rep.i0] + band ? 0 : s[i] >= s[rep.ib] - band ? 2 : 1;
        return s[i] >= s[rep.ib] - band ? 2 : s[i] <= s[rep.i1] + band ? 0 : 3;
      },
      liveAt: (ctx, i) => [ctx.hipAng[i], ctx.knee[i], ctx.torsoLean[i], (ctx.bX[i] - ctx.midFootX[i]) / ctx.scale * ctx.dir]
    }
  };

  const api = { analyze, repScore, LIFTS, LM_SIDES: SIDES, _t: { zigzag, detectReps, repRange, smooth, angleAt, fromVertical, median, percentile } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Analysis = api;
})(typeof window !== 'undefined' ? window : globalThis);
