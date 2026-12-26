const express = require('express');
const { db } = require('../db');
const { requireRole } = require('../middleware/auth');
const { generateLicenseKey } = require('../services/crypto');
const { logAudit, getClientIp } = require('../services/audit');
const { ROLES } = require('../../config/constants');

const router = express.Router();
router.use(requireRole(ROLES.RESELLER, ROLES.ADMIN));

function getResellerProfile(userId) {
  return db.prepare('SELECT * FROM resellers WHERE user_id = ?').get(userId);
}

function isPanelExpired(reseller) {
  return Boolean(reseller.panel_expires_at && new Date(reseller.panel_expires_at).getTime() <= Date.now());
}

router.delete('/keys/:id', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller || reseller.is_suspended || isPanelExpired(reseller)) {
    return res.status(403).json({ error: 'Accès reseller suspendu ou expiré.' });
  }
  const keyRow = db.prepare('SELECT * FROM license_keys WHERE id = ? AND reseller_id = ?').get(Number(req.params.id), reseller.id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  if (keyRow.status !== 'unused' || keyRow.owner_user_id) {
    return res.status(403).json({ error: 'Impossible de supprimer une clé déjà utilisée.' });
  }

  let refundCents = keyRow.reseller_cost_cents || 0;
  if (!refundCents && keyRow.plan_id) {
    const plan = db.prepare('SELECT price_cents FROM product_plans WHERE id = ?').get(keyRow.plan_id);
    if (plan) refundCents = Math.round(plan.price_cents * 0.5);
  }

  db.prepare('DELETE FROM license_keys WHERE id = ?').run(keyRow.id);
  db.prepare('UPDATE resellers SET keys_used = MAX(0, keys_used - 1), credit_balance = credit_balance + ? WHERE id = ?')
    .run(refundCents, reseller.id);
  db.prepare(`
    UPDATE reseller_stock SET stock_remaining = stock_remaining + 1
    WHERE reseller_id = ? AND product_id = ? AND ((duration_seconds IS NULL AND ? IS NULL) OR duration_seconds = ?)
  `).run(reseller.id, keyRow.product_id, keyRow.duration_seconds, keyRow.duration_seconds);

  logAudit({ actorUserId: req.user.id, action: 'reseller.key_delete_unused', targetType: 'license_key', targetId: keyRow.id, metadata: { refund_cents: refundCents }, ip: getClientIp(req) });
  res.json({ ok: true, returned_to_stock: true, refunded_cents: refundCents });
});

router.get('/overview', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller) return res.status(404).json({ error: 'Profil reseller introuvable.' });
  if (reseller.is_suspended) return res.status(403).json({ error: 'Compte reseller suspendu.' });

  const products = db.prepare(`
    SELECT p.id, p.slug, p.name, p.category, p.status
    FROM reseller_products rp
    JOIN products p ON p.id = rp.product_id
    WHERE rp.reseller_id = ?
  `).all(reseller.id);

  const planStmt = db.prepare('SELECT id, label, duration_seconds, price_cents FROM product_plans WHERE product_id = ? AND is_active = 1 ORDER BY price_cents ASC');
  const enrichedProducts = products.map((p) => ({
    ...p,
    plans: planStmt.all(p.id).map((pl) => ({
      ...pl,
      reseller_price_cents: Math.round(pl.price_cents * 0.5),
    })),
  }));

  res.json({
    reseller: { ...reseller, reseller_code: `RES-${String(reseller.id).padStart(4, '0')}` },
    products: enrichedProducts,
  });
});

router.get('/keys', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller) return res.status(404).json({ error: 'Profil reseller introuvable.' });
  if (reseller.is_suspended) return res.status(403).json({ error: 'Compte reseller suspendu.' });

  const keys = db.prepare(`
    SELECT k.*, p.name AS product_name, u.username AS owner_username
    FROM license_keys k
    JOIN products p ON p.id = k.product_id
    LEFT JOIN users u ON u.id = k.owner_user_id
    WHERE k.reseller_id = ?
    ORDER BY k.id DESC
  `).all(reseller.id);

  res.json({ keys });
});

