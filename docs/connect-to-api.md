# Mizak Service — Connecter un logiciel ou script à l'API

Ce guide explique comment connecter n'importe quel loader, logiciel (C++, C#, Python, Node.js) ou outil externe à l'API de **Mizak Service**.

---

## 1. Informations générales
- **URL de base** : `http://localhost:3000` (local) ou `https://TON-DOMAINE` (production)
- **Format** : JSON (`Content-Type: application/json`)
- **Authentification Loader** :
  - En `POST` : champs JSON `username`, `password`, `hwid`
  - En `GET` (ou `POST`) : headers HTTP `x-username`, `x-password`, `x-hwid`
- **Rate Limit** : `60` requêtes par minute par IP sur `/api/loader/*`.

---

## 2. Générer un HWID fiable côté client
Le `hwid` doit identifier de façon stable le PC du client (ex. hash SHA-256 de : `MachineGuid` Windows + numéro de série du disque + CPU ID).  
Il est envoyé à **chaque** requête vers `/api/loader/*` et lié au compte dès la première connexion.

---

## 3. Flux complet d'intégration recommandé

### Étape 1 — Login (+ Discord OTP si activé)
1. Appelez `POST /api/loader/login` avec `{ username, password, hwid }`.
2. Si la réponse contient `"require_otp": true`, demandez à l'utilisateur le code à 6 chiffres reçu en DM Discord et envoyez-le à `POST /api/loader/login/verify` avec `{ username, password, hwid, code }`.

### Étape 2 — Profil utilisateur (`GET /api/loader/profile`)
Récupère les informations du compte (pseudo, rôle, HWID enregistré, URL d'avatar).

```http
GET /api/loader/profile
x-username: MonPseudo
x-password: MonMotDePasse
x-hwid: HWID-UNIQUE-MACHINE
```

### Étape 3 — Lister les produits (`GET /api/loader/products`)
Permet d'afficher dans votre loader quels produits sont débloqués (`owned: true`) ou verrouillés (`locked: true`), avec la date d'expiration (`expires_at`).

```http
GET /api/loader/products
x-username: MonPseudo
x-password: MonMotDePasse
x-hwid: HWID-UNIQUE-MACHINE
```

### Étape 4 — Activer une clé (si `locked: true`)
Appelez `POST /api/loader/activate` avec `{ username, password, hwid, key }`.

### Étape 5 — Vérifier la licence avant lancement
Appelez `POST /api/loader/check-license` avec `{ username, password, hwid, product_id }`.  
Ne lancez votre programme que si `valid === true`.

### Étape 6 — Vérifier les mises à jour (`GET /api/loader/check-update`)
Route publique (sans auth) pour connaître la dernière version publiée d'un produit :

```http
GET /api/loader/check-update?product_id=1
```

Réponse :
```json
{
  "update": {
    "version": "1.0.2",
    "changelog": "Fix crash",
    "created_at": "2026-12-25T12:00:00.000Z",
    "logical_name": "loader.zip",
    "sha256": "e3b0c44298fc1c149afbf4c8996fb924..."
  }
}
```

### Étape 7 — Télécharger le fichier protégé (`.zip`)
Suivez la procédure décrite dans [hostfile.md](file:///c:/Users/twitc/Desktop/newwebsite/Website/docs/hostfile.md) (`POST /api/loader/request-token` puis `GET /:filename.zip`).

---

## 4. Autres routes publiques utiles
- **Statut des produits** : `GET /api/status`
- **Avatar d'un utilisateur** : `GET /api/avatars/:userId` (retourne l'image PNG/JPG ou le logo Mizak par défaut)

---

## 5. Exemples de code prêts à l'emploi
Des clients complets sont déjà disponibles dans le dossier `docs/loader-examples/` :
- Python : [client.py](file:///c:/Users/twitc/Desktop/newwebsite/Website/docs/loader-examples/client.py)
- C# : [client.cs](file:///c:/Users/twitc/Desktop/newwebsite/Website/docs/loader-examples/client.cs)
- C++ : [client.cpp](file:///c:/Users/twitc/Desktop/newwebsite/Website/docs/loader-examples/client.cpp)
