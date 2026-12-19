/* hero.js: drives the cinematic hero. The lifter plays its reps as the page scrolls down and rewinds as it scrolls up.
 * Needs lift-motion.js first. Used by the LensD landing page and the Coach D homepage. */
(function () {
  'use strict';
  var root = document.querySelector('[data-cine]');
  if (!root || !window.LiftMotion) return;
  var stage = root.querySelector('[data-cine-stage]');
  var cv = root.querySelector('[data-cine-canvas]');
  var slotEl = root.querySelector('[data-cine-slot]');
  if (!stage || !cv) return;
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var d = root.dataset;
  function one(n) { return root.querySelector('[data-o="' + n + '"]'); }
  function many(n) { return [].slice.call(root.querySelectorAll('[data-o="' + n + '"]')); }
  var el = { score: one('score'), rep: one('rep'), elbow: one('elbow'), speed: one('speed'), wave: one('wave'), dot: one('wavedot'), prog: one('prog'), tiles: many('tile'), chips: many('chip') };
  var last = {};
  function text(node, key, v) { if (node && last[key] !== v) { last[key] = v; node.textContent = v; } }
  function attr(node, key, name, v) { if (node && last[key] !== v) { last[key] = v; node.setAttribute(name, v); } }

  var m = LiftMotion.create(cv, {
    rim: d.rim, hud: d.hud, base: d.base, arm: d.arm, glow: d.glow, soft: d.soft ? parseFloat(d.soft) : 1,
    onUpdate: function (s) {
      text(el.score, 'score', String(s.score));
      text(el.rep, 'rep', 'Rep ' + (s.rep + 1) + ' of ' + s.reps);
      text(el.elbow, 'elbow', s.elbow + '\u00B0');
      text(el.speed, 'speed', s.speed.toFixed(2));
      if (el.dot) {
        var x = (s.P / s.reps) * 120, y = 34 - s.height * 30;
        attr(el.dot, 'dx', 'cx', x.toFixed(1)); attr(el.dot, 'dy', 'cy', y.toFixed(1));
      }
      s.checks.forEach(function (c, i) { if (el.chips[i]) attr(el.chips[i], 'c' + i, 'data-state', c.state); });
      el.tiles.forEach(function (t, i) {
        var done = i < s.rep || (i === s.rep && s.u >= 0.995);
        var st = done ? 'done' : (i === s.rep ? 'active' : 'idle');
        attr(t, 't' + i, 'data-state', st);
        var v = t.querySelector('em'); if (v) text(v, 'tv' + i, done ? String(s.repScores[i]) : '-');
      });
    }
  });
  if (el.wave) {
    var w = m.waveform, p = '';
    for (var i = 0; i < w.length; i++) p += (i ? 'L' : 'M') + (i / (w.length - 1) * 120).toFixed(1) + ' ' + (34 - w[i] * 30).toFixed(1);
    el.wave.setAttribute('d', p);
  }

  function layout() {
    if (!slotEl) return;
    var a = cv.getBoundingClientRect(), b = slotEl.getBoundingClientRect();
    m.setSlot({ x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height });
  }
  var pend = 0;
  function relayout() { if (!pend) pend = requestAnimationFrame(function () { pend = 0; layout(); }); }
  window.addEventListener('resize', relayout);
  if ('ResizeObserver' in window && slotEl) new ResizeObserver(relayout).observe(slotEl);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  layout();

  var pinned = false, tick = 0;
  function onScroll() {
    tick = 0;
    var r = root.getBoundingClientRect(), travel = r.height - stage.offsetHeight, scrolled = -r.top;
    if (travel <= 0) return;
    var p = Math.max(0, Math.min(1, scrolled / travel));
    if (el.prog) el.prog.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    root.classList.toggle('is-scrolled', scrolled > 24);
    if (reduce) return;
    if (scrolled < 6) { if (pinned) { pinned = false; m.setIdle(true); } return; }
    pinned = true;
    m.setTarget(p * m.REPS);
  }
  function queue() { if (!tick) tick = requestAnimationFrame(onScroll); }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  onScroll();
})();
