const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { safeCompare } = require('../services/crypto');
const { isValidDiscordId, createAndSendOtp, consumeOtp } = require('../services/discordOtp');
const { logAudit, getClientIp } = require('../services/audit');

const avatarsDir = path.resolve(process.env.AVATARS_DIR || './storage/avatars');
fs.mkdirSync(avatarsDir, { recursive: true });

const avatarUpload = multer({
  dest: path.join(avatarsDir, '_tmp'),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!/\.(png|jpe?g|webp)$/i.test(file.originalname)) {
      return cb(new Error('Format d’image non autorisé (PNG, JPG, WebP uniquement).'));
    }
    cb(null, true);
  },
});

const HWID_MAX_PER_MONTH = 3;
const HWID_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

const router = express.Router();
router.use(requireAuth);

function computeEffectiveStatus(keyRow) {
  if (keyRow.status === 'active' && keyRow.expires_at && new Date(keyRow.expires_at).getTime() <= Date.now()) {
    db.prepare('UPDATE license_keys SET status = ? WHERE id = ?').run('expired', keyRow.id);
    return 'expired';
  }
  if (keyRow.status === 'banned' && keyRow.ban_until && new Date(keyRow.ban_until).getTime() <= Date.now()) {
    db.prepare('UPDATE license_keys SET status = ?, ban_until = NULL WHERE id = ?').run('active', keyRow.id);
    return 'active';
  }
  return keyRow.status;
}

router.get('/products', (req, res) => {
  const products = db.prepare(`
    SELECT id, slug, name, category, description, image_url, status
    FROM products
    WHERE is_hidden = 0
    ORDER BY name ASC
  `).all();

  const myKeys = db.prepare(`
    SELECT id, product_id, status, expires_at, ban_until
    FROM license_keys
    WHERE owner_user_id = ?
  `).all(req.user.id);

  const ownedMap = new Map();
  for (const k of myKeys) {
    const eff = computeEffectiveStatus(k);
    if (eff === 'active') {
      const existing = ownedMap.get(k.product_id);
      if (!existing || !k.expires_at || (existing.expires_at && k.expires_at > existing.expires_at)) {
        ownedMap.set(k.product_id, { expires_at: k.expires_at, status: eff });
      }
    }
  }

  const plansStmt = db.prepare('SELECT id, label, duration_seconds, price_cents FROM product_plans WHERE product_id = ? AND is_active = 1 ORDER BY price_cents ASC');
  const result = products.map((p) => {
    const owned = ownedMap.get(p.id);
    return {
      ...p,
      owned: Boolean(owned),
      locked: !owned,
      license_expires_at: owned ? owned.expires_at : null,
      plans: plansStmt.all(p.id),
    };
  });

  res.json({ products: result });
});

router.get('/keys', (req, res) => {
  const keys = db.prepare(`
    SELECT k.id, k.key_value, k.product_id, p.name AS product_name, k.duration_seconds,
           k.status, k.activated_at, k.expires_at, k.ban_until, k.hwid, k.last_ip
    FROM license_keys k
    JOIN products p ON p.id = k.product_id
    WHERE k.owner_user_id = ?
    ORDER BY k.id DESC
  `).all(req.user.id);

  for (const k of keys) {
    k.status = computeEffectiveStatus(k);
  }
  res.json({ keys });
});

