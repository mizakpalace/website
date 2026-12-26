const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { db } = require('../db');
const { requireRole } = require('../middleware/auth');
const { sha256, sha256File } = require('../services/crypto');
const { logAudit, getClientIp } = require('../services/audit');
const { ROLES, MAX_UPLOAD_SIZE_BYTES } = require('../../config/constants');

const releasesDir = path.resolve(process.env.RELEASES_DIR || './storage/releases');
fs.mkdirSync(releasesDir, { recursive: true });

function isValidLogicalZipName(name) {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}\.zip$/i.test(String(name || ''));
}

const upload = multer({
  dest: path.join(releasesDir, '_tmp'),
  limits: { fileSize: MAX_UPLOAD_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!/\.zip$/i.test(file.originalname)) {
      return cb(new Error('Seuls les fichiers .zip sont autorisés.'));
    }
    cb(null, true);
  },
});

const adminFilesRouter = express.Router();
adminFilesRouter.use(requireRole(ROLES.ADMIN));

adminFilesRouter.get('/', (_req, res) => {
  const files = db.prepare(`
    SELECT f.id, f.logical_name, f.sha256, f.size_bytes, f.product_id, p.name AS product_name, f.updated_at
    FROM files f
    LEFT JOIN products p ON p.id = f.product_id
    ORDER BY f.id DESC
  `).all();
  res.json({ files });
});

adminFilesRouter.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Fichier .zip requis.' });
    const logicalName = String(req.body?.logical_name || req.file.originalname).trim();
    if (!isValidLogicalZipName(logicalName)) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Nom de fichier invalide (ex: loader.zip).' });
    }

    const productId = req.body?.product_id ? Number(req.body.product_id) : null;
    const destPath = path.join(releasesDir, logicalName);
    fs.renameSync(req.file.path, destPath);
    const hash = await sha256File(destPath);
    const stat = fs.statSync(destPath);

    const existing = db.prepare('SELECT id FROM files WHERE logical_name = ?').get(logicalName);
    let fileId;
    if (existing) {
      db.prepare(`
        UPDATE files SET storage_path = ?, sha256 = ?, size_bytes = ?, product_id = ?, uploaded_by = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(destPath, hash, stat.size, productId, req.user.id, existing.id);
      fileId = existing.id;
    } else {
      const info = db.prepare(`
        INSERT INTO files (logical_name, storage_path, sha256, size_bytes, product_id, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(logicalName, destPath, hash, stat.size, productId, req.user.id);
      fileId = Number(info.lastInsertRowid);
    }

    logAudit({
      actorUserId: req.user.id,
      action: existing ? 'admin.file_replace' : 'admin.file_upload',
      targetType: 'file',
      targetId: fileId,
      metadata: { logicalName, size: stat.size, sha256: hash },
      ip: getClientIp(req),
    });

    res.status(201).json({
      file: { id: fileId, logical_name: logicalName, sha256: hash, size_bytes: stat.size, url: `/${logicalName}` },
    });
  } catch (err) {
    res.status(500).json({ error: 'Erreur lors de l\'upload.', details: err.message });
  }
});

adminFilesRouter.delete('/:id', (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM files WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: 'Fichier introuvable.' });
  if (fs.existsSync(row.storage_path)) {
    fs.unlinkSync(row.storage_path);
  }
  db.prepare('DELETE FROM files WHERE id = ?').run(id);
  logAudit({ actorUserId: req.user.id, action: 'admin.file_delete', targetType: 'file', targetId: id, metadata: { logical_name: row.logical_name }, ip: getClientIp(req) });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Protected Download Handler (single-use short-lived token, account + HWID bound)
// Never trusts User-Agent; never allows direct browser access without token.
// ---------------------------------------------------------------------------
function serveProtectedZip(req, res) {
  const filename = String(req.params.filename || '').trim();
  if (!isValidLogicalZipName(filename)) {
    return res.status(400).json({ error: 'Nom de fichier invalide.' });
  }

  const authHeader = String(req.headers.authorization || '');
  const rawToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : String(req.query.token || '').trim();
  const hwid = String(req.headers['x-hwid'] || req.query.hwid || '').trim();

  if (!rawToken || !hwid) {
    return res.status(403).json({ error: 'Jeton de session du loader et HWID requis.' });
  }

  const tokenHash = sha256(rawToken);
  const tokenRow = db.prepare(`
    SELECT dt.*, f.logical_name, f.storage_path, f.sha256
    FROM download_tokens dt
    JOIN files f ON f.id = dt.file_id
    WHERE dt.token_hash = ? AND f.logical_name = ?
  `).get(tokenHash, filename);

  if (!tokenRow) {
    return res.status(403).json({ error: 'Jeton invalide.' });
  }
  if (tokenRow.used_at) {
    return res.status(403).json({ error: 'Jeton déjà utilisé (usage unique).' });
  }
  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    return res.status(403).json({ error: 'Jeton expiré.' });
  }
  if (tokenRow.hwid !== hwid) {
    return res.status(403).json({ error: 'HWID non correspondant.' });
  }

  // Re-verify account still owns an active license for the product
  const activeLicense = db.prepare(`
    SELECT id, expires_at FROM license_keys
    WHERE owner_user_id = ? AND product_id = ? AND status = 'active'
      AND (expires_at IS NULL OR expires_at > datetime('now'))
    LIMIT 1
  `).get(tokenRow.user_id, tokenRow.product_id);

  if (!activeLicense) {
    return res.status(403).json({ error: 'Aucune licence active pour ce produit.' });
  }

  if (!fs.existsSync(tokenRow.storage_path)) {
    return res.status(404).json({ error: 'Fichier introuvable sur le serveur.' });
  }

  // Mark token as used BEFORE streaming to enforce strict single-use
  db.prepare('UPDATE download_tokens SET used_at = datetime(\'now\') WHERE id = ?').run(tokenRow.id);

  logAudit({
    actorUserId: tokenRow.user_id,
    action: 'file.download',
    targetType: 'file',
    targetId: tokenRow.file_id,
    metadata: { logical_name: tokenRow.logical_name, hwid },
    ip: getClientIp(req),
  });

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-File-SHA256', tokenRow.sha256);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${tokenRow.logical_name}"`);
  fs.createReadStream(tokenRow.storage_path).pipe(res);
}

module.exports = { adminFilesRouter, serveProtectedZip, isValidLogicalZipName };
