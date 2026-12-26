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

  async function initDynamicShop() {
    const path = window.location.pathname;
    const isShop = path === '/shop' || path === '/shop/';
    const catMatch = path.match(/^\/product-category\/([^/]+)\/?$/);
    if (!isShop && !catMatch) return;

    const grid = document.getElementById('mzShopGrid') || document.querySelector('.products-loop .ajax-content');
    if (!grid) return;

    try {
      const res = await fetch('/api/shop');
      if (!res.ok) return;
      const { categories, products } = await res.json();

      if (catMatch) {
        const slug = decodeURIComponent(catMatch[1]).toLowerCase();
        const cat = categories.find((c) => c.slug.toLowerCase() === slug);
        const h1 = document.querySelector('.page-heading h1, h1.title, h1');
        if (h1 && cat) h1.textContent = cat.name;

        const filtered = products.filter((p) => {
          const pc = String(p.category || '').trim().toLowerCase();
          return pc === slug || (cat && pc === cat.name.toLowerCase());
        });

        if (!filtered.length) {
          grid.innerHTML = `<div style="padding:48px 20px;text-align:center;color:#94a3b8;width:100%;"><p style="font-size:16px;margin-bottom:14px;">Aucun produit dans cette catégorie pour le moment.</p><a href="/shop/" style="color:#38bdf8;font-weight:700;text-decoration:none;">← Retour au Shop</a></div>`;
          return;
        }

        grid.innerHTML = filtered.map((p, idx) => {
          const minPlan = p.plans && p.plans[0];
          const priceStr = minPlan ? `${(minPlan.price_cents / 100).toFixed(2)} €` : 'Sur devis';
          const img = p.image_url || '/assets/mizak-logo.png';
          return `
            <div class="col-xs-12 col-sm-3 columns-4 product type-product${(idx + 1) % 4 === 0 ? ' last' : ''}" style="margin-bottom:24px;">
              <div class="content-product" style="background:rgba(12,18,32,0.85);border:1px solid rgba(255,255,255,0.08);border-radius:14px;overflow:hidden;padding:14px;text-align:center;">
                <div class="product-content-image" style="aspect-ratio:1/1;overflow:hidden;border-radius:10px;margin-bottom:12px;">
                  <img src="${img}" alt="${p.name}" style="width:100%;height:100%;object-fit:cover;display:block;">
                </div>
                <h2 class="woocommerce-loop-product__title" style="font-size:16px;font-weight:700;color:#fff;margin:0 0 6px;">${p.name}</h2>
                <div style="font-size:12px;color:#38bdf8;font-weight:600;margin-bottom:8px;text-transform:uppercase;">${p.status}</div>
                <div class="price" style="font-size:15px;font-weight:700;color:#e2e8f0;margin-bottom:12px;">
                  <span class="amount">${priceStr}</span>
                </div>
                <button type="button" class="button r2k-buy-now" data-slug="${p.slug}" data-name="${p.name}" data-plan="${minPlan ? minPlan.label : 'Standard'}" data-price="${minPlan ? minPlan.price_cents : 1000}" style="width:100%;padding:10px 14px;border-radius:10px;background:#38bdf8;color:#050c18;font-weight:700;border:0;cursor:pointer;">
                  Acheter
                </button>
              </div>
            </div>`;
        }).join('');

        grid.querySelectorAll('.r2k-buy-now[data-slug]').forEach((b) => {
          b.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            ev.stopImmediatePropagation();
            const cart = JSON.parse(localStorage.getItem('mz_cart') || '[]');
            cart.push({
              slug: b.dataset.slug,
              product_name: b.dataset.name,
              plan_label: b.dataset.plan,
              price_cents: Number(b.dataset.price || 1000),
            });
            localStorage.setItem('mz_cart', JSON.stringify(cart));
            window.location.href = '/checkout/';
          }, true);
        });
        return;
      }

      if (!categories.length) {
        grid.innerHTML = `<div style="padding:56px 20px;text-align:center;color:#94a3b8;width:100%;">
          <p style="font-size:17px;font-weight:600;color:#e2e8f0;margin:0 0 8px;">Aucune catégorie créée pour le moment.</p>
          <p style="font-size:14px;margin:0;">Connectez-vous sur <a href="/admin/" style="color:#38bdf8;font-weight:700;">/admin/</a> pour créer vos catégories et ajouter vos images.</p>
        </div>`;
        return;
      }

      grid.innerHTML = categories.map((c, idx) => {
        const img = c.image_url || '/assets/mizak-logo.png';
        const countLabel = `${c.product_count} ${c.product_count > 1 ? 'products' : 'product'}`;
        return `
          <div class="category-grid col-xs-12 col-sm-3 columns-4 text-color-white valign-bottom style-classic content-under product-category product${(idx + 1) % 4 === 0 ? ' last' : ''}">
            <a aria-label="Visit product category ${c.name}" href="/product-category/${encodeURIComponent(c.slug)}/">
              <img src="${img}" alt="${c.name}" width="600" height="600" style="aspect-ratio:1/1;object-fit:cover;width:100%;">
            </a>
            <div class="categories-mask text-center text-uppercase">
              <a aria-label="Visit product category ${c.name}" href="/product-category/${encodeURIComponent(c.slug)}/"><h4>${c.name}</h4></a>
              <a aria-label="Visit product category ${c.name}" href="/product-category/${encodeURIComponent(c.slug)}/"><mark class="count">${countLabel}</mark></a>
            </div>
          </div>`;
      }).join('');
    } catch (_) {}
  }

  document.addEventListener('DOMContentLoaded', () => {
    updateCartBadges();
    initDynamicShop();
  });
  updateCartBadges();
})();
