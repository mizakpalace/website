/* R2K — page panier : boutons « − / + » (le panier se met à jour tout seul, par le script de WooCommerce), quantité
   fixe en lecture seule, barre « Checkout » sur téléphone quand le bouton du récapitulatif n'est pas à l'écran. */
(function (w, d) {
  'use strict';
  d.documentElement.classList.add('r2k-cartp-js');
  var timer = null;
  var io = null;
  var mq = w.matchMedia ? w.matchMedia('(max-width: 767px)') : null;

  function form() { return d.querySelector('.r2k-cartp-page form.woocommerce-cart-form'); }

  function submitUpdate() {
    var f = form();
    var b = f && f.querySelector('button[name="update_cart"]');
    if (!b) { return; }
    b.disabled = false;
    b.removeAttribute('disabled');
    b.click(); // le script de WooCommerce intercepte l'envoi et met à jour sans recharger la page
  }

  function schedule(row, delay) {
    if (row) { row.classList.add('is-pending'); }
    clearTimeout(timer);
    timer = setTimeout(submitUpdate, delay);
  }

  d.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.r2k-cartp-qty__btn') : null;
    if (!btn || btn.disabled) { return; }
    e.preventDefault();
    var box = btn.closest('.r2k-cartp-qty');
    var input = box && box.querySelector('input.qty');
    if (!input) { return; }
    var step = parseFloat(input.step) || 1;
    var min = Math.max(1, parseFloat(input.min) || 0); // pour retirer : la croix, pas « − » jusqu'à zéro
    var max = parseFloat(input.max);
    if (!(max > 0)) { max = Infinity; }
    var cur = parseFloat(input.value) || 1;
    var next = cur + (btn.getAttribute('data-step') === '-1' ? -step : step);
    next = Math.min(Math.max(next, min), max);
    if (next === cur) { return; }
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    var minus = box.querySelector('[data-step="-1"]');
    var plus = box.querySelector('[data-step="1"]');
    if (minus) { minus.disabled = next <= min; }
    if (plus) { plus.disabled = next >= max; }
    schedule(btn.closest('.r2k-cartp-item'), 650);
  });

  // Quantité tapée au clavier : mise à jour quand le champ change (Entrée : déjà gérée par WooCommerce).
  d.addEventListener('change', function (e) {
    var t = e.target;
    if (!e.isTrusted || !t || !t.matches || !t.matches('.r2k-cartp-qty input.qty')) { return; }
    schedule(t.closest('.r2k-cartp-item'), 800);
  });

  function fixedQty() {
    Array.prototype.forEach.call(d.querySelectorAll('.r2k-cartp-qty--fixed input.qty'), function (i) {
      i.readOnly = true;
      i.tabIndex = -1;
    });
  }

  function bar() { return d.querySelector('.r2k-cartp-bar'); }

  function setBar(show) {
    var b = bar();
    if (!b) { return; }
    b.hidden = !show;
    d.body.classList.toggle('r2k-cartp-bar-on', !!show);
  }

  function syncBar() {
    var b = bar();
    if (!b) { return; }
    var amount = d.querySelector('.r2k-cartp-sum tr.order-total td .woocommerce-Price-amount');
    var target = d.querySelector('.r2k-cartp-sum .checkout-button');
    if (io) { io.disconnect(); io = null; }
    if (!form() || !amount || !target || !('IntersectionObserver' in w)) { setBar(false); return; }
    b.querySelector('.r2k-cartp-bar__amount').innerHTML = amount.outerHTML; // montant écrit par WooCommerce
    io = new IntersectionObserver(function (entries) {
      var visible = entries[0] && entries[0].isIntersecting;
      setBar(!visible && (!mq || mq.matches));
    }, { threshold: 0 });
    io.observe(target);
  }

  function refresh() { fixedQty(); syncBar(); }

  function init() {
    refresh();
    if (w.jQuery) {
      // Après chaque mise à jour, WooCommerce remplace la liste et le récapitulatif.
      w.jQuery(d.body).on('updated_wc_div updated_cart_totals', refresh);
    }
    if (mq && mq.addEventListener) { mq.addEventListener('change', syncBar); }
  }

  if (d.readyState === 'loading') { d.addEventListener('DOMContentLoaded', init); } else { init(); }
})(window, document);
