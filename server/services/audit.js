const { db } = require('../db');

function logAudit({ actorUserId = null, action, targetType = null, targetId = null, metadata = null, ip = null }) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata_json, ip)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      actorUserId,
      String(action),
      targetType ? String(targetType) : null,
      targetId !== null && targetId !== undefined ? String(targetId) : null,
      metadata ? JSON.stringify(metadata) : null,
      ip ? String(ip) : null
    );
  } catch (err) {
    console.error('[audit] Failed to write log:', err.message);
  }
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

module.exports = { logAudit, getClientIp };
