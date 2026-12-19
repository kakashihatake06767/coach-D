/* GlassRefract: edge-refraction glass for buttons.
 * Same idea as the "liquid glass" WebGL libraries (a bent bezel, a thin lit rim, a soft blur),
 * but built on the browser's own backdrop-filter, so it is live while the page scrolls or animates,
 * needs no page screenshot and no extra library.
 *
 * For each button it draws a displacement map of that button's exact size and corner radius,
 * feeds it to an SVG feDisplacementMap used as a backdrop-filter, and adds a rim highlight layer.
 * Browsers without SVG backdrop filters (Safari, Firefox, iOS) keep the existing glass look untouched.
 *
 * GlassRefract.init({ selector: '.btn, .nav-cta', ...options })
 * options: bezel (px, default auto), depth (max shift in px, default auto), blur, saturate, bright, light (deg)
 */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var API = { supported: false, init: init, add: add, refresh: refresh };
  window.GlassRefract = API;

  function detect() {
    try {
      var ua = navigator.userAgent || '';
      if (/iPhone|iPad|iPod/.test(ua)) return false;
      if (matchMedia('(forced-colors: active)').matches) return false;
      var b = navigator.userAgentData && navigator.userAgentData.brands;
      var chromium = b ? b.some(function (x) { return /Chromium/i.test(x.brand); }) : (/Chrome\//.test(ua) && !/Firefox/.test(ua));
      if (!chromium) return false;
      return !!(window.CSS && CSS.supports && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)')));
    } catch (e) { return false; }
  }
  API.supported = detect();

  var defs = null, made = {}, specs = {}, items = new Map(), cfg = {}, ro = null, io = null, mo = null, seq = 0, queued = false;

  function ensureDefs() {
    if (defs) return defs;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    defs = document.createElementNS(NS, 'defs'); svg.appendChild(defs);
    document.body.appendChild(svg);
    return defs;
  }

  // signed distance to a rounded rectangle, negative inside; also the outward direction
  function sdf(px, py, hw, hh, r) {
    var ax = Math.abs(px), ay = Math.abs(py);
    var qx = ax - (hw - r), qy = ay - (hh - r);
    var ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    var len = Math.sqrt(ox * ox + oy * oy);
    var d = len + Math.min(Math.max(qx, qy), 0) - r;
    var nx, ny;
    if (len > 1e-6) { nx = ox / len; ny = oy / len; }
    else if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; }
    return { d: d, nx: px < 0 ? -nx : nx, ny: py < 0 ? -ny : ny };
  }

  function buildMaps(w, h, r, bezel, depth, lightDeg) {
    var k = Math.max(1, Math.min(3, Math.ceil(window.devicePixelRatio || 1))), W = w * k, H = h * k;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data;
    var s = document.createElement('canvas'); s.width = W; s.height = H;
    var sx = s.getContext('2d'), simg = sx.createImageData(W, H), sd = simg.data;
    var hw = w / 2, hh = h / 2, la = lightDeg * Math.PI / 180, lx = Math.cos(la), ly = -Math.sin(la);
    for (var j = 0; j < H; j++) {
      for (var i = 0; i < W; i++) {
        var p = (j * W + i) * 4, o = sdf((i + 0.5) / k - hw, (j + 0.5) / k - hh, hw, hh, r), dep = -o.d, R = 128, G = 128, A = 0;
        var cover = Math.max(0, Math.min(1, dep * k + 0.5));          // anti-aliased shape edge
        if (cover > 0 && dep < bezel) {
          var t = Math.max(0, dep) / bezel, m = Math.pow(1 - t, 1.7);   // strongest at the rim, none in the flat middle
          R = 128 - o.nx * m * 127; G = 128 - o.ny * m * 127;           // sample from further inside the button
          var facing = o.nx * lx + o.ny * ly;                           // how much this part of the rim faces the light
          var thin = Math.exp(-Math.max(0, dep) / 1.25), soft = Math.pow(1 - t, 2.4);
          var top = Math.max(0, facing), bot = Math.max(0, -facing);
          A = Math.min(1, thin * (0.1 + 0.9 * Math.pow(top, 1.6)) + thin * 0.32 * Math.pow(bot, 1.6) + soft * (0.1 * top + 0.04)) * cover;
        }
        d[p] = R; d[p + 1] = G; d[p + 2] = 128; d[p + 3] = 255;
        sd[p] = 255; sd[p + 1] = 255; sd[p + 2] = 255; sd[p + 3] = Math.round(A * 255);
      }
    }
    x.putImageData(img, 0, 0); sx.putImageData(simg, 0, 0);
    return { map: c.toDataURL('image/png'), spec: s.toDataURL('image/png') };
  }

  function getFilter(w, h, r, bezel, depth, light) {
    var key = [w, h, r, bezel, depth, light, window.devicePixelRatio || 1].join('x');
    if (made[key]) return made[key];
    var maps = buildMaps(w, h, r, bezel, depth, light), id = 'grf' + (++seq);
    var f = document.createElementNS(NS, 'filter');
    f.setAttribute('id', id); f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse');
    f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
    f.setAttribute('color-interpolation-filters', 'sRGB');
    var im = document.createElementNS(NS, 'feImage');
    im.setAttribute('href', maps.map); im.setAttributeNS('http://www.w3.org/1999/xlink', 'href', maps.map);
    im.setAttribute('x', '0'); im.setAttribute('y', '0'); im.setAttribute('width', w); im.setAttribute('height', h);
    im.setAttribute('preserveAspectRatio', 'none'); im.setAttribute('result', 'map');
    var dm = document.createElementNS(NS, 'feDisplacementMap');
    dm.setAttribute('in', 'SourceGraphic'); dm.setAttribute('in2', 'map'); dm.setAttribute('scale', String(depth * 2));
    dm.setAttribute('xChannelSelector', 'R'); dm.setAttribute('yChannelSelector', 'G');
    f.appendChild(im); f.appendChild(dm); ensureDefs().appendChild(f);
    return (made[key] = { id: id, spec: maps.spec });
  }

  function radiusOf(el, w, h) {
    var v = parseFloat(getComputedStyle(el).borderTopLeftRadius);
    if (!isFinite(v)) v = h / 2;
    return Math.max(0, Math.min(v, Math.min(w, h) / 2));
  }

  // A button inside another element that has its own backdrop-filter can only "see" that parent, not the page,
  // so refraction would show nothing. Those buttons keep the lit rim and bevel only.
  function nestedBackdrop(el) {
    for (var p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      var cs = getComputedStyle(p), v = cs.backdropFilter || cs.webkitBackdropFilter;
      if (v && v !== 'none') return true;
    }
    return false;
  }

  function apply(el, st) {
    var rect = el.getBoundingClientRect();
    var w = Math.round(el.offsetWidth || rect.width), h = Math.round(el.offsetHeight || rect.height);
    if (w < 8 || h < 8 || w > 900 || h > 400) { off(el, st); return; }
    if (st.w === w && st.h === h && st.on) return;
    var r = Math.round(radiusOf(el, w, h)), o = st.opt;
    var bezel = Math.round(o.bezel || Math.max(6, Math.min(16, Math.min(w, h) * 0.3)));
    var depth = Math.round((o.depth || Math.max(6, Math.min(15, Math.min(w, h) * 0.3))) * 10) / 10;
    var f = getFilter(w, h, r, bezel, depth, o.light == null ? 125 : o.light);
    st.spec.style.backgroundImage = 'url("' + f.spec + '")';
    if (nestedBackdrop(el)) {
      el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
      el.classList.remove('gr-on'); el.classList.add('gr-flat');
    } else {
      var chain = (o.blur ? 'blur(' + o.blur + 'px) ' : '') + 'url(#' + f.id + ')' + ' saturate(' + (o.saturate || 1.4) + ') brightness(' + (o.bright || 1.05) + ')';
      el.style.setProperty('backdrop-filter', chain, 'important');
      el.style.setProperty('-webkit-backdrop-filter', chain, 'important');
      el.classList.remove('gr-flat'); el.classList.add('gr-on');
    }
    st.w = w; st.h = h; st.on = true;
  }

  function off(el, st) {
    if (!st.on) return;
    el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
    el.classList.remove('gr-on'); el.classList.remove('gr-flat'); st.on = false; st.w = st.h = 0;
  }

  function add(el, opt) {
    if (!API.supported || items.has(el) || el.nodeType !== 1) return;
    var spec = document.createElement('span');
    spec.className = 'gr-spec'; spec.setAttribute('aria-hidden', 'true');
    var pos = getComputedStyle(el).position;
    if (pos === 'static') el.style.position = 'relative';
    el.appendChild(spec);
    var st = { opt: Object.assign({}, cfg, opt || {}, { selector: null, rules: null }), spec: spec, on: false, w: 0, h: 0, vis: true };
    items.set(el, st);
    el.classList.add('gr');
    ro.observe(el); io.observe(el);
    apply(el, st);
  }

  // cfg.selector covers ordinary buttons. cfg.rules gives other selectors their own options, for example a
  // stronger blur on buttons that float over scrolling text so their label stays readable.
  function scan(root) {
    var r = root || document;
    (cfg.rules || []).forEach(function (rule) {
      r.querySelectorAll(rule.selector).forEach(function (el) { add(el, rule); });
    });
    if (cfg.selector) r.querySelectorAll(cfg.selector).forEach(function (el) { add(el); });
  }

  function init(opt) {
    cfg = opt || {};
    if (!API.supported) return API;
    if (ro) { scan(); return API; }
    ro = new ResizeObserver(function (list) {
      list.forEach(function (e) { var st = items.get(e.target); if (st && st.vis) apply(e.target, st); });
    });
    io = new IntersectionObserver(function (list) {
      list.forEach(function (e) {
        var st = items.get(e.target); if (!st) return;
        st.vis = e.isIntersecting;
        if (e.isIntersecting) apply(e.target, st); else off(e.target, st);   // only keep the effect on while it can be seen
      });
    }, { rootMargin: '120px' });
    mo = new MutationObserver(function () {
      if (queued) return; queued = true;
      requestAnimationFrame(function () {
        queued = false; scan();
        items.forEach(function (st, el) { if (!el.isConnected) { items.delete(el); try { ro.unobserve(el); io.unobserve(el); } catch (e) {} } });
      });
    });
    var start = function () { ensureDefs(); scan(); mo.observe(document.body, { childList: true, subtree: true }); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
    return API;
  }

  function refresh() { items.forEach(function (st, el) { st.w = 0; if (st.vis) apply(el, st); }); }
})();
