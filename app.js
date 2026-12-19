/* app.js
 * Interface and flow: pick a lift, read the video frame by frame, analyse, replay with live numbers,
 * set summary, history and report card. Analysis maths lives in analysis.js.
 * Rebrand by editing brand.js and the colour tokens at the top of style.css.
 */
(function () {
  'use strict';
  const BRAND = window.BRAND, Brand = window.Brand; // set in brand.js

  const $ = (id) => document.getElementById(id);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) for (const k in props) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c.nodeType ? c : document.createTextNode(String(c))); };
    for (let i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  }
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

  // ---------- small icon set (24px grid, stroke icons) ----------
  const ICONS = {
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 6.5v7"/><circle cx="12" cy="17.4" r="1" fill="currentColor" stroke="none"/>',
    x: '<path d="M7 7l10 10M17 7L7 17"/>',
    dot: '<circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>',
    ring: '<circle cx="12" cy="12" r="5.5"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/>',
    redo: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5"/>',
    film: '<rect x="6" y="3.5" width="12" height="17" rx="2.6"/><path d="M10.2 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="none"/>'
  };
  function icon(name, size) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || 20); s.setAttribute('height', size || 20);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2.4');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name] || '';
    return s;
  }
  const IC_FOR = { pass: 'check', warn: 'alert', fail: 'x', info: 'dot', wait: 'ring' };
  function setIc(el, kind) { if (el._k === kind) return; el._k = kind; el.replaceChildren(icon(IC_FOR[kind] || 'dot', 15)); }
  const band = (s) => (s >= 90 ? 'good' : s >= 75 ? 'warn' : 'bad');
  const GRADE_WORD = { good: 'Strong set', warn: 'Solid set', bad: 'Needs work' };
  const PLAIN = {
    bench: { depth: 'The bar reaches your chest.', lockout: 'Arms fully straight at the top.', forearm: 'Forearms upright at the bottom.', hips: 'Hips stay on the bench.', control: 'You take about 1.5 s to lower the bar.' },
    squat: { depth: 'Hips drop below the knees.', barpath: 'The bar stays over the middle of the foot.', heels: 'The whole foot stays on the floor.', rise: 'Chest and hips come up together.', control: 'You lower under control.' },
    deadlift: { lockout: 'You stand tall at the top.', close: 'The bar stays close to your legs.', rise: 'Hips and chest rise together.', lean: 'No leaning back at the top.', control: 'You lower under control.' }
  };

  const FIXES = {
    bench: {
      depth: 'Lower the bar to the chest line on every rep. Use a lighter load and a brief touch to own the bottom.',
      lockout: 'Press until the elbows are straight and stacked over the shoulders. Finish every rep at the same height.',
      forearm: 'Adjust grip width until the forearms are vertical at the bottom. A slightly wider or narrower grip usually fixes it.',
      hips: 'Plant the feet and keep the glutes on the bench. Reduce the load until the hips stay down on every rep.',
      control: 'Count two seconds on the way down. Control the bar to the chest, then press.'
    },
    squat: {
      depth: 'Sit down between the hips until the hip crease passes the knee. Pause squats or box squats set the depth.',
      barpath: 'Keep the bar over the middle of the foot. Brace first and push the floor away, not the bar forward.',
      heels: 'Press the whole foot into the floor. Try a slightly wider stance or flatter shoes, and check ankle mobility.',
      rise: 'Drive the chest up as the hips rise. Pause squats and slow ascents train this.',
      control: 'Count two to three seconds on the way down. Own the descent before adding load.'
    },
    deadlift: {
      lockout: 'Squeeze the glutes and stand tall to finish. Do not lean back to lock out.',
      close: 'Pull the slack out of the bar and drag it up the legs. Keep the lats tight.',
      rise: 'Push the floor away with the chest up. Start with the hips slightly lower or use a lighter load.',
      lean: 'Finish with ribs down and shoulders over the hips. Stop at standing tall.',
      control: 'Push the hips back first and guide the bar down. Do not drop it from the top.'
    }
  };
  const PINS = { bench: ['E', 'W', 'H'], squat: ['K', 'H', 'S'], deadlift: ['H', 'K', 'S'] };
  const ANGLE_AT = { bench: 'E', squat: 'K', deadlift: 'H' };
  const POSE_CONN = [[0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10], [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19], [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20], [11, 23], [12, 24], [23, 24], [23, 25], [24, 26], [25, 27], [26, 28], [27, 29], [28, 30], [29, 31], [30, 32], [27, 31], [28, 32]];
  const LIFT_NAMES = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' };

  const S = { lift: 'bench', res: null, frames: null, url: null, vw: 0, vh: 0, repSel: 0, lastRep: 0, raw: false, loop: false, rate: 1, playing: false, lastI: -1, raf: 0, cancel: false, charts: null, sw: 0, sh: 0, meta: null, screen: 'start', engine: null, histLift: 'bench', setFor: null };
  const vid = $('vid'), ov = $('ov'), octx = ov.getContext('2d');

  // ---------- screens ----------
  function show(name) {
    S.screen = name;
    ['start', 'busy', 'result', 'history'].forEach((k) => { $('screen-' + k).hidden = k !== name; });
    if (name !== 'result') pause();
    $('histLabel').textContent = name === 'history' ? 'Back' : 'History';
    document.body.dataset.screen = name;
    window.scrollTo(0, 0);
  }
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }
  function showStartErr(msg, notes) {
    const e = $('startErr'); e.textContent = '';
    e.append(h('b', { text: msg }));
    (notes || []).forEach((n) => e.append(h('div', { class: 'fine', text: n })));
    e.hidden = false; show('start'); goStep(3, true);
  }

  // ---------- guided start (3 steps) ----------
  function setLift(l) {
    S.lift = l; lsSet('barpath.lift', l);
    document.querySelectorAll('.liftopt').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lift === l)));
  }
  function goStep(n, quiet) {
    S.step = n;
    [1, 2, 3].forEach((k) => { $('step' + k).hidden = k !== n; });
    document.querySelectorAll('#stepbar i').forEach((el, k) => el.classList.toggle('on', k < n));
    $('stepTxt').textContent = 'Step ' + n + ' of 3';
    $('wizBack').hidden = n === 1;
    $('actionbar').hidden = n === 3;
    if (!quiet) $('startErr').hidden = true;
    window.scrollTo(0, 0);
    if (!quiet) { const hd = document.querySelector('#step' + n + ' h1'); if (hd) { hd.setAttribute('tabindex', '-1'); hd.focus({ preventScroll: true }); } }
  }
  function setUnit(u, convert) {
    if (convert && u !== S.unit) {
      if (u === 'ft') {
        const cm = parseFloat($('height').value);
        if (cm > 0) { const tin = cm / 2.54; let ft = Math.floor(tin / 12), inch = Math.round(tin - ft * 12); if (inch === 12) { ft += 1; inch = 0; } $('heightFt').value = String(ft); $('heightIn').value = String(inch); }
      } else {
        const cm = getHeightCm();
        if (cm > 0) $('height').value = String(Math.round(cm));
      }
    }
    S.unit = u; lsSet('barpath.unit', u);
    $('unitCm').setAttribute('aria-pressed', String(u === 'cm')); $('unitFt').setAttribute('aria-pressed', String(u === 'ft'));
    $('heightCmBox').hidden = u !== 'cm'; $('heightFtBox').hidden = u !== 'ft';
    $('heightLbl').setAttribute('for', u === 'cm' ? 'height' : 'heightFt');
  }
  function getHeightCm() {
    if (S.unit === 'ft') { const ft = parseFloat($('heightFt').value) || 0, inch = parseFloat($('heightIn').value) || 0; return Math.round((ft * 12 + inch) * 2.54 * 10) / 10; }
    return parseFloat($('height').value);
  }
  function heightProblem() {
    const cm = getHeightCm();
    if (!(cm >= 120 && cm <= 230)) return S.unit === 'ft' ? 'Enter a height between 3 ft 11 in and 7 ft 7 in.' : 'Enter a height between 120 and 230 cm.';
    return '';
  }
  function checkHeight() {
    const msg = heightProblem(), err = $('heightErr');
    err.hidden = !msg; err.textContent = msg;
    ['height', 'heightFt', 'heightIn'].forEach((id) => { if (msg) $(id).setAttribute('aria-invalid', 'true'); else $(id).removeAttribute('aria-invalid'); });
    if (msg) { const f = S.unit === 'ft' ? $('heightFt') : $('height'); f.focus(); }
    return !msg;
  }
  function pickVideo(inputId) { if (!checkHeight()) return; $(inputId).click(); }
  function initStart() {
    $('ctaTop').href = Brand.wa('Hi ' + BRAND.coachName + ', I tried ' + BRAND.product + ' and would like to book a call.');
    setLift(lsGet('barpath.lift', 'bench'));
    S.unit = 'cm';
    const ht = lsGet('barpath.height', ''); if (ht) $('height').value = ht;
    const ld = lsGet('barpath.load', ''); if (ld) $('load').value = ld;
    if (lsGet('barpath.unit', 'cm') === 'ft') setUnit('ft', true); else setUnit('cm', false);
    document.querySelectorAll('.liftopt').forEach((b) => b.addEventListener('click', () => setLift(b.dataset.lift)));
    $('unitCm').addEventListener('click', () => setUnit('cm', true));
    $('unitFt').addEventListener('click', () => setUnit('ft', true));
    ['height', 'heightFt', 'heightIn'].forEach((id) => $(id).addEventListener('input', () => { if (!$('heightErr').hidden) checkHeight(); }));
    $('nextBtn').addEventListener('click', () => goStep(Math.min(3, S.step + 1)));
    $('wizBack').addEventListener('click', () => goStep(Math.max(1, S.step - 1)));
    $('recordBtn').addEventListener('click', () => pickVideo('fileRecord'));
    $('uploadBtn').addEventListener('click', () => pickVideo('fileUpload'));
    ['fileRecord', 'fileUpload'].forEach((id) => $(id).addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) onFile(f); }));
    $('brandBtn').addEventListener('click', (e) => { if (S.screen === 'busy') e.preventDefault(); });
    $('histBtn').addEventListener('click', () => { if (S.screen === 'busy') return; if (S.screen === 'history') show(S.res ? 'result' : 'start'); else openHistory(); });
    $('recentBtn').addEventListener('click', openHistory);
    $('cancelBtn').addEventListener('click', () => { S.cancel = true; });
    goStep(1, true);
    refreshRecent();
  }
  async function refreshRecent() {
    try {
      const list = await Store.list();
      if (!list.length) { $('recent').hidden = true; return; }
      const x = list[0];
      $('recentText').textContent = LIFT_NAMES[x.lift] + ', ' + x.score + '/100, ' + x.reps + ' reps';
      $('recent').hidden = false;
    } catch (e) {}
  }

  // ---------- reading the video ----------
  function waitFor(target, ev, ms) {
    return new Promise((resolve, reject) => {
      let done = false;
      const f = () => { if (done) return; done = true; clearTimeout(to); target.removeEventListener(ev, f); resolve(); };
      const to = setTimeout(() => { if (done) return; done = true; target.removeEventListener(ev, f); reject(new Error('timeout')); }, ms);
      target.addEventListener(ev, f);
    });
  }
  function seekTo(v, t) {
    return new Promise((resolve) => {
      let done = false;
      const f = () => { if (done) return; done = true; clearTimeout(to); v.removeEventListener('seeked', f); resolve(); };
      const to = setTimeout(f, 4000);
      v.addEventListener('seeked', f);
      v.currentTime = Math.min(t, Math.max(0, v.duration - 0.001));
    });
  }
  const tick0 = () => new Promise((r) => setTimeout(r, 0));

  function busy(title, text, pct) {
    $('busyTitle').textContent = title; $('busyText').textContent = text;
    if (pct != null) { const p = Math.round(pct); $('busyBar').style.width = p + '%'; $('busyPct').textContent = p + '%'; document.querySelector('.bar').setAttribute('aria-valuenow', String(p)); }
  }

  async function processVideo(file, quality) {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    v.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;opacity:0.01;pointer-events:none';
    document.body.appendChild(v);
    const cleanup = () => { v.removeAttribute('src'); v.load(); v.remove(); };
    try {
      v.src = url;
      try { await waitFor(v, 'loadeddata', 20000); } catch (e) { throw new Error('This video could not be opened. Use an MP4 or MOV recorded on a phone.'); }
      const dur = v.duration;
      if (!isFinite(dur) || dur < 3) throw new Error(isFinite(dur) ? 'The clip is shorter than 3 seconds. Record a full set.' : 'The video length could not be read. Try a different file.');
      const vw = v.videoWidth, vh = v.videoHeight;
      if (!vw || !vh) throw new Error('The video has no picture track.');
      const maxDur = Math.min(dur, 60), fps = dur <= 30 ? 15 : 10, N = Math.floor(maxDur * fps);
      const sc = Math.min(1, 640 / Math.max(vw, vh)), cw = Math.round(vw * sc), ch = Math.round(vh * sc);
      const cv = $('procCanvas'); cv.width = cw; cv.height = ch;
      const cx = cv.getContext('2d');
      busy('Reading your set', 'Loading pose model', 2);
      if (!S.engine || S.engine.complexity !== quality) {
        if (S.engine) S.engine.close();
        S.engine = await LiftEngine.load({ complexity: quality, onStatus: (m) => busy('Reading your set', m, 4) });
      }
      S.engine.reset();
      const frames = [], t0 = performance.now();
      for (let i = 0; i < N; i++) {
        if (S.cancel) throw new Error('cancel');
        const t = i / fps;
        await seekTo(v, t);
        cx.drawImage(v, 0, 0, cw, ch);
        const r = await S.engine.run(cv);
        frames.push({ t, lm: r ? r.lm : null });
        if (r) drawSkeletonPreview(cx, r.lm, cw, ch);
        if (i % 3 === 0 || i === N - 1) {
          const per = (performance.now() - t0) / (i + 1), left = Math.max(0, Math.round(per * (N - i - 1) / 1000));
          busy('Reading your set', 'Frame ' + (i + 1) + ' of ' + N + (i > 5 ? ', about ' + left + ' s left' : ''), 6 + 90 * (i + 1) / N);
          await tick0();
        }
      }
      cleanup();
      return { frames, vw, vh, url, fps, truncated: dur > 60 };
    } catch (e) { cleanup(); URL.revokeObjectURL(url); throw e; }
  }
  function drawSkeletonPreview(g, lm, w, hgt) {
    g.save(); g.lineWidth = Math.max(2, w / 160); g.strokeStyle = Brand.rgba('accent', 0.95); g.fillStyle = '#fff';
    POSE_CONN.forEach(([a, b]) => { if (lm[a][3] < 0.4 || lm[b][3] < 0.4) return; g.beginPath(); g.moveTo(lm[a][0] * w, lm[a][1] * hgt); g.lineTo(lm[b][0] * w, lm[b][1] * hgt); g.stroke(); });
    lm.forEach((p, k) => { if (k < 11 || p[3] < 0.4) return; g.beginPath(); g.arc(p[0] * w, p[1] * hgt, Math.max(2, w / 190), 0, 6.2832); g.fill(); });
    g.restore();
  }

  async function onFile(file) {
    $('startErr').hidden = true;
    const heightCm = getHeightCm();
    if (!(heightCm >= 120 && heightCm <= 230)) { showStartErr('Enter the lifter\u2019s height between 120 and 230 cm. It sets the scale for every distance and speed.'); return; }
    const loadKg = parseFloat($('load').value) || null;
    lsSet('barpath.height', String(heightCm)); lsSet('barpath.load', loadKg ? String(loadKg) : '');
    S.cancel = false; show('busy'); busy('Reading your set', 'Opening video', 0);
    let out;
    try { out = await processVideo(file, $('fast').checked ? 0 : 1); }
    catch (e) {
      if (e && e.message === 'cancel') { show('start'); return; }
      showStartErr(e && e.message ? (/pose|wasm|WebGL|engine|Could not load/i.test(e.message) ? 'The pose engine could not start on this device: ' + e.message : e.message) : 'Something went wrong reading the video.');
      return;
    }
    busy('Scoring your reps', 'Measuring angles, bar path and speed', 98); await tick0();
    let res;
    try { res = Analysis.analyze({ frames: out.frames, lift: S.lift, heightCm, width: out.vw, height: out.vh }); }
    catch (e) { URL.revokeObjectURL(out.url); showStartErr('The set could not be scored: ' + (e && e.message ? e.message : e)); return; }
    if (!res.ok) { URL.revokeObjectURL(out.url); showStartErr(res.error, res.notes); return; }
    if (out.truncated) res.notes.push('Only the first 60 seconds were analysed.');
    if (S.url) URL.revokeObjectURL(S.url);
    S.res = res; S.frames = out.frames; S.url = out.url; S.vw = out.vw; S.vh = out.vh;
    S.meta = { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ts: Date.now(), loadKg };
    show('result');
    buildResult();
    Store.add(makeRecord()).then(refreshRecent);
  }

  // ---------- result ----------
  function makeRecord() {
    const r = S.res;
    return { id: S.meta.id, ts: S.meta.ts, lift: r.lift, heightCm: r.heightCm, loadKg: S.meta.loadKg || null, score: r.summary.score, reps: r.summary.reps, velLoss: r.summary.velLoss, peakSpeed: +r.summary.peakSpeed.toFixed(2), consistency: r.summary.consistency, repScores: r.reps.map((x) => x.score), issues: r.summary.topIssues.slice(0, 4).map((i) => ({ id: i.id, label: i.label, count: i.count, worst: i.worst })), quality: r.trackQuality };
  }
  function buildResult() {
    const r = S.res, cfg = r.cfg;
    S.raw = false; S.loop = false; S.rate = 1; S.lastI = -1; S.lastRep = 0; S.repSel = 0; S.setFor = null; S.playedOnce = false;
    $('rawBtn').setAttribute('aria-pressed', 'false'); $('loopBtn').setAttribute('aria-pressed', 'false'); $('speedBtn').textContent = '1\u00D7';
    vid.style.filter = ''; $('rawTag').hidden = true;
    $('hLift').textContent = cfg.name;
    $('chartTitle').textContent = cfg.barLabel;
    $('scaleNote').textContent = 'Distances scaled to ' + r.heightCm + ' cm height. Angles measured in the camera plane. Bar speed is estimated from the ' + (r.lift === 'squat' ? 'shoulder' : 'wrist') + '.' + (r.notes.length ? ' ' + r.notes.join(' ') : '');
    // chips
    const chips = $('phaseChips'); chips.textContent = '';
    S.chipEls = cfg.phases.map((p) => { const c = h('div', { class: 'chip', text: p }); chips.append(c); return c; });
    // tiles
    const box = $('repTiles'); box.textContent = '';
    S.tileEls = r.reps.map((rep, k) => {
      const nsc = rep.checks.filter((c) => c.type === 'score');
      const seg = h('div', { class: 'seg' }, nsc.map(() => h('i')));
      const b = h('b', { text: '\u2013' });
      const el = h('button', { class: 'tile', type: 'button', 'aria-label': 'Rep ' + rep.n, onclick: () => selectRep(k) }, h('small', { text: 'Rep ' + rep.n }), b, seg);
      box.append(el);
      return { el, b, segs: Array.from(seg.children), nsc };
    });
    // live rows
    const lr = $('liveRows'); lr.textContent = '';
    S.liveEls = cfg.liveLabels.map((l, k) => {
      const val = h('b', { text: '\u2013' });
      lr.append(h('div', { class: 'kv' }, h('span', { class: 'k' }, k < 3 ? h('span', { class: 'pin', text: String(k + 1) }) : h('span', { class: 'pin', style: 'background:var(--dim)' }), l[0]), val));
      return val;
    });
    // check rows
    const cb = $('checks'); cb.textContent = '';
    S.chkEls = cfg.checkDefs.map((d) => {
      const ic = h('span', { class: 'ic' }), val = h('span', { class: 'val', text: 'waiting' });
      const plain = (PLAIN[r.lift] || {})[d.id];
      const row = h('div', { class: 'chk wait' }, ic, h('div', { class: 't' }, h('b', { text: d.label }), plain ? h('small', { text: plain }) : null), val);
      cb.append(row); setIc(ic, 'wait'); return { row, ic, val };
    });
    const nb = $('nums'); nb.textContent = '';
    S.numEls = r.reps[0].numbers.map((n) => { const v = h('b', { text: '...' }); nb.append(h('div', null, h('small', { text: n.label }), v)); return v; });
    // video + first paint of the replay, then open on the results tab
    vid.src = S.url; vid.load();
    vid.addEventListener('loadedmetadata', onMeta, { once: true });
    $('moreLive').open = window.matchMedia('(min-width:900px)').matches;
    S.lastI = -1; update(0, true);
    setTab('set');
  }
  function onMeta() { $('scrub').max = String(vid.duration); fitStage(); update(vid.currentTime || 0, true); }

  function fitStage() {
    if (S.screen !== 'result' || !S.res) return;
    const stage = $('stage'), cw = stage.parentElement.clientWidth - 0;
    if (!cw) return;
    const aspect = S.vw / S.vh, maxH = Math.max(300, Math.min(window.innerHeight * 0.62, 720));
    const w = Math.min(cw, maxH * aspect);
    stage.style.width = w + 'px'; stage.style.height = (w / aspect) + 'px';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    S.sw = w; S.sh = w / aspect;
    ov.width = Math.round(S.sw * dpr); ov.height = Math.round(S.sh * dpr);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function layoutCharts() {
    if (S.screen !== 'result' || !S.res || $('viewReplay').hidden) return;
    S.charts = { h: Charts.timeChart($('chH'), S.res, 'height'), v: Charts.timeChart($('chV'), S.res, 'speed') };
    S.charts.h.layout(); S.charts.v.layout();
    drawCharts(vid.currentTime || 0);
  }
  function drawCharts(t) { if (S.charts) { S.charts.h.draw(t); S.charts.v.draw(t); } }

  // ---------- playback ----------
  function play() {
    if (!S.res) return;
    if (vid.ended || vid.currentTime >= vid.duration - 0.05) vid.currentTime = 0;
    const p = vid.play(); if (p && p.catch) p.catch(() => {});
  }
  function pause() { try { vid.pause(); } catch (e) {} }
  function setPlaying(on) {
    if (on) S.playedOnce = true;
    S.playing = on; $('playBtn').replaceChildren(icon(on ? 'pause' : 'play', 20), on ? 'Pause' : 'Play'); $('bigPlay').hidden = on;
    $('bigPlay').setAttribute('aria-label', on ? 'Pause' : 'Play');
    cancelAnimationFrame(S.raf); if (on) S.raf = requestAnimationFrame(loop);
  }
  function loop() {
    if (!S.playing) return;
    const t = vid.currentTime;
    if (S.loop && S.res.reps[S.repSel]) {
      const rep = S.res.reps[S.repSel];
      if (t > rep.t1 + 0.3 || t < rep.t0 - 0.5) { vid.currentTime = Math.max(0, rep.t0 - 0.3); }
    }
    update(t);
    S.raf = requestAnimationFrame(loop);
  }
  function seek(t) { vid.currentTime = clamp(t, 0, vid.duration || 0); update(clamp(t, 0, vid.duration || 0)); }
  function selectRep(k) {
    S.repSel = k; S.lastRep = k;
    const rep = S.res.reps[k]; pause(); seek(Math.max(0, rep.t0 - 0.3)); update(vid.currentTime, true);
  }
  function setTab(name) {
    const rep = name === 'replay';
    $('tabReplay').setAttribute('aria-selected', String(rep)); $('tabSet').setAttribute('aria-selected', String(!rep));
    $('viewReplay').hidden = !rep; $('viewSet').hidden = rep;
    if (rep) { requestAnimationFrame(() => { fitStage(); layoutCharts(); update(vid.currentTime || 0, true); }); } else { pause(); buildSet(); }
  }

  // ---------- per-frame update ----------
  function fmtLive(unit, v) {
    if (unit.trim() === '\u00B0') return Math.round(v) + '\u00B0';
    return (Math.round(v * 10) / 10).toFixed(1) + unit;
  }
  function currentRep(i) {
    const r = S.res, ri = r.repAt[i];
    if (ri >= 0) S.lastRep = ri;
    return ri >= 0 ? ri : S.lastRep;
  }
  function update(t, force) {
    const r = S.res; if (!r) return;
    const dur = vid.duration || r.ts[r.n - 1];
    const i = clamp(Math.round(t / r.dt), 0, r.n - 1);
    if (document.activeElement !== $('scrub')) $('scrub').value = String(t);
    $('timeTxt').textContent = t.toFixed(1) + ' / ' + dur.toFixed(1) + ' s';
    drawOverlay(i);
    drawCharts(t);
    if (i === S.lastI && !force) return;
    S.lastI = i;
    const cur = currentRep(i), rep = r.reps[cur], cfg = r.cfg;
    // phase chips
    const ph = r.phase[i];
    S.chipEls.forEach((c, k) => c.classList.toggle('on', k === ph));
    // score and tiles
    const first = r.reps[0];
    let big = '\u2013';
    S.tileEls.forEach((te, k) => {
      const rp = r.reps[k];
      let txt = '\u2013';
      if (t >= rp.t1) txt = rp.score; else if (t >= rp.t0) txt = Analysis.repScore(rp.checks, t);
      te.b.textContent = String(txt);
      te.segs.forEach((sg, j) => { const c = te.nsc[j]; sg.className = c.at <= t ? c.status : ''; });
      te.el.classList.toggle('cur', k === cur);
      if (k === cur && t >= first.t0) big = String(txt);
    });
    $('hScore').textContent = big;
    $('hSub').textContent = 'Rep ' + rep.n + ' of ' + r.reps.length + (S.meta && S.meta.loadKg ? ', ' + S.meta.loadKg + ' kg' : '');
    // cue
    const cue = cueFor(rep, t, ph, cfg), cb = $('cue');
    cb.className = 'cue' + (cue.level ? ' ' + cue.level : '');
    setIc(cb.firstChild, cue.kind); cb.lastChild.textContent = cue.text;
    // live
    const v = r.vel[i] / 100, av = Math.abs(v);
    $('spd').textContent = av.toFixed(2);
    const dirEl = $('spdDir');
    if (av < 0.03) { dirEl.className = 'dir still'; dirEl.textContent = 'bar still'; }
    else if (v > 0) { dirEl.className = 'dir up'; dirEl.textContent = 'Bar rising'; }
    else { dirEl.className = 'dir down'; dirEl.textContent = 'Bar lowering'; }
    if (r.live) cfg.liveLabels.forEach((l, k) => { S.liveEls[k].textContent = fmtLive(l[1], r.live[i][k]); });
    // checks
    $('checksTitle').textContent = 'Rep ' + rep.n + ' checks';
    $('numsTitle').textContent = 'Rep ' + rep.n + ' numbers';
    rep.checks.forEach((c, k) => {
      const el = S.chkEls[k], on = c.at <= t;
      el.row.className = 'chk ' + (on ? c.status : 'wait');
      setIc(el.ic, on ? c.status : 'wait');
      el.val.textContent = on ? c.display : 'waiting';
      el.row.title = on ? c.label + ': ' + c.status : c.label + ': waiting';
    });
    rep.numbers.forEach((n, k) => { S.numEls[k].textContent = t >= rep.t1 ? (n.value || '\u2013') : '...'; });
  }
  function cueFor(rep, t, ph, cfg) {
    if (t < rep.t0) return { level: '', kind: 'info', text: S.playedOnce ? 'Ready for rep ' + rep.n : 'Press play to see each rep scored.' };
    const done = rep.cues.filter((c) => c.t <= t);
    if (done.length) { const c = done[done.length - 1]; return { level: c.level, kind: c.level === 'bad' ? 'fail' : 'warn', text: c.text }; }
    if (t >= rep.t1) return { level: 'good', kind: 'pass', text: rep.cueGood || 'Clean rep' };
    return { level: '', kind: 'info', text: ph >= 0 ? cfg.phases[ph] : 'Rep ' + rep.n };
  }

  // ---------- overlay ----------
  function pill(g, text, x, y) {
    g.font = '700 13px ' + BRAND.fonts.body;
    const w = g.measureText(text).width + 10;
    g.fillStyle = 'rgba(0,0,0,0.65)'; g.beginPath(); g.roundRect ? g.roundRect(x, y - 10, w, 20, 6) : g.rect(x, y - 10, w, 20); g.fill();
    g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, x + 5, y + 1);
  }
  function drawOverlay(i) {
    const g = octx, W = S.sw, H = S.sh, r = S.res;
    g.clearRect(0, 0, W, H);
    if (!r || !W) return;
    if (S.raw) return drawRaw(g, i, W, H);
    const M = r.side, P = (k) => { const p = r.px(k, i); return [p[0] / r.width * W, p[1] / r.height * H]; };
    const sh = P(M.S);
    g.save(); g.setLineDash([6, 6]); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.4)'; g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = '600 12px ' + BRAND.fonts.body; g.textBaseline = 'alphabetic';
    if (r.lift === 'bench') { g.beginPath(); g.moveTo(0, sh[1]); g.lineTo(W, sh[1]); g.stroke(); g.setLineDash([]); g.fillText('shoulder line', W - 84, sh[1] - 5); }
    else { const mf = (P(M.HEEL)[0] + P(M.FOOT)[0]) / 2; g.beginPath(); g.moveTo(mf, 0); g.lineTo(mf, H); g.stroke(); g.setLineDash([]); g.fillText('mid-foot', mf + 5, H - 8); }
    g.restore();
    // bar trail
    const a = Math.max(0, i - 24);
    g.save(); g.lineCap = 'round'; g.lineWidth = 3;
    for (let k = a + 1; k <= i; k++) {
      g.strokeStyle = 'rgba(247,103,1,' + (0.15 + 0.8 * (k - a) / (i - a + 1)).toFixed(2) + ')';
      g.beginPath(); g.moveTo(r.bX[k - 1] / r.width * W, r.bY[k - 1] / r.height * H); g.lineTo(r.bX[k] / r.width * W, r.bY[k] / r.height * H); g.stroke();
    }
    g.restore();
    // skeleton
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 4; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.92)';
    [['S', 'E', 'W'], ['S', 'H', 'K', 'A', 'FOOT'], ['A', 'HEEL', 'FOOT']].forEach((chain) => {
      g.beginPath(); chain.forEach((n, k) => { const p = P(M[n]); if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke();
    });
    g.shadowBlur = 0; g.fillStyle = '#fff';
    ['S', 'E', 'W', 'H', 'K', 'A', 'HEEL', 'FOOT'].forEach((n) => { const p = P(M[n]); g.beginPath(); g.arc(p[0], p[1], 3, 0, 6.2832); g.fill(); });
    g.restore();
    // bar marker
    const bx = r.bX[i] / r.width * W, by = r.bY[i] / r.height * H;
    g.strokeStyle = Brand.color('accent'); g.lineWidth = 3; g.beginPath(); g.arc(bx, by, 9, 0, 6.2832); g.stroke();
    // pins
    PINS[r.lift].forEach((n, k) => {
      const p = P(M[n]);
      g.fillStyle = Brand.color('accent'); g.beginPath(); g.arc(p[0], p[1], 10, 0, 6.2832); g.fill();
      g.fillStyle = Brand.color('on-accent'); g.font = '800 13px ' + BRAND.fonts.body; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(k + 1), p[0], p[1] + 0.5);
    });
    g.textAlign = 'left';
    if (r.live) { const p = P(M[ANGLE_AT[r.lift]]); pill(g, Math.round(r.live[i][0]) + '\u00B0', clamp(p[0] + 14, 2, W - 50), clamp(p[1] - 16, 12, H - 12)); }
  }
  function drawRaw(g, i, W, H) {
    const f = S.frames[i], tag = $('rawTag');
    tag.textContent = 'Raw tracking, 33 body points, frame ' + (i + 1) + ' of ' + S.res.n + ', no smoothing, no design layer';
    if (!f || !f.lm) { g.fillStyle = '#fff'; g.font = '600 14px ' + BRAND.fonts.body; g.fillText('No person detected in this frame', 12, H - 14); return; }
    const lm = f.lm;
    g.save(); g.lineWidth = 1.5; g.strokeStyle = Brand.rgba('accent', 0.9);
    POSE_CONN.forEach(([a, b]) => { g.beginPath(); g.moveTo(lm[a][0] * W, lm[a][1] * H); g.lineTo(lm[b][0] * W, lm[b][1] * H); g.stroke(); });
    lm.forEach((p, k) => { g.fillStyle = p[3] < 0.5 ? 'rgba(255,255,255,0.45)' : '#fff'; g.beginPath(); g.arc(p[0] * W, p[1] * H, 2.6, 0, 6.2832); g.fill(); });
    g.font = '600 10px ' + BRAND.fonts.body; g.fillStyle = '#fff'; g.textBaseline = 'middle';
    [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].forEach((k) => g.fillText(String(k), lm[k][0] * W + 5, lm[k][1] * H - 5));
    g.restore();
  }

  // ---------- set summary ----------
  async function previousSet() {
    try { const list = await Store.list(); return list.find((x) => x.lift === S.res.lift && x.id !== S.meta.id) || null; } catch (e) { return null; }
  }
  const SHORT = {
    bench: { depth: 'Depth', lockout: 'Lockout', forearm: 'Forearms', hips: 'Hips', control: 'Control' },
    squat: { depth: 'Depth', barpath: 'Bar path', heels: 'Heels', rise: 'Rise', control: 'Control' },
    deadlift: { lockout: 'Lockout', close: 'Bar close', rise: 'Rise', lean: 'Lean', control: 'Control' }
  };
  const PEN = { pass: 0, warn: 0.25, fail: 0.75 };
  // one axis per scored check: 100 means every rep passed it
  function radarAxes(r) {
    return r.cfg.checkDefs.filter((d) => d.type === 'score').map((d) => {
      const sts = r.reps.map((rep) => { const c = rep.checks.find((k) => k.id === d.id); return c ? c.status : 'pass'; });
      const pen = sts.reduce((t, s) => t + (PEN[s] || 0), 0) / Math.max(1, sts.length);
      return { id: d.id, name: (SHORT[r.lift] || {})[d.id] || d.label, value: Math.round(100 * (1 - pen)) };
    });
  }
  function radarSvg(axes) {
    const cx = 170, cy = 148, R = 92, n = axes.length, pt = (i, f, rad) => { const t = (-90 + (360 / n) * i) * Math.PI / 180; return [cx + Math.cos(t) * (rad || R) * f, cy + Math.sin(t) * (rad || R) * f]; };
    const poly = (f) => axes.map((_, i) => pt(i, f).map((v) => v.toFixed(1)).join(',')).join(' ');
    let s = '<svg class="radar" viewBox="0 0 340 292" aria-hidden="true">';
    [0.25, 0.5, 0.75, 1].forEach((f) => { s += '<polygon class="ring-l" points="' + poly(f) + '"/>'; });
    axes.forEach((_, i) => { const p = pt(i, 1); s += '<line class="axis" x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>'; });
    s += '<polygon class="shape" points="' + axes.map((a, i) => pt(i, Math.max(0.06, a.value / 100)).map((v) => v.toFixed(1)).join(',')).join(' ') + '"/>';
    axes.forEach((a, i) => { const p = pt(i, Math.max(0.06, a.value / 100)); s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4.5" fill="var(--' + band(a.value) + ')" stroke="#1a0508" stroke-width="1.5"/>'; });
    axes.forEach((a, i) => { const p = pt(i, 1, R + 26); s += '<text class="lab" x="' + p[0].toFixed(1) + '" y="' + (p[1] - 1).toFixed(1) + '">' + a.name + '</text><text class="val" x="' + p[0].toFixed(1) + '" y="' + (p[1] + 14).toFixed(1) + '">' + a.value + '</text>'; });
    return s + '</svg>';
  }
  const dateStr = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  async function buildSet() {
    const r = S.res, box = $('viewSet');
    if (S.setFor === S.meta.id) return;
    const myId = S.meta.id;
    S.setFor = myId; box.textContent = '';
    const sum = r.summary, prev = await previousSet();
    if (S.meta.id !== myId) return;
    const st = band(sum.score), top = sum.topIssues[0];
    const verdict = sum.reps > 1 ? 'Rep ' + sum.bestRep + ' was your best. Rep ' + sum.worstRep + ' was your weakest.' : (top ? 'One rep scored.' : 'Every check passed.');

    // score ring and verdict
    const C = 2 * Math.PI * 52;
    const ring = h('div', { class: 'ring', role: 'img', 'aria-label': 'Score ' + sum.score + ' out of 100' });
    ring.innerHTML = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="52" fill="none" stroke-width="9"/><circle class="val" cx="60" cy="60" r="52" fill="none" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="' + C.toFixed(2) + '"/></svg>';
    ring.append(h('div', { class: 'in' }, h('b', { text: String(sum.score) }), h('small', { text: 'out of 100' })));
    requestAnimationFrame(() => requestAnimationFrame(() => { const v = ring.querySelector('.val'); if (v) v.style.strokeDashoffset = (C * (1 - sum.score / 100)).toFixed(2); }));
    const scoreblock = h('div', { class: 'scoreblock status-' + st }, ring,
      h('div', { class: 'scoretext' },
        h('p', { class: 'when', text: r.cfg.name + ', ' + dateStr(S.meta.ts) + (S.meta.loadKg ? ', ' + S.meta.loadKg + '\u00A0kg' : '') }),
        h('p', { class: 'gradeword', text: GRADE_WORD[st] }),
        h('p', { class: 'verdict', text: verdict }),
        prev ? h('p', { class: 'cmp', text: compareText(prev, sum) }) : null));

    // download card: the result as a story video or an image, both stamped with the LensD logo and name
    const dlMark = h('span', { class: 'dl-mark', 'aria-hidden': 'true' });
    dlMark.innerHTML = '<svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="13" stroke="currentColor" stroke-width="2.2"/><path d="M12.5 10v12h3.2a6 6 0 0 0 0-12z" fill="currentColor"/><circle cx="23" cy="9.5" r="1.9" fill="#F76701"/></svg>';
    const dl = h('section', { class: 'dlcard', 'aria-label': 'Download your result' },
      h('div', { class: 'dl-head' }, dlMark, h('b', { class: 'dl-name' }, 'Lens', h('i', { text: 'D' })), h('span', { class: 'dl-tag', text: 'Download result' })),
      h('p', { class: 'dl-sub', text: Story.supported() ? 'Save this result with the LensD logo and name. Post it to Instagram or send it to your coach.' : 'Save this result as an image with the LensD logo and name.' }),
      h('div', { class: 'dl-btns' + (Story.supported() ? '' : ' solo') },
        Story.supported() ? h('button', { class: 'btn primary', type: 'button', onclick: openStory }, icon('film', 20), 'Story video') : null,
        h('button', { class: 'btn' + (Story.supported() ? '' : ' primary'), type: 'button', onclick: openReport }, icon('image', 20), 'Image')));

    // the one thing to fix first, then the rest
    const drillFor = (it) => (FIXES[r.lift] || {})[it.id] || 'Film again and compare.';
    const watchBtn = (it) => { const k = repForIssue(it); return h('button', { class: 'btn small', type: 'button', onclick: () => watchRep(k) }, icon('play', 16), 'Watch rep ' + (k + 1)); };
    const fix = top
      ? h('section', { class: 'fixfirst' }, h('h3', { text: 'Fix this first' }),
          h('div', { class: 'fixtop' }, h('p', { class: 'fixtitle', text: top.label }), h('span', { class: 'pill ' + top.worst, text: top.count + ' of ' + sum.reps + ' reps' })),
          h('p', { text: top.cue }),
          h('p', { class: 'drill' }, h('strong', { text: 'Try this: ' }), drillFor(top)),
          watchBtn(top))
      : h('section', { class: 'clean' }, h('h3', { text: 'Clean set' }), h('p', { text: 'Every scored check passed on every rep. Add load or reps next time and film it again to track progress.' }));
    const rest = sum.topIssues.slice(1);
    const more = rest.length ? h('section', { class: 'sec' }, h('h3', { text: 'Also worth fixing' }),
      h('div', null, rest.map((it) => h('details', { class: 'fixrow' },
        h('summary', null, h('span', { class: 't', text: it.label }), h('span', { class: 'pill ' + it.worst, text: it.count + ' of ' + sum.reps })),
        h('div', { class: 'body' }, h('p', { text: it.cue }), h('p', null, h('strong', { text: 'Try this: ', style: 'color:var(--txt);font-weight:600' }), drillFor(it)), watchBtn(it)))))) : null;

    // shape of the set
    const axes = radarAxes(r);
    const shape = h('section', { class: 'sec' }, h('h3', { text: 'Shape of your set' }), h('p', { class: 'sub', text: '100 means every rep passed that check.' }),
      h('div', { role: 'img', 'aria-label': axes.map((a) => a.name + ' ' + a.value).join(', ') }));
    shape.lastChild.innerHTML = radarSvg(axes);

    // rep by rep
    const bars = h('section', { class: 'sec' }, h('h3', { text: 'Score for each rep' }), h('p', { class: 'sub', text: 'Tap a rep to watch it.' }),
      h('div', { class: 'repbars' }, r.reps.map((rep, k) => h('button', { class: 'rb status-' + band(rep.score), type: 'button', 'aria-label': 'Rep ' + rep.n + ', score ' + rep.score + '. Watch it.', onclick: () => watchRep(k) },
        h('span', { class: 'col' }, h('span', { class: 'v', text: String(rep.score) }), h('i', { style: 'height:' + Math.max(6, Math.round(rep.score * 0.88)) + 'px' })),
        h('span', { class: 'n', text: 'Rep ' + rep.n })))));

    // set numbers: glass dashboard tiles
    const GI = {
      bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3L5.5 13.5H11L10 21l7.5-10.5H12z"/></svg>',
      down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7l6 6 3.5-3.5L20 16"/><path d="M20 10.5V16h-5.5"/></svg>',
      even: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9h14M5 15h14"/></svg>',
      eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.6"/></svg>'
    };
    const cleanN = r.reps.filter((x) => x.score >= 90).length, bestRep = r.reps[(sum.bestRep || 1) - 1] || r.reps[0];
    const pct = (val, unit, cap) => h('div', { class: 'gd-pct' }, h('b', null, String(val), h('i', { text: unit })), h('span', { text: cap }));
    const cell = (ic, label, value, unit, hint) => { const i = h('span', { class: 'gd-ic', 'aria-hidden': 'true' }); i.innerHTML = ic; return h('li', { class: 'gd-cell' }, i, h('div', { class: 'gd-txt' }, h('span', { class: 'gd-l', text: label }), h('b', { class: 'gd-n' }, value, unit ? h('small', { text: unit }) : null), h('span', { class: 'gd-h', text: hint }))); };
    const numbers = h('section', { class: 'sec' }, h('h3', { text: 'Set numbers' }),
      h('div', { class: 'gd' },
        h('div', { class: 'gd-pcts' },
          pct(Math.round(100 * cleanN / Math.max(1, sum.reps)), '%', cleanN + ' of ' + sum.reps + (sum.reps === 1 ? ' rep' : ' reps') + ' scored 90 or more'),
          pct(bestRep.score, '/100', sum.reps > 1 ? 'Rep ' + sum.bestRep + ' was your best' : 'Your one rep')),
        h('ul', { class: 'gd-grid' },
          cell(GI.bolt, 'Peak bar speed', sum.peakSpeed.toFixed(2), 'm/s', 'on the fastest rep'),
          cell(GI.down, 'Speed drop', String(sum.velLoss), '%', 'first rep to last'),
          cell(GI.even, 'Consistency', String(sum.consistency), '/100', 'how alike the reps were'),
          cell(GI.eye, 'Tracking', String(r.trackQuality), '%', 'how sure the read is'))));

    // next steps
    const waMsg = 'Hi ' + BRAND.coachName + ', I graded my ' + r.cfg.name.toLowerCase() + ' set on ' + BRAND.product + ' (' + sum.score + '/100, ' + sum.reps + ' reps). I would like to book a call.';
    const cta = h('div', { class: 'cta-block' },
      h('a', { class: 'btn primary big', href: Brand.wa(waMsg), target: '_blank', rel: 'noopener' }, BRAND.ctaLabel + ' about this set'),
      h('p', { class: 'fine center', text: 'Opens WhatsApp with your result ready to send. ' + BRAND.whatsappShown }),
      h('div', { class: 'cta2 one' },
        h('button', { class: 'btn', type: 'button', onclick: newSet }, icon('redo', 18), 'New set')));

    // full table for coaches and curious lifters
    const defs = r.cfg.checkDefs.filter((d) => d.type === 'score');
    const rows = r.reps.map((rep) => h('tr', null, h('td', { text: '#' + rep.n }), h('td', { text: String(rep.score), class: rep.score >= 90 ? 'pass' : rep.score >= 75 ? 'warn' : 'fail' }),
      rep.checks.filter((c) => c.type === 'score').map((c) => h('td', { class: c.status }, h('span', { class: 'sr', text: (c.status === 'pass' ? 'Pass: ' : c.status === 'warn' ? 'Needs attention: ' : 'Fail: ') }), c.display)),
      h('td', { text: rep.peakUp.toFixed(2) + ' m/s' })));
    const detail = h('details', { class: 'more' }, h('summary', { text: 'All measurements' }),
      h('div', { class: 'inner' },
        h('div', { class: 'tablewrap' }, h('table', null, h('thead', null, h('tr', null, h('th', { text: 'Rep' }), h('th', { text: 'Score' }), defs.map((d) => h('th', { text: d.label })), h('th', { text: 'Peak speed' }))), h('tbody', null, rows))),
        h('p', { class: 'fine', style: 'margin-top:10px', text: 'Tracking confidence ' + r.trackQuality + '%. Distances scaled to ' + r.heightCm + ' cm height. Angles measured in the camera plane. Speed drop is the fall in peak bar speed from the first to the last rep.' + (r.notes.length ? ' ' + r.notes.join(' ') : '') })));

    box.append(h('div', { class: 'summary' }, h('div', { class: 'suma' }, scoreblock, dl, fix, more), h('div', { class: 'sumb' }, shape, bars, numbers, cta, detail)));
  }
  function repForIssue(it) {
    const r = S.res; let pick = null;
    for (const n of it.reps) {
      const c = r.reps[n - 1].checks.find((x) => x.id === it.id);
      if (c && c.status === 'fail') return n - 1;
      if (pick == null) pick = n - 1;
    }
    return pick == null ? 0 : pick;
  }
  function watchRep(k) {
    setTab('replay');
    requestAnimationFrame(() => {
      S.loop = true; $('loopBtn').setAttribute('aria-pressed', 'true');
      selectRep(k); play();
      window.scrollTo(0, 0);
    });
  }
  function compareText(prev, sum) {
    const d = sum.score - prev.score, when = dateStr(prev.ts), lift = LIFT_NAMES[prev.lift].toLowerCase();
    if (d > 0) return 'Up ' + d + (d === 1 ? ' point' : ' points') + ' on your last ' + lift + ' set (' + when + ').';
    if (d < 0) return 'Down ' + (-d) + (d === -1 ? ' point' : ' points') + ' from your last ' + lift + ' set (' + when + ').';
    return 'Same score as your last ' + lift + ' set (' + when + ').';
  }
  function newSet() { show('start'); goStep(1); }

  // local calendar day for file names, so a late-night set is not stamped with the next or previous UTC day
  function localDay(ts) { const d = new Date(ts || Date.now()), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }

  // ---------- report card ----------
  function modal(content) { const b = $('modalBox'); b.textContent = ''; b.append(...[].concat(content)); $('modal').hidden = false; }
  function closeModal() { S.storyCancel = true; $('modal').hidden = true; if (S.cardUrl) { URL.revokeObjectURL(S.cardUrl); S.cardUrl = null; } if (S.storyUrl) { URL.revokeObjectURL(S.storyUrl); S.storyUrl = null; } }
  async function openReport() {
    toast('Drawing report card');
    let blob;
    try { blob = await Report.render(S.res, { ts: S.meta.ts, loadKg: S.meta.loadKg }, BRAND); } catch (e) { toast('Could not draw the report card'); return; }
    S.cardUrl = URL.createObjectURL(blob);
    const hint = h('p', { class: 'fine', style: 'margin:0', text: '' });
    const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const fname = 'LensD-' + S.res.lift + '-' + localDay(S.meta.ts) + '.png';
      let dl = null; try { dl = typeof claude !== 'undefined' && claude.use ? await claude.use('downloads') : null; } catch (e) {}
      if (dl) {
        try { await dl.save({ filename: fname, data: blob }); toast('Saved'); }
        catch (e) { if (!e || e.code !== 'declined') hint.textContent = 'Could not save the image. Press and hold it to save.'; }
        return;
      }
      // ordinary website: a normal download link
      try {
        const a = document.createElement('a'); a.href = S.cardUrl; a.download = fname; document.body.appendChild(a); a.click(); a.remove();
        hint.textContent = 'If nothing downloaded, press and hold the image to save it.';
      } catch (e) { hint.textContent = 'Press and hold the image to save it.'; }
    } }, 'Save image');
    const btns = [save];
    // phones can send the card straight to WhatsApp or Instagram through the share sheet
    try {
      const file = new File([blob], 'LensD-report-card.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        btns.push(h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.share({ files: [file], title: BRAND.product + ' form check' }); } catch (e) {} } }, 'Share'));
      }
    } catch (e) {}
    btns.push(h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'));
    modal([h('img', { src: S.cardUrl, alt: 'Report card for the set' }), hint, h('div', { class: 'cta' + (btns.length === 3 ? ' three' : '') }, btns)]);
  }

  // ---------- story video ----------
  async function saveBlob(blob, fname, hint) {
    let dl = null; try { dl = typeof claude !== 'undefined' && claude.use ? await claude.use('downloads') : null; } catch (e) {}
    if (dl) {
      try { await dl.save({ filename: fname, data: blob }); toast('Saved'); }
      catch (e) { if (!e || e.code !== 'declined') hint.textContent = 'Could not save the file. Use Share instead.'; }
      return;
    }
    try {
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      hint.textContent = 'If nothing downloaded, use Share and choose Save Video.';
    } catch (e) { hint.textContent = 'Could not save the file. Use Share instead.'; }
  }
  async function openStory() {
    const r = S.res;
    if (!Story.supported()) {
      modal([h('h3', { style: 'margin:6px 6px 0', text: 'Story video is not available here' }),
        h('p', { class: 'fine', style: 'margin:0 6px', text: 'This browser cannot create video files. Open LensD in Chrome or Safari to make one, or save the report card image instead.' }),
        h('div', { class: 'cta' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { closeModal(); openReport(); } }, 'Report card'), h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'))]);
      return;
    }
    const bar = h('i'), pct = h('span', { text: '0%' }), txt = h('p', { class: 'fine', style: 'margin:0 6px', text: 'Starting' });
    const cancel = h('button', { class: 'btn', type: 'button', onclick: () => { closeModal(); } }, 'Cancel');
    modal([h('h3', { style: 'margin:6px 6px 0', text: 'Making your story video' }),
      h('p', { class: 'fine', style: 'margin:0 6px', text: 'It is made on this device and not uploaded. Keep this screen open.' }),
      h('div', { class: 'progress', style: 'margin:8px 6px' }, h('div', { class: 'bar' }, bar), pct), txt, cancel]);
    S.storyCancel = false;
    let wl = null; try { if (navigator.wakeLock) wl = await navigator.wakeLock.request('screen'); } catch (e) {}
    const release = () => { try { if (wl) wl.release(); } catch (e) {} };
    const top = r.summary.topIssues[0];
    let out;
    try {
      out = await Story.render({
        res: r, url: S.url, vw: S.vw, vh: S.vh, meta: S.meta, fix: top ? { drill: (FIXES[r.lift] || {})[top.id] } : null,
        cancelled: () => S.storyCancel,
        onProgress: (p, t) => { const v = Math.round(p * 100); bar.style.width = v + '%'; pct.textContent = v + '%'; txt.textContent = t; }
      });
    } catch (e) {
      release();
      if (S.storyCancel || (e && e.message === 'cancel')) return;
      modal([h('h3', { style: 'margin:6px 6px 0', text: 'Could not make the video' }),
        h('p', { class: 'fine', style: 'margin:0 6px', text: e && e.message === 'unsupported' ? 'This device cannot encode video in the browser. Try Chrome or Safari, or save the report card image.' : 'Something went wrong while drawing the video. Try again, or save the report card image.' }),
        h('div', { class: 'cta' }, h('button', { class: 'btn primary', type: 'button', onclick: openStory }, 'Try again'), h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'))]);
      return;
    }
    release();
    if (S.storyCancel) return;
    S.storyUrl = URL.createObjectURL(out.blob);
    const mb = (out.blob.size / 1048576).toFixed(1);
    const hint = h('p', { class: 'fine', style: 'margin:0 6px', text: Math.round(out.seconds) + ' s, 1080 by 1920, ' + mb + ' MB. Ready for an Instagram story.' });
    const btns = [h('button', { class: 'btn primary', type: 'button', onclick: () => saveBlob(out.blob, out.name, hint) }, 'Save video')];
    try {
      const file = new File([out.blob], out.name, { type: 'video/mp4' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) btns.push(h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.share({ files: [file], title: BRAND.product + ' form check' }); } catch (e) {} } }, 'Share'));
    } catch (e) {}
    btns.push(h('button', { class: 'btn', type: 'button', onclick: closeModal }, 'Close'));
    const vEl = h('video', { class: 'storyprev', src: S.storyUrl, controls: true, playsinline: true, loop: true, muted: true, autoplay: true });
    vEl.muted = true;
    modal([vEl, hint, h('div', { class: 'cta' + (btns.length === 3 ? ' three' : '') }, btns)]);
    const pp = vEl.play(); if (pp && pp.catch) pp.catch(() => {});
  }

  // ---------- history ----------
  async function openHistory() {
    show('history');
    const pick = $('histLiftPick'); pick.textContent = '';
    ['bench', 'squat', 'deadlift'].forEach((l) => pick.append(h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(S.histLift === l), onclick: () => { S.histLift = l; openHistory(); } }, LIFT_NAMES[l])));
    $('histNew').onclick = newSet;
    let list = [];
    try { list = await Store.list(); } catch (e) {}
    $('histSub').textContent = Store.synced ? 'Graded sets saved to your account. Videos are never stored.' : 'Graded sets saved in this browser. Videos are never stored.';
    const mine = list.filter((x) => x.lift === S.histLift);
    $('histChartTitle').textContent = LIFT_NAMES[S.histLift] + ' set score over time';
    requestAnimationFrame(() => Charts.historyChart($('chHist'), mine.slice().reverse().map((x) => ({ ts: x.ts, score: x.score }))));
    const box = $('histList'); box.textContent = '';
    if (!mine.length) { box.append(h('p', { class: 'fine', text: 'No saved ' + LIFT_NAMES[S.histLift].toLowerCase() + ' sets yet. Grade one and it appears here.' })); return; }
    mine.forEach((x) => {
      const det = h('div', { class: 'hdetail', hidden: true },
        h('div', { class: 'tiles' }, x.repScores.map((s, k) => h('div', { class: 'tile' }, h('small', { text: 'Rep ' + (k + 1) }), h('b', { text: String(s) })))),
        h('p', { class: 'fine', style: 'margin:0 0 8px', text: 'Peak speed ' + x.peakSpeed.toFixed(2) + ' m/s, speed drop ' + x.velLoss + '%, consistency ' + x.consistency + ', height ' + x.heightCm + ' cm' }),
        (x.issues && x.issues.length) ? h('p', { class: 'fine', style: 'margin:0 0 10px', text: 'Fix next: ' + x.issues.map((i) => i.label + ' (' + i.count + ')').join(', ') }) : h('p', { class: 'fine', style: 'margin:0 0 10px', text: 'No form flags.' }),
        h('button', { class: 'btn small', type: 'button', onclick: async () => { await Store.remove(x.id); toast('Deleted'); openHistory(); refreshRecent(); } }, 'Delete this set'));
      const item = h('button', { class: 'hitem', type: 'button', onclick: () => { det.hidden = !det.hidden; } },
        h('b', { text: LIFT_NAMES[x.lift] }), h('span', { class: 'sc status-' + band(x.score), text: String(x.score) }),
        h('span', { class: 'tiny', text: dateStr(x.ts) + ', ' + x.reps + ' reps' + (x.loadKg ? ', ' + x.loadKg + ' kg' : '') }));
      box.append(h('div', null, item, det));
    });
  }

  // ---------- wiring ----------
  function wire() {
    $('playBtn').addEventListener('click', () => (S.playing ? pause() : play()));
    $('bigPlay').addEventListener('click', play);
    $('stage').addEventListener('click', (e) => { if (e.target === $('bigPlay') || $('bigPlay').contains(e.target)) return; if (S.playing) pause(); });
    vid.addEventListener('play', () => setPlaying(true));
    vid.addEventListener('pause', () => { setPlaying(false); update(vid.currentTime, true); });
    vid.addEventListener('ended', () => { setPlaying(false); });
    vid.addEventListener('seeked', () => { if (!S.playing) update(vid.currentTime); });
    $('scrub').addEventListener('input', (e) => { pause(); seek(parseFloat(e.target.value)); });
    const step = (d) => { pause(); seek((vid.currentTime || 0) + d * (S.res ? S.res.dt : 1 / 15)); };
    $('stepBack').addEventListener('click', () => step(-1));
    $('stepFwd').addEventListener('click', () => step(1));
    $('speedBtn').addEventListener('click', () => { const rates = [1, 0.5, 0.25]; S.rate = rates[(rates.indexOf(S.rate) + 1) % rates.length]; vid.playbackRate = S.rate; $('speedBtn').textContent = (S.rate === 1 ? '1' : String(S.rate)) + '\u00D7'; });
    $('loopBtn').addEventListener('click', () => { S.loop = !S.loop; $('loopBtn').setAttribute('aria-pressed', String(S.loop)); if (S.loop) { S.repSel = S.lastRep; toast('Looping rep ' + (S.repSel + 1) + '. Tap a rep tile to change it.'); } });
    $('rawBtn').addEventListener('click', () => { S.raw = !S.raw; $('rawBtn').setAttribute('aria-pressed', String(S.raw)); vid.style.filter = S.raw ? 'brightness(0.6)' : ''; $('rawTag').hidden = !S.raw; update(vid.currentTime || 0, true); });
    $('moreLive').addEventListener('toggle', () => { if ($('moreLive').open) layoutCharts(); });
    $('tabReplay').addEventListener('click', () => setTab('replay'));
    $('tabSet').addEventListener('click', () => setTab('set'));
    ['chH', 'chV'].forEach((id) => {
      const c = $(id); let down = false;
      const go = (e) => { if (!S.charts) return; pause(); seek(S.charts.h.timeAt(e.clientX)); };
      c.addEventListener('pointerdown', (e) => { down = true; try { c.setPointerCapture(e.pointerId); } catch (x) {} go(e); });
      c.addEventListener('pointermove', (e) => { if (down) go(e); });
      c.addEventListener('pointerup', () => { down = false; });
      c.addEventListener('pointercancel', () => { down = false; });
    });
    $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('modal').hidden) closeModal(); });
    let rt = 0;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { fitStage(); layoutCharts(); if (S.res && S.screen === 'history') openHistory(); update(vid.currentTime || 0, true); }, 120); });
    window.LG = { S, Analysis, h }; // handle for testing
  }
  initStart(); wire();
})();
