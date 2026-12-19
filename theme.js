/* theme.js: the Day / Night switch for LensD. Shares the key "cd-theme" with the Coach D site, so one choice covers both.
   The page follows the device setting until the visitor picks a mode. The early script in <head> sets data-theme first. */
(function () {
  'use strict';
  var h = document.documentElement, K = 'cd-theme', stored = null;
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  try { var v = localStorage.getItem(K); if (v === 'light' || v === 'dark') stored = v; } catch (e) {}
  var seg = [].slice.call(document.querySelectorAll('[data-theme-set]'));
  var round = [].slice.call(document.querySelectorAll('[data-theme-toggle]'));
  function paint(t) {
    seg.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-theme-set') === t ? 'true' : 'false'); });
    round.forEach(function (b) { b.setAttribute('aria-label', t === 'light' ? 'Switch to Night mode' : 'Switch to Day mode'); b.title = t === 'light' ? 'Night mode' : 'Day mode'; });
  }
  function apply(t, persist, animate) {
    if (animate && !reduce) { h.classList.add('theme-fade', 'no-intro'); setTimeout(function () { h.classList.remove('theme-fade'); }, 480); }
    h.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#F6F1EB' : '#0b0304');
    paint(t);
    if (persist) { stored = t; try { localStorage.setItem(K, t); } catch (e) {} }
  }
  seg.forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); apply(b.getAttribute('data-theme-set'), true, true); }); });
  round.forEach(function (b) { b.addEventListener('click', function () { apply(h.getAttribute('data-theme') === 'light' ? 'dark' : 'light', true, true); }); });
  if (mq) {
    var onq = function (e) { if (!stored) apply(e.matches ? 'light' : 'dark', false, true); };
    if (mq.addEventListener) mq.addEventListener('change', onq); else if (mq.addListener) mq.addListener(onq);
  }
  addEventListener('storage', function (e) { if (e.key === K && (e.newValue === 'light' || e.newValue === 'dark')) apply(e.newValue, false, false); });
  paint(h.getAttribute('data-theme') || 'dark');
})();
