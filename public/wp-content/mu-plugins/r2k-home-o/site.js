(function () {
  var D = document, W = window;
  W.__oSite = 1;   // lu par le filet de sécurité écrit dans l'en-tête de la page (r2k-home-o.php)
  var root = D.documentElement;
  root.classList.add('o-gsap');
  setTimeout(function () { root.classList.remove('o-wait'); }, 0);
  D.addEventListener('click', function (e) { if (e.target && e.target.closest && e.target.closest('.et-woocommerce-tab, .wc-tabs li, .tabs-nav li, .tab-title')) root.classList.add('o-tabbed'); }, true);
  var $$ = function (s, el) { return [].slice.call((el || D).querySelectorAll(s)); };
  var hover = W.matchMedia('(hover: hover)').matches;
  var shown = function (el) { if (!el || !el.getClientRects().length) return false; var cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.position !== 'fixed'; };
  var tel = root.classList.contains('o-tel');
  var above = function (el) { return el.getBoundingClientRect().top < W.innerHeight * (tel ? 1 : .96); };
  var hold = function (els) { els.forEach(function (el) { el.classList.add('o-anim'); }); return els; };
  var clear = function (el) { var s = el.style; s.removeProperty('transform'); s.removeProperty('opacity'); s.removeProperty('visibility'); if (!el.getAttribute('style')) el.removeAttribute('style'); };
  var EASE = 'cubic-bezier(.215,.61,.355,1)';
  var rise = function (els, extra) {
    var list = Array.isArray(els) ? els : [els], o = extra || {}, dur = (o.duration || .75) * 1000, step = (o.stagger || 0) * 1000, d0 = (o.delay || 0) * 1000, left = list.length;
    list.forEach(function (el, i) {
      var y = el._oy || 22, finished = false;
      var end = function () {
        if (finished) return; finished = true;
        clear(el); try { a && a.cancel(); } catch (x) {}
        W.requestAnimationFrame(function () { W.requestAnimationFrame(function () { el.classList.remove('o-anim'); }); });
        if (!--left && o.onComplete) o.onComplete();
      };
      if (!el.animate) { end(); return; }
      var a = el.animate([{ opacity: 0, transform: 'translateY(' + y + 'px)' }, { opacity: 1, transform: 'translateY(0px)' }], { duration: dur, delay: d0 + i * step, easing: EASE, fill: 'both' });
      a.onfinish = end;
      setTimeout(end, d0 + i * step + dur + 400);   // au cas où l'animation serait annulée par le navigateur
    });
  };
  var hide = function (els, y) { els.forEach(function (el) { el._oy = y; el.style.transform = 'translate(0px, ' + y + 'px)'; el.style.opacity = '.001'; if (tel) el.style.setProperty('animation', 'none', 'important'); }); return els; };
  var onView = function (els, pct, fn) {
    if (!els.length) return;
    if (!('IntersectionObserver' in W)) { fn(els); return; }
    var io = new IntersectionObserver(function (es) {
      var b = [];
      es.forEach(function (e) { if (e.isIntersecting || e.boundingClientRect.top < (e.rootBounds ? e.rootBounds.bottom : W.innerHeight)) { io.unobserve(e.target); b.push(e.target); } });
      if (b.length) fn(b);
    }, { rootMargin: '0px 0px ' + (pct - 100) + '% 0px', threshold: 0 });
    els.forEach(function (el) { io.observe(el); });
  };

  var CARDS = '.products-loop .product, .products-loop .category-grid, .r2k-status-card, .r2k-cartp-best a, .r2k-cartp-best li';
  var cards = $$(CARDS).filter(shown);
  var first = cards.filter(above), later = cards.filter(function (c) { return first.indexOf(c) < 0; });

  var blocks = [];
  var TABS = '.woocommerce-tabs, .wc-tabs-wrapper, h2.related-products-title', mo = root.classList.contains('r2k-mo');
  var add = function (el) { if (mo && (el.matches(TABS) || el.querySelector(TABS))) return; if (shown(el) && blocks.indexOf(el) < 0 && !blocks.some(function (b) { return b.contains(el) || el.contains(b); }) && !el.querySelector(CARDS) && !el.matches(CARDS) && !el.closest(CARDS)) blocks.push(el); };
  $$('.page-heading .woocommerce-breadcrumb').forEach(add);
  var pTitle = D.querySelector('.product_title.entry-title'), pWrap = pTitle && pTitle.closest('.elementor-widget-wrap');
  var pImg = D.querySelector('.woocommerce-product-gallery, .elementor-widget-woocommerce-product-images, [class*="product-images"] .swiper, .main-images');
  if (pImg) add(pImg.closest('.elementor-widget') || pImg);
  if (pWrap) [].slice.call(pWrap.children).forEach(add);
  $$('.woocommerce-tabs, .wc-tabs-wrapper, h2.related-products-title, .r2k-status-page-head, .r2k-cartp-page > *, #customer_login, .woocommerce-MyAccount-navigation, .woocommerce-MyAccount-content > *, .elementor-location-single > .elementor-section, .content-page .content > .elementor > .elementor-section, .content-page .content > :not(.elementor):not(.row):not(.woocommerce)').forEach(add);
  var bFirst = blocks.filter(above), bLater = blocks.filter(function (b) { return bFirst.indexOf(b) < 0; });

  if (tel) { first.forEach(function (c) { c._seen = 1; }); first = []; bFirst = []; blocks = bLater; cards = later; }
  hide(hold(first), 26);
  hide(later, 26);
  hide(hold(blocks), 22);
  onView(later, tel ? 100 : 94, function (b) { rise(hold(b), { duration: .7, stagger: .07 }); });

  var whenCalm = function (fn) {
    var done = false;
    var go = function () { if (!done) { done = true; fn(); } };
    var calm = function () {
      var t0 = performance.now(), prev = t0, ok = 0;
      var loop = function (now) { if (done) return; var d = now - prev; prev = now; ok = d < 34 ? ok + 1 : 0; if (ok >= 3 || now - t0 > 900) go(); else W.requestAnimationFrame(loop); };
      W.requestAnimationFrame(function (now) { prev = now; W.requestAnimationFrame(loop); });
    };
    var loaded = new Promise(function (r) {
      if (D.readyState === 'complete') { r(); return; }
      W.addEventListener('load', function () { r(); }, { once: true });
      var cap = function () { setTimeout(r, 800); };
      if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', cap, { once: true }); else cap();
    });
    var faded = new Promise(function (r) { W.requestAnimationFrame(function () { var vt = W.__oVT; if (vt && vt.then) { vt.then(r, r); setTimeout(r, 1200); } else r(); }); });
    Promise.all([loaded, faded]).then(calm);
    setTimeout(go, 4500);
  };
  if (pImg && bFirst.length > 1 && bFirst[0].matches('.page-heading .woocommerce-breadcrumb')) rise(bFirst.shift(), { delay: .05 });
  if (bFirst.length) { rise(bFirst.slice(0, 14), { stagger: .08, delay: .05 }); if (bFirst.length > 14) rise(bFirst.slice(14), { duration: .5, delay: .5 }); }
  whenCalm(function () {
    if (first.length) {
      var imgs = first.map(function (c) { return c.querySelector('img'); }).filter(function (i) { return i && i.decode; });
      var decoded = Promise.all(imgs.map(function (i) { return i.decode().catch(function () {}); }));
      var cap = new Promise(function (r) { setTimeout(r, 700); });
      Promise.race([decoded, cap]).then(function () { rise(first, { duration: .7, stagger: .06 }); });
    }
  });
  onView(bLater, tel ? 100 : 92, function (b) { b.forEach(function (el) { rise(el); }); });
  setTimeout(function () { cards.concat(blocks).forEach(function (el) { if (above(el) && parseFloat(getComputedStyle(el).opacity) < .05) { clear(el); el.classList.remove('o-anim'); } }); }, 7000);

  if (hover && pImg) {
    var box = pImg, img = pImg.querySelector('img');
    if (img) {
      box.classList.add('o-tilt');
      box.style.transform = 'perspective(1000px)';
      var DUR = 700, cur = { x: 0, y: 0 }, from = { x: 0, y: 0 }, to = { x: 0, y: 0 }, t0 = { x: 0, y: 0 }, running = false;
      var at = function (k, now) { var p = Math.max(0, Math.min(1, (now - t0[k]) / DUR)); return from[k] + (to[k] - from[k]) * (1 - Math.pow(1 - p, 4)); };
      var frame = function (now) {
        cur.x = at('x', now); cur.y = at('y', now);
        box.style.transform = 'perspective(1000px)' + (cur.y ? ' rotateY(' + cur.y.toFixed(3) + 'deg)' : '') + (cur.x ? ' rotateX(' + cur.x.toFixed(3) + 'deg)' : '');
        if (now - t0.x < DUR || now - t0.y < DUR) W.requestAnimationFrame(frame); else running = false;
      };
      var aim = function (k, v) { var now = performance.now(); from[k] = running ? at(k, now) : cur[k]; to[k] = v; t0[k] = now; if (!running) { running = true; W.requestAnimationFrame(frame); } };
      box.addEventListener('pointermove', function (e) { var r = box.getBoundingClientRect(); aim('y', ((e.clientX - r.left) / r.width - .5) * 9); aim('x', -((e.clientY - r.top) / r.height - .5) * 7); });
      box.addEventListener('pointerleave', function () { aim('x', 0); aim('y', 0); });
    }
  }


  var loop = D.querySelector('.products-loop');
  if (loop && W.MutationObserver) new MutationObserver(function () {
    var fresh = $$(CARDS, loop).filter(function (c) { return !c._o && !c._seen && cards.indexOf(c) < 0 && shown(c); });
    if (!fresh.length) return;
    fresh.forEach(function (c) { c._o = 1; });
    hide(hold(fresh), 26);
    rise(fresh, { duration: .6, stagger: .05 });
  }).observe(loop, { childList: true, subtree: true });
})();
