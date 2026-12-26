require('dotenv').config();
const bcrypt = require('bcryptjs');
const { db } = require('./index');
const { DEFAULT_PLANS, ROLES } = require('../../config/constants');

function seed() {
  const adminUser = process.env.ADMIN_USERNAME || 'admin';
  const adminPass = process.env.ADMIN_PASSWORD || 'MizakAdmin!2026';

  const existingAdmin = db.prepare('SELECT id FROM users WHERE role = ? LIMIT 1').get(ROLES.ADMIN);
  if (!existingAdmin) {
    const hash = bcrypt.hashSync(adminPass, 12);
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(adminUser, hash, ROLES.ADMIN);
    console.log(`[seed] Admin created: username="${adminUser}"`);
  }

  // Ensure mizakplusbo admin account exists
  const mizakAdmin = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get('mizakplusbo');
  if (!mizakAdmin) {
    const hash = bcrypt.hashSync('mizakplusbo', 12);
    db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run('mizakplusbo', hash, ROLES.ADMIN);
    console.log('[seed] Admin created: username="mizakplusbo"');
  } else {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(ROLES.ADMIN, mizakAdmin.id);
  }

  // Shop starts empty: admin creates categories & products directly from /admin/
}

if (require.main === module) {
  seed();
}

module.exports = { seed };
