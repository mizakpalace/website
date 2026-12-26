const { db } = require('../db');
const { sha256, safeCompare, generateSecureToken } = require('../services/crypto');
const { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } = require('../../config/constants');

function attachSession(req, res, next) {
  req.user = null;
  const raw = req.cookies?.[SESSION_COOKIE_NAME];
  if (!raw) return next();

  const tokenHash = sha256(raw);
  const row = db.prepare(`
    SELECT s.id AS session_id, s.expires_at,
           u.id, u.username, u.role, u.hwid, u.last_ip, u.is_banned, u.ban_reason, u.ban_until, u.totp_enabled
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);

  if (!row) return next();
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return next();
  }
  if (row.is_banned) {
    if (!row.ban_until || new Date(row.ban_until).getTime() > Date.now()) {
      return next();
    }
    db.prepare('UPDATE users SET is_banned = 0, ban_until = NULL, ban_reason = NULL WHERE id = ?').run(row.id);
    row.is_banned = 0;
  }

  req.user = row;
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentification requise.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    next();
  };
}

function ensureCsrfCookie(req, res, next) {
  if (!req.cookies?.[CSRF_COOKIE_NAME]) {
    res.cookie(CSRF_COOKIE_NAME, generateSecureToken(24), {
      httpOnly: false,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' && process.env.FORCE_HTTPS === 'true',
      path: '/',
    });
  }
  next();
}

function verifyCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next();
  if (req.path.startsWith('/api/loader/') || req.path.startsWith('/api/payments/webhook/')) {
    return next();
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];
  if (!cookieToken || !headerToken || !safeCompare(cookieToken, headerToken)) {
    return res.status(403).json({ error: 'Jeton CSRF invalide ou manquant.' });
  }
  next();
}

module.exports = {
  attachSession,
  requireAuth,
  requireRole,
  ensureCsrfCookie,
  verifyCsrf,
};
