/* Mizak Service — Theme-specific decorative effects (Halloween, Blue Ice, Easter, Summer) */
(function () {
  function startParticles(cfg) {
    if (document.getElementById('mz-fx-canvas')) return;
    const c = document.createElement('canvas');
    c.id = 'mz-fx-canvas';
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:35;';
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    let w = 0, h = 0;
    function resize() { w = c.width = window.innerWidth; h = c.height = window.innerHeight; }
    window.addEventListener('resize', resize);
    resize();

    const items = Array.from({ length: cfg.count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.random() * cfg.maxR + cfg.minR,
      vy: (Math.random() * 0.9 + 0.35) * cfg.dirY,
      vx: Math.random() * 0.7 - 0.35,
      color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
      alpha: Math.random() * 0.55 + 0.25,
    }));

    function loop() {
      ctx.clearRect(0, 0, w, h);
      for (const p of items) {
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        p.y += p.vy;
        p.x += p.vx;
        if (cfg.dirY < 0 && p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
        if (cfg.dirY > 0 && p.y > h + 10) { p.y = -10; p.x = Math.random() * w; }
        if (p.x > w + 10) p.x = -10;
        if (p.x < -10) p.x = w + 10;
      }
      requestAnimationFrame(loop);
    }
    loop();
  }

  function addHalloweenBats() {
    if (document.getElementById('mz-bats-style')) return;
    const st = document.createElement('style');
    st.id = 'mz-bats-style';
    st.textContent = `
      @keyframes mzBatFly {
        0% { transform: translateX(-120px) translateY(0px) scale(0.9); opacity: 0; }
        10% { opacity: 0.85; }
        50% { transform: translateX(55vw) translateY(-22px) scale(1.05); }
        90% { opacity: 0.85; }
        100% { transform: translateX(calc(100vw + 140px)) translateY(10px) scale(0.9); opacity: 0; }
      }
      .mz-bat { position: fixed; top: 96px; left: -120px; width: 42px; height: 22px; pointer-events: none; z-index: 36; fill: #f97316; filter: drop-shadow(0 0 10px rgba(249,115,22,0.55)); animation: mzBatFly 18s linear infinite; }
      .mz-bat.b2 { top: 168px; width: 32px; fill: #a855f7; filter: drop-shadow(0 0 10px rgba(168,85,247,0.55)); animation-duration: 23s; animation-delay: 6s; }
    `;
    document.head.appendChild(st);
    const svg = '<path d="M21 12c-2-5-7-8-13-7 3 2 4 5 2 8-3-1-6 0-8 2 4 0 7 2 9 5 3-2 7-2 10 0 2-3 5-5 9-5-2-2-5-3-8-2-2-3-1-6 2-8-6-1-11 2-13 7z"/>';
    for (const cls of ['mz-bat', 'mz-bat b2']) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      el.setAttribute('viewBox', '0 0 42 22');
      el.setAttribute('class', cls);
      el.innerHTML = svg;
      document.body.appendChild(el);
    }
  }

  function updatePromoText(label) {
    const k = document.querySelector('.nl-promo__k');
    if (k && !k.dataset.locked) k.textContent = label;
  }

  function applyCmsConfig() {
    fetch('/api/site-config', { cache: 'no-store' })
      .then((r) => r.json())
      .then(({ config }) => {
        if (!config) return;
        if (config.cms_brand_name) {
          document.querySelectorAll('.hd__logo span').forEach((el) => { el.textContent = config.cms_brand_name; });
        }
        if (config.cms_promo_title) {
          document.querySelectorAll('.nl-promo__k').forEach((el) => { el.textContent = config.cms_promo_title; el.dataset.locked = '1'; });
        }
        if (config.cms_promo_badge) {
          document.querySelectorAll('.nl-promo__p').forEach((el) => { el.textContent = config.cms_promo_badge; });
        }
        if (config.cms_promo_text) {
          document.querySelectorAll('.nl-promo__t').forEach((el) => { el.textContent = config.cms_promo_text; });
        }
        if (config.cms_discord_url) {
          document.querySelectorAll('a[href*="discord.gg"]').forEach((a) => { a.href = config.cms_discord_url; });
        }
        if (config.cms_hero_title) {
          const h1 = document.querySelector('.o-hero .o-h1');
          if (h1) h1.textContent = config.cms_hero_title;
        }
        if (config.cms_hero_sub) {
          const sub = document.querySelector('.o-hero .o-sub');
          if (sub) sub.textContent = config.cms_hero_sub;
        }
        if (config.cms_custom_css) {
          let st = document.getElementById('mz-cms-custom-css');
          if (!st) {
            st = document.createElement('style');
            st.id = 'mz-cms-custom-css';
            document.head.appendChild(st);
          }
          st.textContent = config.cms_custom_css;
        }
      })
      .catch(() => {});
  }
  applyCmsConfig();

  fetch('/api/theme', { cache: 'no-store' })
    .then((r) => r.json())
    .then((t) => {
      const active = t.active || 'blue';
      document.documentElement.dataset.mzTheme = active;
      if (active !== 'christmas') {
        document.documentElement.classList.remove('nl', 'nl-3');
        window.R2K_NOEL = { v: 0, preview: 0, deco: 0, iv: 0 };
      }
      if (active === 'halloween') {
        updatePromoText('Halloween Sale');
        addHalloweenBats();
        startParticles({ count: 55, minR: 1.2, maxR: 2.6, dirY: -0.9, colors: ['#f97316', '#fb923c', '#a855f7'] });
      } else if (active === 'blue') {
        updatePromoText('Mizak Ice Edition');
        startParticles({ count: 55, minR: 1.0, maxR: 2.2, dirY: 0.7, colors: ['#38bdf8', '#7dd3fc', '#bae6fd'] });
      } else if (active === 'easter') {
        updatePromoText('Easter Sale');
        startParticles({ count: 45, minR: 1.2, maxR: 2.4, dirY: 0.65, colors: ['#c084fc', '#f472b6', '#67e8f9'] });
      } else if (active === 'summer') {
        updatePromoText('Summer Sale');
        startParticles({ count: 45, minR: 1.0, maxR: 2.2, dirY: -0.5, colors: ['#22d3ee', '#facc15', '#67e8f9'] });
      }
    })
    .catch(() => {});
})();
