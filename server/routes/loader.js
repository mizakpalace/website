const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const { generateSecureToken, sha256 } = require('../services/crypto');
const { createAndSendOtp, consumeOtp } = require('../services/discordOtp');
const { logAudit, getClientIp } = require('../services/audit');
const { serveProtectedZip } = require('./files');
const { DOWNLOAD_TOKEN_TTL_SECONDS } = require('../../config/constants');

const router = express.Router();

const loaderLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit dépassé.' },
});

router.use(loaderLimiter);

function authenticateLoaderUser(req, res) {
  const identifier = String(
    req.body?.email ||
    req.body?.username ||
    req.body?.login ||
    req.headers['x-email'] ||
    req.headers['x-username'] ||
    ''
  ).trim();
  const password = String(req.body?.password || req.headers['x-password'] || '');
  const hwid = String(req.body?.hwid || req.headers['x-hwid'] || '').trim();

  if (!identifier || !password || !hwid) {
    res.status(400).json({ error: 'email/username, password et hwid requis.' });
    return null;
  }

  const user = db.prepare(
    'SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR (email IS NOT NULL AND LOWER(email) = LOWER(?))'
  ).get(identifier, identifier);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'Identifiants invalides.' });
    return null;
  }
  if (user.is_banned && (!user.ban_until || new Date(user.ban_until).getTime() > Date.now())) {
    res.status(403).json({ error: 'Compte banni.' });
    return null;
  }

  const clientIp = getClientIp(req);
  // Bind HWID on first login; reject different HWID until reset
  if (!user.hwid) {
    db.prepare('UPDATE users SET hwid = ?, last_ip = ? WHERE id = ?').run(hwid, clientIp, user.id);
    user.hwid = hwid;
    user.last_ip = clientIp;
  } else if (user.hwid !== hwid) {
    logAudit({ actorUserId: user.id, action: 'loader.hwid_mismatch', targetType: 'user', targetId: user.id, metadata: { provided: hwid }, ip: clientIp });
    res.status(403).json({ error: 'HWID différent de celui enregistré. Demandez un reset HWID.' });
    return null;
  } else if (user.last_ip !== clientIp) {
    db.prepare('UPDATE users SET last_ip = ? WHERE id = ?').run(clientIp, user.id);
    user.last_ip = clientIp;
  }

  return user;
}

function getUserProductAccess(userId) {
  const products = db.prepare('SELECT id, slug, name, category, status FROM products WHERE is_hidden = 0 ORDER BY name ASC').all();
  const activeKeys = db.prepare(`
    SELECT product_id, expires_at FROM license_keys
    WHERE owner_user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > datetime('now'))
    ORDER BY expires_at IS NULL DESC, expires_at DESC
  `).all(userId);

  const owned = new Map();
  for (const k of activeKeys) {
    if (!owned.has(k.product_id)) owned.set(k.product_id, k.expires_at);
  }

  const mapped = products.map((p) => {
    const hasAccess = owned.has(p.id);
    return {
      ...p,
      owned: hasAccess,
      locked: !hasAccess,
      clickable: hasAccess,
      expires_at: owned.get(p.id) ?? null,
    };
  });

  const access = {};
  for (const p of mapped) {
    const entry = {
      product_id: p.id,
      slug: p.slug,
      name: p.name,
      has_access: p.owned,
      clickable: p.clickable,
      locked: p.locked,
      status: p.status,
      expires_at: p.expires_at,
    };
    access[p.slug] = entry;
    const lower = `${p.slug} ${p.name}`.toLowerCase();
    if (lower.includes('emulator') && (!access.emulator || p.owned)) {
      access.emulator = entry;
    }
    if (lower.includes('internal') && (!access.internal || p.owned)) {
      access.internal = entry;
    }
  }

  return { products: mapped, access };
}

// 1. Login (sends Discord OTP if discord_id is linked)
router.post('/login', async (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  if (user.discord_id) {
    try {
      await createAndSendOtp({ purpose: 'login', discordId: user.discord_id, userId: user.id, username: user.username });
      return res.json({ ok: true, require_otp: true, message: 'Code OTP envoyé en DM Discord.' });
    } catch (err) {
      return res.status(err.status || 502).json({ error: err.message });
    }
  }
  db.prepare('INSERT INTO login_history (user_id, ip, user_agent, source, hwid) VALUES (?, ?, ?, ?, ?)').run(
    user.id, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 255), 'loader', user.hwid
  );
  logAudit({ actorUserId: user.id, action: 'loader.login', targetType: 'user', targetId: user.id, ip: getClientIp(req) });
  const { products, access } = getUserProductAccess(user.id);
  res.json({
    ok: true,
    user: { id: user.id, username: user.username, email: user.email, role: user.role, hwid_bound: true, avatar_url: user.avatar_path ? `/api/avatars/${user.id}` : '/assets/mizak-logo.png' },
    products,
    access,
  });
});

// 1b. Verify Discord OTP for loader login
router.post('/login/verify', (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  try {
    consumeOtp({ purpose: 'login', discordId: user.discord_id, code: req.body?.code });
    db.prepare('INSERT INTO login_history (user_id, ip, user_agent, source, hwid) VALUES (?, ?, ?, ?, ?)').run(
      user.id, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 255), 'loader', user.hwid
    );
    logAudit({ actorUserId: user.id, action: 'loader.login_otp', targetType: 'user', targetId: user.id, ip: getClientIp(req) });
    const { products, access } = getUserProductAccess(user.id);
    res.json({
      ok: true,
      user: { id: user.id, username: user.username, email: user.email, role: user.role, hwid_bound: true, avatar_url: user.avatar_path ? `/api/avatars/${user.id}` : '/assets/mizak-logo.png' },
      products,
      access,
    });
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
  }
});

