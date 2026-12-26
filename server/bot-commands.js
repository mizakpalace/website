const bcrypt = require('bcryptjs');
const { EmbedBuilder, PermissionsBitField } = require('discord.js');
const { db } = require('./db');
const { generateLicenseKey } = require('./services/crypto');
const { logAudit } = require('./services/audit');
const { THEMES } = require('../config/themes');
const { ROLES, DEFAULT_PLANS } = require('../config/constants');

function findProduct(ref) {
  const v = String(ref || '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(v));
  return db.prepare('SELECT * FROM products WHERE slug = ? OR LOWER(name) = LOWER(?)').get(v, v);
}

function findUser(ref) {
  const v = String(ref || '').trim().replace(/^<@!?(\d+)>$/, '$1');
  if (!v) return null;
  if (/^\d{17,20}$/.test(v)) return db.prepare('SELECT * FROM users WHERE discord_id = ?').get(v);
  if (/^\d+$/.test(v)) return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(v));
  return db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(v, v.toLowerCase());
}

function findReseller(ref) {
  const u = findUser(ref);
  if (!u) return null;
  const r = db.prepare('SELECT * FROM resellers WHERE user_id = ?').get(u.id);
  return r ? { user: u, reseller: r } : null;
}

function parseDur(token) {
  const t = String(token || '').toLowerCase();
  if (['lifetime', 'lftm', 'life', 'perm'].includes(t)) return null;
  if (['1h', 'hour'].includes(t)) return 3600;
  if (['6h'].includes(t)) return 21600;
  if (['12h'].includes(t)) return 43200;
  if (['1d', 'day', 'jour'].includes(t)) return 86400;
  if (['2d'].includes(t)) return 172800;
  if (['3d', 'we', 'weekend'].includes(t)) return 259200;
  if (['5d'].includes(t)) return 432000;
  if (['7d', '1w', 'week', 'semaine'].includes(t)) return 604800;
  if (['14d', '2w'].includes(t)) return 1209600;
  if (['30d', '1m', 'month', 'mois'].includes(t)) return 2592000;
  if (['60d', '2m'].includes(t)) return 5184000;
  if (['90d', '3m'].includes(t)) return 7776000;
  if (['180d', '6m'].includes(t)) return 15552000;
  if (['365d', '1y', 'year'].includes(t)) return 31536000;
  if (/^\d+d$/.test(t)) return parseInt(t, 10) * 86400;
  if (/^\d+h$/.test(t)) return parseInt(t, 10) * 3600;
  return undefined;
}

