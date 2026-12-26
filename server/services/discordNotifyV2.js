const fs = require('node:fs');
const path = require('node:path');

const API_BASE = 'https://discord.com/api/v10';
const ACCENT_COLOR = 0x00AEFF;
const BANNER_PATH = path.resolve(__dirname, '../../public/assets/mizak-banner.png');
const BANNER_NAME = 'mizak-banner.png';

function buildV2Payload(markdown) {
  const hasBanner = fs.existsSync(BANNER_PATH);
  const container = {
    type: 17, // Container (Components V2)
    accent_color: ACCENT_COLOR,
    components: [
      { type: 14, divider: false, spacing: 1 },
      { type: 10, content: String(markdown).slice(0, 4000) },
    ],
  };
  if (hasBanner) {
    container.components.push(
      { type: 14, divider: true, spacing: 1 },
      { type: 12, items: [{ media: { url: `attachment://${BANNER_NAME}` } }] }
    );
  }
  return {
    payload: {
      flags: 1 << 15, // IS_COMPONENTS_V2
      components: [container],
      attachments: hasBanner ? [{ id: 0, filename: BANNER_NAME }] : [],
    },
    bannerBuf: hasBanner ? fs.readFileSync(BANNER_PATH) : null,
  };
}

async function postV2ToChannel(channelId, markdown) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !channelId || token === 'CHANGE_ME') return false;

  const { payload, bannerBuf } = buildV2Payload(markdown);
  const form = new FormData();
  form.append('payload_json', JSON.stringify(payload));
  if (bannerBuf) {
    form.append('files[0]', new Blob([bannerBuf], { type: 'image/png' }), BANNER_NAME);
  }

  const res = await fetch(`${API_BASE}/channels/${channelId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bot ${token}` },
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`[discordNotifyV2] Erreur envoi salon ${channelId} (${res.status}):`, errText);
    return false;
  }
  return true;
}

async function sendV2Dm(discordId, markdown) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !discordId || token === 'CHANGE_ME') return false;

  const chRes = await fetch(`${API_BASE}/users/@me/channels`, {
    method: 'POST',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient_id: String(discordId) }),
  });
  if (!chRes.ok) {
    const errText = await chRes.text().catch(() => '');
    console.error(`[discordNotifyV2] Erreur ouverture DM ${discordId} (${chRes.status}):`, errText);
    return false;
  }
  const ch = await chRes.json();
  return postV2ToChannel(ch.id, markdown);
}

async function sendPurchaseReceiptV2({ discordId, username, orderId, productName, planLabel, amountEur, keyValue }) {
  const baseUrl = (process.env.PUBLIC_URL || process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
  const md = [
    `## ✅ Merci pour votre achat, ${username} !`,
    `Votre commande **#${orderId}** sur **Mizak Service** a été validée.`,
    '',
    `• **Produit :** ${productName}${planLabel ? ` (${planLabel})` : ''}`,
    `• **Montant :** ${Number(amountEur).toFixed(2)} €`,
    `• **Votre clé de licence :** \`${keyValue}\``,
    '',
    `Activez votre clé sur ${baseUrl}/account/ ou directement dans le loader.`,
  ].join('\n');

  if (discordId) {
    return sendV2Dm(discordId, md).catch((err) => {
      console.error('[discordNotifyV2] Exception sendV2Dm:', err.message);
      return false;
    });
  }
  return false;
}

module.exports = {
  buildV2Payload,
  postV2ToChannel,
  sendV2Dm,
  sendPurchaseReceiptV2,
};
