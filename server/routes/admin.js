const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db } = require('../db');
const { requireRole } = require('../middleware/auth');
const { generateLicenseKey } = require('../services/crypto');
const { sendPurchaseReceiptV2 } = require('../services/discordNotifyV2');
const { logAudit, getClientIp } = require('../services/audit');
const { ROLES } = require('../../config/constants');
const { THEMES } = require('../../config/themes');

const router = express.Router();
router.use(requireRole(ROLES.ADMIN));

const prodImgDir = path.resolve(__dirname, '../../public/assets/products');
fs.mkdirSync(prodImgDir, { recursive: true });
const prodImgUpload = multer({
  dest: path.join(prodImgDir, '_tmp'),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!/\.(png|jpe?g|webp|gif)$/i.test(file.originalname)) {
      return cb(new Error('Format image non autorisé (PNG, JPG, WebP, GIF).'));
    }
    cb(null, true);
  },
});

// ---------------------------------------------------------------------------
// Dashboard KPIs
// ---------------------------------------------------------------------------
router.get('/stats', (_req, res) => {
  const usersCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const activeKeys = db.prepare("SELECT COUNT(*) AS c FROM license_keys WHERE status = 'active'").get().c;
  const unusedKeys = db.prepare("SELECT COUNT(*) AS c FROM license_keys WHERE status = 'unused'").get().c;
  const paidOrders = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents),0) AS rev FROM orders WHERE status = 'paid'").get();
  const resellersCount = db.prepare('SELECT COUNT(*) AS c FROM resellers WHERE is_suspended = 0').get().c;
  const filesCount = db.prepare('SELECT COUNT(*) AS c FROM files').get().c;
  res.json({
    stats: {
      users: usersCount,
      active_keys: activeKeys,
      unused_keys: unusedKeys,
      paid_orders: paidOrders.c,
      revenue_cents: paidOrders.rev,
      resellers: resellersCount,
      files: filesCount,
    },
  });
});

// Bulk time compensation for all active keys of a product
router.post('/keys/compensate', (req, res) => {
  const productId = Number(req.body?.product_id);
  const addSeconds = Number(req.body?.seconds || 0);
  if (!productId || addSeconds <= 0) return res.status(400).json({ error: 'Produit et durée (>0) requis.' });
  const rows = db.prepare("SELECT id, expires_at FROM license_keys WHERE product_id = ? AND status = 'active' AND expires_at IS NOT NULL").all(productId);
  const upd = db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?');
  for (const r of rows) {
    const next = new Date(new Date(r.expires_at).getTime() + addSeconds * 1000).toISOString();
    upd.run(next, r.id);
  }
  logAudit({ actorUserId: req.user.id, action: 'admin.keys_compensate', targetType: 'product', targetId: productId, metadata: { addSeconds, affected: rows.length }, ip: getClientIp(req) });
  res.json({ ok: true, affected: rows.length });
});

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim();
  const rows = q
    ? db.prepare(`
        SELECT id, username, role, hwid, last_ip, is_banned, ban_reason, ban_until, totp_enabled, created_at
        FROM users WHERE username LIKE ? ORDER BY id DESC LIMIT 200
      `).all(`%${q}%`)
    : db.prepare(`
        SELECT id, username, role, hwid, last_ip, is_banned, ban_reason, ban_until, totp_enabled, created_at
        FROM users ORDER BY id DESC LIMIT 200
      `).all();
  res.json({ users: rows });
});

