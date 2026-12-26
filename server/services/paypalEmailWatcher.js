const tls = require('node:tls');
const { db } = require('../db');
const { generateLicenseKey } = require('./crypto');
const { logAudit } = require('./audit');

function isImapConfigured() {
  const u = process.env.IMAP_USER;
  const p = process.env.IMAP_PASS;
  return Boolean(u && p && u !== 'CHANGE_ME' && p !== 'CHANGE_ME');
}

function fulfillPayPalOrder(orderId, ref) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!order || order.status === 'paid') return false;
  const plan = db.prepare('SELECT duration_seconds FROM product_plans WHERE id = ?').get(order.plan_id);
  const keyVal = generateLicenseKey('MZK');
  const kInfo = db.prepare(`
    INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, owner_user_id, status)
    VALUES (?, ?, ?, ?, ?, 'unused')
  `).run(keyVal, order.product_id, order.plan_id, plan ? plan.duration_seconds : null, order.user_id);
  db.prepare("UPDATE orders SET status = 'paid', provider_ref = ?, license_key_id = ? WHERE id = ?")
    .run(ref, Number(kInfo.lastInsertRowid), order.id);
  logAudit({ actorUserId: order.user_id, action: 'payment.paypal_ff_auto_fulfilled', targetType: 'order', targetId: order.id, metadata: { key: keyVal }, ip: 'imap-auto' });
  return true;
}

function runImapSession(host, port, user, pass) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host, port: Number(port || 993), rejectUnauthorized: true }, () => {
      let step = 0;
      let buf = '';
      const send = (cmd) => socket.write(`${cmd}\r\n`);

      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (step === 0 && buf.includes('* OK')) {
          step = 1;
          buf = '';
          send(`A1 LOGIN "${user}" "${pass}"`);
        } else if (step === 1 && buf.includes('A1 OK')) {
          step = 2;
          buf = '';
          send('A2 SELECT INBOX');
        } else if (step === 2 && buf.includes('A2 OK')) {
          step = 3;
          buf = '';
          send('A3 SEARCH UNSEEN TEXT "MZK-"');
        } else if (step === 3 && buf.includes('A3 OK')) {
          const m = buf.match(/\* SEARCH\s+([^\r\n]+)/);
          const ids = m ? m[1].trim().split(/\s+/).filter((x) => /^\d+$/.test(x)) : [];
          if (!ids.length) {
            send('A9 LOGOUT');
            return resolve();
          }
          step = 4;
          buf = '';
          send(`A4 FETCH ${ids.slice(-10).join(',')} (BODY[TEXT])`);
        } else if (step === 4 && buf.includes('A4 OK')) {
          // Parse MZK-<order_id> and verify amount in EUR
          const matches = [...buf.matchAll(/MZK-(\d+)/gi)];
          for (const mt of matches) {
            const orderId = Number(mt[1]);
            const o = db.prepare("SELECT * FROM orders WHERE id = ? AND status = 'pending'").get(orderId);
            if (!o) continue;
            const eurStr = (o.amount_cents / 100).toFixed(2).replace('.', '[.,]');
            const hasAmount = new RegExp(`${eurStr}\\s*(?:EUR|€)`, 'i').test(buf);
            const hasPaypal = /paypal/i.test(buf);
            if (hasPaypal && hasAmount) {
              fulfillPayPalOrder(orderId, `FF-AUTO:MZK-${orderId}`);
            }
          }
          send('A9 LOGOUT');
          resolve();
        } else if (/A\d+ (?:NO|BAD)/.test(buf)) {
          socket.destroy();
          resolve();
        }
      });
    });
    socket.on('error', () => resolve());
    socket.setTimeout(12000, () => { socket.destroy(); resolve(); });
  });
}

function startPayPalEmailWatcher() {
  if (!isImapConfigured()) {
    console.log('[paypal-ff] IMAP_USER/IMAP_PASS non configurés — validation manuelle active (1 clic Admin/Discord).');
    return;
  }
  console.log(`[paypal-ff] Surveillance IMAP active sur ${process.env.IMAP_USER} (toutes les 30s).`);
  setInterval(() => {
    runImapSession(process.env.IMAP_HOST || 'imap.gmail.com', process.env.IMAP_PORT || 993, process.env.IMAP_USER, process.env.IMAP_PASS);
  }, 30_000);
}

module.exports = { startPayPalEmailWatcher };
