/* Mizak Service — Storefront Bridge (Add to Cart & Buy Now for all product/shop pages) */
(function () {
  function parsePriceCents(text) {
    const m = String(text || '').replace(',', '.').match(/(\d+(?:\.\d{1,2})?)/);
    return m ? Math.round(parseFloat(m[1]) * 100) : 1000;
  }

  function updateCartBadges() {
    const cart = JSON.parse(localStorage.getItem('mz_cart') || '[]');
    const count = String(cart.length);
    document.querySelectorAll('.elementor-button-icon-qty, .o-badge').forEach((el) => {
      el.textContent = count;
      el.setAttribute('data-counter', count);
      if (cart.length > 0) el.removeAttribute('hidden');
    });
  }

  function showToast(message) {
    let toast = document.getElementById('mz-cart-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'mz-cart-toast';
      toast.style.cssText = 'position:fixed;bottom:22px;right:22px;z-index:999999;background:rgba(12,18,32,0.95);color:#fff;border:1px solid rgba(56,189,248,0.45);padding:14px 18px;border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,0.55);font:600 14px/1.4 Inter,system-ui,sans-serif;display:flex;align-items:center;gap:12px;';
      document.body.appendChild(toast);
    }
    toast.innerHTML = `<span>${message}</span><a href="/cart/" style="background:#38bdf8;color:#050c18;padding:6px 12px;border-radius:8px;text-decoration:none;font-weight:700;font-size:12px;">Voir le panier</a>`;
    toast.style.display = 'flex';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { toast.style.display = 'none'; }, 4000);
  }

  function extractProductFromPage(btn) {
    const card = btn.closest('.product, .content-product');
    if (card && !document.querySelector('form.cart')) {
      const link = card.querySelector('a[href*="/product/"]');
      const href = link ? link.getAttribute('href') : '';
      const slugMatch = href.match(/\/product\/([^/]+)/);
      const titleEl = card.querySelector('.etheme-product-grid-title, .woocommerce-loop-product__title, h2, h3');
      const priceEl = card.querySelector('.price ins .amount, .price .amount');
      return {
        slug: slugMatch ? slugMatch[1] : 'mizak-product',
        product_name: (titleEl?.textContent || 'Produit Mizak Service').trim(),
        plan_label: 'Standard',
        price_cents: parsePriceCents(priceEl?.textContent || '10'),
      };
    }

    const slugMatch = window.location.pathname.match(/\/product\/([^/]+)/);
    const titleEl = document.querySelector('h1.product_title, .product_title, h1');
    const selectedTile = document.querySelector('.r2k-lic-tile.is-selected');
    const selectedOpt = document.querySelector('form.cart select option:checked');
    const priceEl = document.querySelector('.woocommerce-variation-price .amount, form.cart .price ins .amount, form.cart .price .amount, .summary .price .amount');

    const planLabel = (selectedTile?.querySelector('.r2k-lic-tile__name, b, strong')?.textContent
      || selectedTile?.textContent
      || selectedOpt?.textContent
      || '1 Week').trim().replace(/\s+/g, ' ').slice(0, 48);

    const priceText = selectedTile?.querySelector('.r2k-lic-tile__price, .amount')?.textContent
      || priceEl?.textContent
      || '10.00';

    return {
      slug: slugMatch ? slugMatch[1] : 'mizak-product',
      product_name: (titleEl?.textContent || document.title.split('–')[0] || 'Produit Mizak Service').trim(),
      plan_label: planLabel,
      price_cents: parsePriceCents(priceText),
    };
  }

  document.addEventListener('click', function (e) {
    const buyNowBtn = e.target.closest('.r2k-buy-now, .et-single-buy-now');
    const addCartBtn = e.target.closest('.single_add_to_cart_button:not(.r2k-buy-now), .add_to_cart_button');
    const btn = buyNowBtn || addCartBtn;
    if (!btn) return;
    if (window.location.pathname.startsWith('/cart') || window.location.pathname.startsWith('/checkout')) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const item = extractProductFromPage(btn);
    const cart = JSON.parse(localStorage.getItem('mz_cart') || '[]');
    cart.push(item);
    localStorage.setItem('mz_cart', JSON.stringify(cart));
    updateCartBadges();

    if (buyNowBtn) {
      window.location.href = '/checkout/';
    } else {
      showToast(`<strong>${item.product_name}</strong> (${item.plan_label}) ajouté au panier`);
    }
  }, true);

  document.addEventListener('DOMContentLoaded', updateCartBadges);
  updateCartBadges();
})();