router.post('/keys/redeem', (req, res) => {
  const keyValue = String(req.body?.key || '').trim().toUpperCase();
  if (!keyValue) return res.status(400).json({ error: 'Clé requise.' });

  const keyRow = db.prepare(`
    SELECT k.*, p.name AS product_name
    FROM license_keys k
    JOIN products p ON p.id = k.product_id
    WHERE k.key_value = ?
  `).get(keyValue);

  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  if (keyRow.status === 'blacklisted') return res.status(403).json({ error: 'Clé blacklistée définitivement.' });
  if (keyRow.status === 'banned') return res.status(403).json({ error: 'Clé bannie temporairement.' });
  if (keyRow.owner_user_id && keyRow.owner_user_id !== req.user.id) {
    return res.status(409).json({ error: 'Cette clé est déjà liée à un autre compte.' });
  }
  if (keyRow.status !== 'unused') {
    return res.status(409).json({ error: 'Cette clé a déjà été activée.' });
  }

  const now = new Date();
  const expiresAt = keyRow.duration_seconds === null
    ? null
    : new Date(now.getTime() + Number(keyRow.duration_seconds) * 1000).toISOString();

  db.prepare(`
    UPDATE license_keys
    SET owner_user_id = ?, status = 'active', activated_at = ?, expires_at = ?, last_ip = ?
    WHERE id = ?
  `).run(req.user.id, now.toISOString(), expiresAt, getClientIp(req), keyRow.id);

  logAudit({
    actorUserId: req.user.id,
    action: 'key.redeem',
    targetType: 'license_key',
    targetId: keyRow.id,
    metadata: { product_id: keyRow.product_id, key_value: keyValue },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    license: {
      key_value: keyRow.key_value,
      product_id: keyRow.product_id,
      product_name: keyRow.product_name,
      duration_seconds: keyRow.duration_seconds,
      activated_at: now.toISOString(),
      expires_at: expiresAt,
      status: 'active',
    },
  });
});

// ---------------------------------------------------------------------------
// Profile & Settings
// ---------------------------------------------------------------------------
function getHwidResetStatus(user) {
  const now = Date.now();
  const winStart = user.hwid_reset_window_start ? new Date(user.hwid_reset_window_start).getTime() : 0;
  let used = user.hwid_reset_count_month || 0;
  if (!winStart || now - winStart >= MONTH_MS) {
    used = 0;
  }
  const remaining = Math.max(0, HWID_MAX_PER_MONTH - used);
  let nextAllowedAt = null;
  if (user.last_hwid_reset_at) {
    const cooldownEnd = new Date(user.last_hwid_reset_at).getTime() + HWID_COOLDOWN_MS;
    if (cooldownEnd > now) nextAllowedAt = new Date(cooldownEnd).toISOString();
  }
  if (remaining === 0 && winStart) {
    const winEnd = winStart + MONTH_MS;
    if (!nextAllowedAt || winEnd > new Date(nextAllowedAt).getTime()) {
      nextAllowedAt = new Date(winEnd).toISOString();
    }
  }
  return { remaining, max_per_month: HWID_MAX_PER_MONTH, cooldown_days: 7, next_allowed_at: nextAllowedAt };
}

router.get('/profile', (req, res) => {
  const u = db.prepare('SELECT id, username, email, discord_id, role, hwid, last_ip, avatar_path, hwid_reset_count_month, hwid_reset_window_start, last_hwid_reset_at FROM users WHERE id = ?').get(req.user.id);
  res.json({
    profile: {
      id: u.id,
      username: u.username,
      email: u.email,
      discord_id: u.discord_id,
      role: u.role,
      hwid: u.hwid,
      avatar_url: u.avatar_path ? `/api/avatars/${u.id}` : '/assets/mizak-logo.png',
      hwid_reset: getHwidResetStatus(u),
    },
  });
});

router.put('/settings/email', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Email invalide.' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, req.user.id);
  if (exists) return res.status(409).json({ error: 'Cet email est déjà utilisé.' });
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, req.user.id);
  logAudit({ actorUserId: req.user.id, action: 'client.change_email', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({ ok: true, email });
});

router.put('/settings/password', (req, res) => {
  const current = String(req.body?.current_password || '');
  const next = String(req.body?.new_password || '');
  if (next.length < 8 || next.length > 128) return res.status(400).json({ error: 'Nouveau mot de passe invalide (8-128 caractères).' });
  const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(current, u.password_hash)) return res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 12), req.user.id);
  logAudit({ actorUserId: req.user.id, action: 'client.change_password', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({ ok: true });
});

function signDiscordChangeToken(userId, oldDiscordId) {
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = `${userId}:${oldDiscordId}:${exp}`;
  const sig = crypto.createHmac('sha256', process.env.TOKEN_SECRET || 'mizak-secret').update(payload).digest('hex');
  return `${payload}:${sig}`;
}

