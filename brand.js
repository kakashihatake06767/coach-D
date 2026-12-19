/* brand.js - the brand in one place (LensD, a Coach D product).
 * Name, contact and fonts are set here. Colours live in the :root tokens at the top of style.css and are
 * read from there for canvas drawing, so a colour is changed in one spot only. */
(function (g) {
  'use strict';
  const BRAND = {
    name: ['Lens', 'D'],
    product: 'LensD',
    tag: 'Lift form grader',
    coachName: 'Coach D',
    siteUrl: 'https://kakashihatake06767.github.io/coach-D/',
    whatsapp: '919714400025',          // international format, digits only
    whatsappShown: '+91\u00A097144\u00A000025',
    ctaLabel: 'Book a call',
    fonts: {
      disp: '"Inter Tight", "Helvetica Neue", Arial, system-ui, sans-serif',
      body: '"Manrope", system-ui, sans-serif',
      label: '"Manrope", system-ui, sans-serif'
    }
  };
  const cache = {};
  const color = (n) => cache[n] || (cache[n] = getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim());
  const rgba = (n, a) => {
    let c = color(n).replace('#', ''); if (c.length === 3) c = c.split('').map((x) => x + x).join('');
    const v = parseInt(c, 16);
    return 'rgba(' + ((v >> 16) & 255) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ',' + a + ')';
  };
  const wa = (msg) => 'https://wa.me/' + BRAND.whatsapp + (msg ? '?text=' + encodeURIComponent(msg) : '');
  g.BRAND = BRAND;
  g.Brand = { color, rgba, wa };
})(window);
