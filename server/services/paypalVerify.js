const { db } = require('../db');

function getPayPalBaseUrl() {
  return process.env.PAYPAL_MODE === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

function isPayPalConfigured() {
  const id = process.env.PAYPAL_CLIENT_ID;
  const sec = process.env.PAYPAL_CLIENT_SECRET;
  return Boolean(id && sec && id !== 'CHANGE_ME' && sec !== 'CHANGE_ME');
}

async function getPayPalAccessToken() {
  if (!isPayPalConfigured()) {
    throw new Error('PayPal API non configurée (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET manquants dans .env).');
  }
  const auth = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${getPayPalBaseUrl()}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error('Échec authentification PayPal API.');
  const data = await res.json();
  return data.access_token;
}

async function createPayPalCheckoutOrder({ orderId, amountEur, returnUrl, cancelUrl }) {
  const token = await getPayPalAccessToken();
  const res = await fetch(`${getPayPalBaseUrl()}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          custom_id: String(orderId),
          description: `Mizak Service — Commande #${orderId}`,
          amount: { currency_code: 'EUR', value: Number(amountEur).toFixed(2) },
        },
      ],
      application_context: {
        brand_name: 'Mizak Service',
        user_action: 'PAY_NOW',
        return_url: returnUrl,
        cancel_url: cancelUrl,
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Erreur création commande PayPal: ${err}`);
  }
  const data = await res.json();
  const approveLink = (data.links || []).find((l) => l.rel === 'approve')?.href || null;
  return { paypalOrderId: data.id, approveUrl: approveLink };
}

async function verifyPayPalPayment({ paypalId, expectedEur }) {
  const cleanId = String(paypalId || '').trim();
  if (!cleanId) return { verified: false, reason: 'ID PayPal requis.' };

  const alreadyUsed = db.prepare("SELECT id FROM orders WHERE status = 'paid' AND provider_ref = ?").get(`PAYPAL:${cleanId}`);
  if (alreadyUsed) {
    return { verified: false, fatal: true, reason: 'Cet ID PayPal a déjà été utilisé pour une autre commande.' };
  }

  const token = await getPayPalAccessToken();
  const base = getPayPalBaseUrl();

  // 1. Check Checkout Order v2
  let res = await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(cleanId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });

  if (res.ok) {
    let order = await res.json();
    if (order.status === 'APPROVED') {
      const capRes = await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(cleanId)}/capture`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (capRes.ok) order = await capRes.json();
    }

    if (order.status !== 'COMPLETED') {
      return { verified: false, pending: true, reason: `Statut PayPal actuel : ${order.status}` };
    }

    const unit = order.purchase_units?.[0];
    const paidEur = Number(unit?.amount?.value || unit?.payments?.captures?.[0]?.amount?.value || 0);
    if (paidEur < expectedEur * 0.98) {
      return { verified: false, fatal: true, reason: `Montant PayPal insuffisant (${paidEur.toFixed(2)} € reçus pour ${expectedEur.toFixed(2)} €).` };
    }
    return { verified: true, paidEur, paypalId: cleanId };
  }

  // 2. Fallback: Check Capture / Transaction ID directly
  res = await fetch(`${base}/v2/payments/captures/${encodeURIComponent(cleanId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10000),
  });
  if (res.ok) {
    const cap = await res.json();
    if (cap.status !== 'COMPLETED') {
      return { verified: false, pending: true, reason: `Capture PayPal : ${cap.status}` };
    }
    const paidEur = Number(cap.amount?.value || 0);
    if (paidEur < expectedEur * 0.98) {
      return { verified: false, fatal: true, reason: `Montant insuffisant (${paidEur.toFixed(2)} €).` };
    }
    return { verified: true, paidEur, paypalId: cleanId };
  }

  return { verified: false, reason: 'Transaction ou commande PayPal introuvable.' };
}

module.exports = {
  isPayPalConfigured,
  createPayPalCheckoutOrder,
  verifyPayPalPayment,
};