function verifyDiscordChangeToken(token, userId, oldDiscordId) {
  const parts = String(token || '').split(':');
  if (parts.length !== 4) return false;
  const [uid, did, exp, sig] = parts;
  if (Number(uid) !== userId || did !== String(oldDiscordId) || Number(exp) <= Date.now()) return false;
  const expected = crypto.createHmac('sha256', process.env.TOKEN_SECRET || 'mizak-secret').update(`${uid}:${did}:${exp}`).digest('hex');
  return safeCompare(sig, expected);
}

router.post('/settings/discord/send-current-code', async (req, res) => {
  const u = db.prepare('SELECT discord_id FROM users WHERE id = ?').get(req.user.id);
  if (!u?.discord_id) return res.status(400).json({ error: 'Aucun ID Discord lié actuellement.' });
  try {
    await createAndSendOtp({ purpose: 'change_discord', discordId: u.discord_id, userId: req.user.id });
    res.json({ ok: true, message: 'Code envoyé en DM sur votre Discord actuel.' });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.post('/settings/discord/verify-current', (req, res) => {
  const u = db.prepare('SELECT discord_id FROM users WHERE id = ?').get(req.user.id);
  if (!u?.discord_id) return res.status(400).json({ error: 'Aucun ID Discord lié actuellement.' });
  try {
    consumeOtp({ purpose: 'change_discord', discordId: u.discord_id, code: req.body?.code });
    const changeToken = signDiscordChangeToken(req.user.id, u.discord_id);
    res.json({ ok: true, change_token: changeToken, message: 'Ancien Discord vérifié. Saisissez maintenant votre nouvel ID Discord.' });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/settings/discord/send-code', async (req, res) => {
  const u = db.prepare('SELECT discord_id FROM users WHERE id = ?').get(req.user.id);
  if (u?.discord_id && !verifyDiscordChangeToken(req.body?.change_token, req.user.id, u.discord_id)) {
    return res.status(403).json({ error: 'Vérifiez d’abord votre ID Discord actuel.' });
  }
  const newDiscordId = String(req.body?.discord_id || '').trim();
  if (!isValidDiscordId(newDiscordId)) return res.status(400).json({ error: 'ID Discord invalide (17-20 chiffres).' });
  if (db.prepare('SELECT id FROM users WHERE discord_id = ? AND id != ?').get(newDiscordId, req.user.id)) {
    return res.status(409).json({ error: 'Cet ID Discord est déjà lié à un autre compte.' });
  }
  try {
    await createAndSendOtp({ purpose: 'change_discord', discordId: newDiscordId, userId: req.user.id });
    res.json({ ok: true, message: 'Code envoyé en DM sur le nouvel ID Discord.' });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

router.post('/settings/discord/verify', (req, res) => {
  const u = db.prepare('SELECT discord_id FROM users WHERE id = ?').get(req.user.id);
  if (u?.discord_id && !verifyDiscordChangeToken(req.body?.change_token, req.user.id, u.discord_id)) {
    return res.status(403).json({ error: 'Vérifiez d’abord votre ID Discord actuel.' });
  }
  const newDiscordId = String(req.body?.discord_id || '').trim();
  const code = String(req.body?.code || '').trim();
  try {
    consumeOtp({ purpose: 'change_discord', discordId: newDiscordId, code });
    db.prepare('UPDATE users SET discord_id = ? WHERE id = ?').run(newDiscordId, req.user.id);
    logAudit({ actorUserId: req.user.id, action: 'client.change_discord', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
    res.json({ ok: true, discord_id: newDiscordId });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

router.post('/settings/avatar', avatarUpload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Image requise.' });
  const ext = path.extname(req.file.originalname).toLowerCase() || '.png';
  const dest = path.join(avatarsDir, `user-${req.user.id}${ext}`);
  fs.renameSync(req.file.path, dest);
  db.prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(dest, req.user.id);
  logAudit({ actorUserId: req.user.id, action: 'client.change_avatar', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({ ok: true, avatar_url: `/api/avatars/${req.user.id}` });
});

router.get('/hwid/status', (req, res) => {
  const u = db.prepare('SELECT hwid, hwid_reset_count_month, hwid_reset_window_start, last_hwid_reset_at FROM users WHERE id = ?').get(req.user.id);
  res.json({ hwid: u.hwid, ...getHwidResetStatus(u) });
});

router.post('/hwid/reset', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const status = getHwidResetStatus(u);
  if (status.remaining <= 0 || status.next_allowed_at) {
    return res.status(403).json({
      error: 'Limite de reset HWID atteinte (max 3/mois, 7 jours min entre deux resets).',
      ...status,
    });
  }

  const now = Date.now();
  const winStart = u.hwid_reset_window_start ? new Date(u.hwid_reset_window_start).getTime() : 0;
  const resetCount = (!winStart || now - winStart >= MONTH_MS) ? 1 : (u.hwid_reset_count_month || 0) + 1;
  const newWinStart = (!winStart || now - winStart >= MONTH_MS) ? new Date(now).toISOString() : u.hwid_reset_window_start;

  db.prepare(`
    UPDATE users
    SET hwid = NULL, hwid_reset_count_month = ?, hwid_reset_window_start = ?, last_hwid_reset_at = ?
    WHERE id = ?
  `).run(resetCount, newWinStart, new Date(now).toISOString(), req.user.id);
  db.prepare('UPDATE license_keys SET hwid = NULL WHERE owner_user_id = ?').run(req.user.id);

  logAudit({ actorUserId: req.user.id, action: 'client.hwid_reset', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({
    ok: true,
    remaining: Math.max(0, HWID_MAX_PER_MONTH - resetCount),
    next_allowed_at: new Date(now + HWID_COOLDOWN_MS).toISOString(),
  });
});

router.get('/orders', (req, res) => {
  const orders = db.prepare(`
    SELECT o.id, o.amount_cents, o.currency, o.provider, o.status, o.created_at,
           p.name AS product_name, pl.label AS plan_label, k.key_value
    FROM orders o
    JOIN products p ON p.id = o.product_id
    JOIN product_plans pl ON pl.id = o.plan_id
    LEFT JOIN license_keys k ON k.id = o.license_key_id
    WHERE o.user_id = ?
    ORDER BY o.id DESC LIMIT 100
  `).all(req.user.id);
  res.json({ orders });
});

router.get('/login-history', (req, res) => {
  const history = db.prepare(`
    SELECT id, ip, user_agent, source, hwid, created_at
    FROM login_history
    WHERE user_id = ?
    ORDER BY id DESC LIMIT 30
  `).all(req.user.id);
  res.json({ history });
});

// Loader download info & direct download for active license holders
router.get('/loader-info', (req, res) => {
  const row = db.prepare("SELECT value FROM site_settings WHERE key = 'loader_download_url'").get();
  const active = db.prepare(`
    SELECT id FROM license_keys
    WHERE owner_user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > datetime('now'))
    LIMIT 1
  `).get(req.user.id);
  const canDownload = Boolean(active) || req.user.role === 'admin' || req.user.role === 'reseller';
  res.json({
    can_download: canDownload,
    download_url: canDownload ? (row?.value || '/api/client/download-loader') : null,
  });
});

router.get('/download-loader', (req, res) => {
  const active = db.prepare(`
    SELECT id FROM license_keys
    WHERE owner_user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > datetime('now'))
    LIMIT 1
  `).get(req.user.id);
  if (!active && req.user.role !== 'admin' && req.user.role !== 'reseller') {
    return res.status(403).json({ error: 'Licence active requise pour télécharger le loader.' });
  }
  const file = db.prepare("SELECT * FROM files WHERE logical_name = 'loader.zip' ORDER BY id DESC LIMIT 1").get()
    || db.prepare('SELECT * FROM files ORDER BY id DESC LIMIT 1').get();
  if (!file || !fs.existsSync(file.storage_path)) {
    return res.status(404).json({ error: 'Aucun fichier loader.zip uploadé par l’admin pour le moment.' });
  }
  logAudit({ actorUserId: req.user.id, action: 'client.loader_download', targetType: 'file', targetId: file.id, ip: getClientIp(req) });
  res.setHeader('Cache-Control', 'no-store');
  res.download(file.storage_path, file.logical_name);
});

module.exports = router;
