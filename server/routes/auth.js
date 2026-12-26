const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { db } = require('../db');
const { generateSecureToken, sha256, generateTotpSecret, verifyTotp } = require('../services/crypto');
const { isValidDiscordId, createAndSendOtp, consumeOtp } = require('../services/discordOtp');
const { logAudit, getClientIp } = require('../services/audit');
const { requireAuth, requireRole } = require('../middleware/auth');
const { SESSION_COOKIE_NAME, ROLES } = require('../../config/constants');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessayez plus tard.' },
});

function createSession(res, userId, req) {
  const raw = generateSecureToken(32);
  const hash = sha256(raw);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, ip, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(hash, userId, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 255), expiresAt);

  res.cookie(SESSION_COOKIE_NAME, raw, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.FORCE_HTTPS === 'true',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

router.post('/register', authLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'Username invalide (3-32 caractères alphanumériques).' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir entre 8 et 128 caractères.' });
  }

  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (exists) {
    return res.status(409).json({ error: 'Ce username est déjà utilisé.' });
  }

  const hash = bcrypt.hashSync(password, 12);
  const ip = getClientIp(req);
  const info = db.prepare(`
    INSERT INTO users (username, password_hash, role, last_ip)
    VALUES (?, ?, ?, ?)
  `).run(username, hash, ROLES.CLIENT, ip);

  const userId = Number(info.lastInsertRowid);
  createSession(res, userId, req);
  logAudit({ actorUserId: userId, action: 'auth.register', targetType: 'user', targetId: userId, ip });

  res.status(201).json({ user: { id: userId, username, role: ROLES.CLIENT } });
});

router.post('/login', authLimiter, async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const totpCode = String(req.body?.totp_code || '').trim();
  const ip = getClientIp(req);

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    logAudit({ action: 'auth.login_failed', metadata: { username }, ip });
    return res.status(401).json({ error: 'Identifiants invalides.' });
  }

  if (user.is_banned && (!user.ban_until || new Date(user.ban_until).getTime() > Date.now())) {
    return res.status(403).json({ error: 'Compte suspendu.', reason: user.ban_reason || null });
  }

  if (user.totp_enabled && user.role === ROLES.ADMIN) {
    if (!totpCode) {
      return res.status(401).json({ error: 'Code 2FA requis.', require_2fa: true });
    }
    if (!verifyTotp(user.totp_secret, totpCode)) {
      logAudit({ actorUserId: user.id, action: 'auth.2fa_failed', targetType: 'user', targetId: user.id, ip });
      return res.status(401).json({ error: 'Code 2FA invalide.', require_2fa: true });
    }
  }

  // If user has a linked Discord ID, require Discord DM OTP on every login
  if (user.discord_id) {
    try {
      await createAndSendOtp({ purpose: 'login', discordId: user.discord_id, userId: user.id, username: user.username });
      return res.json({
        require_otp: true,
        message: 'Un code à 6 chiffres a été envoyé en message privé par le bot Discord Mizak Service.',
      });
    } catch (err) {
      return res.status(err.status || 502).json({ error: err.message });
    }
  }

  db.prepare('UPDATE users SET last_ip = ? WHERE id = ?').run(ip, user.id);
  db.prepare('INSERT INTO login_history (user_id, ip, user_agent, source) VALUES (?, ?, ?, ?)').run(
    user.id, ip, String(req.headers['user-agent'] || '').slice(0, 255), 'web'
  );
  createSession(res, user.id, req);
  logAudit({ actorUserId: user.id, action: 'auth.login', targetType: 'user', targetId: user.id, ip });

  res.json({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      totp_enabled: Boolean(user.totp_enabled),
    },
  });
});

