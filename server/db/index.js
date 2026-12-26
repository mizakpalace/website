const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dbPath = path.resolve(process.env.DB_PATH || './storage/data/mizak.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('admin','reseller','client')),
      hwid TEXT,
      last_ip TEXT,
      is_banned INTEGER NOT NULL DEFAULT 0,
      ban_reason TEXT,
      ban_until TEXT,
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      ip TEXT,
      user_agent TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '/assets/mizak-logo.png',
      status TEXT NOT NULL DEFAULT 'working',
      is_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      duration_seconds INTEGER,
      price_cents INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS resellers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      credit_balance INTEGER NOT NULL DEFAULT 0,
      key_quota INTEGER NOT NULL DEFAULT 0,
      keys_used INTEGER NOT NULL DEFAULT 0,
      hwid_reset_limit INTEGER NOT NULL DEFAULT 5,
      ip_reset_limit INTEGER NOT NULL DEFAULT 5,
      is_suspended INTEGER NOT NULL DEFAULT 0,
      allowed_versions INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reseller_products (
      reseller_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      PRIMARY KEY (reseller_id, product_id),
      FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      logical_name TEXT NOT NULL UNIQUE,
      storage_path TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      product_id INTEGER,
      uploaded_by INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS product_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      version TEXT NOT NULL,
      changelog TEXT DEFAULT '',
      file_id INTEGER,
      is_latest INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS license_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_value TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      plan_id INTEGER,
      duration_seconds INTEGER,
      created_by INTEGER,
      reseller_id INTEGER,
      owner_user_id INTEGER,
      status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused','active','banned','blacklisted','expired')),
      activated_at TEXT,
      expires_at TEXT,
      ban_until TEXT,
      hwid TEXT,
      last_ip TEXT,
      hwid_resets_used INTEGER NOT NULL DEFAULT 0,
      ip_resets_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (plan_id) REFERENCES product_plans(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE SET NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS download_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      hwid TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      file_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (file_id) REFERENCES files(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      plan_id INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      provider TEXT NOT NULL,
      provider_ref TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      license_key_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (plan_id) REFERENCES product_plans(id) ON DELETE CASCADE,
      FOREIGN KEY (license_key_id) REFERENCES license_keys(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      metadata_json TEXT,
      ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Non-destructive migrations for Discord OTP, profile, login history & reseller stock
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!userCols.has('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!userCols.has('discord_id')) db.exec('ALTER TABLE users ADD COLUMN discord_id TEXT');
  if (!userCols.has('avatar_path')) db.exec('ALTER TABLE users ADD COLUMN avatar_path TEXT');
  if (!userCols.has('hwid_reset_count_month')) db.exec('ALTER TABLE users ADD COLUMN hwid_reset_count_month INTEGER NOT NULL DEFAULT 0');
  if (!userCols.has('hwid_reset_window_start')) db.exec('ALTER TABLE users ADD COLUMN hwid_reset_window_start TEXT');
  if (!userCols.has('last_hwid_reset_at')) db.exec('ALTER TABLE users ADD COLUMN last_hwid_reset_at TEXT');

  const resellerCols = new Set(db.prepare('PRAGMA table_info(resellers)').all().map((c) => c.name));
  if (!resellerCols.has('panel_expires_at')) db.exec('ALTER TABLE resellers ADD COLUMN panel_expires_at TEXT');

  const keyCols = new Set(db.prepare('PRAGMA table_info(license_keys)').all().map((c) => c.name));
  if (!keyCols.has('reseller_cost_cents')) db.exec('ALTER TABLE license_keys ADD COLUMN reseller_cost_cents INTEGER NOT NULL DEFAULT 0');

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users(email) WHERE email IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord_unique ON users(discord_id) WHERE discord_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS otp_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purpose TEXT NOT NULL CHECK (purpose IN ('register','login','change_discord')),
      user_id INTEGER,
      discord_id TEXT NOT NULL,
      email TEXT,
      username TEXT,
      password_hash TEXT,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      ip TEXT,
      user_agent TEXT,
      source TEXT NOT NULL DEFAULT 'web',
      hwid TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reseller_stock (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reseller_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      duration_seconds INTEGER,
      stock_total INTEGER NOT NULL DEFAULT 0,
      stock_remaining INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent','fixed')),
      discount_value INTEGER NOT NULL,
      max_uses INTEGER,
      uses_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '/assets/mizak-logo.png',
      is_hidden INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT OR IGNORE INTO site_settings (key, value) VALUES ('active_theme', 'blue');
    INSERT OR IGNORE INTO site_settings (key, value) VALUES ('loader_download_url', '/api/client/download-loader');
    INSERT OR IGNORE INTO site_settings (key, value) VALUES ('maintenance_mode', '0');
    INSERT OR IGNORE INTO site_settings (key, value) VALUES ('maintenance_message', 'Mizak Service est actuellement en maintenance. Nous revenons très vite.');
  `);

  // Safe migrations for existing DBs
  const catCols = db.prepare('PRAGMA table_info(categories)').all().map((c) => c.name);
  if (!catCols.includes('image_url')) {
    db.exec("ALTER TABLE categories ADD COLUMN image_url TEXT DEFAULT '/assets/mizak-logo.png'");
  }
}

initSchema();

module.exports = { db, initSchema };
