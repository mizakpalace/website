require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { db } = require('./db');

const { seed } = require('./db/seed');
const { attachSession, ensureCsrfCookie, verifyCsrf } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const clientRoutes = require('./routes/client');
const resellerRoutes = require('./routes/reseller');
const adminRoutes = require('./routes/admin');
const loaderRoutes = require('./routes/loader');
const paymentRoutes = require('./routes/payments');
const { adminFilesRouter, serveProtectedZip } = require('./routes/files');
const { THEMES } = require('../config/themes');
const { startDiscordBot } = require('./bot');
const { startPayPalEmailWatcher } = require('./services/paypalEmailWatcher');

seed();
startDiscordBot();
startPayPalEmailWatcher();

const app = express();
app.set('trust proxy', 1);

// Enforce HTTPS in production
if (process.env.NODE_ENV === 'production' && process.env.FORCE_HTTPS === 'true') {
  app.use((req, res, next) => {
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') return next();
    return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
  });
}

app.use(helmet({
  contentSecurityPolicy: false, // Existing storefront uses inline WordPress/Elementor scripts
  crossOriginEmbedderPolicy: false,
}));

app.use(cookieParser());
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ extended: true }));

app.use(ensureCsrfCookie);
app.use(attachSession);
app.use(verifyCsrf);

// Centralized theme stylesheet (dynamic active theme controlled from Admin panel)
app.get('/config/theme.css', (_req, res) => {
  delete require.cache[require.resolve('../config/themes')];
  const { THEMES: liveThemes } = require('../config/themes');
  const baseCss = fs.readFileSync(path.resolve(__dirname, '../config/theme.css'), 'utf8');
  const row = db.prepare("SELECT value FROM site_settings WHERE key = 'active_theme'").get();
  const active = liveThemes[row?.value] || liveThemes.blue;
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.send(`${baseCss}\n/* Active theme: ${active.name} */\n${active.css}\n`);
});
app.use('/config', express.static(path.resolve(__dirname, '../config')));

// Redirect legacy WordPress /my-account/ to the real Mizak Service dashboard
app.get(['/my-account', '/my-account/'], (_req, res) => res.redirect(302, '/account/'));

// Public theme list & active theme
app.get('/api/theme', (_req, res) => {
  const row = db.prepare("SELECT value FROM site_settings WHERE key = 'active_theme'").get();
  res.json({
    active: row?.value || 'blue',
    themes: Object.values(THEMES).map(({ id, name }) => ({ id, name })),
  });
});

// Public product status list
app.get('/api/status', (_req, res) => {
  const products = db.prepare('SELECT id, slug, name, category, status FROM products WHERE is_hidden = 0 ORDER BY name ASC').all();
  res.json({ products });
});

// Public dynamic Shop catalog (categories + products created in Admin)
app.get('/api/shop', (_req, res) => {
  const categories = db.prepare(`
    SELECT id, slug, name, description, image_url, sort_order
    FROM categories
    WHERE is_hidden = 0
    ORDER BY sort_order ASC, id DESC
  `).all();
  const products = db.prepare(`
    SELECT id, slug, name, category, description, image_url, status
    FROM products
    WHERE is_hidden = 0
    ORDER BY id DESC
  `).all();
  const plans = db.prepare('SELECT id, product_id, label, duration_seconds, price_cents FROM product_plans WHERE is_active = 1 ORDER BY price_cents ASC').all();
  const plansByProd = new Map();
  for (const pl of plans) {
    if (!plansByProd.has(pl.product_id)) plansByProd.set(pl.product_id, []);
    plansByProd.get(pl.product_id).push(pl);
  }
  const enrichedProducts = products.map((p) => ({
    ...p,
    plans: plansByProd.get(p.id) || [],
  }));
  const enrichedCategories = categories.map((c) => {
    const count = enrichedProducts.filter((p) => {
      const pc = String(p.category || '').trim().toLowerCase();
      return pc === c.slug.toLowerCase() || pc === c.name.toLowerCase();
    }).length;
    return { ...c, product_count: count };
  });
  res.json({ categories: enrichedCategories, products: enrichedProducts });
});

