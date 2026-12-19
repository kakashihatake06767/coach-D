/* site.js: the lift tabs and the mobile menu on the LensD landing page. */
(function () {
  'use strict';
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.seg-tabs [role="tab"]'));
  function pick(tab, focus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      var p = document.getElementById(t.getAttribute('aria-controls'));
      if (p) p.hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { pick(t, false); });
    t.addEventListener('keydown', function (e) {
      var k = e.key, n = -1;
      if (k === 'ArrowRight') n = (i + 1) % tabs.length;
      else if (k === 'ArrowLeft') n = (i + tabs.length - 1) % tabs.length;
      else if (k === 'Home') n = 0;
      else if (k === 'End') n = tabs.length - 1;
      if (n >= 0) { e.preventDefault(); pick(tabs[n], true); }
    });
  });

  // FAQ: opening one question closes the others
  var faqs = Array.prototype.slice.call(document.querySelectorAll('details.faq'));
  faqs.forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (!d.open) return;
      faqs.forEach(function (o) { if (o !== d) o.open = false; });
    });
  });

  var menu = document.getElementById('menu');
  if (menu) {
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) menu.open = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
    document.addEventListener('click', function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  }

  // landing nav: mark the section in view, so the lens rests on it and glides to whichever link the mouse is on
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.lp-nav a[href^="#"]'));
  if (navLinks.length) {
    var secs = navLinks.map(function (a) { return document.querySelector(a.getAttribute('href')); }), spyRaf = 0;
    var spy = function () {
      spyRaf = 0;
      var y = window.innerHeight * 0.38, cur = -1;
      secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top <= y) cur = i; });
      navLinks.forEach(function (a, i) { if (i === cur) { if (a.getAttribute('aria-current') !== 'true') a.setAttribute('aria-current', 'true'); } else if (a.hasAttribute('aria-current')) a.removeAttribute('aria-current'); });
    };
    window.addEventListener('scroll', function () { if (!spyRaf) spyRaf = requestAnimationFrame(spy); }, { passive: true });
    window.addEventListener('resize', spy);
    spy();
  }
})();
