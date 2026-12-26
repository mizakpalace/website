const crypto = require('node:crypto');
const { db } = require('../db');
const { sha256, safeCompare } = require('./crypto');

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const OTP_MAX_ATTEMPTS = 5;

function generateOtpCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function isValidDiscordId(id) {
  return /^\d{17,20}$/.test(String(id || '').trim());
}

async function sendDiscordDm(discordId, message) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || token === 'CHANGE_ME') {
    throw Object.assign(
      new Error('Bot Discord non configuré (DISCORD_BOT_TOKEN manquant dans .env).'),
      { code: 'BOT_NOT_CONFIGURED' }
    );
  }

  const headers = {
    Authorization: `Bot ${token}`,
    'Content-Type': 'application/json',
  };

  // 1. Open DM channel with user
  const chRes = await fetch('https://discord.com/api/v10/users/@me/channels', {
    method: 'POST',
    headers,
    body: JSON.stringify({ recipient_id: String(discordId) }),
  });

  if (!chRes.ok) {
    const err = await chRes.json().catch(() => ({}));
    if (err.code === 10013) {
      throw Object.assign(new Error('ID Discord introuvable.'), { code: 'DISCORD_USER_NOT_FOUND' });
    }
    const invite = process.env.DISCORD_SERVER_INVITE || 'https://discord.gg/mizak';
    throw Object.assign(
      new Error(`Impossible de contacter cet utilisateur sur Discord. Rejoignez d’abord le serveur (${invite}) et autorisez les messages privés.`),
      { code: 'DISCORD_DM_FAILED', details: err.message }
    );
  }

  const channel = await chRes.json();

  // 2. Send DM message
  const msgRes = await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ content: message }),
  });

  if (!msgRes.ok) {
    const err = await msgRes.json().catch(() => ({}));
    if (err.code === 50007) {
      throw Object.assign(
        new Error('Messages privés bloqués sur Discord. Activez « Messages privés des membres du serveur » et rejoignez le serveur Mizak Service.'),
        { code: 'DISCORD_DM_CLOSED' }
      );
    }
    throw Object.assign(
      new Error('Échec de l’envoi du code OTP sur Discord. Réessayez plus tard.'),
      { code: 'DISCORD_SEND_FAILED', details: err.message }
    );
  }

  return true;
}

function checkResendCooldown(purpose, discordId) {
  const recent = db.prepare(`
    SELECT created_at FROM otp_codes
    WHERE purpose = ? AND discord_id = ?
    ORDER BY id DESC LIMIT 1
  `).get(purpose, String(discordId));

  if (recent) {
    const elapsed = Date.now() - new Date(recent.created_at + 'Z').getTime();
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw Object.assign(new Error(`Patientez ${waitSec}s avant de renvoyer un code.`), { code: 'OTP_COOLDOWN', status: 429 });
    }
  }
}

async function createAndSendOtp({ purpose, discordId, userId = null, email = null, username = null, passwordHash = null }) {
  const cleanId = String(discordId || '').trim();
  if (!isValidDiscordId(cleanId)) {
    throw Object.assign(new Error('ID Discord invalide (17 à 20 chiffres).'), { status: 400 });
  }

  checkResendCooldown(purpose, cleanId);

  const code = generateOtpCode();
  const codeHash = sha256(code);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  await sendDiscordDm(
    cleanId,
    `🔐 **Mizak Service** — Votre code de vérification est : \`${code}\`\nIl expire dans **5 minutes** et est à **usage unique**. Ne le partagez avec personne.`
  );

  // Invalidate previous unused codes for the same purpose + discordId
  db.prepare(`
    UPDATE otp_codes SET used_at = datetime('now')
    WHERE purpose = ? AND discord_id = ? AND used_at IS NULL
  `).run(purpose, cleanId);

  db.prepare(`
    INSERT INTO otp_codes (purpose, user_id, discord_id, email, username, password_hash, code_hash, attempts, max_attempts, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).run(purpose, userId, cleanId, email, username, passwordHash, codeHash, OTP_MAX_ATTEMPTS, expiresAt);

  return { expires_at: expiresAt };
}

function consumeOtp({ purpose, discordId, code }) {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw Object.assign(new Error('Code OTP invalide (6 chiffres requis).'), { status: 400 });
  }

  const row = db.prepare(`
    SELECT * FROM otp_codes
    WHERE purpose = ? AND discord_id = ? AND used_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(purpose, String(discordId).trim());

  if (!row) {
    throw Object.assign(new Error('Aucun code actif. Demandez un nouveau code.'), { status: 400 });
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare(`UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    throw Object.assign(new Error('Code OTP expiré (5 minutes dépassées).'), { status: 400 });
  }
  if (row.attempts >= row.max_attempts) {
    db.prepare(`UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?`).run(row.id);
    throw Object.assign(new Error('Trop d’essais invalides. Demandez un nouveau code.'), { status: 429 });
  }

  if (!safeCompare(sha256(cleanCode), row.code_hash)) {
    db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    throw Object.assign(new Error('Code OTP incorrect.'), { status: 401 });
  }

  db.prepare(`UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?`).run(row.id);
  return row;
}

module.exports = {
  isValidDiscordId,
  createAndSendOtp,
  consumeOtp,
};