// 1c. Profile & Avatar for loader/software
router.get('/profile', (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  res.json({
    profile: {
      id: user.id,
      username: user.username,
      email: user.email,
      discord_id: user.discord_id,
      role: user.role,
      hwid: user.hwid,
      avatar_url: user.avatar_path ? `/api/avatars/${user.id}` : '/assets/mizak-logo.png',
    },
  });
});

// 2. List products & module access (Emulator / Internal / etc.)
function handleLoaderAccess(req, res) {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  const { products, access } = getUserProductAccess(user.id);
  res.json({ ok: true, products, access });
}

router.get('/products', handleLoaderAccess);
router.post('/products', handleLoaderAccess);
router.get('/access', handleLoaderAccess);
router.post('/access', handleLoaderAccess);

// 3. Activate key (duration starts at activation)
router.post('/activate', (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  const keyValue = String(req.body?.key || '').trim().toUpperCase();
  const keyRow = db.prepare('SELECT * FROM license_keys WHERE key_value = ?').get(keyValue);
  if (!keyRow) return res.status(404).json({ error: 'Clé introuvable.' });
  if (keyRow.status === 'blacklisted') return res.status(403).json({ error: 'Clé blacklistée.' });
  if (keyRow.status === 'banned') return res.status(403).json({ error: 'Clé bannie.' });
  if (keyRow.status !== 'unused') return res.status(409).json({ error: 'Clé déjà utilisée.' });

  const now = new Date();
  const expiresAt = keyRow.duration_seconds === null
    ? null
    : new Date(now.getTime() + Number(keyRow.duration_seconds) * 1000).toISOString();

  db.prepare(`
    UPDATE license_keys
    SET owner_user_id = ?, status = 'active', activated_at = ?, expires_at = ?, hwid = ?, last_ip = ?
    WHERE id = ?
  `).run(user.id, now.toISOString(), expiresAt, user.hwid, getClientIp(req), keyRow.id);

  logAudit({ actorUserId: user.id, action: 'loader.activate_key', targetType: 'license_key', targetId: keyRow.id, ip: getClientIp(req) });
  res.json({ ok: true, product_id: keyRow.product_id, activated_at: now.toISOString(), expires_at: expiresAt });
});

// 4. Check license (accepts product_id OR product_slug / module name like "emulator" or "internal")
router.post('/check-license', (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  let productId = Number(req.body?.product_id || 0);
  const slugOrModule = String(req.body?.product_slug || req.body?.module || '').trim().toLowerCase();

  if (!productId && slugOrModule) {
    const matched = db.prepare(`
      SELECT id FROM products
      WHERE is_hidden = 0 AND (LOWER(slug) = ? OR LOWER(slug) LIKE ? OR LOWER(name) LIKE ?)
      ORDER BY LOWER(slug) = ? DESC, id ASC
      LIMIT 1
    `).get(slugOrModule, `%${slugOrModule}%`, `%${slugOrModule}%`, slugOrModule);
    if (matched) productId = matched.id;
  }

  if (!productId) {
    return res.status(404).json({ valid: false, clickable: false, error: 'Produit introuvable.' });
  }

  const license = db.prepare(`
    SELECT id, key_value, status, activated_at, expires_at
    FROM license_keys
    WHERE owner_user_id = ? AND product_id = ? AND status = 'active'
      AND (expires_at IS NULL OR expires_at > datetime('now'))
    ORDER BY expires_at IS NULL DESC, expires_at DESC
    LIMIT 1
  `).get(user.id, productId);

  if (!license) return res.status(403).json({ valid: false, clickable: false, error: 'Licence inactive ou expirée.' });
  res.json({ valid: true, clickable: true, product_id: productId, license });
});

// 5. Request short-lived single-use download token
router.post('/request-token', (req, res) => {
  const user = authenticateLoaderUser(req, res);
  if (!user) return;
  const productId = Number(req.body?.product_id);
  const filename = String(req.body?.filename || '').trim();

  const license = db.prepare(`
    SELECT id FROM license_keys
    WHERE owner_user_id = ? AND product_id = ? AND status = 'active'
      AND (expires_at IS NULL OR expires_at > datetime('now'))
    LIMIT 1
  `).get(user.id, productId);

  if (!license) return res.status(403).json({ error: 'Vous ne possédez pas ce produit.' });

  const file = db.prepare('SELECT id, logical_name, sha256 FROM files WHERE logical_name = ?').get(filename);
  if (!file) return res.status(404).json({ error: 'Fichier introuvable.' });

  const rawToken = generateSecureToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + DOWNLOAD_TOKEN_TTL_SECONDS * 1000).toISOString();

  db.prepare(`
    INSERT INTO download_tokens (token_hash, user_id, hwid, product_id, file_id, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(tokenHash, user.id, user.hwid, productId, file.id, expiresAt);

  res.json({
    token: rawToken,
    download_url: `/${file.logical_name}`,
    expires_at: expiresAt,
    sha256: file.sha256,
  });
});

// 6. Download via loader route (same strict token checks)
router.get('/download/:filename', serveProtectedZip);

// 7. Check update
router.get('/check-update', (req, res) => {
  const productId = Number(req.query.product_id);
  if (!productId) return res.status(400).json({ error: 'product_id requis.' });
  const latest = db.prepare(`
    SELECT v.version, v.changelog, v.created_at, f.logical_name, f.sha256
    FROM product_versions v
    LEFT JOIN files f ON f.id = v.file_id
    WHERE v.product_id = ? AND v.is_latest = 1
    ORDER BY v.id DESC LIMIT 1
  `).get(productId);
  if (!latest) return res.status(404).json({ error: 'Aucune version publiée.' });
  res.json({ update: latest });
});

module.exports = router;
