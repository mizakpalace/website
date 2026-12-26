# Mizak Service — Système de Clés (HWID & IP)

Ce document explique le fonctionnement du système de licences de **Mizak Service** (implémenté dans [loader.js](file:///c:/Users/twitc/Desktop/newwebsite/Website/server/routes/loader.js)) et comment vérifier/activer une clé avec liaison **HWID** et suivi **IP**.

---

## 1. Principe de fonctionnement (HWID + IP)

### Liaison du HWID au compte (`users.hwid` & `users.last_ip`)
À chaque appel authentifié sur `/api/loader/*` (`login`, `products`, `activate`, `check-license`, `request-token`, `profile`) :
1. Le client envoie `username`, `password` et `hwid` (dans le body JSON ou via les headers `x-username`, `x-password`, `x-hwid`).
2. Si le compte n'a pas encore de HWID (`user.hwid == null`), le serveur **lie automatiquement ce HWID** et enregistre l'IP du client (`last_ip`).
3. Si le compte possède déjà un HWID différent, le serveur bloque la requête avec **`403 Forbidden`** (`"HWID différent de celui enregistré. Demandez un reset HWID."`) et journalise l'événement (`loader.hwid_mismatch`).

### Liaison sur la clé (`license_keys.hwid` & `license_keys.last_ip`)
Lorsqu'une clé est activée via `POST /api/loader/activate` :
- Statuts possibles d'une clé : `unused`, `active`, `expired`, `banned`, `blacklisted`.
- La durée (`duration_seconds`) **démarre uniquement au moment de l'activation** (`activated_at` → `expires_at`, ou `null` pour une clé *Lifetime*).
- La clé est liée à `owner_user_id`, `hwid` et `last_ip`.

---

## 2. Endpoints de gestion des clés

URL de base : `http://localhost:3000` (en local) ou `https://TON-DOMAINE` (en production).  
Rate limit sur `/api/loader/*` : **60 requêtes / minute**.

### A. Connexion (`POST /api/loader/login`)
Vérifie les identifiants, lie/vérifie le `hwid` et enregistre l'IP dans `login_history`.

```json
POST /api/loader/login
Content-Type: application/json

{
  "username": "MonPseudo",
  "password": "MonMotDePasse",
  "hwid": "HWID-UNIQUE-MACHINE"
}
```

- **Réponse sans 2FA Discord** :
```json
{
  "ok": true,
  "user": {
    "id": 2,
    "username": "MonPseudo",
    "role": "client",
    "hwid_bound": true,
    "avatar_url": "/api/avatars/2"
  }
}
```
- **Réponse si un Discord ID est lié au compte** (`require_otp: true`) :
```json
{ "ok": true, "require_otp": true, "message": "Code OTP envoyé en DM Discord." }
```
Dans ce cas, valider le code reçu en DM Discord via :
```json
POST /api/loader/login/verify
Content-Type: application/json

{
  "username": "MonPseudo",
  "password": "MonMotDePasse",
  "hwid": "HWID-UNIQUE-MACHINE",
  "code": "123456"
}
```

---

### B. Activer une clé (`POST /api/loader/activate`)
Lie une clé `unused` au compte + HWID + IP et démarre le compte à rebours.

```json
POST /api/loader/activate
Content-Type: application/json

{
  "username": "MonPseudo",
  "password": "MonMotDePasse",
  "hwid": "HWID-UNIQUE-MACHINE",
  "key": "MIZAK-XXXX-XXXX-XXXX"
}
```

- **Réponse `200 OK`** :
```json
{
  "ok": true,
  "product_id": 1,
  "activated_at": "2026-12-25T12:00:00.000Z",
  "expires_at": "2027-01-24T12:00:00.000Z"
}
```

---

### C. Vérifier une licence (`POST /api/loader/check-license`)
À appeler au lancement de votre logiciel/loader pour vérifier que l'utilisateur possède une licence `active` non expirée pour le `product_id` donné, tout en validant son HWID.

```json
POST /api/loader/check-license
Content-Type: application/json

{
  "username": "MonPseudo",
  "password": "MonMotDePasse",
  "hwid": "HWID-UNIQUE-MACHINE",
  "product_id": 1
}
```

- **Réponse `200 OK`** :
```json
{
  "valid": true,
  "license": {
    "id": 14,
    "key_value": "MIZAK-XXXX-XXXX-XXXX",
    "status": "active",
    "activated_at": "2026-12-25T12:00:00.000Z",
    "expires_at": "2027-01-24T12:00:00.000Z"
  }
}
```
- **Réponse `403 Forbidden`** si expirée / absente :
```json
{ "valid": false, "error": "Licence inactive ou expirée." }
```

---

## 3. Exemple rapide (`curl`)

```bash
curl -X POST http://localhost:3000/api/loader/check-license \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"test\",\"password\":\"TON_MDP\",\"hwid\":\"PC-12345\",\"product_id\":1}"
```

---

## 4. Reset HWID & IP
- **Client** : depuis `/account/` (limité à 3 resets par mois avec un cooldown de 7 jours).
- **Admin / Reseller** : reset HWID et/ou reset IP illimité depuis `/admin/`, `/reseller/` ou via les commandes Discord `m!`.

---

## 5. Codes d'erreur courants

| Code | Signification |
| --- | --- |
| `400` | `username`, `password` ou `hwid` manquant |
| `401` | Identifiants invalides ou code OTP incorrect |
| `403` | Compte banni, HWID différent, clé bannie/blacklistée ou licence expirée |
| `404` | Clé introuvable |
| `409` | Clé déjà utilisée |
| `429` | Rate limit dépassé (max 60 req/min) |
