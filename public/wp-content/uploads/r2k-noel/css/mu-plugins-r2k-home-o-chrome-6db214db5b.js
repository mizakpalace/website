(function () {
  var D = document, hd = D.querySelector('[data-hd]'); if (!hd) return;
  var root = D.documentElement;
  var stuck = function () { hd.classList.toggle('is-stuck', window.scrollY > 8); }; stuck(); window.addEventListener('scroll', stuck, { passive: true });

  var burger = hd.querySelector('.hd__burger');
  var menu = function (open) { root.classList.toggle('o-mnav-open', open); if (burger) burger.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  if (burger) burger.addEventListener('click', function () { menu(!root.classList.contains('o-mnav-open')); });
  D.addEventListener('keydown', function (e) { if (e.key === 'Escape') menu(false); });
  window.addEventListener('resize', function () { if (window.innerWidth > 900) menu(false); });

  var themeToggle = function () {
    var w = D.querySelector('.elementor-location-header .elementor-widget-theme-etheme_cart');
    return (w && w.querySelector('.etheme-elementor-off-canvas__container') && w.querySelector('.etheme-elementor-off-canvas__toggle_button')) || null;
  };
  var cart = hd.querySelector('[data-o-cart]'), badge = cart && cart.querySelector('.o-badge');
  if (cart) cart.addEventListener('click', function (e) { var t = themeToggle(); if (t) { e.preventDefault(); e.stopPropagation(); menu(false); setTimeout(function () { t.click(); }, 0); } });
  var count = function () {
    if (!badge) return;
    var n = 0;
    try {
      var q = D.querySelector('.elementor-location-header .elementor-button-icon-qty'), v = q ? (q.getAttribute('data-counter') || q.textContent || '').trim() : '';
      if (/^\d+$/.test(v)) n = +v;
      else { var m = D.cookie.match(/(?:^|; )woocommerce_cart_hash=([^;]+)/), s = JSON.parse(localStorage.getItem('r2k_cart_ui') || 'null'); if (m && s && s.h === m[1] && /^\d+$/.test(s.c)) n = +s.c; }
    } catch (x) {}
    badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = !n;
  };
  count();
  if (window.jQuery) window.jQuery(D.body).on('wc_fragments_refreshed wc_fragments_loaded added_to_cart removed_from_cart updated_wc_div', function () { setTimeout(count, 60); });
  window.addEventListener('pageshow', count);

  if (window.R2K_HO_PREVIEW) {
    var keep = function (u) { try { var a = new URL(u, location.href); if (a.origin !== location.origin || /\/wp-(admin|login|json)/.test(a.pathname) || a.searchParams.has('apercu-home')) return null; a.searchParams.set('apercu-home', '1'); return a.href; } catch (x) { return null; } };
    D.addEventListener('click', function (e) { var a = e.target.closest ? e.target.closest('a[href]') : null; if (!a || a.target === '_blank') return; var h = a.getAttribute('href'); if (!h || h.charAt(0) === '#' || /^(mailto|tel|javascript):/i.test(h)) return; var n = keep(a.href); if (n) a.href = n; }, true);
    D.addEventListener('submit', function (e) { var f = e.target; if (!f || (f.method || 'get').toLowerCase() !== 'get' || f.querySelector('[name="apercu-home"]')) return; var i = D.createElement('input'); i.type = 'hidden'; i.name = 'apercu-home'; i.value = '1'; f.appendChild(i); }, true);
  }
})();

(function () {
  var D = document;
  var el = function (tag, cls, html) { var e = D.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  var txt = function (n) { return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
  var watch = function (node, fn) { if (!node || !('MutationObserver' in window)) return; var q = 0; new MutationObserver(function () { if (q) return; q = requestAnimationFrame(function () { q = 0; fn(); }); }).observe(node, { childList: true, subtree: true }); };

  /* ---------- la lumière du haut de page (partagée : page panier, espace client) ---------- */
  var light = function (page) {
    if (!page || page.querySelector(":scope > .r2k-lt")) return;
    var up = -1, measure = function () { var v = Math.max(0, Math.round(page.getBoundingClientRect().top + window.scrollY)); if (v !== up) { up = v; page.style.setProperty('--up', v + 'px'); } };
    measure(); window.addEventListener('resize', measure); window.addEventListener('load', measure);
    if ('ResizeObserver' in window) new ResizeObserver(measure).observe(D.body);
    var lt = el('div', 'r2k-lt', '<span class="r2k-lt__g"><i></i><i></i><i></i></span><span class="r2k-lt__s"></span><span class="r2k-lt__b"><i></i><i></i><i></i></span><canvas class="r2k-lt__d"></canvas>');
    lt.setAttribute('aria-hidden', 'true'); page.insertBefore(lt, page.firstChild);
    if (lt.animate) lt.querySelector('.r2k-lt__g').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'cubic-bezier(.215,.61,.355,1)' });
  
    var cv = lt.querySelector('canvas');
    if (cv && cv.getContext) {
      var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), P = [], seen = true;
      var size = function () { var r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
      var floor = function () { return H * .86; };
      var seed = function (p, first) { p.x = W * (W < 700 ? Math.random() : .44 + Math.random() * .56); p.y = first ? Math.random() * floor() : floor() + 10; p.r = .7 + Math.random() * 2.2; p.v = .12 + Math.random() * .38; p.d = (Math.random() - .5) * .25; p.a = .15 + Math.random() * .5; p.o = Math.random() < .7; };
      size(); for (var i = 0; i < (W < 700 ? 14 : 30); i++) { var p = {}; seed(p, true); P.push(p); }
      window.addEventListener('resize', size);
      if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { seen = es[0].isIntersecting; }).observe(lt);
      (function draw() {
        requestAnimationFrame(draw);
        if (!seen || D.hidden) return;
        ctx.clearRect(0, 0, W, H);
        var fl = floor();
        for (var j = 0; j < P.length; j++) { var q = P[j]; q.y -= q.v; q.x += q.d; if (q.y < -10) seed(q, false); var f = Math.max(0, Math.min(1, (fl - q.y) / 90, (q.y - 60) / 90)), a = q.a * f; if (a <= 0) continue; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fillStyle = q.o ? 'rgba(255,70,82,' + a.toFixed(3) + ')' : 'rgba(255,255,255,' + (a * .7).toFixed(3) + ')'; ctx.fill(); }
      })();
    }
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      var tx = 0, ty = 0, cx = 0, cy = 0, on = false;
      var tick = function () { cx += (tx - cx) * .06; cy += (ty - cy) * .06; lt.style.setProperty('--mx', cx.toFixed(2) + 'px'); lt.style.setProperty('--my', cy.toFixed(2) + 'px'); if (Math.abs(tx - cx) > .05 || Math.abs(ty - cy) > .05) requestAnimationFrame(tick); else on = false; };
      window.addEventListener('mousemove', function (e) { if (window.scrollY > 700) return; tx = (e.clientX / window.innerWidth - .5) * -14; ty = (e.clientY / window.innerHeight - .5) * -8; if (!on) { on = true; requestAnimationFrame(tick); } }, { passive: true });
    }
  };
  var count = function (root) {
    if (!root) return;
    root.querySelectorAll('[data-n]').forEach(function (s) {
      var n = parseFloat(s.getAttribute('data-n')), dec = parseInt(s.getAttribute('data-d') || '0', 10), t0 = performance.now(), last = s.textContent;
      var fmt = function (v) { var a = v.toFixed(dec).split('.'); a[0] = a[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' '); return a.join('.'); };
      (function step(now) { var k = Math.min(1, (now - t0) / 1100), v = n * (1 - Math.pow(1 - k, 3)); s.textContent = k < 1 ? fmt(v) : last; if (k < 1) requestAnimationFrame(step); })(t0);
    });
  };
  window.R2KLight = light; window.R2KCount = count;

  /* ---------- page panier ---------- */
  var page = D.querySelector('.r2k-cartp-page'); if (!page) return;
  var head = page.querySelector('.r2k-cartp-head');

  light(page);

  if (head && !page.classList.contains('r2k-cartp-page--empty')) {
    var proof = el('div', 'r2k-cartp-proof', '<dl class="o-stats"><div><dt>Orders</dt><dd><span data-n="10000">10 000</span><i>+</i></dd></div><div><dt>Customers</dt><dd><span data-n="8000">8 000</span><i>+</i></dd></div><div><dt>Satisfaction</dt><dd><span data-n="99.8" data-d="1">99.8</span><i>%</i></dd></div></dl>');
    head.appendChild(proof);
    count(proof);
  }

  var fill = function () {
    var h = page.querySelector('.r2k-cartp-items__head'), c = h && h.querySelector('.r2k-cartp-items__count');
    if (h && c) {
      var m = txt(c).match(/\d+/), v = m ? (m[0].length < 2 ? '0' + m[0] : m[0]) : '', n = h.querySelector('.r2k-cartp-n');
      if (v) { if (!n) { n = el('span', 'r2k-cartp-n'); n.setAttribute('aria-hidden', 'true'); h.insertBefore(n, h.firstChild); } if (n.textContent !== v) n.textContent = v; }
    }
  };
  fill(); watch(page, fill);
})();

(function () {
  var p = document.querySelector('body.woocommerce-order-pay .r2k-pay');
  if (p && window.R2KLight && !p.querySelector('.r2k-lt')) window.R2KLight(p);
})();