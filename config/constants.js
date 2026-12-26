module.exports = {
  APP_NAME: 'Mizak Service',
  ROLES: {
    ADMIN: 'admin',
    RESELLER: 'reseller',
    CLIENT: 'client',
  },
  KEY_STATUS: {
    UNUSED: 'unused',
    ACTIVE: 'active',
    BANNED: 'banned',
    BLACKLISTED: 'blacklisted',
    EXPIRED: 'expired',
  },
  // Default seed plans (100% editable in DB via Admin panel)
  DEFAULT_PLANS: [
    { label: '1 jour', duration_seconds: 86400, price_cents: 300 },
    { label: 'Week-end', duration_seconds: 259200, price_cents: 1000 },
    { label: '1 mois', duration_seconds: 2592000, price_cents: 5000 },
    { label: 'Lifetime', duration_seconds: null, price_cents: 100 },
  ],
  DOWNLOAD_TOKEN_TTL_SECONDS: 60, // Short-lived single-use download token
  MAX_UPLOAD_SIZE_BYTES: 250 * 1024 * 1024, // 250 MB max .zip upload
  SESSION_COOKIE_NAME: 'mz_session',
  CSRF_COOKIE_NAME: 'mz_csrf',
  CSRF_HEADER_NAME: 'x-csrf-token',
};