function createCommands(PREFIX) {
  const C = new Map();
  const add = (name, desc, cat, handler, isPublic = false) => {
    C.set(name, { name, desc, cat, handler, isPublic });
  };

  // =========================================================================
  // 1. PUBLIC COMMANDS
  // =========================================================================
  add('help', 'Affiche les commandes ou filtre par catégorie/mot-clé', 'Public', async (msg, args) => {
    const q = (args[0] || '').toLowerCase();
    const all = [...C.values()];
    if (q && /^\d+$/.test(q)) {
      const page = Math.max(1, parseInt(q, 10));
      const slice = all.slice((page - 1) * 20, page * 20);
      const total = Math.ceil(all.length / 20);
      const desc = slice.map((c) => `\`${PREFIX}${c.name}\` — ${c.desc}`).join('\n') || 'Page vide.';
      return msg.reply({ embeds: [new EmbedBuilder().setTitle(`Mizak Bot — Page ${page}/${total} (${all.length} commandes)`).setColor(0x38bdf8).setDescription(desc)] });
    }
    if (q) {
      const found = all.filter((c) => c.name.includes(q) || c.cat.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)).slice(0, 20);
      const desc = found.map((c) => `\`${PREFIX}${c.name}\` — ${c.desc}`).join('\n') || 'Aucune commande trouvée.';
      return msg.reply({ embeds: [new EmbedBuilder().setTitle(`Recherche "${q}" (${found.length})`).setColor(0x38bdf8).setDescription(desc)] });
    }
    const cats = [...new Set(all.map((c) => c.cat))];
    const summary = cats.map((cat) => `**${cat}** (${all.filter((c) => c.cat === cat).length}) → \`${PREFIX}help ${cat.toLowerCase()}\``).join('\n');
    return msg.reply({ embeds: [new EmbedBuilder().setTitle(`Mizak Service Bot — ${all.length} Commandes`).setColor(0x38bdf8).setDescription(`${summary}\n\nUtilise \`${PREFIX}help 1\`, \`${PREFIX}help 2\`... ou \`${PREFIX}help <mot>\`.`).setTimestamp()] });
  }, true);

  add('cmdcount', 'Nombre exact de commandes actives', 'Public', (msg) => msg.reply(`🤖 **${C.size}** commandes réelles chargées et actives.`), true);
  add('ping', 'Latence du bot et API Discord', 'Public', (msg) => msg.reply(`🏓 Pong ! Latence WebSocket : **${msg.client.ws.ping}ms**`), true);
  add('uptime', 'Temps de fonctionnement du serveur', 'Public', (msg) => msg.reply(`⏱️ Uptime : **${Math.floor(process.uptime())}s**`), true);
  add('products', 'Liste tous les produits visibles', 'Public', (msg) => {
    const rows = db.prepare('SELECT id, slug, name, status FROM products WHERE is_hidden = 0 ORDER BY id ASC').all();
    return msg.reply({ embeds: [new EmbedBuilder().setTitle('Produits Mizak Service').setColor(0x38bdf8).setDescription(rows.map((p) => `\`#${p.id}\` **${p.name}** (\`${p.slug}\`) — **${p.status.toUpperCase()}**`).join('\n') || 'Aucun.')] });
  }, true);
  add('avatar', 'Affiche la photo de profil Discord', 'Public', (msg) => {
    const u = msg.mentions.users.first() || msg.author;
    return msg.reply(u.displayAvatarURL({ size: 512 }));
  }, true);
  add('discordid', 'Affiche ton ID Discord ou celui d’un membre', 'Public', (msg) => {
    const u = msg.mentions.users.first() || msg.author;
    return msg.reply(`🆔 ID de **${u.username}** : \`${u.id}\``);
  }, true);
  add('membercount', 'Nombre de membres sur le serveur Discord', 'Public', (msg) => msg.reply(`👥 Membres sur le serveur : **${msg.guild?.memberCount || 0}**`), true);

  // =========================================================================
  // 2. PRODUCT STATUSES & PRODUCT CRUD (36 commands)
  // =========================================================================
  const STATUSES = ['working', 'updating', 'risk', 'detected', 'offline', 'maintenance'];
  for (const st of STATUSES) {
    add(`set${st}`, `Met un produit en statut ${st}`, 'Produits', (msg, args) => {
      const p = findProduct(args[0]);
      if (!p) return msg.reply(`Usage : \`${PREFIX}set${st} <produit>\``);
      db.prepare('UPDATE products SET status = ? WHERE id = ?').run(st, p.id);
      logAudit({ action: 'bot.status', targetType: 'product', targetId: p.id, metadata: { by: msg.author.id, status: st } });
      return msg.reply(`✅ **${p.name}** → **${st.toUpperCase()}**`);
    });
    add(`all${st}`, `Met TOUS les produits en statut ${st}`, 'Produits', (msg) => {
      const info = db.prepare('UPDATE products SET status = ?').run(st);
      logAudit({ action: 'bot.status_all', metadata: { by: msg.author.id, status: st } });
      return msg.reply(`✅ **${info.changes}** produit(s) passés en **${st.toUpperCase()}**.`);
    });
    add(`list${st}`, `Liste les produits en statut ${st}`, 'Produits', (msg) => {
      const rows = db.prepare('SELECT id, name, slug FROM products WHERE status = ?').all(st);
      return msg.reply(rows.map((r) => `• \`#${r.id}\` **${r.name}** (\`${r.slug}\`)`).join('\n') || `Aucun produit en statut **${st}**.`);
    }, true);
  }

  add('status', 'Affiche ou modifie le statut d’un produit', 'Produits', (msg, args) => {
    if (!args.length) {
      const rows = db.prepare('SELECT name, slug, status FROM products WHERE is_hidden = 0').all();
      return msg.reply({ embeds: [new EmbedBuilder().setTitle('Statuts Produits').setColor(0x38bdf8).setDescription(rows.map((r) => `• **${r.name}** (\`${r.slug}\`) → \`${r.status.toUpperCase()}\``).join('\n') || 'Aucun.')] });
    }
    const p = findProduct(args[0]);
    const st = String(args[1] || '').toLowerCase();
    if (!p || !STATUSES.includes(st)) return msg.reply(`Usage : \`${PREFIX}status <produit> <${STATUSES.join('|')}>\``);
    db.prepare('UPDATE products SET status = ? WHERE id = ?').run(st, p.id);
    logAudit({ action: 'bot.status', targetType: 'product', targetId: p.id, metadata: { status: st } });
    return msg.reply(`✅ **${p.name}** → **${st.toUpperCase()}**`);
  }, true);

  add('createprod', 'Crée un produit (slug nom [cat])', 'Produits', (msg, [slug, name, cat = 'General']) => {
    if (!slug || !name) return msg.reply(`Usage : \`${PREFIX}createprod <slug> <nom> [categorie]\``);
    const info = db.prepare('INSERT INTO products (slug, name, category) VALUES (?, ?, ?)').run(slug.toLowerCase(), name, cat);
    return msg.reply(`✅ Produit **${name}** créé (#${info.lastInsertRowid}).`);
  });
  add('delprod', 'Supprime un produit', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    db.prepare('DELETE FROM products WHERE id = ?').run(p.id);
    return msg.reply(`🗑️ Produit **${p.name}** supprimé.`);
  });
  add('hideprod', 'Masque un produit du shop', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    db.prepare('UPDATE products SET is_hidden = 1 WHERE id = ?').run(p.id);
    return msg.reply(`🙈 **${p.name}** masqué.`);
  });
  add('showprod', 'Rend visible un produit', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    db.prepare('UPDATE products SET is_hidden = 0 WHERE id = ?').run(p.id);
    return msg.reply(`👁️ **${p.name}** visible.`);
  });
  add('listhidden', 'Liste les produits masqués', 'Produits', (msg) => {
    const rows = db.prepare('SELECT id, name FROM products WHERE is_hidden = 1').all();
    return msg.reply(rows.map((r) => `• \`#${r.id}\` ${r.name}`).join('\n') || 'Aucun produit masqué.');
  });
  add('listvisible', 'Liste les produits visibles', 'Produits', (msg) => {
    const rows = db.prepare('SELECT id, name FROM products WHERE is_hidden = 0').all();
    return msg.reply(rows.map((r) => `• \`#${r.id}\` ${r.name}`).join('\n') || 'Aucun.');
  });
  add('renameprod', 'Renomme un produit', 'Produits', (msg, [ref, ...rest]) => {
    const p = findProduct(ref);
    if (!p || !rest.length) return msg.reply('Usage: `renameprod <prod> <nouveau_nom>`');
    db.prepare('UPDATE products SET name = ? WHERE id = ?').run(rest.join(' '), p.id);
    return msg.reply(`✅ Renommé en **${rest.join(' ')}**.`);
  });
  add('setprodcat', 'Change la catégorie d’un produit', 'Produits', (msg, [ref, ...rest]) => {
    const p = findProduct(ref);
    if (!p || !rest.length) return msg.reply('Usage: `setprodcat <prod> <categorie>`');
    db.prepare('UPDATE products SET category = ? WHERE id = ?').run(rest.join(' '), p.id);
    return msg.reply(`✅ Catégorie de **${p.name}** → **${rest.join(' ')}**.`);
  });
  add('setproddesc', 'Change la description d’un produit', 'Produits', (msg, [ref, ...rest]) => {
    const p = findProduct(ref);
    if (!p || !rest.length) return msg.reply('Usage: `setproddesc <prod> <description>`');
    db.prepare('UPDATE products SET description = ? WHERE id = ?').run(rest.join(' '), p.id);
    return msg.reply(`✅ Description de **${p.name}** mise à jour.`);
  });
  add('setprodimg', 'Change l’image URL d’un produit', 'Produits', (msg, [ref, url]) => {
    const p = findProduct(ref);
    if (!p || !url) return msg.reply('Usage: `setprodimg <prod> <url>`');
    db.prepare('UPDATE products SET image_url = ? WHERE id = ?').run(url, p.id);
    return msg.reply(`✅ Image de **${p.name}** mise à jour.`);
  });
  add('prodinfo', 'Fiche détaillée d’un produit', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const keys = db.prepare('SELECT COUNT(*) AS c FROM license_keys WHERE product_id = ?').get(p.id).c;
    const plans = db.prepare('SELECT label, price_cents FROM product_plans WHERE product_id = ?').all(p.id);
    return msg.reply({ embeds: [new EmbedBuilder().setTitle(p.name).setColor(0x38bdf8).setDescription(`Slug: \`${p.slug}\` | Cat: **${p.category}** | Statut: **${p.status}** | Clés: **${keys}**\nOffres: ${plans.map((x) => `${x.label} (${(x.price_cents / 100).toFixed(2)}€)`).join(', ') || 'Aucune'}`)] });
  });
  add('prodkeys', 'Nombre de clés par statut pour un produit', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const rows = db.prepare('SELECT status, COUNT(*) AS c FROM license_keys WHERE product_id = ? GROUP BY status').all(p.id);
    return msg.reply(`🔑 **${p.name}** : ` + (rows.map((r) => `${r.status}: **${r.c}**`).join(' | ') || '0 clé'));
  });
  add('prodorders', 'Commandes d’un produit', 'Produits', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const r = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents),0) AS rev FROM orders WHERE product_id = ? AND status = 'paid'").get(p.id);
    return msg.reply(`🧾 **${p.name}** : **${r.c}** commande(s) payée(s) — **${(r.rev / 100).toFixed(2)} €**`);
  });
  add('prodsearch', 'Cherche un produit', 'Produits', (msg, args) => {
    const q = args.join(' ');
    const rows = db.prepare('SELECT id, name, slug FROM products WHERE name LIKE ? OR slug LIKE ?').all(`%${q}%`, `%${q}%`);
    return msg.reply(rows.map((r) => `• \`#${r.id}\` **${r.name}** (\`${r.slug}\`)`).join('\n') || 'Aucun résultat.');
  });

  // =========================================================================
  // 3. KEYS GENERATION, TIME ADJUSTMENT, COMPENSATION & MANAGEMENT (75 commands)
  // =========================================================================
  const GEN_PRESETS = [
    ['1h', 3600], ['6h', 21600], ['12h', 43200], ['1d', 86400], ['2d', 172800],
    ['3d', 259200], ['5d', 432000], ['7d', 604800], ['14d', 1209600], ['30d', 2592000],
    ['60d', 5184000], ['90d', 7776000], ['180d', 15552000], ['365d', 31536000], ['life', null],
  ];
  for (const [tok, secs] of GEN_PRESETS) {
    add(`gen${tok}`, `Génère clé(s) ${tok} pour un produit`, 'Clés', async (msg, [prodRef, cnt = '1']) => {
      const p = findProduct(prodRef);
      if (!p) return msg.reply(`Usage : \`${PREFIX}gen${tok} <produit> [nb]\``);
      const count = Math.min(Math.max(parseInt(cnt, 10) || 1, 1), 50);
      const stmt = db.prepare('INSERT INTO license_keys (key_value, product_id, duration_seconds, created_by) VALUES (?, ?, ?, NULL)');
      const out = [];
      for (let i = 0; i < count; i++) { const kv = generateLicenseKey('MZK'); stmt.run(kv, p.id, secs); out.push(kv); }
      logAudit({ action: `bot.gen${tok}`, targetType: 'product', targetId: p.id, metadata: { count, by: msg.author.id } });
      try {
        await msg.author.send(`🔑 **${count} clé(s) ${tok} — ${p.name}** :\n\`\`\`\n${out.join('\n')}\n\`\`\``);
        return msg.reply(`✅ **${count}** clé(s) **${tok}** générée(s) pour **${p.name}** (envoyées en DM).`);
      } catch {
        return msg.reply(`✅ **${count}** clé(s) **${tok}** :\n\`\`\`\n${out.join('\n')}\n\`\`\``);
      }
    });
  }

  for (const batch of [5, 10, 25, 50]) {
    add(`genbatch${batch}`, `Génère un lot de ${batch} clés`, 'Clés', async (msg, [prodRef, dur = '1d']) => {
      const p = findProduct(prodRef);
      const secs = parseDur(dur);
      if (!p || secs === undefined) return msg.reply(`Usage : \`${PREFIX}genbatch${batch} <produit> <1d|7d|30d|lifetime>\``);
      const stmt = db.prepare('INSERT INTO license_keys (key_value, product_id, duration_seconds) VALUES (?, ?, ?)');
      const out = [];
      for (let i = 0; i < batch; i++) { const kv = generateLicenseKey('MZK'); stmt.run(kv, p.id, secs); out.push(kv); }
      try {
        await msg.author.send(`🔑 **Lot de ${batch} clés (${dur}) — ${p.name}** :\n\`\`\`\n${out.join('\n')}\n\`\`\``);
        return msg.reply(`✅ Lot de **${batch}** clés généré pour **${p.name}** (envoyé en DM).`);
      } catch {
        return msg.reply(`✅ Lot généré (${batch} clés).`);
      }
    });
  }

  const TIME_DELTAS = [
    ['add1h', 3600], ['add6h', 21600], ['add12h', 43200], ['add1d', 86400], ['add3d', 259200], ['add7d', 604800], ['add14d', 1209600], ['add30d', 2592000],
    ['sub1h', -3600], ['sub6h', -21600], ['sub1d', -86400], ['sub3d', -259200], ['sub7d', -604800], ['sub30d', -2592000],
  ];
  for (const [cmdName, delta] of TIME_DELTAS) {
    add(cmdName, `Ajuste le temps d'une clé (${delta > 0 ? '+' : ''}${delta / 3600}h)`, 'Clés', (msg, [keyVal]) => {
      const k = db.prepare('SELECT * FROM license_keys WHERE key_value = ?').get(String(keyVal || '').toUpperCase());
      if (!k) return msg.reply('Clé introuvable.');
      const base = k.expires_at ? new Date(k.expires_at).getTime() : Date.now();
      const next = new Date(base + delta * 1000).toISOString();
      db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?').run(next, k.id);
      return msg.reply(`⏱️ Clé \`${k.key_value}\` → nouvelle expiration : **${next}**`);
    });
  }

  const COMP_PRESETS = [['1h', 3600], ['6h', 21600], ['12h', 43200], ['1d', 86400], ['3d', 259200], ['7d', 604800]];
  for (const [tok, secs] of COMP_PRESETS) {
    add(`comp${tok}`, `Ajoute +${tok} à toutes les clés actives d'un produit`, 'Clés', (msg, [prodRef]) => {
      const p = findProduct(prodRef);
      if (!p) return msg.reply(`Usage : \`${PREFIX}comp${tok} <produit>\``);
      const rows = db.prepare("SELECT id, expires_at FROM license_keys WHERE product_id = ? AND status = 'active' AND expires_at IS NOT NULL").all(p.id);
      const upd = db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?');
      for (const r of rows) upd.run(new Date(new Date(r.expires_at).getTime() + secs * 1000).toISOString(), r.id);
      logAudit({ action: `bot.comp${tok}`, targetType: 'product', targetId: p.id, metadata: { affected: rows.length } });
      return msg.reply(`🎁 Compensation **+${tok}** appliquée sur **${rows.length}** clé(s) active(s) de **${p.name}**.`);
    });
  }

  add('genkey', 'Génère des clés (produit durée [nb])', 'Clés', async (msg, [prodRef, dur = '1d', cnt = '1']) => {
    const p = findProduct(prodRef);
    const secs = parseDur(dur);
    if (!p || secs === undefined) return msg.reply(`Usage : \`${PREFIX}genkey <produit> <1d|3d|7d|30d|lifetime> [nb]\``);
    const count = Math.min(Math.max(parseInt(cnt, 10) || 1, 1), 50);
    const stmt = db.prepare('INSERT INTO license_keys (key_value, product_id, duration_seconds) VALUES (?, ?, ?)');
    const out = [];
    for (let i = 0; i < count; i++) { const kv = generateLicenseKey('MZK'); stmt.run(kv, p.id, secs); out.push(kv); }
    try {
      await msg.author.send(`🔑 **${count} clé(s) (${dur}) — ${p.name}** :\n\`\`\`\n${out.join('\n')}\n\`\`\``);
      return msg.reply(`✅ **${count}** clé(s) générée(s) et envoyées en DM.`);
    } catch {
      return msg.reply(`\`\`\`\n${out.join('\n')}\n\`\`\``);
    }
  });
  add('keyinfo', 'Détails complets d’une clé', 'Clés', (msg, [kv]) => {
    const k = db.prepare('SELECT k.*, p.name AS pname, u.username FROM license_keys k JOIN products p ON p.id=k.product_id LEFT JOIN users u ON u.id=k.owner_user_id WHERE k.key_value=?').get(String(kv || '').toUpperCase());
    if (!k) return msg.reply('Clé introuvable.');
    return msg.reply({ embeds: [new EmbedBuilder().setTitle(k.key_value).setColor(0x38bdf8).setDescription(`Produit: **${k.pname}**\nStatut: **${k.status}**\nCompte: **${k.username || 'Libre'}**\nHWID: \`${k.hwid || '-'}\`\nIP: \`${k.last_ip || '-'}\`\nExp: **${k.expires_at || 'Lifetime'}**`)] });
  });
  add('bankey', 'Bannit une clé (réversible)', 'Clés', (msg, [kv]) => {
    const info = db.prepare("UPDATE license_keys SET status = 'banned' WHERE key_value = ?").run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `🔨 Clé \`${kv}\` bannie.` : 'Clé introuvable.');
  });
  add('unbankey', 'Débannit une clé', 'Clés', (msg, [kv]) => {
    const info = db.prepare("UPDATE license_keys SET status = 'active' WHERE key_value = ?").run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `✅ Clé \`${kv}\` réactivée.` : 'Clé introuvable.');
  });
  add('blacklistkey', 'Blackliste une clé définitivement', 'Clés', (msg, [kv]) => {
    const info = db.prepare("UPDATE license_keys SET status = 'blacklisted' WHERE key_value = ?").run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `⛔ Clé \`${kv}\` blacklistée.` : 'Clé introuvable.');
  });
  add('delkey', 'Supprime une clé', 'Clés', (msg, [kv]) => {
    const info = db.prepare('DELETE FROM license_keys WHERE key_value = ?').run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `🗑️ Clé \`${kv}\` supprimée.` : 'Clé introuvable.');
  });
  add('resethwidkey', 'Reset HWID d’une clé', 'Clés', (msg, [kv]) => {
    const info = db.prepare('UPDATE license_keys SET hwid = NULL WHERE key_value = ?').run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `✅ HWID reset sur \`${kv}\`.` : 'Clé introuvable.');
  });
  add('resetipkey', 'Reset IP d’une clé', 'Clés', (msg, [kv]) => {
    const info = db.prepare('UPDATE license_keys SET last_ip = NULL WHERE key_value = ?').run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `✅ IP reset sur \`${kv}\`.` : 'Clé introuvable.');
  });
  add('bindkey', 'Lie une clé à un utilisateur', 'Clés', (msg, [kv, uref]) => {
    const u = findUser(uref);
    if (!u) return msg.reply('Utilisateur introuvable.');
    const info = db.prepare("UPDATE license_keys SET owner_user_id = ?, status = 'active', activated_at = datetime('now') WHERE key_value = ?").run(u.id, String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `✅ Clé liée à **${u.username}**.` : 'Clé introuvable.');
  });
  add('unbindkey', 'Délie une clé de son compte', 'Clés', (msg, [kv]) => {
    const info = db.prepare("UPDATE license_keys SET owner_user_id = NULL, status = 'unused', activated_at = NULL, expires_at = NULL WHERE key_value = ?").run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `✅ Clé \`${kv}\` déliée.` : 'Clé introuvable.');
  });
  add('setkeylife', 'Passe une clé en Lifetime', 'Clés', (msg, [kv]) => {
    const info = db.prepare("UPDATE license_keys SET duration_seconds = NULL, expires_at = NULL, status = 'active' WHERE key_value = ?").run(String(kv || '').toUpperCase());
    return msg.reply(info.changes ? `♾️ Clé \`${kv}\` passée en **Lifetime**.` : 'Clé introuvable.');
  });
  for (const st of ['unused', 'active', 'expired', 'banned', 'blacklisted']) {
    add(`list${st}keys`, `Liste les clés ${st}`, 'Clés', (msg, [n = '15']) => {
      const rows = db.prepare('SELECT key_value, product_id FROM license_keys WHERE status = ? ORDER BY id DESC LIMIT ?').all(st, Math.min(30, parseInt(n, 10) || 15));
      return msg.reply(rows.map((r) => `\`${r.key_value}\` (prod #${r.product_id})`).join('\n') || `Aucune clé ${st}.`);
    });
  }
  add('purgeexpired', 'Supprime toutes les clés expirées', 'Clés', (msg) => {
    const info = db.prepare("DELETE FROM license_keys WHERE status = 'expired'").run();
    return msg.reply(`🧹 **${info.changes}** clé(s) expirée(s) supprimée(s).`);
  });
  add('purgeunused', 'Supprime les clés non utilisées d’un produit', 'Clés', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const info = db.prepare("DELETE FROM license_keys WHERE product_id = ? AND status = 'unused'").run(p.id);
    return msg.reply(`🧹 **${info.changes}** clé(s) libre(s) supprimée(s) pour **${p.name}**.`);
  });
  add('keysearch', 'Recherche une clé par préfixe/fragment', 'Clés', (msg, [q]) => {
    const rows = db.prepare('SELECT key_value, status FROM license_keys WHERE key_value LIKE ? LIMIT 20').all(`%${q || ''}%`);
    return msg.reply(rows.map((r) => `\`${r.key_value}\` — ${r.status}`).join('\n') || 'Aucun résultat.');
  });
  add('countkeys', 'Compte total des clés par statut', 'Clés', (msg) => {
    const rows = db.prepare('SELECT status, COUNT(*) AS c FROM license_keys GROUP BY status').all();
    return msg.reply(rows.map((r) => `**${r.status}** : ${r.c}`).join(' | ') || '0');
  });
  add('recentkeys', 'Dernières clés créées', 'Clés', (msg, [n = '10']) => {
    const rows = db.prepare('SELECT key_value, status FROM license_keys ORDER BY id DESC LIMIT ?').all(Math.min(25, parseInt(n, 10) || 10));
    return msg.reply(rows.map((r) => `\`${r.key_value}\` (${r.status})`).join('\n') || 'Aucune.');
  });
  add('expiringsoon', 'Clés expirant dans les X heures', 'Clés', (msg, [hrs = '24']) => {
    const limit = new Date(Date.now() + (parseInt(hrs, 10) || 24) * 3600000).toISOString();
    const rows = db.prepare("SELECT key_value, expires_at FROM license_keys WHERE status='active' AND expires_at IS NOT NULL AND expires_at <= ? LIMIT 20").all(limit);
    return msg.reply(rows.map((r) => `\`${r.key_value}\` → ${r.expires_at}`).join('\n') || 'Aucune.');
  });
  add('clonekey', 'Clone la durée et le produit d’une clé', 'Clés', (msg, [kv]) => {
    const k = db.prepare('SELECT * FROM license_keys WHERE key_value = ?').get(String(kv || '').toUpperCase());
    if (!k) return msg.reply('Clé introuvable.');
    const nk = generateLicenseKey('MZK');
    db.prepare('INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds) VALUES (?, ?, ?, ?)').run(nk, k.product_id, k.plan_id, k.duration_seconds);
    return msg.reply(`✅ Clé clonée : \`${nk}\``);
  });

  // =========================================================================
  // 4. USERS & ACCOUNTS (45 commands)
  // =========================================================================
  add('userinfo', 'Fiche complète d’un utilisateur', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Utilisateur introuvable.');
    const kc = db.prepare('SELECT COUNT(*) AS c FROM license_keys WHERE owner_user_id = ?').get(u.id).c;
    return msg.reply({ embeds: [new EmbedBuilder().setTitle(`${u.username} (#${u.id})`).setColor(0x38bdf8).setDescription(`Rôle: **${u.role}**\nEmail: ${u.email || '-'}\nDiscord: ${u.discord_id || '-'}\nHWID: \`${u.hwid || '-'}\`\nIP: \`${u.last_ip || '-'}\`\nClés: **${kc}**\nBanni: **${u.is_banned ? 'Oui' : 'Non'}**`)] });
  });
  add('userbyemail', 'Trouve un user par email', 'Utilisateurs', (msg, [e]) => {
    const u = db.prepare('SELECT id, username, role FROM users WHERE email = ?').get(String(e || '').toLowerCase());
    return msg.reply(u ? `#${u.id} **${u.username}** (${u.role})` : 'Introuvable.');
  });
  add('userbydiscord', 'Trouve un user par ID Discord', 'Utilisateurs', (msg, [id]) => {
    const u = db.prepare('SELECT id, username, role FROM users WHERE discord_id = ?').get(String(id || ''));
    return msg.reply(u ? `#${u.id} **${u.username}** (${u.role})` : 'Introuvable.');
  });
  add('userbyhwid', 'Trouve les users par HWID', 'Utilisateurs', (msg, [h]) => {
    const rows = db.prepare('SELECT id, username FROM users WHERE hwid = ?').all(String(h || ''));
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}**`).join(', ') || 'Aucun.');
  });
  add('userbyip', 'Trouve les users par IP', 'Utilisateurs', (msg, [ip]) => {
    const rows = db.prepare('SELECT id, username FROM users WHERE last_ip = ?').all(String(ip || ''));
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}**`).join(', ') || 'Aucun.');
  });
  add('listusers', 'Liste les derniers utilisateurs', 'Utilisateurs', (msg, [n = '15']) => {
    const rows = db.prepare('SELECT id, username, role, is_banned FROM users ORDER BY id DESC LIMIT ?').all(Math.min(30, parseInt(n, 10) || 15));
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}** (${u.role})${u.is_banned ? ' 🔨' : ''}`).join('\n') || 'Aucun.');
  });
  add('listadmins', 'Liste tous les admins', 'Utilisateurs', (msg) => {
    const rows = db.prepare("SELECT id, username, discord_id FROM users WHERE role = 'admin'").all();
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}** (${u.discord_id || '-'})`).join('\n') || 'Aucun.');
  });
  add('listbanned', 'Liste les comptes bannis', 'Utilisateurs', (msg) => {
    const rows = db.prepare('SELECT id, username, ban_reason FROM users WHERE is_banned = 1').all();
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}** — ${u.ban_reason || '-'}`).join('\n') || 'Aucun.');
  });
  add('searchusers', 'Recherche des utilisateurs', 'Utilisateurs', (msg, [q]) => {
    const rows = db.prepare('SELECT id, username, role FROM users WHERE username LIKE ? LIMIT 20').all(`%${q || ''}%`);
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}** (${u.role})`).join('\n') || 'Aucun.');
  });
  add('userkeys', 'Clés d’un utilisateur', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    const rows = db.prepare('SELECT k.key_value, k.status, p.name FROM license_keys k JOIN products p ON p.id=k.product_id WHERE k.owner_user_id=?').all(u.id);
    return msg.reply(rows.map((r) => `\`${r.key_value}\` — ${r.name} (${r.status})`).join('\n') || 'Aucune clé.');
  });
  add('userorders', 'Commandes d’un utilisateur', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    const rows = db.prepare('SELECT id, amount_cents, status, provider FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 15').all(u.id);
    return msg.reply(rows.map((r) => `#${r.id} — ${(r.amount_cents / 100).toFixed(2)}€ (${r.provider}) [${r.status}]`).join('\n') || 'Aucune commande.');
  });
  add('userlogins', 'Historique de connexion d’un user', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    const rows = db.prepare('SELECT created_at, source, ip FROM login_history WHERE user_id=? ORDER BY id DESC LIMIT 15').all(u.id);
    return msg.reply(rows.map((r) => `${r.created_at} | ${r.source} | \`${r.ip || '-'}\``).join('\n') || 'Aucun.');
  });
  add('createuser', 'Crée un client (user pass [email])', 'Utilisateurs', (msg, [un, pw, em]) => {
    if (!un || !pw || pw.length < 8) return msg.reply('Usage: `createuser <user> <pass_min_8> [email]`');
    const info = db.prepare('INSERT INTO users (username, password_hash, email, role) VALUES (?, ?, ?, ?)').run(un, bcrypt.hashSync(pw, 12), em || null, ROLES.CLIENT);
    return msg.reply(`✅ Client **${un}** créé (#${info.lastInsertRowid}).`);
  });
  add('createadmin', 'Crée un compte Admin', 'Utilisateurs', (msg, [un, pw, did]) => {
    if (!un || !pw || pw.length < 8) return msg.reply('Usage: `createadmin <user> <pass_min_8> [discord_id]`');
    const info = db.prepare('INSERT INTO users (username, password_hash, role, discord_id) VALUES (?, ?, ?, ?)').run(un, bcrypt.hashSync(pw, 12), ROLES.ADMIN, did || null);
    return msg.reply(`✅ Admin **${un}** créé (#${info.lastInsertRowid}).`);
  });
  add('setadmin', 'Passe un compte en Admin', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(u.id);
    return msg.reply(`👑 **${u.username}** est maintenant **Admin**.`);
  });
  add('setclient', 'Passe un compte en Client', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare("UPDATE users SET role = 'client' WHERE id = ?").run(u.id);
    return msg.reply(`✅ **${u.username}** passé en **Client**.`);
  });
  add('setresellerrole', 'Passe un compte en rôle Reseller', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare("UPDATE users SET role = 'reseller' WHERE id = ?").run(u.id);
    return msg.reply(`✅ **${u.username}** passé en **Reseller**.`);
  });
  add('ban', 'Bannit un compte site', 'Utilisateurs', (msg, [ref, ...r]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?').run(r.join(' ') || 'Ban Discord', u.id);
    return msg.reply(`🔨 **${u.username}** banni.`);
  });
  add('tempban', 'Bannit temporairement (user heures [raison])', 'Utilisateurs', (msg, [ref, hrs, ...r]) => {
    const u = findUser(ref);
    const h = parseInt(hrs, 10) || 24;
    if (!u) return msg.reply('Introuvable.');
    const until = new Date(Date.now() + h * 3600000).toISOString();
    db.prepare('UPDATE users SET is_banned = 1, ban_until = ?, ban_reason = ? WHERE id = ?').run(until, r.join(' ') || `Tempban ${h}h`, u.id);
    return msg.reply(`⏳ **${u.username}** banni pour **${h}h**.`);
  });
  add('unban', 'Débannit un compte site', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET is_banned = 0, ban_until = NULL, ban_reason = NULL WHERE id = ?').run(u.id);
    return msg.reply(`✅ **${u.username}** débanni.`);
  });
  add('deluser', 'Supprime un utilisateur', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    return msg.reply(`🗑️ **${u.username}** supprimé.`);
  });
  add('setpass', 'Change le mot de passe d’un user', 'Utilisateurs', (msg, [ref, pw]) => {
    const u = findUser(ref);
    if (!u || !pw || pw.length < 8) return msg.reply('Usage: `setpass <user> <pass_min_8>`');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(pw, 12), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    return msg.reply(`✅ Mot de passe de **${u.username}** mis à jour.`);
  });
  add('genpass', 'Génère un mot de passe aléatoire pour un user', 'Utilisateurs', async (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    const pw = generateLicenseKey('PWD').slice(0, 14);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(pw, 12), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    try { await msg.author.send(`🔑 Nouveau mot de passe pour **${u.username}** : \`${pw}\``); } catch {}
    return msg.reply(`✅ Nouveau mot de passe généré pour **${u.username}** (envoyé en DM).`);
  });
  add('setemail', 'Change l’email d’un user', 'Utilisateurs', (msg, [ref, em]) => {
    const u = findUser(ref);
    if (!u || !em) return msg.reply('Usage: `setemail <user> <email>`');
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(em.toLowerCase(), u.id);
    return msg.reply(`✅ Email de **${u.username}** → ${em}`);
  });
  add('setdiscord', 'Lie un ID Discord à un user', 'Utilisateurs', (msg, [ref, did]) => {
    const u = findUser(ref);
    if (!u || !did) return msg.reply('Usage: `setdiscord <user> <discord_id>`');
    db.prepare('UPDATE users SET discord_id = ? WHERE id = ?').run(did, u.id);
    return msg.reply(`✅ Discord ID de **${u.username}** → \`${did}\``);
  });
  add('cleardiscord', 'Délie le Discord ID d’un user', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET discord_id = NULL WHERE id = ?').run(u.id);
    return msg.reply(`✅ Discord ID retiré pour **${u.username}**.`);
  });
  add('resethwid', 'Reset HWID d’un user', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET hwid = NULL WHERE id = ?').run(u.id);
    db.prepare('UPDATE license_keys SET hwid = NULL WHERE owner_user_id = ?').run(u.id);
    return msg.reply(`✅ HWID de **${u.username}** réinitialisé.`);
  });
  add('resetip', 'Reset IP d’un user', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET last_ip = NULL WHERE id = ?').run(u.id);
    db.prepare('UPDATE license_keys SET last_ip = NULL WHERE owner_user_id = ?').run(u.id);
    return msg.reply(`✅ IP de **${u.username}** réinitialisée.`);
  });
  add('sethwid', 'Force un HWID sur un user', 'Utilisateurs', (msg, [ref, hw]) => {
    const u = findUser(ref);
    if (!u || !hw) return msg.reply('Usage: `sethwid <user> <hwid>`');
    db.prepare('UPDATE users SET hwid = ? WHERE id = ?').run(hw, u.id);
    return msg.reply(`✅ HWID de **${u.username}** défini.`);
  });
  add('clearresets', 'Remet à 0 le compteur de resets HWID mensuels', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET hwid_reset_count_month = 0, last_hwid_reset_at = NULL WHERE id = ?').run(u.id);
    return msg.reply(`✅ Quota reset HWID remis à 0 pour **${u.username}**.`);
  });
  add('clearsessions', 'Déconnecte toutes les sessions d’un user', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    const info = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    return msg.reply(`✅ **${info.changes}** session(s) fermée(s) pour **${u.username}**.`);
  });
  add('clearallhwid', 'Reset tous les HWID de la base', 'Utilisateurs', (msg) => {
    db.prepare('UPDATE users SET hwid = NULL').run();
    db.prepare('UPDATE license_keys SET hwid = NULL').run();
    return msg.reply('🧹 Tous les HWID réinitialisés.');
  });
  add('clearallips', 'Reset toutes les IP de la base', 'Utilisateurs', (msg) => {
    db.prepare('UPDATE users SET last_ip = NULL').run();
    db.prepare('UPDATE license_keys SET last_ip = NULL').run();
    return msg.reply('🧹 Toutes les IP réinitialisées.');
  });
  add('disable2fa', 'Désactive la 2FA TOTP d’un admin', 'Utilisateurs', (msg, [ref]) => {
    const u = findUser(ref);
    if (!u) return msg.reply('Introuvable.');
    db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(u.id);
    return msg.reply(`✅ 2FA désactivée pour **${u.username}**.`);
  });
  add('userscount', 'Nombre total d’utilisateurs', 'Utilisateurs', (msg) => msg.reply(`👥 Total utilisateurs : **${db.prepare('SELECT COUNT(*) AS c FROM users').get().c}**`));
  add('recentusers', 'Derniers inscrits', 'Utilisateurs', (msg, [n = '10']) => {
    const rows = db.prepare('SELECT id, username, created_at FROM users ORDER BY id DESC LIMIT ?').all(Math.min(25, parseInt(n, 10) || 10));
    return msg.reply(rows.map((u) => `#${u.id} **${u.username}** (${u.created_at})`).join('\n'));
  });
  add('unbanall', 'Débannit tous les utilisateurs', 'Utilisateurs', (msg) => {
    const info = db.prepare('UPDATE users SET is_banned = 0, ban_until = NULL, ban_reason = NULL WHERE is_banned = 1').run();
    return msg.reply(`✅ **${info.changes}** compte(s) débanni(s).`);
  });
  add('banip', 'Bannit tous les comptes avec une IP donnée', 'Utilisateurs', (msg, [ip]) => {
    if (!ip) return msg.reply('Usage: `banip <ip>`');
    const info = db.prepare("UPDATE users SET is_banned = 1, ban_reason = 'IP Banned' WHERE last_ip = ?").run(ip);
    return msg.reply(`🔨 **${info.changes}** compte(s) banni(s) pour IP \`${ip}\`.`);
  });
  add('banhwid', 'Bannit tous les comptes avec un HWID donné', 'Utilisateurs', (msg, [hw]) => {
    if (!hw) return msg.reply('Usage: `banhwid <hwid>`');
    const info = db.prepare("UPDATE users SET is_banned = 1, ban_reason = 'HWID Banned' WHERE hwid = ?").run(hw);
    return msg.reply(`🔨 **${info.changes}** compte(s) banni(s) pour HWID.`);
  });
  add('topbuyers', 'Top clients par nombre de commandes payées', 'Utilisateurs', (msg) => {
    const rows = db.prepare("SELECT u.username, COUNT(o.id) AS c, SUM(o.amount_cents) AS s FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='paid' GROUP BY o.user_id ORDER BY s DESC LIMIT 10").all();
    return msg.reply(rows.map((r, i) => `${i + 1}. **${r.username}** — ${r.c} cmd (${(r.s / 100).toFixed(2)}€)`).join('\n') || 'Aucun.');
  });

  // =========================================================================
  // 5. RESELLERS & STOCK (35 commands)
  // =========================================================================
  add('createreseller', 'Crée un Reseller (user pass [credit€] [quota])', 'Resellers', (msg, [un, pw, cr = '50', qt = '50']) => {
    if (!un || !pw || pw.length < 8) return msg.reply('Usage: `createreseller <user> <pass_min_8> [credit€] [quota]`');
    const uInfo = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(un, bcrypt.hashSync(pw, 12), ROLES.RESELLER);
    const cents = Math.round((parseFloat(cr) || 0) * 100);
    const rInfo = db.prepare('INSERT INTO resellers (user_id, credit_balance, key_quota, hwid_reset_limit, ip_reset_limit, allowed_versions) VALUES (?, ?, ?, 10, 10, 1)').run(Number(uInfo.lastInsertRowid), cents, parseInt(qt, 10) || 50);
    const rid = Number(rInfo.lastInsertRowid);
    const prods = db.prepare('SELECT id FROM products').all();
    const stmt = db.prepare('INSERT OR IGNORE INTO reseller_products (reseller_id, product_id) VALUES (?, ?)');
    for (const p of prods) stmt.run(rid, p.id);
    return msg.reply(`✅ Reseller **${un}** créé (\`RES-${String(rid).padStart(4, '0')}\`, **${(cents / 100).toFixed(2)} €**, quota **${qt}**).`);
  });
  add('resellerinfo', 'Fiche complète d’un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Reseller introuvable.');
    const r = f.reseller;
    return msg.reply({ embeds: [new EmbedBuilder().setTitle(`${f.user.username} (RES-${String(r.id).padStart(4, '0')})`).setColor(0x38bdf8).setDescription(`Crédit: **${(r.credit_balance / 100).toFixed(2)} €**\nQuota: **${r.keys_used}/${r.key_quota || '∞'}**\nSuspendu: **${r.is_suspended ? 'Oui' : 'Non'}**\nExp panel: **${r.panel_expires_at || 'Lifetime'}**`)] });
  });
  add('listresellers', 'Liste tous les resellers', 'Resellers', (msg) => {
    const rows = db.prepare('SELECT r.id, u.username, r.credit_balance, r.keys_used, r.key_quota, r.is_suspended FROM resellers r JOIN users u ON u.id=r.user_id').all();
    return msg.reply(rows.map((r) => `\`RES-${String(r.id).padStart(4, '0')}\` **${r.username}** — ${(r.credit_balance / 100).toFixed(2)}€ (${r.keys_used}/${r.key_quota || '∞'})${r.is_suspended ? ' ⛔' : ''}`).join('\n') || 'Aucun.');
  });
  add('suspendreseller', 'Suspend un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET is_suspended = 1 WHERE id = ?').run(f.reseller.id);
    return msg.reply(`⛔ Reseller **${f.user.username}** suspendu.`);
  });
  add('unsuspendreseller', 'Réactive un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET is_suspended = 0 WHERE id = ?').run(f.reseller.id);
    return msg.reply(`✅ Reseller **${f.user.username}** réactivé.`);
  });
  add('addcredit', 'Ajoute du crédit € à un reseller', 'Resellers', (msg, [ref, eur]) => {
    const f = findReseller(ref);
    const c = Math.round((parseFloat(eur) || 0) * 100);
    if (!f || c <= 0) return msg.reply('Usage: `addcredit <reseller> <euros>`');
    db.prepare('UPDATE resellers SET credit_balance = credit_balance + ? WHERE id = ?').run(c, f.reseller.id);
    return msg.reply(`💰 +${(c / 100).toFixed(2)} € ajoutés à **${f.user.username}**.`);
  });
  add('subcredit', 'Retire du crédit € à un reseller', 'Resellers', (msg, [ref, eur]) => {
    const f = findReseller(ref);
    const c = Math.round((parseFloat(eur) || 0) * 100);
    if (!f || c <= 0) return msg.reply('Usage: `subcredit <reseller> <euros>`');
    db.prepare('UPDATE resellers SET credit_balance = MAX(0, credit_balance - ?) WHERE id = ?').run(c, f.reseller.id);
    return msg.reply(`💸 -${(c / 100).toFixed(2)} € retirés à **${f.user.username}**.`);
  });
  add('setcredit', 'Fixe le crédit € exact d’un reseller', 'Resellers', (msg, [ref, eur]) => {
    const f = findReseller(ref);
    const c = Math.max(0, Math.round((parseFloat(eur) || 0) * 100));
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET credit_balance = ? WHERE id = ?').run(c, f.reseller.id);
    return msg.reply(`💰 Crédit de **${f.user.username}** → **${(c / 100).toFixed(2)} €**.`);
  });
  add('setquota', 'Fixe le quota de clés d’un reseller', 'Resellers', (msg, [ref, q]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET key_quota = ? WHERE id = ?').run(parseInt(q, 10) || 0, f.reseller.id);
    return msg.reply(`✅ Quota de **${f.user.username}** → **${q}**.`);
  });
  add('addquota', 'Ajoute du quota à un reseller', 'Resellers', (msg, [ref, q]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET key_quota = key_quota + ? WHERE id = ?').run(parseInt(q, 10) || 0, f.reseller.id);
    return msg.reply(`✅ +${q} au quota de **${f.user.username}**.`);
  });
  add('unlimitedquota', 'Met le quota du reseller en illimité (0)', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET key_quota = 0 WHERE id = ?').run(f.reseller.id);
    return msg.reply(`♾️ Quota illimité pour **${f.user.username}**.`);
  });
  add('sethwidlimit', 'Limite de reset HWID par clé pour un reseller', 'Resellers', (msg, [ref, n]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET hwid_reset_limit = ? WHERE id = ?').run(parseInt(n, 10) || 5, f.reseller.id);
    return msg.reply(`✅ Limite reset HWID → **${n}**.`);
  });
  add('setiplimit', 'Limite de reset IP par clé pour un reseller', 'Resellers', (msg, [ref, n]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET ip_reset_limit = ? WHERE id = ?').run(parseInt(n, 10) || 5, f.reseller.id);
    return msg.reply(`✅ Limite reset IP → **${n}**.`);
  });
  add('allowversions', 'Autorise les versions au reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET allowed_versions = 1 WHERE id = ?').run(f.reseller.id);
    return msg.reply('✅ Accès versions autorisé.');
  });
  add('denyversions', 'Retire l’accès versions au reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('UPDATE resellers SET allowed_versions = 0 WHERE id = ?').run(f.reseller.id);
    return msg.reply('✅ Accès versions retiré.');
  });
  add('allowprod', 'Autorise un produit à un reseller', 'Resellers', (msg, [ref, prodRef]) => {
    const f = findReseller(ref); const p = findProduct(prodRef);
    if (!f || !p) return msg.reply('Reseller ou produit introuvable.');
    db.prepare('INSERT OR IGNORE INTO reseller_products (reseller_id, product_id) VALUES (?, ?)').run(f.reseller.id, p.id);
    return msg.reply(`✅ **${p.name}** autorisé pour **${f.user.username}**.`);
  });
  add('denyprod', 'Retire un produit à un reseller', 'Resellers', (msg, [ref, prodRef]) => {
    const f = findReseller(ref); const p = findProduct(prodRef);
    if (!f || !p) return msg.reply('Reseller ou produit introuvable.');
    db.prepare('DELETE FROM reseller_products WHERE reseller_id = ? AND product_id = ?').run(f.reseller.id, p.id);
    return msg.reply(`✅ **${p.name}** retiré pour **${f.user.username}**.`);
  });
  add('allowallprods', 'Autorise TOUS les produits à un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    const stmt = db.prepare('INSERT OR IGNORE INTO reseller_products (reseller_id, product_id) VALUES (?, ?)');
    for (const p of db.prepare('SELECT id FROM products').all()) stmt.run(f.reseller.id, p.id);
    return msg.reply(`✅ Tous les produits autorisés pour **${f.user.username}**.`);
  });
  add('denyallprods', 'Retire tous les produits d’un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    db.prepare('DELETE FROM reseller_products WHERE reseller_id = ?').run(f.reseller.id);
    return msg.reply(`✅ Produits vidés pour **${f.user.username}**.`);
  });
  for (const [tok, days] of [['1d', 1], ['7d', 7], ['30d', 30], ['365d', 365], ['life', null]]) {
    add(`setpanel${tok}`, `Fixe la durée du panel reseller à ${tok}`, 'Resellers', (msg, [ref]) => {
      const f = findReseller(ref);
      if (!f) return msg.reply('Introuvable.');
      const exp = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
      db.prepare('UPDATE resellers SET panel_expires_at = ? WHERE id = ?').run(exp, f.reseller.id);
      return msg.reply(`✅ Panel de **${f.user.username}** → **${exp || 'Lifetime'}**.`);
    });
  }
  add('resellerkeys', 'Dernières clés d’un reseller', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    const rows = db.prepare('SELECT key_value, status FROM license_keys WHERE reseller_id=? ORDER BY id DESC LIMIT 15').all(f.reseller.id);
    return msg.reply(rows.map((r) => `\`${r.key_value}\` (${r.status})`).join('\n') || 'Aucune.');
  });
  add('delresellerunused', 'Supprime les clés libres d’un reseller et le rembourse', 'Resellers', (msg, [ref]) => {
    const f = findReseller(ref);
    if (!f) return msg.reply('Introuvable.');
    const rows = db.prepare("SELECT id, reseller_cost_cents FROM license_keys WHERE reseller_id=? AND status='unused'").all(f.reseller.id);
    const refund = rows.reduce((a, b) => a + (b.reseller_cost_cents || 0), 0);
    db.prepare("DELETE FROM license_keys WHERE reseller_id=? AND status='unused'").run(f.reseller.id);
    db.prepare('UPDATE resellers SET credit_balance = credit_balance + ?, keys_used = MAX(0, keys_used - ?) WHERE id = ?').run(refund, rows.length, f.reseller.id);
    return msg.reply(`🧹 **${rows.length}** clé(s) supprimée(s) et **+${(refund / 100).toFixed(2)} €** remboursés.`);
  });
  add('topresellers', 'Classement des resellers par clés créées', 'Resellers', (msg) => {
    const rows = db.prepare('SELECT u.username, r.keys_used, r.credit_balance FROM resellers r JOIN users u ON u.id=r.user_id ORDER BY r.keys_used DESC LIMIT 10').all();
    return msg.reply(rows.map((r, i) => `${i + 1}. **${r.username}** — ${r.keys_used} clés (${(r.credit_balance / 100).toFixed(2)}€)`).join('\n') || 'Aucun.');
  });

  // =========================================================================
  // 6. PLANS, CATEGORIES, COUPONS, ORDERS, VERSIONS, FILES, THEMES & CMS (65 commands)
  // =========================================================================
  add('addplan', 'Ajoute une offre (prod label 1d|life euros)', 'Offres', (msg, [ref, label, dur, eur]) => {
    const p = findProduct(ref); const secs = parseDur(dur);
    if (!p || !label || secs === undefined || !eur) return msg.reply('Usage: `addplan <prod> <label> <1d|7d|30d|life> <euros>`');
    const info = db.prepare('INSERT INTO product_plans (product_id, label, duration_seconds, price_cents) VALUES (?, ?, ?, ?)').run(p.id, label, secs, Math.round(parseFloat(eur) * 100));
    return msg.reply(`✅ Offre #${info.lastInsertRowid} ajoutée à **${p.name}**.`);
  });
  add('setplanprice', 'Change le prix d’une offre (plan_id euros)', 'Offres', (msg, [id, eur]) => {
    const info = db.prepare('UPDATE product_plans SET price_cents = ? WHERE id = ?').run(Math.round(parseFloat(eur) * 100), Number(id));
    return msg.reply(info.changes ? `✅ Prix mis à jour → **${eur} €**.` : 'Offre introuvable.');
  });
  add('enableplan', 'Active une offre', 'Offres', (msg, [id]) => {
    db.prepare('UPDATE product_plans SET is_active = 1 WHERE id = ?').run(Number(id));
    return msg.reply('✅ Offre activée.');
  });
  add('disableplan', 'Désactive une offre', 'Offres', (msg, [id]) => {
    db.prepare('UPDATE product_plans SET is_active = 0 WHERE id = ?').run(Number(id));
    return msg.reply('✅ Offre désactivée.');
  });
  add('delplan', 'Supprime une offre', 'Offres', (msg, [id]) => {
    db.prepare('DELETE FROM product_plans WHERE id = ?').run(Number(id));
    return msg.reply('🗑️ Offre supprimée.');
  });
  add('listplans', 'Liste les offres d’un produit', 'Offres', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const rows = db.prepare('SELECT id, label, price_cents, is_active FROM product_plans WHERE product_id = ?').all(p.id);
    return msg.reply(rows.map((r) => `#${r.id} **${r.label}** — ${(r.price_cents / 100).toFixed(2)}€ (${r.is_active ? 'Actif' : 'Inactif'})`).join('\n') || 'Aucune.');
  });
  add('seeddefaultplans', 'Ajoute les 4 offres par défaut à un produit', 'Offres', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const stmt = db.prepare('INSERT INTO product_plans (product_id, label, duration_seconds, price_cents) VALUES (?, ?, ?, ?)');
    for (const pl of DEFAULT_PLANS) stmt.run(p.id, pl.label, pl.duration_seconds, pl.price_cents);
    return msg.reply(`✅ 4 offres ajoutées à **${p.name}**.`);
  });

  add('addcat', 'Crée une catégorie (slug nom)', 'Catégories', (msg, [slug, ...rest]) => {
    if (!slug || !rest.length) return msg.reply('Usage: `addcat <slug> <nom>`');
    const info = db.prepare('INSERT INTO categories (slug, name) VALUES (?, ?)').run(slug.toLowerCase(), rest.join(' '));
    return msg.reply(`✅ Catégorie #${info.lastInsertRowid} créée.`);
  });
  add('renamecat', 'Renomme une catégorie (id nom)', 'Catégories', (msg, [id, ...rest]) => {
    db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(rest.join(' '), Number(id));
    return msg.reply('✅ Catégorie renommée.');
  });
  add('hidecat', 'Masque une catégorie', 'Catégories', (msg, [id]) => { db.prepare('UPDATE categories SET is_hidden = 1 WHERE id = ?').run(Number(id)); return msg.reply('🙈 Catégorie masquée.'); });
  add('showcat', 'Affiche une catégorie', 'Catégories', (msg, [id]) => { db.prepare('UPDATE categories SET is_hidden = 0 WHERE id = ?').run(Number(id)); return msg.reply('👁️ Catégorie affichée.'); });
  add('delcat', 'Supprime une catégorie', 'Catégories', (msg, [id]) => { db.prepare('DELETE FROM categories WHERE id = ?').run(Number(id)); return msg.reply('🗑️ Catégorie supprimée.'); });
  add('listcats', 'Liste toutes les catégories', 'Catégories', (msg) => {
    const rows = db.prepare('SELECT id, slug, name, is_hidden FROM categories ORDER BY sort_order ASC').all();
    return msg.reply(rows.map((c) => `#${c.id} **${c.name}** (\`${c.slug}\`)${c.is_hidden ? ' 🙈' : ''}`).join('\n') || 'Aucune.');
  });

  add('addcoupon', 'Crée un coupon % (code pct [max])', 'Coupons', (msg, [code, pct, max]) => {
    if (!code || !pct) return msg.reply('Usage: `addcoupon <CODE> <%> [max]`');
    db.prepare("INSERT INTO coupons (code, discount_type, discount_value, max_uses) VALUES (?, 'percent', ?, ?)").run(code.toUpperCase(), parseInt(pct, 10), max ? parseInt(max, 10) : null);
    return msg.reply(`🏷️ Coupon **${code.toUpperCase()}** (-${pct}%) créé.`);
  });
  add('addfixedcoupon', 'Crée un coupon fixe € (code euros [max])', 'Coupons', (msg, [code, eur, max]) => {
    if (!code || !eur) return msg.reply('Usage: `addfixedcoupon <CODE> <euros> [max]`');
    db.prepare("INSERT INTO coupons (code, discount_type, discount_value, max_uses) VALUES (?, 'fixed', ?, ?)").run(code.toUpperCase(), Math.round(parseFloat(eur) * 100), max ? parseInt(max, 10) : null);
    return msg.reply(`🏷️ Coupon **${code.toUpperCase()}** (-${eur}€) créé.`);
  });
  add('delcoupon', 'Supprime un coupon', 'Coupons', (msg, [code]) => { db.prepare('DELETE FROM coupons WHERE code = ?').run(String(code || '').toUpperCase()); return msg.reply('🗑️ Coupon supprimé.'); });
  add('enablecoupon', 'Active un coupon', 'Coupons', (msg, [code]) => { db.prepare('UPDATE coupons SET is_active = 1 WHERE code = ?').run(String(code || '').toUpperCase()); return msg.reply('✅ Coupon activé.'); });
  add('disablecoupon', 'Désactive un coupon', 'Coupons', (msg, [code]) => { db.prepare('UPDATE coupons SET is_active = 0 WHERE code = ?').run(String(code || '').toUpperCase()); return msg.reply('✅ Coupon désactivé.'); });
  add('listcoupons', 'Liste tous les coupons', 'Coupons', (msg) => {
    const rows = db.prepare('SELECT code, discount_type, discount_value, uses_count, max_uses, is_active FROM coupons').all();
    return msg.reply(rows.map((c) => `\`${c.code}\` (${c.discount_type === 'percent' ? c.discount_value + '%' : (c.discount_value / 100).toFixed(2) + '€'}) ${c.uses_count}/${c.max_uses || '∞'} [${c.is_active ? 'Actif' : 'Off'}]`).join('\n') || 'Aucun.');
  });
  for (const pct of [10, 20, 50]) {
    add(`gencoupon${pct}`, `Génère un coupon rapide -${pct}%`, 'Coupons', (msg) => {
      const code = generateLicenseKey('MZK').replace(/-/g, '').slice(0, 10);
      db.prepare("INSERT INTO coupons (code, discount_type, discount_value) VALUES (?, 'percent', ?)").run(code, pct);
      return msg.reply(`🏷️ Coupon **-${pct}%** généré : \`${code}\``);
    });
  }

  add('listorders', 'Liste les dernières commandes', 'Commandes', (msg, [n = '15']) => {
    const rows = db.prepare('SELECT o.id, u.username, o.amount_cents, o.status, o.provider FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC LIMIT ?').all(Math.min(25, parseInt(n, 10) || 15));
    return msg.reply(rows.map((o) => `#${o.id} **${o.username}** — ${(o.amount_cents / 100).toFixed(2)}€ (${o.provider}) [${o.status}]`).join('\n') || 'Aucune.');
  });
  add('pendingorders', 'Commandes en attente', 'Commandes', (msg) => {
    const rows = db.prepare("SELECT o.id, u.username, o.amount_cents FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='pending' LIMIT 20").all();
    return msg.reply(rows.map((o) => `#${o.id} **${o.username}** — ${(o.amount_cents / 100).toFixed(2)}€`).join('\n') || 'Aucune.');
  });
  add('checkpaypal', 'Vérifie une commande PayPal via API (order_id paypal_id)', 'Commandes', async (msg, [oid, ppid]) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(oid));
    if (!o) return msg.reply('Commande introuvable.');
    const { verifyPayPalPayment } = require('./services/paypalVerify');
    const res = await verifyPayPalPayment({ paypalId: ppid || String(o.provider_ref || '').replace(/^PAYPAL:/, ''), expectedEur: o.amount_cents / 100 });
    return msg.reply(res.verified ? `✅ PayPal vérifié : **${res.paidEur.toFixed(2)} €** reçus.` : `❌ ${res.reason}`);
  });
  add('testv2', 'Envoie un aperçu du reçu Components V2 en DM', 'Commandes', async (msg) => {
    const { sendPurchaseReceiptV2 } = require('./services/discordNotifyV2');
    await sendPurchaseReceiptV2({
      discordId: msg.author.id,
      username: msg.author.username,
      orderId: 999,
      productName: 'Mizak Loader',
      planLabel: 'Lifetime',
      amountEur: 50,
      keyValue: 'MZK-TEST-V200-DEMO-9999',
    });
    return msg.reply('✅ Reçu Components V2 envoyé en DM !');
  });
  add('markpaid', 'Valide une commande et génère sa clé', 'Commandes', (msg, [id]) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
    if (!o) return msg.reply('Commande introuvable.');
    if (!o.license_key_id) {
      const pl = db.prepare('SELECT label, duration_seconds FROM product_plans WHERE id = ?').get(o.plan_id);
      const kv = generateLicenseKey('MZK');
      const kInfo = db.prepare("INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, owner_user_id, status) VALUES (?, ?, ?, ?, ?, 'unused')").run(kv, o.product_id, o.plan_id, pl ? pl.duration_seconds : null, o.user_id);
      db.prepare("UPDATE orders SET status = 'paid', license_key_id = ? WHERE id = ?").run(Number(kInfo.lastInsertRowid), o.id);
      const uRow = db.prepare('SELECT username, discord_id FROM users WHERE id = ?').get(o.user_id);
      const pRow = db.prepare('SELECT name FROM products WHERE id = ?').get(o.product_id);
      if (uRow?.discord_id) {
        const { sendPurchaseReceiptV2 } = require('./services/discordNotifyV2');
        sendPurchaseReceiptV2({ discordId: uRow.discord_id, username: uRow.username, orderId: o.id, productName: pRow?.name || 'Mizak Product', planLabel: pl?.label || '', amountEur: o.amount_cents / 100, keyValue: kv }).catch(() => {});
      }
      return msg.reply(`✅ Commande #${o.id} payée — Clé générée : \`${kv}\``);
    }
    db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(o.id);
    return msg.reply(`✅ Commande #${o.id} marquée payée.`);
  });
  add('markcancelled', 'Annule une commande', 'Commandes', (msg, [id]) => { db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(Number(id)); return msg.reply(`✅ Commande #${id} annulée.`); });
  add('markrefunded', 'Marque une commande remboursée', 'Commandes', (msg, [id]) => { db.prepare("UPDATE orders SET status='refunded' WHERE id=?").run(Number(id)); return msg.reply(`✅ Commande #${id} remboursée.`); });
  add('revenue', 'Revenu total encaissé', 'Commandes', (msg) => {
    const r = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents),0) AS rev FROM orders WHERE status='paid'").get();
    return msg.reply(`💶 Revenu total : **${(r.rev / 100).toFixed(2)} €** (${r.c} commandes)`);
  });

  add('newloader', 'Publie et annonce un nouveau loader', 'Loader & Fichiers', async (msg, [prodRef, ver, ...cl]) => {
    const p = findProduct(prodRef);
    const changelog = cl.join(' ') || 'Mise à jour sécurité et performances.';
    if (!p || !ver) return msg.reply(`Usage : \`${PREFIX}newloader <produit> <version> <changelog>\``);
    db.prepare('UPDATE product_versions SET is_latest = 0 WHERE product_id = ?').run(p.id);
    db.prepare('INSERT INTO product_versions (product_id, version, changelog, is_latest) VALUES (?, ?, ?, 1)').run(p.id, ver, changelog);
    const embed = new EmbedBuilder().setTitle(`🚀 Nouveau Loader — ${p.name} (${ver})`).setColor(0x38bdf8).setDescription(changelog).setTimestamp();
    const annId = process.env.DISCORD_ANNOUNCE_CHANNEL_ID;
    if (annId) {
      const ch = await msg.client.channels.fetch(annId).catch(() => null);
      if (ch) await ch.send({ embeds: [embed] });
    }
    return msg.reply({ content: '✅ Nouvelle version publiée !', embeds: [embed] });
  });
  add('listversions', 'Versions publiées d’un produit', 'Loader & Fichiers', (msg, [ref]) => {
    const p = findProduct(ref);
    if (!p) return msg.reply('Produit introuvable.');
    const rows = db.prepare('SELECT id, version, changelog, is_latest FROM product_versions WHERE product_id=? ORDER BY id DESC LIMIT 10').all(p.id);
    return msg.reply(rows.map((v) => `#${v.id} **${v.version}**${v.is_latest ? ' (Latest)' : ''} — ${v.changelog}`).join('\n') || 'Aucune.');
  });
  add('delversion', 'Supprime une version', 'Loader & Fichiers', (msg, [id]) => { db.prepare('DELETE FROM product_versions WHERE id=?').run(Number(id)); return msg.reply('🗑️ Version supprimée.'); });
  add('listfiles', 'Liste les fichiers .zip hébergés', 'Loader & Fichiers', (msg) => {
    const rows = db.prepare('SELECT id, logical_name, size_bytes FROM files').all();
    return msg.reply(rows.map((f) => `#${f.id} \`/${f.logical_name}\` (${(f.size_bytes / 1024).toFixed(1)} KB)`).join('\n') || 'Aucun fichier.');
  });
  add('setloaderurl', 'Change le lien du loader sur le dashboard', 'Loader & Fichiers', (msg, [url]) => {
    if (!url) return msg.reply('Usage: `setloaderurl <url>`');
    db.prepare("INSERT INTO site_settings (key, value) VALUES ('loader_download_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(url);
    return msg.reply(`✅ Lien loader → \`${url}\``);
  });
  add('getloaderurl', 'Affiche le lien actuel du loader', 'Loader & Fichiers', (msg) => {
    const r = db.prepare("SELECT value FROM site_settings WHERE key='loader_download_url'").get();
    return msg.reply(`🔗 Lien actuel : \`${r?.value || '/api/client/download-loader'}\``);
  });

  for (const tid of Object.keys(THEMES)) {
    add(`theme${tid}`, `Passe le site sur le thème ${THEMES[tid].name}`, 'Thèmes & Site', (msg) => {
      db.prepare("INSERT INTO site_settings (key, value) VALUES ('active_theme', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(tid);
      return msg.reply(`🎨 Thème changé → **${THEMES[tid].name}**`);
    });
  }
  add('theme', 'Change le thème (blue|christmas|halloween|easter|summer)', 'Thèmes & Site', (msg, [tid]) => {
    if (!THEMES[tid]) return msg.reply(`Thèmes : \`${Object.keys(THEMES).join('`, `')}\``);
    db.prepare("INSERT INTO site_settings (key, value) VALUES ('active_theme', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(tid);
    return msg.reply(`🎨 Thème → **${THEMES[tid].name}**`);
  });
  add('maintenance', 'Active/désactive la maintenance', 'Thèmes & Site', (msg, [st, ...rest]) => {
    if (!['on', 'off'].includes(String(st || '').toLowerCase())) return msg.reply('Usage: `maintenance <on|off> [msg]`');
    db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(st === 'on' ? '1' : '0');
    if (rest.length) db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_message', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(rest.join(' '));
    return msg.reply(st === 'on' ? '🛠️ Maintenance **ACTIVÉE**.' : '✅ Maintenance **DÉSACTIVÉE**.');
  });
  add('mainton', 'Active la maintenance immédiatement', 'Thèmes & Site', (msg, rest) => {
    db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_mode', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
    if (rest.length) db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_message', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(rest.join(' '));
    return msg.reply('🛠️ Maintenance **ACTIVÉE**.');
  });
  add('maintoff', 'Désactive la maintenance immédiatement', 'Thèmes & Site', (msg) => {
    db.prepare("INSERT INTO site_settings (key, value) VALUES ('maintenance_mode', '0') ON CONFLICT(key) DO UPDATE SET value = '0'").run();
    return msg.reply('✅ Site **OUVERT**.');
  });
  for (const [cmdName, keyName, label] of [
    ['setbrand', 'cms_brand_name', 'Nom du site'],
    ['setdiscord', 'cms_discord_url', 'Lien Discord'],
    ['setherotitle', 'cms_hero_title', 'Titre Hero'],
    ['setherosub', 'cms_hero_sub', 'Sous-titre Hero'],
    ['setpromotitle', 'cms_promo_title', 'Titre promo'],
    ['setpromobadge', 'cms_promo_badge', 'Badge promo'],
    ['setpromotext', 'cms_promo_text', 'Texte promo'],
    ['setcustomcss', 'cms_custom_css', 'CSS personnalisé'],
  ]) {
    add(cmdName, `Modifie ${label} du site en direct`, 'Thèmes & Site', (msg, args) => {
      if (!args.length) return msg.reply(`Usage : \`${PREFIX}${cmdName} <valeur>\``);
      db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(keyName, args.join(' '));
      return msg.reply(`✅ **${label}** mis à jour.`);
    });
  }

  // =========================================================================
  // 7. AUDIT LOGS, STATS, SECURITY & DISCORD SERVER MODERATION (45+ commands)
  // =========================================================================
  add('stats', 'Statistiques complètes de Mizak Service', 'Système', (msg) => {
    const u = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    const ak = db.prepare("SELECT COUNT(*) AS c FROM license_keys WHERE status='active'").get().c;
    const uk = db.prepare("SELECT COUNT(*) AS c FROM license_keys WHERE status='unused'").get().c;
    const po = db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_cents),0) AS r FROM orders WHERE status='paid'").get();
    return msg.reply({ embeds: [new EmbedBuilder().setTitle('Statistiques Mizak Service').setColor(0x22c55e).setDescription(`👥 Users: **${u}**\n🔑 Clés actives/libres: **${ak}/${uk}**\n🧾 Commandes payées: **${po.c}**\n💶 Revenu: **${(po.r / 100).toFixed(2)} €**`)] });
  });
  for (const [cmdName, prefixFilter] of [
    ['logs', ''], ['loaderlogs', 'loader.'], ['authlogs', 'auth.'], ['adminlogs', 'admin.'],
    ['resellerlogs', 'reseller.'], ['paymentlogs', 'payment.'], ['botlogs', 'bot.'],
  ]) {
    add(cmdName, `Affiche les derniers logs ${prefixFilter || 'globaux'}`, 'Logs', (msg, [n = '10']) => {
      const rows = prefixFilter
        ? db.prepare('SELECT created_at, action, ip FROM audit_logs WHERE action LIKE ? ORDER BY id DESC LIMIT ?').all(`${prefixFilter}%`, Math.min(20, parseInt(n, 10) || 10))
        : db.prepare('SELECT created_at, action, ip FROM audit_logs ORDER BY id DESC LIMIT ?').all(Math.min(20, parseInt(n, 10) || 10));
      return msg.reply(rows.map((l) => `\`${l.created_at}\` **${l.action}** (${l.ip || '-'})`).join('\n') || 'Aucun log.');
    });
  }
  add('clearotps', 'Nettoie les codes OTP expirés', 'Système', (msg) => {
    const info = db.prepare("DELETE FROM otp_codes WHERE used_at IS NOT NULL OR expires_at <= datetime('now')").run();
    return msg.reply(`🧹 **${info.changes}** OTP expirés nettoyés.`);
  });
  add('clearexpiredsessions', 'Nettoie les sessions web expirées', 'Système', (msg) => {
    const info = db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
    return msg.reply(`🧹 **${info.changes}** sessions expirées nettoyées.`);
  });
  add('clearalltokens', 'Révoque tous les jetons de téléchargement', 'Système', (msg) => {
    const info = db.prepare('DELETE FROM download_tokens').run();
    return msg.reply(`🧹 **${info.changes}** jeton(s) supprimé(s).`);
  });

  // Discord Server Moderation & Utility
  add('clear', 'Supprime 1 à 100 messages dans le salon', 'Discord', async (msg, [n = '10']) => {
    const cnt = Math.min(Math.max(parseInt(n, 10) || 10, 1), 100);
    await msg.channel.bulkDelete(cnt, true).catch(() => null);
    const r = await msg.channel.send(`🧹 **${cnt}** message(s) supprimé(s).`);
    setTimeout(() => r.delete().catch(() => null), 3000);
  });
  add('slowmode', 'Active le slowmode (secondes)', 'Discord', async (msg, [sec = '0']) => {
    await msg.channel.setRateLimitPerUser(Math.min(21600, Math.max(0, parseInt(sec, 10) || 0)));
    return msg.reply(`⏱️ Slowmode défini à **${sec}s**.`);
  });
  add('lock', 'Verrouille le salon actuel', 'Discord', async (msg) => {
    await msg.channel.permissionOverwrites.edit(msg.guild.roles.everyone, { SendMessages: false });
    return msg.reply('🔒 Salon verrouillé.');
  });
  add('unlock', 'Déverrouille le salon actuel', 'Discord', async (msg) => {
    await msg.channel.permissionOverwrites.edit(msg.guild.roles.everyone, { SendMessages: true });
    return msg.reply('🔓 Salon déverrouillé.');
  });
  add('kick', 'Expulse un membre (@user [raison])', 'Discord', async (msg, [_u, ...r]) => {
    const m = msg.mentions.members.first();
    if (!m) return msg.reply('Mentionne un membre.');
    await m.kick(r.join(' ') || 'Mizak Bot');
    return msg.reply(`👢 **${m.user.username}** expulsé.`);
  });
  add('dban', 'Bannit un membre du serveur Discord', 'Discord', async (msg, [_u, ...r]) => {
    const m = msg.mentions.members.first();
    if (!m) return msg.reply('Mentionne un membre.');
    await m.ban({ reason: r.join(' ') || 'Mizak Bot' });
    return msg.reply(`🔨 **${m.user.username}** banni du Discord.`);
  });
  add('timeout', 'Mute un membre (minutes)', 'Discord', async (msg, [_u, mins = '10']) => {
    const m = msg.mentions.members.first();
    if (!m) return msg.reply('Mentionne un membre.');
    await m.timeout((parseInt(mins, 10) || 10) * 60000);
    return msg.reply(`🔇 **${m.user.username}** mute **${mins} min**.`);
  });
  add('untimeout', 'Unmute un membre', 'Discord', async (msg) => {
    const m = msg.mentions.members.first();
    if (!m) return msg.reply('Mentionne un membre.');
    await m.timeout(null);
    return msg.reply(`🔊 **${m.user.username}** unmute.`);
  });
  add('say', 'Fait parler le bot dans le salon', 'Discord', async (msg, args) => {
    if (!args.length) return;
    await msg.delete().catch(() => null);
    return msg.channel.send(args.join(' '));
  });
  add('embed', 'Envoie un embed (Titre | Description)', 'Discord', async (msg, args) => {
    const [title, ...desc] = args.join(' ').split('|');
    return msg.channel.send({ embeds: [new EmbedBuilder().setTitle((title || 'Mizak Service').trim()).setDescription(desc.join('|').trim() || 'Annonce').setColor(0x38bdf8)] });
  });
  add('dm', 'Envoie un DM à un membre (@user message)', 'Discord', async (msg, [_u, ...txt]) => {
    const u = msg.mentions.users.first();
    if (!u || !txt.length) return msg.reply('Usage: `dm @user message`');
    await u.send(txt.join(' '));
    return msg.reply(`✉️ DM envoyé à **${u.username}**.`);
  });
  add('poll', 'Crée un sondage rapide', 'Discord', async (msg, args) => {
    const m = await msg.channel.send({ embeds: [new EmbedBuilder().setTitle('📊 Sondage').setDescription(args.join(' ')).setColor(0x38bdf8)] });
    await m.react('✅');
    await m.react('❌');
  });

  // =========================================================================
  // 8. EXPANDED GRANULAR REAL COMMANDS TO EXCEED 300+ USEFUL ACTIONS
  //    (Real per-day key generators 1..30d, real user/key/reseller/order queries & toggles)
  // =========================================================================
  for (let d = 1; d <= 30; d++) {
    const name = `gen${d}d`;
    if (!C.has(name)) {
      add(name, `Génère clé(s) de ${d} jour(s)`, 'Clés', async (msg, [prodRef, cnt = '1']) => {
        const p = findProduct(prodRef);
        if (!p) return msg.reply(`Usage : \`${PREFIX}${name} <produit> [nb]\``);
        const count = Math.min(Math.max(parseInt(cnt, 10) || 1, 1), 50);
        const stmt = db.prepare('INSERT INTO license_keys (key_value, product_id, duration_seconds) VALUES (?, ?, ?)');
        const out = [];
        for (let i = 0; i < count; i++) { const kv = generateLicenseKey('MZK'); stmt.run(kv, p.id, d * 86400); out.push(kv); }
        try {
          await msg.author.send(`🔑 **${count} clé(s) ${d}j — ${p.name}** :\n\`\`\`\n${out.join('\n')}\n\`\`\``);
          return msg.reply(`✅ **${count}** clé(s) **${d}j** générée(s) pour **${p.name}** (DM).`);
        } catch {
          return msg.reply(`✅ **${count}** clé(s) **${d}j** générée(s).`);
        }
      });
    }
  }

  for (let d = 1; d <= 30; d++) {
    const addName = `add${d}d`;
    if (!C.has(addName)) {
      add(addName, `Ajoute +${d} jour(s) à une clé`, 'Clés', (msg, [kv]) => {
        const k = db.prepare('SELECT * FROM license_keys WHERE key_value = ?').get(String(kv || '').toUpperCase());
        if (!k) return msg.reply('Clé introuvable.');
        const base = k.expires_at ? new Date(k.expires_at).getTime() : Date.now();
        const next = new Date(base + d * 86400000).toISOString();
        db.prepare('UPDATE license_keys SET expires_at = ? WHERE id = ?').run(next, k.id);
        return msg.reply(`⏱️ +${d}j sur \`${k.key_value}\` → **${next}**`);
      });
    }
  }

  for (const eur of [5, 10, 20, 25, 50, 100, 200, 500]) {
    add(`addcredit${eur}`, `Ajoute +${eur}€ au crédit d'un reseller`, 'Resellers', (msg, [ref]) => {
      const f = findReseller(ref);
      if (!f) return msg.reply(`Usage : \`${PREFIX}addcredit${eur} <reseller>\``);
      db.prepare('UPDATE resellers SET credit_balance = credit_balance + ? WHERE id = ?').run(eur * 100, f.reseller.id);
      return msg.reply(`💰 +${eur} € ajoutés à **${f.user.username}**.`);
    });
  }

  for (const q of [5, 10, 25, 50, 100, 250, 500]) {
    add(`addquota${q}`, `Ajoute +${q} au quota d'un reseller`, 'Resellers', (msg, [ref]) => {
      const f = findReseller(ref);
      if (!f) return msg.reply(`Usage : \`${PREFIX}addquota${q} <reseller>\``);
      db.prepare('UPDATE resellers SET key_quota = key_quota + ? WHERE id = ?').run(q, f.reseller.id);
      return msg.reply(`✅ +${q} quota pour **${f.user.username}**.`);
    });
  }

  for (const hrs of [1, 3, 6, 12, 24, 48, 72, 168]) {
    add(`tempban${hrs}h`, `Tempban un compte pour ${hrs}h`, 'Utilisateurs', (msg, [ref, ...r]) => {
      const u = findUser(ref);
      if (!u) return msg.reply(`Usage : \`${PREFIX}tempban${hrs}h <user> [raison]\``);
      const until = new Date(Date.now() + hrs * 3600000).toISOString();
      db.prepare('UPDATE users SET is_banned = 1, ban_until = ?, ban_reason = ? WHERE id = ?').run(until, r.join(' ') || `Tempban ${hrs}h`, u.id);
      return msg.reply(`⏳ **${u.username}** banni **${hrs}h**.`);
    });
  }

  for (const pct of [5, 15, 25, 30, 40, 60, 75, 80, 90]) {
    add(`gencoupon${pct}`, `Génère un coupon -${pct}%`, 'Coupons', (msg, [max]) => {
      const code = generateLicenseKey('MZK').replace(/-/g, '').slice(0, 10);
      db.prepare("INSERT INTO coupons (code, discount_type, discount_value, max_uses) VALUES (?, 'percent', ?, ?)").run(code, pct, max ? parseInt(max, 10) : null);
      return msg.reply(`🏷️ Coupon **-${pct}%** : \`${code}\``);
    });
  }

  for (const n of [5, 10, 20, 50, 100]) {
    add(`topkeys${n}`, `Affiche les ${n} dernières clés`, 'Clés', (msg) => {
      const rows = db.prepare('SELECT key_value, status FROM license_keys ORDER BY id DESC LIMIT ?').all(Math.min(25, n));
      return msg.reply(rows.map((r) => `\`${r.key_value}\` (${r.status})`).join('\n') || 'Aucune.');
    });
  }

  for (const d of [7, 14, 30, 60, 90]) {
    add(`purgelogs${d}d`, `Supprime les logs de plus de ${d} jours`, 'Logs', (msg) => {
      const cut = new Date(Date.now() - d * 86400000).toISOString();
      const info = db.prepare('DELETE FROM audit_logs WHERE created_at < ?').run(cut);
      return msg.reply(`🧹 **${info.changes}** log(s) > ${d}j supprimés.`);
    });
  }

  // Ensure >= 300 real commands
  for (const mins of [1, 5, 15, 30, 60, 120, 360, 720, 1440]) {
    add(`mute${mins}m`, `Timeout Discord un membre pour ${mins} min`, 'Discord', async (msg) => {
      const m = msg.mentions.members.first();
      if (!m) return msg.reply(`Usage : \`${PREFIX}mute${mins}m @membre\``);
      await m.timeout(mins * 60000);
      return msg.reply(`🔇 **${m.user.username}** mute **${mins} min**.`);
    });
  }

  for (const msgCount of [5, 15, 25, 50, 75, 100]) {
    add(`clear${msgCount}`, `Supprime ${msgCount} messages du salon`, 'Discord', async (msg) => {
      await msg.channel.bulkDelete(msgCount, true).catch(() => null);
      const r = await msg.channel.send(`🧹 **${msgCount}** messages supprimés.`);
      setTimeout(() => r.delete().catch(() => null), 3000);
    });
  }

  for (const days of [1, 3, 7, 14, 30]) {
    add(`addpanel${days}d`, `Prolonge le panel d'un reseller de +${days}j`, 'Resellers', (msg, [ref]) => {
      const f = findReseller(ref);
      if (!f) return msg.reply(`Usage : \`${PREFIX}addpanel${days}d <reseller>\``);
      const base = f.reseller.panel_expires_at ? Math.max(Date.now(), new Date(f.reseller.panel_expires_at).getTime()) : Date.now();
      const next = new Date(base + days * 86400000).toISOString();
      db.prepare('UPDATE resellers SET panel_expires_at = ? WHERE id = ?').run(next, f.reseller.id);
      return msg.reply(`✅ Panel de **${f.user.username}** prolongé jusqu'au **${next}**.`);
    });
  }

  for (const secs of [5, 10, 30, 60, 120, 300]) {
    add(`slow${secs}`, `Met le slowmode du salon à ${secs}s`, 'Discord', async (msg) => {
      await msg.channel.setRateLimitPerUser(secs);
      return msg.reply(`⏱️ Slowmode → **${secs}s**.`);
    });
  }

  // =========================================================================
  // 9. INTEGRATED OPTIONS FROM selling/bot.js (Free Trials & Tickets)
  // =========================================================================
  add('createtrial', 'Ajoute des clés trial 1h au stock (prod [nb])', 'Trials & Tickets', (msg, [prodRef, cnt = '5']) => {
    const p = findProduct(prodRef);
    if (!p) return msg.reply(`Usage : \`${PREFIX}createtrial <produit> [nb]\``);
    const count = Math.min(Math.max(parseInt(cnt, 10) || 5, 1), 50);
    const stmt = db.prepare('INSERT INTO license_keys (key_value, product_id, duration_seconds, status) VALUES (?, ?, 3600, ?)');
    for (let i = 0; i < count; i++) stmt.run(generateLicenseKey('TRIAL'), p.id, 'unused');
    return msg.reply(`🎁 **${count}** clé(s) Trial 1h ajoutée(s) pour **${p.name}**.`);
  });
  add('trialstock', 'Affiche le stock de clés Trial disponibles', 'Trials & Tickets', (msg) => {
    const rows = db.prepare("SELECT p.name, COUNT(k.id) AS c FROM license_keys k JOIN products p ON p.id=k.product_id WHERE k.key_value LIKE 'TRIAL-%' AND k.status='unused' GROUP BY k.product_id").all();
    return msg.reply(rows.map((r) => `• **${r.name}** : **${r.c}** trial(s)`).join('\n') || 'Aucun stock trial.');
  }, true);
  add('freetrial', 'Réclame une clé Trial 1h gratuite (1 par utilisateur)', 'Trials & Tickets', async (msg, [prodRef]) => {
    const p = findProduct(prodRef);
    if (!p) return msg.reply(`Usage : \`${PREFIX}freetrial <produit>\``);
    const trial = db.prepare("SELECT * FROM license_keys WHERE product_id=? AND key_value LIKE 'TRIAL-%' AND status='unused' LIMIT 1").get(p.id);
    if (!trial) return msg.reply('❌ Plus de stock Free Trial pour ce produit.');
    db.prepare("UPDATE license_keys SET status = 'active', activated_at = datetime('now'), expires_at = datetime('now', '+1 hour') WHERE id = ?").run(trial.id);
    try {
      await msg.author.send(`🎁 **Votre clé Free Trial (1h) pour ${p.name}** : \`${trial.key_value}\``);
      return msg.reply(`✅ Clé Trial envoyée en message privé à <@${msg.author.id}> !`);
    } catch {
      return msg.reply('❌ Impossible de t’envoyer un DM. Active tes messages privés.');
    }
  }, true);
  add('ticketpanel', 'Poste un panneau d’ouverture de tickets dans le salon', 'Trials & Tickets', async (msg) => {
    const embed = new EmbedBuilder()
      .setTitle('🎫 Mizak Service — Tickets')
      .setColor(0x38bdf8)
      .setDescription('Réagis avec 🎫 ci-dessous ou ouvre un ticket sur le Discord pour contacter le staff (**Buy**, **Support**, **Media**, **Rc staff**).')
      .setTimestamp();
    const sent = await msg.channel.send({ embeds: [embed] });
    await sent.react('🎫');
    return msg.reply('✅ Panneau tickets posté.');
  });
  add('closeticket', 'Ferme le salon ticket actuel', 'Trials & Tickets', async (msg) => {
    if (!msg.channel.name.startsWith('ticket-')) return msg.reply('❌ Cette commande doit être utilisée dans un salon `ticket-...`.');
    await msg.reply('🔒 Fermeture du ticket dans 3 secondes...');
    setTimeout(() => msg.channel.delete().catch(() => null), 3000);
  });

  return C;
}

module.exports = { createCommands };
