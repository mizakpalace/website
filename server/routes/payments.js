const crypto = require('node:crypto');
const express = require('express');
const { db } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { generateLicenseKey, safeCompare } = require('../services/crypto');
const { verifyExodusTx } = require('../services/cryptoVerify');
const { isPayPalConfigured, createPayPalCheckoutOrder, verifyPayPalPayment } = require('../services/paypalVerify');
const { sendMail } = require('../services/mailer');
const { postV2ToChannel, sendPurchaseReceiptV2 } = require('../services/discordNotifyV2');
const { logAudit, getClientIp } = require('../services/audit');

async function notifyDiscordOrder(text) {
  const channelId = process.env.DISCORD_ORDERS_CHANNEL_ID || process.env.DISCORD_ANNOUNCE_CHANNEL_ID;
  if (!channelId) return;
  await postV2ToChannel(channelId, text).catch(() => {});
}

const router = express.Router();

// Helper: fulfill an order ONLY after verified webhook confirmation
function fulfillOrder(orderId, providerRef, ip) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!order) return null;
  if (order.status === 'paid' && order.license_key_id) {
    return order; // idempotent
  }

  const plan = db.prepare('SELECT * FROM product_plans WHERE id = ?').get(order.plan_id);
  const keyVal = generateLicenseKey('MZK');
  const keyInfo = db.prepare(`
    INSERT INTO license_keys (key_value, product_id, plan_id, duration_seconds, owner_user_id, status)
    VALUES (?, ?, ?, ?, ?, 'unused')
  `).run(keyVal, order.product_id, order.plan_id, plan ? plan.duration_seconds : null, order.user_id);

  db.prepare(`
    UPDATE orders SET status = 'paid', provider_ref = ?, license_key_id = ? WHERE id = ?
  `).run(String(providerRef || ''), Number(keyInfo.lastInsertRowid), order.id);

  logAudit({
    actorUserId: order.user_id,
    action: 'payment.webhook_fulfilled',
    targetType: 'order',
    targetId: order.id,
    metadata: { provider: order.provider, provider_ref: providerRef, license_key_id: Number(keyInfo.lastInsertRowid) },
    ip,
  });

  const userRow = db.prepare('SELECT username, discord_id FROM users WHERE id = ?').get(order.user_id);
  const prodRow = db.prepare('SELECT name FROM products WHERE id = ?').get(order.product_id);
  if (userRow?.discord_id) {
    sendPurchaseReceiptV2({
      discordId: userRow.discord_id,
      username: userRow.username,
      orderId: order.id,
      productName: prodRow?.name || 'Mizak Product',
      planLabel: plan?.label || '',
      amountEur: order.amount_cents / 100,
      keyValue: keyVal,
    }).catch(() => {});
  }

  return { order_id: order.id, key_value: keyVal };
}

// Public catalog for cart & checkout
router.get('/catalog', (_req, res) => {
  const products = db.prepare('SELECT id, slug, name, category, description, image_url, status FROM products WHERE is_hidden = 0 ORDER BY name ASC').all();
  const planStmt = db.prepare('SELECT id, label, duration_seconds, price_cents FROM product_plans WHERE product_id = ? AND is_active = 1 ORDER BY price_cents ASC');
  res.json({ products: products.map((p) => ({ ...p, plans: planStmt.all(p.id) })) });
});

// Validate a discount coupon
router.post('/validate-coupon', (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? AND is_active = 1').get(code);
  if (!coupon) return res.status(404).json({ error: 'Coupon invalide ou inactif.' });
  if (coupon.max_uses && coupon.uses_count >= coupon.max_uses) return res.status(403).json({ error: 'Coupon expiré (limite atteinte).' });
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) return res.status(403).json({ error: 'Coupon expiré.' });
  res.json({ valid: true, code: coupon.code, discount_type: coupon.discount_type, discount_value: coupon.discount_value });
});