router.post('/keys', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller) return res.status(404).json({ error: 'Profil reseller introuvable.' });
  if (reseller.is_suspended) return res.status(403).json({ error: 'Compte reseller suspendu.' });

  const productId = Number(req.body?.product_id);
  const planId = req.body?.plan_id ? Number(req.body.plan_id) : null;
  const count = Math.min(Math.max(Number(req.body?.count || 1), 1), 50);

  const allowed = db.prepare('SELECT 1 FROM reseller_products WHERE reseller_id = ? AND product_id = ?').get(reseller.id, productId);
  if (!allowed) return res.status(403).json({ error: 'Produit non autorisé pour ce reseller.' });

  if (reseller.key_quota > 0 && reseller.keys_used + count > reseller.key_quota) {
    return res.status(403).json({ error: 'Quota de clés insuffisant.' });
  }

  let durationSeconds = req.body?.duration_seconds === null ? null : (req.body?.duration_seconds !== undefined ? Number(req.body.duration_seconds) : 86400);
  let basePriceCents = 0;
  if (planId) {
    const plan = db.prepare('SELECT * FROM product_plans WHERE id = ? AND product_id = ?').get(planId, productId);
    if (!plan) return res.status(404).json({ error: 'Offre introuvable.' });
    durationSeconds = plan.duration_seconds;
    basePriceCents = plan.price_cents;
  } else {
    const matchedPlan = db.prepare('SELECT price_cents FROM product_plans WHERE product_id = ? AND ((duration_seconds IS NULL AND ? IS NULL) OR duration_seconds = ?) LIMIT 1').get(productId, durationSeconds, durationSeconds);
    basePriceCents = matchedPlan ? matchedPlan.price_cents : 300;
  }

  // Resellers get 50% off key price, deducted from credit_balance
  const unitCostCents = Math.round(basePriceCents * 0.5);
  const costCents = unitCostCents * count;

  if (reseller.credit_balance < costCents) {
    return res.status(403).json({ error: `Crédit insuffisant (${(costCents / 100).toFixed(2)} € requis à -50%).` });
  }

  const created = [];
  const insertKey = db.prepare(`
    INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, created_by, reseller_id, reseller_cost_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  for (let i = 0; i < count; i++) {
    const keyVal = generateLicenseKey('MZK');
    const info = insertKey.run(keyVal, productId, planId, durationSeconds, req.user.id, reseller.id, unitCostCents);
    created.push({ id: Number(info.lastInsertRowid), key_value: keyVal });
  }

  db.prepare('UPDATE resellers SET keys_used = keys_used + ?, credit_balance = credit_balance - ? WHERE id = ?')
    .run(count, costCents, reseller.id);

  logAudit({
    actorUserId: req.user.id,
    action: 'reseller.keys_create',
    targetType: 'reseller',
    targetId: reseller.id,
    metadata: { productId, count, costCents },
    ip: getClientIp(req),
  });

  res.status(201).json({ keys: created });
});

router.post('/keys/:id/reset-hwid', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller || reseller.is_suspended) return res.status(403).json({ error: 'Accès refusé.' });

  const keyRow = db.prepare('SELECT * FROM license_keys WHERE id = ? AND reseller_id = ?').get(Number(req.params.id), reseller.id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  if (keyRow.hwid_resets_used >= reseller.hwid_reset_limit) {
    return res.status(403).json({ error: 'Limite de reset HWID atteinte pour cette clé.' });
  }

  db.prepare('UPDATE license_keys SET hwid = NULL, hwid_resets_used = hwid_resets_used + 1 WHERE id = ?').run(keyRow.id);
  if (keyRow.owner_user_id) {
    db.prepare('UPDATE users SET hwid = NULL WHERE id = ?').run(keyRow.owner_user_id);
  }
  logAudit({ actorUserId: req.user.id, action: 'reseller.reset_hwid', targetType: 'license_key', targetId: keyRow.id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/keys/:id/reset-ip', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller || reseller.is_suspended) return res.status(403).json({ error: 'Accès refusé.' });

  const keyRow = db.prepare('SELECT * FROM license_keys WHERE id = ? AND reseller_id = ?').get(Number(req.params.id), reseller.id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  if (keyRow.ip_resets_used >= reseller.ip_reset_limit) {
    return res.status(403).json({ error: 'Limite de reset IP atteinte pour cette clé.' });
  }

  db.prepare('UPDATE license_keys SET last_ip = NULL, ip_resets_used = ip_resets_used + 1 WHERE id = ?').run(keyRow.id);
  logAudit({ actorUserId: req.user.id, action: 'reseller.reset_ip', targetType: 'license_key', targetId: keyRow.id, ip: getClientIp(req) });
  res.json({ ok: true });
});

router.post('/keys/:id/add-time', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller || reseller.is_suspended) return res.status(403).json({ error: 'Accès refusé.' });

  const keyRow = db.prepare('SELECT * FROM license_keys WHERE id = ? AND reseller_id = ?').get(Number(req.params.id), reseller.id);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });

  const addSeconds = Number(req.body?.seconds || 0);
  const costCents = Math.max(Number(req.body?.cost_cents || 0), 0);
  if (addSeconds <= 0) return res.status(400).json({ error: 'Durée invalide.' });
  if (reseller.credit_balance < costCents) return res.status(403).json({ error: 'Crédit insuffisant.' });

  const base = keyRow.expires_at ? Math.max(new Date(keyRow.expires_at).getTime(), Date.now()) : Date.now();
  const newExpires = keyRow.duration_seconds === null ? null : new Date(base + addSeconds * 1000).toISOString();

  db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?').run(newExpires, keyRow.id);
  db.prepare('UPDATE resellers SET credit_balance = credit_balance - ? WHERE id = ?').run(costCents, reseller.id);
  logAudit({ actorUserId: req.user.id, action: 'reseller.add_time', targetType: 'license_key', targetId: keyRow.id, metadata: { addSeconds, costCents }, ip: getClientIp(req) });
  res.json({ ok: true, expires_at: newExpires });
});

router.get('/versions', (req, res) => {
  const reseller = getResellerProfile(req.user.id);
  if (!reseller || reseller.is_suspended || !reseller.allowed_versions) {
    return res.status(403).json({ error: 'Accès aux versions non autorisé.' });
  }

  const versions = db.prepare(`
    SELECT v.id, v.product_id, p.name AS product_name, v.version, v.changelog, v.created_at, f.logical_name
    FROM product_versions v
    JOIN products p ON p.id = v.product_id
    JOIN reseller_products rp ON rp.product_id = v.product_id AND rp.reseller_id = ?
    LEFT JOIN files f ON f.id = v.file_id
    ORDER BY v.id DESC
  `).all(reseller.id);

  res.json({ versions });
});

module.exports = router;
