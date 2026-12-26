const { db } = require('../db');

const PRICE_CACHE = { data: null, ts: 0 };

async function getEurPrices() {
  if (PRICE_CACHE.data && Date.now() - PRICE_CACHE.ts < 120_000) {
    return PRICE_CACHE.data;
  }
  const res = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,litecoin,ethereum&vs_currencies=eur',
    { signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error('Impossible de récupérer le taux EUR en direct.');
  const json = await res.json();
  const prices = {
    BTC: Number(json?.bitcoin?.eur || 0),
    LTC: Number(json?.litecoin?.eur || 0),
    ETH: Number(json?.ethereum?.eur || 0),
  };
  PRICE_CACHE.data = prices;
  PRICE_CACHE.ts = Date.now();
  return prices;
}

async function verifyEsploraTx(baseUrl, txid, targetAddress) {
  const res = await fetch(`${baseUrl}/api/tx/${encodeURIComponent(txid)}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return { found: false };
  const tx = await res.json();
  let sats = 0;
  for (const out of tx.vout || []) {
    if (out.scriptpubkey_address === targetAddress) {
      sats += Number(out.value || 0);
    }
  }
  return {
    found: true,
    confirmed: Boolean(tx.status?.confirmed),
    amountCoin: sats / 1e8,
  };
}

async function verifyEthTx(txid, targetAddress) {
  const rpcUrl = process.env.ETH_RPC_URL || 'https://eth.llamarpc.com';
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionByHash', params: [txid] }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return { found: false };
  const { result: tx } = await res.json();
  if (!tx) return { found: false };
  if (String(tx.to || '').toLowerCase() !== targetAddress.toLowerCase()) {
    return { found: true, amountCoin: 0, wrongAddress: true };
  }
  const wei = BigInt(tx.value || '0x0');
  const amountEth = Number(wei) / 1e18;
  return {
    found: true,
    confirmed: Boolean(tx.blockNumber),
    amountCoin: amountEth,
  };
}

async function verifyExodusTx({ coin, txid, expectedEur }) {
  const cleanCoin = String(coin || '').toUpperCase();
  const cleanTxid = String(txid || '').trim();
  const wallets = {
    LTC: process.env.CRYPTO_WALLET_LTC || '',
    BTC: process.env.CRYPTO_WALLET_BTC || '',
    ETH: process.env.CRYPTO_WALLET_ETH || '',
  };
  const target = wallets[cleanCoin];
  if (!target) return { verified: false, reason: `Wallet ${cleanCoin} non configuré.` };

  // Prevent replay attack: same TXID cannot pay two different orders
  const alreadyUsed = db.prepare("SELECT id FROM orders WHERE status = 'paid' AND provider_ref = ?").get(`${cleanCoin}:${cleanTxid}`);
  if (alreadyUsed) {
    return { verified: false, fatal: true, reason: 'Ce TXID a déjà été utilisé pour une autre commande.' };
  }

  let info = { found: false, amountCoin: 0 };
  if (cleanCoin === 'BTC') {
    info = await verifyEsploraTx('https://mempool.space', cleanTxid, target);
  } else if (cleanCoin === 'LTC') {
    info = await verifyEsploraTx('https://litecoinspace.org', cleanTxid, target);
  } else if (cleanCoin === 'ETH') {
    info = await verifyEthTx(cleanTxid, target);
  }

  if (!info.found) {
    return { verified: false, pending: true, reason: 'Transaction pas encore visible sur la blockchain. Vérification auto en cours...' };
  }
  if (info.wrongAddress || info.amountCoin <= 0) {
    return { verified: false, fatal: true, reason: `Aucun transfert vers notre adresse ${cleanCoin} détecté dans ce TXID.` };
  }

  const prices = await getEurPrices();
  const eurValue = info.amountCoin * (prices[cleanCoin] || 0);
  // Allow 5% tolerance for network/exchange rate fluctuations
  if (eurValue < expectedEur * 0.95) {
    return {
      verified: false,
      fatal: true,
      reason: `Montant insuffisant (${eurValue.toFixed(2)} € reçus pour ${expectedEur.toFixed(2)} € attendus).`,
    };
  }

  return { verified: true, eurValue, amountCoin: info.amountCoin, confirmed: info.confirmed };
}

module.exports = { verifyExodusTx, getEurPrices };
