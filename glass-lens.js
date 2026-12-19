/* GlassLens
   A glass capsule that slides to the chosen option and stretches while it travels.
   It follows the page's own selected state, so the app code does not change:
     GlassLens.auto([{ sel:'.seg-tabs', item:'.tab', active:'[aria-selected="true"]', variant:'under', drag:true }]);
   variant "under": the lens sits behind the option text (tabs, nav links, small toggles).
   variant "over":  the lens is a clear sheet on top of the chosen card (cards, tiles).
   follow:true  the lens also glides to whichever option the mouse or keyboard focus is on, and goes back to the chosen one on leave.
   tone:'lime'  adds the class gl-lime so the page can colour the lens (see style.css).
   Tap, keyboard and screen readers keep using the real buttons. The lens is decoration (aria-hidden). */
(function (g) {
  'use strict';
  var d = g.document;
  var mq = g.matchMedia ? g.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function boxOf(c, el) {
    var cr = c.getBoundingClientRect(), er = el.getBoundingClientRect();
    var sx = c.offsetWidth ? cr.width / c.offsetWidth : 1, sy = c.offsetHeight ? cr.height / c.offsetHeight : 1;
    return { x: (er.left - cr.left) / sx - c.clientLeft + c.scrollLeft, y: (er.top - cr.top) / sy - c.clientTop + c.scrollTop, w: er.width / sx, h: er.height / sy };
  }
  function px(r) { return { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }; }
  function same(a, b) { return a && b && Math.abs(a.x - b.x) < .5 && Math.abs(a.y - b.y) < .5 && Math.abs(a.w - b.w) < .5 && Math.abs(a.h - b.h) < .5; }
  function union(a, b) {
    var x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }

  function Lens(c, o) {
    this.c = c; this.o = o; this.rect = null; this.cur = null; this.anim = null; this.t = 0; this.q = 0; this.drag = null;
    var cs = g.getComputedStyle(c);
    if (cs.position === 'static') c.style.position = 'relative';
    c.classList.add('gl-host', 'gl-' + o.variant);
    if (o.tone) c.classList.add('gl-' + o.tone);
    var L = this.lens = d.createElement('i');
    L.className = 'gl-lens'; L.setAttribute('aria-hidden', 'true');
    c.appendChild(L);
    var self = this;
    this.mo = new MutationObserver(function (recs) {
      var real = false;
      for (var i = 0; i < recs.length; i++) { if (recs[i].target !== L) { real = true; break; } }
      if (!real) return;
      if (L.parentNode !== c) c.appendChild(L);
      self.queue(true);
    });
    this.mo.observe(c, { attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'aria-current', 'hidden'], subtree: true, childList: true });
    if (g.ResizeObserver) { this.ro = new g.ResizeObserver(function () { self.queue(false); }); this.ro.observe(c); }
    g.addEventListener('resize', function () { self.queue(false); });
    if (d.fonts && d.fonts.ready) d.fonts.ready.then(function () { self.queue(false); });
    this.wire();
    this.sync(false);
  }

  Lens.prototype.items = function () {
    var all = this.c.querySelectorAll(this.o.item), out = [];
    for (var i = 0; i < all.length; i++) if (all[i].getClientRects().length) { if (!all[i].classList.contains('gl-item')) all[i].classList.add('gl-item'); out.push(all[i]); }
    return out;
  };
  Lens.prototype.queue = function (animate) {
    var self = this;
    if (animate && !this.qa) this.qa = true;
    if (this.q) return;
    this.q = g.requestAnimationFrame(function () { var a = self.qa; self.q = 0; self.qa = false; self.sync(a); });
  };
  Lens.prototype.apply = function (r) {
    var s = this.lens.style, p = px(r);
    s.left = p.left; s.top = p.top; s.width = p.width; s.height = p.height;
    this.rect = r;
  };
  Lens.prototype.stop = function () {
    if (!this.anim) return;
    var cs = g.getComputedStyle(this.lens);
    var now = { x: parseFloat(cs.left) || 0, y: parseFloat(cs.top) || 0, w: parseFloat(cs.width) || 0, h: parseFloat(cs.height) || 0 };
    this.anim.onfinish = null; this.anim.oncancel = null; this.anim.cancel(); this.anim = null;
    this.lens.classList.remove('gl-move');
    this.rect = now; this.apply(now);
  };
  Lens.prototype.mark = function (a) {
    if (this.under === a) return;
    if (this.under) this.under.classList.remove('gl-cur');
    if (a) a.classList.add('gl-cur');
    this.under = a;
    this.mo.takeRecords();
  };
  Lens.prototype.sync = function (animate) {
    if (this.drag && this.drag.moved) return;
    var L = this.lens, act = this.o.active, a = null, its = this.items();
    if (this.hov && this.c.contains(this.hov) && its.indexOf(this.hov) > -1) a = this.hov;
    else { this.hov = null; for (var i = 0; i < its.length; i++) if (its[i].matches(act)) { a = its[i]; break; } }
    if (!a) { L.classList.remove('gl-on'); this.mark(null); if (!this.o.follow) { this.cur = null; this.rect = null; } return; }
    var to = boxOf(this.c, a);
    if (!to.w || !to.h) { L.classList.remove('gl-on'); this.mark(null); if (!this.o.follow) { this.cur = null; this.rect = null; } return; }
    this.mark(a);
    var rad = g.getComputedStyle(a).borderTopLeftRadius;
    L.style.borderRadius = (this.o.radius === 'full') ? '999px' : (rad && rad !== '0px' ? rad : '999px');
    var first = !this.cur || !this.c.contains(this.cur) || !this.rect;
    var moved = a !== this.cur || this.force; this.force = false;
    this.cur = a;
    if (this.anim) this.stop();
    if (first || !animate || !moved || mq.matches || !L.animate) {
      this.apply(to); L.classList.add('gl-on'); return;
    }
    var from = this.rect;
    if (same(from, to)) { this.apply(to); return; }
    var now = g.performance.now(), rapid = now - this.t < 320; this.t = now;
    var u = union(from, to), self = this;
    var kf = rapid
      ? [px(from), px(to)]
      : [Object.assign({ offset: 0, easing: 'cubic-bezier(.22,.9,.2,1)' }, px(from)),
         Object.assign({ offset: .42, easing: 'cubic-bezier(.4,0,.2,1)' }, px(u)),
         Object.assign({ offset: 1 }, px(to))];
    this.apply(to);
    L.classList.add('gl-on', 'gl-move');
    var an = this.anim = L.animate(kf, { duration: rapid ? 150 : (this.o.dur || 280), easing: 'linear' });
    an.onfinish = an.oncancel = function () { if (self.anim === an) { self.anim = null; L.classList.remove('gl-move'); } };
  };

  Lens.prototype.wire = function () {
    var self = this, c = this.c, L = this.lens, o = this.o;
    function itemOf(t) { var n = t && t.closest ? t.closest(o.item) : null; return n && c.contains(n) ? n : null; }
    function release() { L.classList.remove('gl-lift'); }
    c.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      var it = itemOf(e.target); if (!it) return;
      L.classList.add('gl-lift');
      g.addEventListener('pointerup', release, { once: true }); g.addEventListener('pointercancel', release, { once: true });
      if (o.drag && it === self.cur && self.rect) {
        self.drag = { id: e.pointerId, x0: e.clientX, r0: self.rect, moved: false };
      }
    });
    if (o.follow) {
      var go = function (it) { if (it !== self.hov) { self.hov = it; self.queue(true); } };
      c.addEventListener('pointerover', function (e) { if (e.pointerType === 'touch') return; var it = itemOf(e.target); if (it) go(it); });
      c.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'touch') go(null); });
      c.addEventListener('focusin', function (e) { var it = itemOf(e.target); if (it && it.matches(':focus-visible')) go(it); });
      c.addEventListener('focusout', function (e) { if (!c.contains(e.relatedTarget)) go(null); });
    }
    if (!o.drag) return;
    c.style.touchAction = 'pan-y';
    c.addEventListener('click', function (ev) {
      if (self.swallow && g.performance.now() - self.swallow < 450) { self.swallow = 0; ev.stopPropagation(); ev.preventDefault(); }
    }, true);
    c.addEventListener('pointermove', function (e) {
      var D = self.drag; if (!D || e.pointerId !== D.id) return;
      var dx = e.clientX - D.x0;
      if (!D.moved) {
        if (Math.abs(dx) < 6) return;
        D.moved = true; if (self.anim) self.stop();
        try { c.setPointerCapture(e.pointerId); } catch (x) {}
        L.classList.add('gl-drag');
      }
      var its = self.items(), first = boxOf(c, its[0]), last = boxOf(c, its[its.length - 1]);
      var x = Math.max(first.x, Math.min(last.x + last.w - D.r0.w, D.r0.x + dx));
      self.apply({ x: x, y: D.r0.y, w: D.r0.w, h: D.r0.h });
    });
    function end(e) {
      var D = self.drag; if (!D || (e && e.pointerId !== D.id)) return;
      self.drag = null; L.classList.remove('gl-drag');
      if (!D.moved) return;
      try { c.releasePointerCapture(D.id); } catch (x) {}
      var mid = self.rect.x + self.rect.w / 2, best = null, bd = 1e9, its = self.items();
      for (var i = 0; i < its.length; i++) { var b = boxOf(c, its[i]), dd = Math.abs(b.x + b.w / 2 - mid); if (dd < bd) { bd = dd; best = its[i]; } }
      self.force = true;
      if (best && best !== self.cur) best.click();
      self.swallow = g.performance.now();
      self.queue(true);
    }
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  };

  var GL = {
    bind: function (c, o) {
      if (!c || c._gl) return c && c._gl;
      o = o || {}; o.item = o.item || ':scope > *'; o.active = o.active || '[aria-pressed="true"]'; o.variant = o.variant || 'under';
      return (c._gl = new Lens(c, o));
    },
    auto: function (list) {
      function scan() { for (var i = 0; i < list.length; i++) { var n = d.querySelectorAll(list[i].sel); for (var j = 0; j < n.length; j++) GL.bind(n[j], Object.assign({}, list[i])); } }
      scan();
      if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', scan);
      var qs = 0;
      new MutationObserver(function () { if (!qs) qs = g.requestAnimationFrame(function () { qs = 0; scan(); }); }).observe(d.documentElement, { childList: true, subtree: true });
    }
  };
  g.GlassLens = GL;
})(window);
