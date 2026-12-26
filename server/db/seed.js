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

  const productCount = db.prepare('SELECT COUNT(*) as c FROM products').get().c;
  if (productCount === 0) {
    const starters = [
      { slug: 'mizak-loader', name: 'Mizak Loader', category: 'Loader', description: 'Loader officiel Mizak Service' },
      { slug: 'ancient-rust', name: 'Ancient Rust', category: 'Rust', description: 'Accès premium Rust' },
      { slug: 'arcane-cs2', name: 'Arcane CS2', category: 'CS2', description: 'Accès premium CS2' },
      { slug: 'ancient-fortnite', name: 'Ancient Fortnite', category: 'Fortnite', description: 'Accès premium Fortnite' },
    ];
    const insertProduct = db.prepare('INSERT INTO products (slug, name, category, description) VALUES (?, ?, ?, ?)');
    const insertPlan = db.prepare('INSERT INTO product_plans (product_id, label, duration_seconds, price_cents) VALUES (?, ?, ?, ?)');
    for (const p of starters) {
      const info = insertProduct.run(p.slug, p.name, p.category, p.description);
      for (const plan of DEFAULT_PLANS) {
        insertPlan.run(info.lastInsertRowid, plan.label, plan.duration_seconds, plan.price_cents);
      }
    }
    console.log(`[seed] Seeded ${starters.length} products with default editable plans.`);
  }

  const catCount = db.prepare('SELECT COUNT(*) as c FROM categories').get().c;
  if (catCount === 0) {
    const starterCats = [
      { slug: 'cs2', name: 'CS2', description: 'Produits Counter-Strike 2', sort_order: 1 },
      { slug: 'rust', name: 'Rust', description: 'Produits Rust', sort_order: 2 },
      { slug: 'fortnite', name: 'Fortnite', description: 'Produits Fortnite', sort_order: 3 },
      { slug: 'fivem', name: 'FiveM', description: 'Executors & Menus FiveM', sort_order: 4 },
      { slug: 'redm', name: 'RedM', description: 'Produits RedM', sort_order: 5 },
      { slug: 'roblox', name: 'Roblox', description: 'Executors Roblox', sort_order: 6 },
      { slug: 'spoofer', name: 'HWID Spoofer', description: 'Spoofers & Privacy Protectors', sort_order: 7 },
    ];
    const insertCat = db.prepare('INSERT INTO categories (slug, name, description, sort_order) VALUES (?, ?, ?, ?)');
    for (const c of starterCats) {
      insertCat.run(c.slug, c.name, c.description, c.sort_order);
    }
    console.log(`[seed] Seeded ${starterCats.length} categories.`);
  }
}

if (require.main === module) {
  seed();
}

module.exports = { seed };