router.post('/users/:id/ban', (req, res) => {
  const id = Number(req.params.id);
  const isBanned = req.body?.is_banned ? 1 : 0;
  const reason = req.body?.reason ? String(req.body.reason).slice(0, 255) : null;
  const banUntil = req.body?.ban_until ? String(req.body.ban_until) : null;
  db.prepare('UPDATE users SET is_banned = ?, ban_reason = ?, ban_until = ? WHERE id = ?').run(isBanned, reason, banUntil, id);
  logAudit({ actorUserId: req.user.id, action: isBanned ? 'admin.user_ban' : 'admin.user_unban', targetType: 'user', targetId: id, metadata: { reason, banUntil }, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/users/:id/reset-password', (req, res) => {
  const id = Number(req.params.id);
  const newPassword = String(req.body?.password || '');
  if (newPassword.length < 8) return res.status(400).json({ error: 'Mot de passe trop court (min 8).' });
  const hash = bcrypt.hashSync(newPassword, 12);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.user_reset_password', targetType: 'user', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.get('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare(`
    SELECT id, username, email, discord_id, role, hwid, last_ip, is_banned, ban_reason, ban_until,
           totp_enabled, hwid_reset_count_month, last_hwid_reset_at, created_at
    FROM users WHERE id = ?
  `).get(id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const keys = db.prepare(`
    SELECT k.id, k.key_value, k.product_id, p.name AS product_name, k.status, k.activated_at, k.expires_at, k.hwid, k.last_ip
    FROM license_keys k JOIN products p ON p.id = k.product_id
    WHERE k.owner_user_id = ? ORDER BY k.id DESC
  `).all(id);
  const loginHistory = db.prepare(`
    SELECT id, ip, user_agent, source, hwid, created_at FROM login_history
    WHERE user_id = ? ORDER BY id DESC LIMIT 50
  `).all(id);
  res.json({ user, keys, login_history: loginHistory });
});

router.post('/users/:id/reset-hwid', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE users SET hwid = NULL WHERE id = ?').run(id);
  db.prepare('UPDATE license_keys SET hwid = NULL WHERE owner_user_id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.user_reset_hwid', targetType: 'user', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/users/:id/reset-ip', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE users SET last_ip = NULL WHERE id = ?').run(id);
  db.prepare('UPDATE license_keys SET last_ip = NULL WHERE owner_user_id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.user_reset_ip', targetType: 'user', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.put('/users/:id/role', (req, res) => {
  const id = Number(req.params.id);
  const role = String(req.body?.role || '');
  if (![ROLES.ADMIN, ROLES.RESELLER, ROLES.CLIENT].includes(role)) {
    return res.status(400).json({ error: 'Rôle invalide.' });
  }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  logAudit({ actorUserId: req.user.id, action: 'admin.user_role_change', targetType: 'user', targetId: id, metadata: { role }, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// License Keys
// ---------------------------------------------------------------------------
router.get('/keys', (req, res) => {
  const rows = db.prepare(`
    SELECT k.*, p.name AS product_name, u.username AS owner_username
    FROM license_keys k
    JOIN products p ON p.id = k.product_id
    LEFT JOIN users u ON u.id = k.owner_user_id
    ORDER BY k.id DESC LIMIT 500
  `).all();
  res.json({ keys: rows });
});

router.post('/keys', (req, res) => {
  const productId = Number(req.body?.product_id);
  const planId = req.body?.plan_id ? Number(req.body.plan_id) : null;
  const count = Math.min(Math.max(Number(req.body?.count || 1), 1), 500);
  let durationSeconds = req.body?.duration_seconds === null ? null : Number(req.body?.duration_seconds ?? 86400);

  if (planId) {
    const plan = db.prepare('SELECT duration_seconds FROM product_plans WHERE id = ?').get(planId);
    if (plan) durationSeconds = plan.duration_seconds;
  }

  const insert = db.prepare(`
    INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, created_by)
    VALUES (?, ?, ?, ?, ?)
  `);
  const created = [];
  for (let i = 0; i < count; i++) {
    const val = generateLicenseKey('MZK');
    const info = insert.run(val, productId, planId, durationSeconds, req.user.id);
    created.push({ id: Number(info.lastInsertRowid), key_value: val });
  }
  logAudit({ actorUserId: req.user.id, action: 'admin.keys_create', targetType: 'product', targetId: productId, metadata: { count, durationSeconds }, ip: getClientIp(req) });
  res.status(201).json({ keys: created });
});

router.post('/keys/:id/time', (req, res) => {
  const id = Number(req.params.id);
  const deltaSeconds = Number(req.body?.delta_seconds || 0);
  const keyRow = db.prepare('SELECT * FROM license_keys WHERE id = ?').get(id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });

  const base = keyRow.expires_at ? new Date(keyRow.expires_at).getTime() : Date.now();
  const newExpires = new Date(base + deltaSeconds * 1000).toISOString();
  db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?').run(newExpires, id);
  logAudit({ actorUserId: req.user.id, action: 'admin.key_adjust_time', targetType: 'license_key', targetId: id, metadata: { deltaSeconds }, ip: getClientIp(req) });
  res.json({ ok: true, expires_at: newExpires });
});

router.post('/keys/:id/reset-hwid', (req, res) => {
  const id = Number(req.params.id);
  const keyRow = db.prepare('SELECT owner_user_id FROM license_keys WHERE id = ?').get(id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  db.prepare('UPDATE license_keys SET hwid = NULL WHERE id = ?').run(id);
  if (keyRow.owner_user_id) db.prepare('UPDATE users SET hwid = NULL WHERE id = ?').run(keyRow.owner_user_id);
  logAudit({ actorUserId: req.user.id, action: 'admin.key_reset_hwid', targetType: 'license_key', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/keys/:id/reset-ip', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE license_keys SET last_ip = NULL WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.key_reset_ip', targetType: 'license_key', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/keys/:id/status', (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  const banUntil = req.body?.ban_until ? String(req.body.ban_until) : null;
  if (!['unused', 'active', 'banned', 'blacklisted', 'expired'].includes(status)) {
    return res.status(400).json({ error: 'Statut invalide.' });
  }
  db.prepare('UPDATE license_keys SET status = ?, ban_until = ? WHERE id = ?').run(status, banUntil, id);
  logAudit({ actorUserId: req.user.id, action: `admin.key_${status}`, targetType: 'license_key', targetId: id, metadata: { banUntil }, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.delete('/keys/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM license_keys WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.key_delete', targetType: 'license_key', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Products & Plans
// ---------------------------------------------------------------------------
router.get('/products', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  const planStmt = db.prepare('SELECT * FROM product_plans WHERE product_id = ? ORDER BY price_cents ASC');
  res.json({ products: products.map((p) => ({ ...p, plans: planStmt.all(p.id) })) });
});

router.post('/products', (req, res) => {
  const { slug, name, category = 'General', description = '', image_url = '/assets/mizak-logo.png', status = 'working' } = req.body || {};
  if (!slug || !name) return res.status(400).json({ error: 'Slug et nom requis.' });
  const info = db.prepare(`
    INSERT INTO products (slug, name, category, description, image_url, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(String(slug).trim(), String(name).trim(), String(category), String(description), String(image_url), String(status));
  logAudit({ actorUserId: req.user.id, action: 'admin.product_create', targetType: 'product', targetId: info.lastInsertRowid, ip: getClientIp(req) });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/products/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, category, description, image_url, status, is_hidden } = req.body || {};
  db.prepare(`
    UPDATE products
    SET name = COALESCE(?, name),
        category = COALESCE(?, category),
        description = COALESCE(?, description),
        image_url = COALESCE(?, image_url),
        status = COALESCE(?, status),
        is_hidden = COALESCE(?, is_hidden)
    WHERE id = ?
  `).run(name ?? null, category ?? null, description ?? null, image_url ?? null, status ?? null, is_hidden === undefined ? null : (is_hidden ? 1 : 0), id);
  logAudit({ actorUserId: req.user.id, action: 'admin.product_update', targetType: 'product', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.delete('/products/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.product_delete', targetType: 'product', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/products/:id/image', prodImgUpload.single('image'), (req, res) => {
  const id = Number(req.params.id);
  if (!req.file) return res.status(400).json({ error: 'Image requise.' });
  const ext = path.extname(req.file.originalname).toLowerCase() || '.png';
  const filename = `product-${id}-${Date.now()}${ext}`;
  const dest = path.join(prodImgDir, filename);
  fs.renameSync(req.file.path, dest);
  const imageUrl = `/assets/products/${filename}`;
  db.prepare('UPDATE products SET image_url = ? WHERE id = ?').run(imageUrl, id);
  logAudit({ actorUserId: req.user.id, action: 'admin.product_image_upload', targetType: 'product', targetId: id, metadata: { imageUrl }, ip: getClientIp(req) });
  res.json({ ok: true, image_url: imageUrl });
});

router.post('/products/:id/plans', (req, res) => {
  const productId = Number(req.params.id);
  const { label, duration_seconds = null, price_cents } = req.body || {};
  if (!label || price_cents === undefined) return res.status(400).json({ error: 'Label et prix requis.' });
  const info = db.prepare(`
    INSERT INTO product_plans (product_id, label, duration_seconds, price_cents)
    VALUES (?, ?, ?, ?)
  `).run(productId, String(label), duration_seconds === null ? null : Number(duration_seconds), Number(price_cents));
  logAudit({ actorUserId: req.user.id, action: 'admin.plan_create', targetType: 'product_plan', targetId: info.lastInsertRowid, ip: getClientIp(req) });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/plans/:id', (req, res) => {
  const id = Number(req.params.id);
  const { label, duration_seconds, price_cents, is_active } = req.body || {};
  db.prepare(`
    UPDATE product_plans
    SET label = COALESCE(?, label),
        duration_seconds = ?,
        price_cents = COALESCE(?, price_cents),
        is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(label ?? null, duration_seconds === undefined ? null : (duration_seconds === null ? null : Number(duration_seconds)), price_cents ?? null, is_active === undefined ? null : (is_active ? 1 : 0), id);
  logAudit({ actorUserId: req.user.id, action: 'admin.plan_update', targetType: 'product_plan', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.delete('/plans/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM product_plans WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.plan_delete', targetType: 'product_plan', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------
router.get('/versions', (req, res) => {
  const versions = db.prepare(`
    SELECT v.*, p.name AS product_name, f.logical_name
    FROM product_versions v
    JOIN products p ON p.id = v.product_id
    LEFT JOIN files f ON f.id = v.file_id
    ORDER BY v.id DESC
  `).all();
  res.json({ versions });
});

router.post('/versions', (req, res) => {
  const { product_id, version, changelog = '', file_id = null } = req.body || {};
  if (!product_id || !version) return res.status(400).json({ error: 'Produit et version requis.' });
  db.prepare('UPDATE product_versions SET is_latest = 0 WHERE product_id = ?').run(Number(product_id));
  const info = db.prepare(`
    INSERT INTO product_versions (product_id, version, changelog, file_id, is_latest, created_by)
    VALUES (?, ?, ?, ?, 1, ?)
  `).run(Number(product_id), String(version), String(changelog), file_id ? Number(file_id) : null, req.user.id);
  logAudit({ actorUserId: req.user.id, action: 'admin.version_publish', targetType: 'product_version', targetId: info.lastInsertRowid, metadata: { product_id, version }, ip: getClientIp(req) });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

// ---------------------------------------------------------------------------
// Resellers
// ---------------------------------------------------------------------------
router.get('/resellers', (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, u.username, u.email
    FROM resellers r
    JOIN users u ON u.id = r.user_id
    ORDER BY r.id DESC
  `).all();
  const prodStmt = db.prepare('SELECT product_id FROM reseller_products WHERE reseller_id = ?');
  res.json({ resellers: rows.map((r) => ({ ...r, reseller_code: `RES-${String(r.id).padStart(4, '0')}`, product_ids: prodStmt.all(r.id).map((x) => x.product_id) })) });
});

router.post('/resellers', (req, res) => {
  const { username, password, credit_balance = 0, key_quota = 0, hwid_reset_limit = 5, ip_reset_limit = 5, allowed_versions = true, product_ids = [] } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username et mot de passe requis.' });

  const hash = bcrypt.hashSync(String(password), 12);
  const uInfo = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(String(username).trim(), hash, ROLES.RESELLER);
  const userId = Number(uInfo.lastInsertRowid);
  const rInfo = db.prepare(`
    INSERT INTO resellers (user_id, credit_balance, key_quota, hwid_reset_limit, ip_reset_limit, allowed_versions)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, Number(credit_balance), Number(key_quota), Number(hwid_reset_limit), Number(ip_reset_limit), allowed_versions ? 1 : 0);
  const resellerId = Number(rInfo.lastInsertRowid);

  const linkStmt = db.prepare('INSERT OR IGNORE INTO reseller_products (reseller_id, product_id) VALUES (?, ?)');
  for (const pid of product_ids) linkStmt.run(resellerId, Number(pid));

  logAudit({ actorUserId: req.user.id, action: 'admin.reseller_create', targetType: 'reseller', targetId: resellerId, metadata: { username }, ip: getClientIp(req) });
  res.status(201).json({ id: resellerId, user_id: userId });
});

router.put('/resellers/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM resellers WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Reseller introuvable.' });

  const { credit_balance, key_quota, hwid_reset_limit, ip_reset_limit, is_suspended, allowed_versions, product_ids, panel_expires_at, password, generate_password } = req.body || {};
  db.prepare(`
    UPDATE resellers
    SET credit_balance = COALESCE(?, credit_balance),
        key_quota = COALESCE(?, key_quota),
        hwid_reset_limit = COALESCE(?, hwid_reset_limit),
        ip_reset_limit = COALESCE(?, ip_reset_limit),
        is_suspended = COALESCE(?, is_suspended),
        allowed_versions = COALESCE(?, allowed_versions),
        panel_expires_at = ?
    WHERE id = ?
  `).run(
    credit_balance ?? null,
    key_quota ?? null,
    hwid_reset_limit ?? null,
    ip_reset_limit ?? null,
    is_suspended === undefined ? null : (is_suspended ? 1 : 0),
    allowed_versions === undefined ? null : (allowed_versions ? 1 : 0),
    panel_expires_at === undefined ? row.panel_expires_at : panel_expires_at,
    id
  );

  let generatedPassword = null;
  if (generate_password || (password && String(password).length >= 8)) {
    const rawPass = generate_password ? generateLicenseKey('PWD').slice(0, 14) : String(password);
    const hash = bcrypt.hashSync(rawPass, 12);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, row.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    if (generate_password) generatedPassword = rawPass;
  }

  if (Array.isArray(product_ids)) {
    db.prepare('DELETE FROM reseller_products WHERE reseller_id = ?').run(id);
    const linkStmt = db.prepare('INSERT OR IGNORE INTO reseller_products (reseller_id, product_id) VALUES (?, ?)');
    for (const pid of product_ids) linkStmt.run(id, Number(pid));
  }
  logAudit({ actorUserId: req.user.id, action: 'admin.reseller_update', targetType: 'reseller', targetId: id, metadata: { password_changed: Boolean(generate_password || password) }, ip: getClientIp(req) });
  res.json({ ok: true, generated_password: generatedPassword });
});

// ---------------------------------------------------------------------------
// Audit Logs
// ---------------------------------------------------------------------------
router.get('/resellers/:id/stock', (req, res) => {
  const stock = db.prepare(`
    SELECT s.*, p.name AS product_name
    FROM reseller_stock s JOIN products p ON p.id = s.product_id
    WHERE s.reseller_id = ? ORDER BY s.id DESC
  `).all(Number(req.params.id));
  res.json({ stock });
});

router.post('/resellers/:id/stock', (req, res) => {
  const resellerId = Number(req.params.id);
  const { product_id, label, duration_seconds = null, add_amount = 1 } = req.body || {};
  const amount = Math.max(1, Number(add_amount));
  if (!product_id || !label) return res.status(400).json({ error: 'product_id et label requis.' });

  const existing = db.prepare(`
    SELECT id FROM reseller_stock
    WHERE reseller_id = ? AND product_id = ? AND label = ?
  `).get(resellerId, Number(product_id), String(label));

  if (existing) {
    db.prepare('UPDATE reseller_stock SET stock_total = stock_total + ?, stock_remaining = stock_remaining + ? WHERE id = ?')
      .run(amount, amount, existing.id);
  } else {
    db.prepare(`
      INSERT INTO reseller_stock (reseller_id, product_id, label, duration_seconds, stock_total, stock_remaining)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(resellerId, Number(product_id), String(label), duration_seconds === null ? null : Number(duration_seconds), amount, amount);
  }

  logAudit({ actorUserId: req.user.id, action: 'admin.reseller_stock_add', targetType: 'reseller', targetId: resellerId, metadata: { product_id, label, amount }, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.put('/theme', (req, res) => {
  const themeId = String(req.body?.theme || '').trim();
  if (!THEMES[themeId]) return res.status(400).json({ error: 'Thème invalide.' });
  db.prepare("INSERT INTO site_settings (key, value) VALUES ('active_theme', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(themeId);
  logAudit({ actorUserId: req.user.id, action: 'admin.theme_change', targetType: 'theme', targetId: themeId, ip: getClientIp(req) });
  res.json({ ok: true, active: themeId, name: THEMES[themeId].name });
});

// ---------------------------------------------------------------------------
// Discount Coupons
// ---------------------------------------------------------------------------
router.get('/coupons', (_req, res) => {
  const coupons = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all();
  res.json({ coupons });
});

router.post('/coupons', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const discountType = req.body?.discount_type === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Number(req.body?.discount_value || 0);
  const maxUses = req.body?.max_uses ? Number(req.body.max_uses) : null;
  const expiresAt = req.body?.expires_at ? String(req.body.expires_at) : null;

  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) return res.status(400).json({ error: 'Code coupon invalide (3-32 caractères A-Z, 0-9, -, _).' });
  if (discountValue <= 0 || (discountType === 'percent' && discountValue > 100)) {
    return res.status(400).json({ error: 'Valeur de réduction invalide.' });
  }

  const info = db.prepare(`
    INSERT INTO coupons (code, discount_type, discount_value, max_uses, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(code, discountType, discountValue, maxUses, expiresAt);

  logAudit({ actorUserId: req.user.id, action: 'admin.coupon_create', targetType: 'coupon', targetId: info.lastInsertRowid, metadata: { code, discountType, discountValue }, ip: getClientIp(req) });
  res.status(201).json({ id: Number(info.lastInsertRowid), code });
});

router.put('/coupons/:id', (req, res) => {
  const id = Number(req.params.id);
  const isActive = req.body?.is_active ? 1 : 0;
  db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(isActive, id);
  logAudit({ actorUserId: req.user.id, action: 'admin.coupon_toggle', targetType: 'coupon', targetId: id, metadata: { isActive }, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.delete('/coupons/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.coupon_delete', targetType: 'coupon', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.get('/settings/loader-url', (_req, res) => {
  const row = db.prepare("SELECT value FROM site_settings WHERE key = 'loader_download_url'").get();
  res.json({ loader_download_url: row?.value || '/api/client/download-loader' });
});

router.put('/settings/loader-url', (req, res) => {
  const url = String(req.body?.loader_download_url || '').trim();
  if (!url) return res.status(400).json({ error: 'URL requise.' });
  db.prepare("INSERT INTO site_settings (key, value) VALUES ('loader_download_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(url);
  logAudit({ actorUserId: req.user.id, action: 'admin.loader_url_change', targetType: 'setting', targetId: 'loader_download_url', metadata: { url }, ip: getClientIp(req) });
  res.json({ ok: true, loader_download_url: url });
});

// ---------------------------------------------------------------------------
// Maintenance Mode
// ---------------------------------------------------------------------------
router.get('/maintenance', (_req, res) => {
  const enabled = db.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_mode'").get()?.value === '1';
  const message = db.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_message'").get()?.value || '';
  res.json({ enabled, message });
});

router.put('/maintenance', (req, res) => {
  const enabled = req.body?.enabled ? '1' : '0';
  const message = String(req.body?.message || 'Mizak Service est actuellement en maintenance.').trim();
  db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(enabled);
  db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_message', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(message);
  logAudit({ actorUserId: req.user.id, action: 'admin.maintenance_toggle', targetType: 'setting', targetId: 'maintenance_mode', metadata: { enabled: enabled === '1', message }, ip: getClientIp(req) });
  res.json({ ok: true, enabled: enabled === '1', message });
});

// ---------------------------------------------------------------------------
// Categories CRUD
// ---------------------------------------------------------------------------
router.get('/categories', (_req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id DESC').all();
  res.json({ categories });
});

router.post('/categories', (req, res) => {
  const { slug, name, description = '', sort_order = 0, image_url = '/assets/mizak-logo.png' } = req.body || {};
  if (!slug || !name) return res.status(400).json({ error: 'Slug et nom requis.' });
  const info = db.prepare('INSERT INTO categories (slug, name, description, sort_order, image_url) VALUES (?, ?, ?, ?, ?)').run(
    String(slug).trim().toLowerCase(),
    String(name).trim(),
    String(description),
    Number(sort_order),
    String(image_url || '/assets/mizak-logo.png').trim()
  );
  logAudit({ actorUserId: req.user.id, action: 'admin.category_create', targetType: 'category', targetId: info.lastInsertRowid, ip: getClientIp(req) });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  const { name, description, is_hidden, sort_order, image_url } = req.body || {};
  db.prepare(`
    UPDATE categories
    SET name = COALESCE(?, name),
        description = COALESCE(?, description),
        is_hidden = COALESCE(?, is_hidden),
        sort_order = COALESCE(?, sort_order),
        image_url = COALESCE(?, image_url)
    WHERE id = ?
  `).run(
    name ?? null,
    description ?? null,
    is_hidden === undefined ? null : (is_hidden ? 1 : 0),
    sort_order ?? null,
    image_url ?? null,
    id
  );
  logAudit({ actorUserId: req.user.id, action: 'admin.category_update', targetType: 'category', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/categories/:id/image', prodImgUpload.single('image'), (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!req.file) return res.status(400).json({ error: 'Image requise.' });
    const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
    if (!cat) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ error: 'Catégorie introuvable.' });
    }
    const catImgDir = path.resolve(__dirname, '../../public/assets/categories');
    fs.mkdirSync(catImgDir, { recursive: true });
    const ext = path.extname(req.file.originalname).toLowerCase() || '.png';
    const filename = `cat-${id}-${Date.now()}${ext}`;
    const dest = path.join(catImgDir, filename);
    fs.renameSync(req.file.path, dest);
    const imageUrl = `/assets/categories/${filename}`;
    db.prepare('UPDATE categories SET image_url = ? WHERE id = ?').run(imageUrl, id);
    logAudit({ actorUserId: req.user.id, action: 'admin.category_image', targetType: 'category', targetId: id, metadata: { imageUrl }, ip: getClientIp(req) });
    res.json({ ok: true, image_url: imageUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/categories/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.category_delete', targetType: 'category', targetId: id, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Orders Management
// ---------------------------------------------------------------------------
router.get('/orders', (_req, res) => {
  const orders = db.prepare(`
    SELECT o.*, u.username, p.name AS product_name, pl.label AS plan_label, k.key_value
    FROM orders o
    JOIN users u ON u.id = o.user_id
    JOIN products p ON p.id = o.product_id
    JOIN product_plans pl ON pl.id = o.plan_id
    LEFT JOIN license_keys k ON k.id = o.license_key_id
    ORDER BY o.id DESC LIMIT 300
  `).all();
  res.json({ orders });
});

router.put('/orders/:id', (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!['pending', 'paid', 'cancelled', 'refunded'].includes(status)) {
    return res.status(400).json({ error: 'Statut commande invalide.' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable.' });

  if (status === 'paid' && !order.license_key_id) {
    const plan = db.prepare('SELECT label, duration_seconds FROM product_plans WHERE id = ?').get(order.plan_id);
    const keyVal = generateLicenseKey('MZK');
    const kInfo = db.prepare(`
      INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, owner_user_id, status, created_by)
      VALUES (?, ?, ?, ?, ?, 'unused', ?)
    `).run(keyVal, order.product_id, order.plan_id, plan ? plan.duration_seconds : null, order.user_id, req.user.id);
    db.prepare('UPDATE orders SET status = ?, license_key_id = ? WHERE id = ?').run('paid', Number(kInfo.lastInsertRowid), id);
    const userRow = db.prepare('SELECT username, discord_id FROM users WHERE id = ?').get(order.user_id);
    const prodRow = db.prepare('SELECT name FROM products WHERE id = ?').get(order.product_id);
    if (userRow?.discord_id) {
      sendPurchaseReceiptV2({
        discordId: userRow.discord_id,
        username: userRow.username,
        orderId: order.id,
        productName: prodRow?.name || 'Mizak Product',
        planLabel: plan?.label || '',
        amountEur: order.amount_cents / 100,
        keyValue: keyVal,
      }).catch(() => {});
    }
  } else {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  }
  logAudit({ actorUserId: req.user.id, action: 'admin.order_update', targetType: 'order', targetId: id, metadata: { status }, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Site CMS Config (texts, promo bar, discord, stats, custom CSS)
// ---------------------------------------------------------------------------
router.get('/site-config', (_req, res) => {
  const rows = db.prepare("SELECT key, value FROM site_settings WHERE key LIKE 'cms_%'").all();
  const config = {};
  for (const r of rows) config[r.key] = r.value;
  res.json({ config });
});

router.put('/site-config', (req, res) => {
  const entries = req.body || {};
  const stmt = db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(entries)) {
    if (String(k).startsWith('cms_')) {
      stmt.run(String(k), String(v ?? ''));
    }
  }
  logAudit({ actorUserId: req.user.id, action: 'admin.site_config_update', targetType: 'setting', targetId: 'cms', ip: getClientIp(req) });
  res.json({ ok: true });
});

router.get('/logs', (req, res) => {
  const type = String(req.query.type || 'all').trim();
  const q = String(req.query.q || '').trim();
  let where = '1=1';
  const params = [];
  if (type !== 'all') {
    where += ' AND a.action LIKE ?';
    params.push(`${type}.%`);
  }
  if (q) {
    where += ' AND (a.action LIKE ? OR u.username LIKE ? OR a.ip LIKE ? OR a.metadata_json LIKE ?)';
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const logs = db.prepare(`
    SELECT a.*, u.username AS actor_username
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_user_id
    WHERE ${where}
    ORDER BY a.id DESC LIMIT 400
  `).all(...params);
  res.json({ logs });
});

module.exports = router;