// Dynamic category route -> renders /shop/index.html which loads the category via /api/shop
app.get(['/product-category/:slug', '/product-category/:slug/'], (_req, res) => {
  res.sendFile(path.resolve(__dirname, '../public/shop/index.html'));
});

// Public site CMS config (texts, promo bar, discord link, stats, custom CSS)
app.get('/api/site-config', (_req, res) => {
  const rows = db.prepare("SELECT key, value FROM site_settings WHERE key LIKE 'cms_%'").all();
  const cfg = {};
  for (const r of rows) cfg[r.key] = r.value;
  res.json({ config: cfg });
});

// Maintenance mode guard (admins, /admin/, /account/, /api/auth/*, /api/admin/*, /config/*, /assets/* stay accessible)
app.use((req, res, next) => {
  const mRow = db.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_mode'").get();
  const isPreview = req.query?.preview_maintenance === '1';
  if (mRow?.value !== '1' && !isPreview) return next();
  if (req.user?.role === 'admin' && !isPreview) return next();
  const p = req.path;
  if (
    !isPreview && (
      p.startsWith('/admin') || p.startsWith('/account') || p.startsWith('/api/auth') ||
      p.startsWith('/api/admin') || p.startsWith('/api/theme') || p.startsWith('/api/site-config') ||
      p.startsWith('/config') || p.startsWith('/assets') || p === '/favicon.png'
    )
  ) {
    return next();
  }
  const msgRow = db.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_message'").get();
  const msg = msgRow?.value || 'Mizak Service est actuellement en maintenance.';
  if (p.startsWith('/api/')) {
    return res.status(503).json({ error: msg, maintenance: true });
  }
  return res.status(503).send(`<!doctype html><html lang="fr"><head><meta charset="UTF-8"><title>Maintenance — Mizak Service</title><link rel="icon" href="/favicon.png"><link rel="stylesheet" href="/config/theme.css"></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070d1a;color:#fff;font-family:Inter,system-ui,sans-serif;text-align:center;padding:24px;"><div style="max-width:480px;background:rgba(14,20,35,0.9);border:1px solid rgba(56,189,248,0.3);border-radius:18px;padding:32px;"><img src="/assets/mizak-logo.png" width="64" height="64" alt="Mizak Service"><h1 style="margin:14px 0 8px;">Maintenance en cours</h1><p style="color:#94a3b8;line-height:1.6;">${msg}</p><a href="/account/" style="display:inline-block;margin-top:12px;color:#38bdf8;text-decoration:none;font-weight:600;">Connexion Admin</a></div></body></html>`);
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/client', clientRoutes);
app.use('/api/reseller', resellerRoutes);
app.use('/api/admin/files', adminFilesRouter);
app.use('/api/admin', adminRoutes);
app.use('/api/loader', loaderRoutes);
app.use('/api/payments', paymentRoutes);

// Serve user avatars to website, loader and software
app.get('/api/avatars/:userId', (req, res) => {
  const row = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(Number(req.params.userId));
  if (row?.avatar_path && fs.existsSync(row.avatar_path)) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.resolve(row.avatar_path));
  }
  return res.sendFile(path.resolve(__dirname, '../public/assets/mizak-logo.png'));
});

// Stable protected .zip download URL (e.g. https://MON-DOMAINE/loader.zip)
app.get('/:filename([a-zA-Z0-9][a-zA-Z0-9._-]{0,80}\\.zip)', serveProtectedZip);

// Static public site (storage/ is strictly outside public/)
app.use(express.static(path.resolve(__dirname, '../public')));

app.use((err, _req, res, _next) => {
  console.error('[server]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Erreur serveur interne.' });
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`Mizak Service running on http://localhost:${PORT}`);
});