// Create a pending checkout order (never generates a key!)
router.post('/create-checkout', requireAuth, async (req, res) => {
  let productId = req.body?.product_id ? Number(req.body.product_id) : null;
  let planId = req.body?.plan_id ? Number(req.body.plan_id) : null;
  const slug = req.body?.slug ? String(req.body.slug).trim() : null;
  const productName = req.body?.product_name ? String(req.body.product_name).trim() : null;
  const planLabel = req.body?.plan_label ? String(req.body.plan_label).trim() : 'Standard';
  const fallbackPriceCents = Number(req.body?.price_cents || 1000);
  const provider = String(req.body?.provider || '').toLowerCase();
  const couponCode = req.body?.coupon_code ? String(req.body.coupon_code).trim().toUpperCase() : null;

  if (!['stripe', 'paypal', 'crypto'].includes(provider)) {
    return res.status(400).json({ error: 'Prestataire invalide (stripe, paypal, crypto).' });
  }

  // Auto-resolve or register static storefront product/plan into SQLite
  if (!productId && slug) {
    let prod = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    if (!prod) {
      const pInfo = db.prepare('INSERT INTO products (slug, name, category) VALUES (?, ?, ?)').run(slug, productName || slug, 'Shop');
      prod = { id: Number(pInfo.lastInsertRowid) };
    }
    productId = prod.id;
  }

  let plan = planId
    ? db.prepare('SELECT * FROM product_plans WHERE id = ? AND product_id = ? AND is_active = 1').get(planId, productId)
    : null;

  if (!plan && productId) {
    plan = db.prepare('SELECT * FROM product_plans WHERE product_id = ? AND label = ? LIMIT 1').get(productId, planLabel);
    if (!plan) {
      const plInfo = db.prepare('INSERT INTO product_plans (product_id, label, duration_seconds, price_cents) VALUES (?, ?, ?, ?)').run(
        productId, planLabel, 604800, Math.max(100, fallbackPriceCents)
      );
      plan = db.prepare('SELECT * FROM product_plans WHERE id = ?').get(Number(plInfo.lastInsertRowid));
    }
    planId = plan.id;
  }

  if (!plan) return res.status(404).json({ error: 'Offre introuvable.' });

  let finalCents = plan.price_cents;
  if (couponCode) {
    const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? AND is_active = 1').get(couponCode);
    if (coupon && (!coupon.max_uses || coupon.uses_count < coupon.max_uses)) {
      finalCents = coupon.discount_type === 'percent'
        ? Math.max(0, Math.round(finalCents * (1 - coupon.discount_value / 100)))
        : Math.max(0, finalCents - coupon.discount_value);
      db.prepare('UPDATE coupons SET uses_count = uses_count + 1 WHERE id = ?').run(coupon.id);
    }
  }

  const info = db.prepare(`
    INSERT INTO orders (user_id, product_id, plan_id, amount_cents, currency, provider, status)
    VALUES (?, ?, ?, ?, 'EUR', ?, 'pending')
  `).run(req.user.id, productId, planId, finalCents, provider);

  const orderId = Number(info.lastInsertRowid);
  const cryptoCoin = String(req.body?.crypto_coin || 'LTC').toUpperCase();
  const wallets = {
    LTC: process.env.CRYPTO_WALLET_LTC || '',
    BTC: process.env.CRYPTO_WALLET_BTC || '',
    ETH: process.env.CRYPTO_WALLET_ETH || '',
  };
  const walletAddress = provider === 'crypto' ? (wallets[cryptoCoin] || wallets.LTC) : null;

  let paypalApproveUrl = null;
  let paypalOrderId = null;
  const cmsPaypalMe = db.prepare("SELECT value FROM site_settings WHERE key = 'cms_paypal_me'").get()?.value;
  const paypalMeBase = (cmsPaypalMe || process.env.PAYPAL_ME_URL || '').replace(/\/+$/, '');
  const paypalNote = `MZK-${orderId}`;
  const paypalMeLink = (provider === 'paypal' && paypalMeBase && !paypalMeBase.includes('CHANGE_ME'))
    ? `${paypalMeBase}/${(finalCents / 100).toFixed(2)}EUR`
    : null;

  if (provider === 'paypal' && isPayPalConfigured()) {
    try {
      const base = process.env.APP_URL || 'http://localhost:3000';
      const pp = await createPayPalCheckoutOrder({
        orderId,
        amountEur: finalCents / 100,
        returnUrl: `${base}/cart/?paypal_ok=1&order_id=${orderId}`,
        cancelUrl: `${base}/cart/?paypal_cancel=1`,
      });
      paypalApproveUrl = pp.approveUrl;
      paypalOrderId = pp.paypalOrderId;
      if (paypalOrderId) {
        db.prepare('UPDATE orders SET provider_ref = ? WHERE id = ?').run(`PAYPAL:${paypalOrderId}`, orderId);
      }
    } catch (err) {
      console.error('[paypal]', err.message);
    }
  }

  logAudit({ actorUserId: req.user.id, action: 'payment.checkout_created', targetType: 'order', targetId: orderId, metadata: { provider, cryptoCoin: provider === 'crypto' ? cryptoCoin : null, paypalOrderId, amount_cents: finalCents, couponCode }, ip: getClientIp(req) });

  res.status(201).json({
    order_id: orderId,
    provider,
    crypto_coin: provider === 'crypto' ? cryptoCoin : null,
    wallet_address: walletAddress,
    paypal_approve_url: paypalApproveUrl,
    paypal_order_id: paypalOrderId,
    paypal_me: paypalMeLink,
    paypal_note: provider === 'paypal' ? paypalNote : null,
    amount_cents: finalCents,
    currency: 'EUR',
    status: 'pending',
    note: provider === 'crypto'
      ? `Envoyez ${(finalCents / 100).toFixed(2)} € en ${cryptoCoin} à l’adresse ci-dessous puis soumettez votre TXID.`
      : (provider === 'paypal'
        ? `Envoyez ${(finalCents / 100).toFixed(2)} € en Envoi entre proches (F&F) avec la note "${paypalNote}" puis soumettez votre ID/pseudo.`
        : 'La clé sera générée uniquement après confirmation du paiement.'),
  });
});

