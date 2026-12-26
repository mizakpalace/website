# Configuration du Bot Discord OTP — Mizak Service

## 1. Créer le bot Discord
1. Va sur le portail développeur Discord : https://discord.com/developers/applications
2. Clique sur **New Application**, nomme-la `Mizak Service OTP` puis crée-la.
3. Dans le menu de gauche, ouvre **Bot** → clique sur **Reset Token** → copie le token.
4. Colle ce token dans ton fichier `.env` :
   ```env
   DISCORD_BOT_TOKEN=ton_token_ici
   DISCORD_SERVER_INVITE=https://discord.gg/ton_lien
   ```

## 2. Inviter le bot sur ton serveur Discord
1. Va dans **OAuth2 → URL Generator**.
2. Coche le scope `bot` (aucune permission administrateur nécessaire).
3. Ouvre l’URL générée et ajoute le bot à ton serveur **Mizak Service**.

## 3. Ce que doivent faire tes utilisateurs
Pour recevoir les codes OTP (inscription, connexion, changement d’ID Discord) :
1. **Rejoindre le serveur Discord Mizak Service**.
2. **Autoriser les messages privés** : Paramètres du serveur → *Paramètres de confidentialité* → activer **Messages privés**.
3. Récupérer son **ID Discord** (Paramètres utilisateur → Avancé → Mode développeur → clic droit sur son pseudo → *Copier l’identifiant*).

> Si un utilisateur n’a pas rejoint le serveur ou bloque ses DMs, l’API renvoie un message d’erreur clair (`DISCORD_DM_CLOSED` / `DISCORD_DM_FAILED`).
