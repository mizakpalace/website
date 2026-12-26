require('dotenv').config();
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const { createCommands } = require('./bot-commands');
const { logAudit } = require('./services/audit');

const PREFIX = process.env.DISCORD_BOT_PREFIX || 'm!';
const COMMANDS = createCommands(PREFIX);

function isAuthorizedAdmin(message) {
  const allowList = String(process.env.DISCORD_ADMIN_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowList.length > 0) {
    return allowList.includes(message.author.id);
  }
  return Boolean(message.member?.permissions?.has('Administrator'));
}

function startDiscordBot() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || token === 'CHANGE_ME') {
    console.log(`[bot] DISCORD_BOT_TOKEN non défini dans .env — ${COMMANDS.size} commandes prêtes (bot en attente du token).`);
    return null;
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.GuildMembers,
    ],
    partials: [Partials.Channel],
  });

  client.once('ready', () => {
    console.log(`[bot] Connecté en tant que ${client.user.tag} | Préfixe: ${PREFIX} | ${COMMANDS.size} commandes actives`);
    client.user.setPresence({
      activities: [{ name: `Mizak Service | ${PREFIX}help (${COMMANDS.size} cmds)` }],
      status: 'online',
    });
  });

  client.on('messageCreate', async (message) => {
    if (message.author.bot || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const cmdName = (args.shift() || '').toLowerCase();
    const cmd = COMMANDS.get(cmdName);
    if (!cmd) return;

    if (!cmd.isPublic && !isAuthorizedAdmin(message)) {
      logAudit({ action: 'bot.unauthorized', targetType: 'discord', targetId: message.author.id, metadata: { cmd: cmdName } });
      return message.reply('⛔ Accès refusé : vous n’êtes pas autorisé (`DISCORD_ADMIN_IDS` ou Administrateur requis).');
    }

    try {
      await cmd.handler(message, args);
    } catch (err) {
      await message.reply(`❌ Erreur : ${err.message}`).catch(() => null);
    }
  });

  client.login(token).catch((err) => console.error('[bot] Erreur connexion Discord:', err.message));
  return client;
}

if (require.main === module) {
  startDiscordBot();
}

module.exports = { startDiscordBot, COMMANDS };