// Submit PayPal Friends & Family reference (never generates key automatically)
router.post('/submit-paypal-ff', requireAuth, (req, res) => {
  const orderId = Number(req.body?.order_id);
  const ffRef = String(req.body?.ff_ref || '').trim();
  if (!orderId || ffRef.length < 3 || ffRef.length > 140) {
    return res.status(400).json({ error: 'Référence ou pseudo PayPal invalide.' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable.' });

  db.prepare('UPDATE orders SET provider_ref = ? WHERE id = ?').run(`FF:${ffRef}`, order.id);
  logAudit({ actorUserId: req.user.id, action: 'payment.paypal_ff_submitted', targetType: 'order', targetId: order.id, metadata: { ffRef }, ip: getClientIp(req) });
  sendMail({
    to: process.env.ADMIN_NOTIFY_EMAIL,
    subject: `[Mizak Service] Nouvelle confirmation PayPal F&F (#${order.id})`,
    text: `Commande #${order.id}\nClient: ${req.user.username}\nMontant: ${(order.amount_cents / 100).toFixed(2)} EUR\nPreuve F&F: ${ffRef}\n\nValidez dans Admin -> Commandes ou avec m!markpaid ${order.id}`,
  }).catch(() => {});
  notifyDiscordOrder(`💳 **Nouvelle preuve PayPal F&F (#${order.id})**\n• Client : **${req.user.username}**\n• Montant : **${(order.amount_cents / 100).toFixed(2)} €**\n• Preuve : \`${ffRef}\`\n👉 Valider avec \`m!markpaid ${order.id}\``);
  res.json({ ok: true, message: `Preuve PayPal F&F enregistrée sur #${order.id}. Ouvrez un ticket / groupe sur Discord (discord.gg/mizak) pour validation.` });
});

// Verify a PayPal Order ID or Transaction ID via PayPal REST API v2
router.post('/verify-paypal', requireAuth, async (req, res) => {
  const orderId = Number(req.body?.order_id);
  const paypalId = String(req.body?.paypal_id || '').trim();
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
  if (order.status === 'paid' && order.license_key_id) {
    const k = db.prepare('SELECT key_value FROM license_keys WHERE id = ?').get(order.license_key_id);
    return res.json({ ok: true, paid: true, key_value: k?.key_value, message: `Commande #${order.id} déjà validée !` });
  }

  const targetPaypalId = paypalId || (String(order.provider_ref || '').startsWith('PAYPAL:') ? String(order.provider_ref).slice(7) : '');
  if (!targetPaypalId) return res.status(400).json({ error: 'ID de transaction / commande PayPal requis.' });

  try {
    const check = await verifyPayPalPayment({ paypalId: targetPaypalId, expectedEur: order.amount_cents / 100 });
    if (check.verified) {
      const fulfilled = fulfillOrder(order.id, `PAYPAL:${check.paypalId}`, getClientIp(req));
      return res.json({
        ok: true,
        paid: true,
        key_value: fulfilled?.key_value,
        message: `Paiement PayPal vérifié (${check.paidEur.toFixed(2)} €) ! Votre clé : ${fulfilled?.key_value}`,
      });
    }
    if (check.fatal) return res.status(400).json({ error: check.reason });
    return res.json({ ok: true, paid: false, pending: true, message: check.reason });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Submit crypto transaction hash (TXID) -> automatic blockchain verification & instant key delivery
router.post('/submit-tx', requireAuth, async (req, res) => {
  const orderId = Number(req.body?.order_id);
  const coin = String(req.body?.coin || 'LTC').toUpperCase();
  const txid = String(req.body?.txid || '').trim();
  if (!orderId || txid.length < 10 || txid.length > 140) {
    return res.status(400).json({ error: 'ID de commande ou TXID invalide.' });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, req.user.id);
  if (!order) return res.status(404).json({ error: 'Commande introuvable.' });
  if (order.status === 'paid' && order.license_key_id) {
    const k = db.prepare('SELECT key_value FROM license_keys WHERE id = ?').get(order.license_key_id);
    return res.json({ ok: true, paid: true, key_value: k?.key_value, message: `Commande #${order.id} déjà validée !` });
  }

  const ref = `${coin}:${txid}`;
  db.prepare('UPDATE orders SET provider_ref = ? WHERE id = ?').run(ref, order.id);
  logAudit({ actorUserId: req.user.id, action: 'payment.crypto_tx_submitted', targetType: 'order', targetId: order.id, metadata: { coin, txid }, ip: getClientIp(req) });

  try {
    const check = await verifyExodusTx({ coin, txid, expectedEur: order.amount_cents / 100 });
    if (check.verified) {
      const fulfilled = fulfillOrder(order.id, ref, getClientIp(req));
      return res.json({
        ok: true,
        paid: true,
        key_value: fulfilled?.key_value,
        message: `Paiement confirmé automatiquement (${check.eurValue.toFixed(2)} € en ${coin}) ! Votre clé : ${fulfilled?.key_value}`,
      });
    }
    if (check.fatal) {
      return res.status(400).json({ error: check.reason });
    }
    return res.json({
      ok: true,
      paid: false,
      pending: true,
      message: `${check.reason} (vérification automatique toutes les 30s)`,
    });
  } catch (err) {
    return res.json({
      ok: true,
      paid: false,
      pending: true,
      message: 'TXID enregistré. Vérification automatique sur la blockchain en cours...',
    });
  }
});

// Background auto-verifier every 30s for pending Exodus crypto orders with a submitted TXID
setInterval(async () => {
  try {
    const pending = db.prepare("SELECT * FROM orders WHERE provider = 'crypto' AND status = 'pending' AND provider_ref LIKE '%:%'").all();
    for (const o of pending) {
      const [coin, ...rest] = String(o.provider_ref).split(':');
      const txid = rest.join(':');
      if (!coin || !txid) continue;
      const check = await verifyExodusTx({ coin, txid, expectedEur: o.amount_cents / 100 }).catch(() => null);
      if (check?.verified) {
        fulfillOrder(o.id, o.provider_ref, 'blockchain-auto');
      }
    }
  } catch {
    // ignore transient network errors
  }
}, 30_000);

// Stripe signed webhook
router.post('/webhook/stripe', (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sigHeader = String(req.headers['stripe-signature'] || '');
  if (!secret || !sigHeader) return res.status(400).json({ error: 'Signature Stripe manquante.' });

  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const parts = Object.fromEntries(sigHeader.split(',').map((kv) => kv.split('=')));
  if (!parts.t || !parts.v1) return res.status(400).json({ error: 'Format stripe-signature invalide.' });

  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  if (!safeCompare(expected, parts.v1)) return res.status(401).json({ error: 'Signature Stripe invalide.' });

  const event = req.body;
  if (event?.type === 'checkout.session.completed' && event?.data?.object?.metadata?.order_id) {
    fulfillOrder(event.data.object.metadata.order_id, event.data.object.id, getClientIp(req));
  }
  res.json({ received: true });
});

// PayPal signed webhook (expects server-side verification secret/HMAC or PayPal API verification)
router.post('/webhook/paypal', (req, res) => {
  const webhookSecret = process.env.PAYPAL_WEBHOOK_ID;
  const sigHeader = String(req.headers['paypal-transmission-sig'] || '');
  if (!webhookSecret || !sigHeader) return res.status(400).json({ error: 'Signature PayPal manquante.' });

  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  if (!safeCompare(expected, sigHeader)) return res.status(401).json({ error: 'Signature PayPal invalide.' });

  const event = req.body;
  if (event?.event_type === 'CHECKOUT.ORDER.APPROVED' || event?.event_type === 'PAYMENT.CAPTURE.COMPLETED') {
    const orderId = event?.resource?.custom_id;
    if (orderId) fulfillOrder(orderId, event.resource.id, getClientIp(req));
  }
  res.json({ received: true });
});

// Crypto HMAC-signed webhook (compatible with NOWPayments / CoinPayments / generic IPN)
router.post('/webhook/crypto', (req, res) => {
  const secret = process.env.CRYPTO_WEBHOOK_SECRET;
  const headerName = String(process.env.CRYPTO_WEBHOOK_HEADER || 'x-nowpayments-sig').toLowerCase();
  const sigHeader = String(req.headers[headerName] || '');
  if (!secret || !sigHeader) return res.status(400).json({ error: 'Signature crypto manquante.' });

  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  if (!safeCompare(expected, sigHeader)) return res.status(401).json({ error: 'Signature crypto invalide.' });

  const payload = req.body || {};
  if ((payload.payment_status === 'finished' || payload.status === 'paid') && payload.order_id) {
    fulfillOrder(payload.order_id, payload.payment_id || payload.tx_id, getClientIp(req));
  }
  res.json({ received: true });
});

module.exports = router;