// Registration Step 1: validate fields & send Discord OTP
router.post('/register/send-code', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const passwordConfirm = String(req.body?.password_confirm || '');
  const discordId = String(req.body?.discord_id || '').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Email invalide.' });
  }
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'Username invalide (3-32 caractères).' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir entre 8 et 128 caractères.' });
  }
  if (password !== passwordConfirm) {
    return res.status(400).json({ error: 'Les mots de passe ne correspondent pas.' });
  }
  if (!isValidDiscordId(discordId)) {
    return res.status(400).json({ error: 'ID Discord invalide (17 à 20 chiffres).' });
  }

  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
    return res.status(409).json({ error: 'Ce username est déjà utilisé.' });
  }
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'Cet email est déjà utilisé.' });
  }
  if (db.prepare('SELECT id FROM users WHERE discord_id = ?').get(discordId)) {
    return res.status(409).json({ error: 'Cet ID Discord est déjà lié à un autre compte.' });
  }

  try {
    const passwordHash = bcrypt.hashSync(password, 12);
    const { expires_at } = await createAndSendOtp({
      purpose: 'register',
      discordId,
      email,
      username,
      passwordHash,
    });
    res.json({ ok: true, expires_at, message: 'Code envoyé en DM Discord. Vérifiez vos messages privés.' });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

// Registration Step 2: verify OTP & create account
router.post('/register/verify', authLimiter, (req, res) => {
  const discordId = String(req.body?.discord_id || '').trim();
  const code = String(req.body?.code || '').trim();
  const ip = getClientIp(req);

  try {
    const otpRow = consumeOtp({ purpose: 'register', discordId, code });
    const info = db.prepare(`
      INSERT INTO users (username, email, password_hash, role, discord_id, last_ip)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(otpRow.username, otpRow.email, otpRow.password_hash, ROLES.CLIENT, otpRow.discord_id, ip);

    const userId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO login_history (user_id, ip, user_agent, source) VALUES (?, ?, ?, ?)').run(
      userId, ip, String(req.headers['user-agent'] || '').slice(0, 255), 'web'
    );
    createSession(res, userId, req);
    logAudit({ actorUserId: userId, action: 'auth.register_otp', targetType: 'user', targetId: userId, ip });
    res.status(201).json({ user: { id: userId, username: otpRow.username, email: otpRow.email, discord_id: otpRow.discord_id, role: ROLES.CLIENT } });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// Login Step 2: verify Discord DM OTP
router.post('/login/verify', authLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim();
  const code = String(req.body?.code || '').trim();
  const ip = getClientIp(req);

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !user.discord_id) return res.status(401).json({ error: 'Utilisateur invalide.' });

  try {
    consumeOtp({ purpose: 'login', discordId: user.discord_id, code });
    db.prepare('UPDATE users SET last_ip = ? WHERE id = ?').run(ip, user.id);
    db.prepare('INSERT INTO login_history (user_id, ip, user_agent, source) VALUES (?, ?, ?, ?)').run(
      user.id, ip, String(req.headers['user-agent'] || '').slice(0, 255), 'web'
    );
    createSession(res, user.id, req);
    logAudit({ actorUserId: user.id, action: 'auth.login_otp', targetType: 'user', targetId: user.id, ip });
    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        discord_id: user.discord_id,
        role: user.role,
        totp_enabled: Boolean(user.totp_enabled),
      },
    });
  } catch (err) {
    res.status(err.status || 401).json({ error: err.message });
  }
});

router.post('/logout', (req, res) => {
  const raw = req.cookies?.[SESSION_COOKIE_NAME];
  if (raw) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(raw));
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  if (req.user) {
    logAudit({ actorUserId: req.user.id, action: 'auth.logout', ip: getClientIp(req) });
  }
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
      hwid: req.user.hwid,
      totp_enabled: Boolean(req.user.totp_enabled),
    },
  });
});

router.post('/2fa/setup', requireRole(ROLES.ADMIN), (req, res) => {
  const secret = generateTotpSecret(20);
  db.prepare('UPDATE users SET totp_secret = ? WHERE id = ?').run(secret, req.user.id);
  const otpauth = `otpauth://totp/Mizak%20Service:${encodeURIComponent(req.user.username)}?secret=${secret}&issuer=Mizak%20Service`;
  logAudit({ actorUserId: req.user.id, action: 'auth.2fa_setup', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({ secret, otpauth });
});

router.post('/2fa/verify', requireRole(ROLES.ADMIN), (req, res) => {
  const code = String(req.body?.code || '').trim();
  const row = db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(req.user.id);
  if (!row?.totp_secret || !verifyTotp(row.totp_secret, code)) {
    return res.status(400).json({ error: 'Code 2FA invalide.' });
  }
  db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(req.user.id);
  logAudit({ actorUserId: req.user.id, action: 'auth.2fa_enabled', targetType: 'user', targetId: req.user.id, ip: getClientIp(req) });
  res.json({ ok: true, totp_enabled: true });
});

module.exports = router;
