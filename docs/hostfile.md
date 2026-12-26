# Mizak Service — Hébergement & Téléchargement des Fichiers (`.zip`)

Ce document explique comment héberger des fichiers `.zip` hors dossier public et comment les télécharger de manière sécurisée depuis votre loader ou script via l'API (implémenté dans [files.js](file:///c:/Users/twitc/Desktop/newwebsite/Website/server/routes/files.js) et [loader.js](file:///c:/Users/twitc/Desktop/newwebsite/Website/server/routes/loader.js)).

---

## 1. Sécurité des fichiers hébergés
- Les fichiers sont stockés dans `storage/releases/` (**strictement hors `public/`**).
- Seuls les fichiers **`.zip`** (max **250 Mo**) sont acceptés.
- **Aucun téléchargement direct par navigateur n'est possible** : même en connaissant l'URL (`https://TON-DOMAINE/loader.zip`), le serveur refuse toute requête sans jeton valide.
- Chaque téléchargement exige un **jeton à usage unique** valide **60 secondes**, lié au **compte**, au **HWID**, au **`product_id`** et au **fichier**, avec re-vérification d'une licence active au moment du streaming.

---

## 2. Étape 1 (Admin) — Héberger un fichier
Depuis le panel **`/admin/`** (onglet **Fichiers / Releases**) ou via l'API admin :
- `POST /api/admin/files/upload` (`multipart/form-data` avec `file` `.zip`, `logical_name` ex. `loader.zip`, et `product_id`).
- Le serveur calcule automatiquement le `sha256` du fichier et le rend disponible à l'URL protégée `/:logical_name` (ex. `/loader.zip`).

---

## 3. Étape 2 (Client / Loader) — Demander un jeton de téléchargement

Appelez `POST /api/loader/request-token` avec les identifiants, le HWID, le `product_id` et le nom logique du fichier (`filename`).

```json
POST /api/loader/request-token
Content-Type: application/json

{
  "username": "MonPseudo",
  "password": "MonMotDePasse",
  "hwid": "HWID-UNIQUE-MACHINE",
  "product_id": 1,
  "filename": "loader.zip"
}
```

**Réponse `200 OK`** :
```json
{
  "token": "9f8a7b6c5d4e3f2a1b0c...",
  "download_url": "/loader.zip",
  "expires_at": "2026-12-25T12:35:00.000Z",
  "sha256": "e3b0c44298fc1c149afbf4c8996fb924..."
}
```

> ⚠️ Le `token` expire après **60 secondes** et est **consommé dès le premier appel** (usage unique).

---

## 4. Étape 3 (Client / Loader) — Télécharger le fichier `.zip`

Effectuez immédiatement une requête `GET` sur `download_url` (ex. `GET http://localhost:3000/loader.zip` ou `GET http://localhost:3000/api/loader/download/loader.zip`) avec les deux headers obligatoires :
- `Authorization: Bearer <token>`
- `x-hwid: <hwid>`

*(Alternative en query string : `?token=<token>&hwid=<hwid>`, mais les headers HTTP sont recommandés).*

Le serveur renvoie le flux binaire (`Content-Type: application/zip`, `Cache-Control: no-store`) ainsi que le header `X-File-SHA256` pour vérifier l'intégrité du `.zip` téléchargé.

---

## 5. Exemples de téléchargement

### A. Avec `curl`
```bash
# 1. Demander le token
curl -s -X POST http://localhost:3000/api/loader/request-token \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"test\",\"password\":\"TON_MDP\",\"hwid\":\"PC-12345\",\"product_id\":1,\"filename\":\"loader.zip\"}"

# 2. Télécharger immédiatement avec le token reçu
curl -L http://localhost:3000/loader.zip \
  -H "Authorization: Bearer TON_TOKEN_ICI" \
  -H "x-hwid: PC-12345" \
  -o loader.zip
```

### B. Avec Python (`requests` + vérification SHA-256)
```python
import hashlib, requests

BASE = "http://localhost:3000"
AUTH = {"username": "test", "password": "TON_MDP", "hwid": "PC-12345"}

# 1. Demander le jeton (valable 60s, usage unique)
r = requests.post(f"{BASE}/api/loader/request-token", json={
    **AUTH,
    "product_id": 1,
    "filename": "loader.zip",
}, timeout=15)
r.raise_for_status()
data = r.json()

# 2. Télécharger le .zip
dl = requests.get(
    f"{BASE}{data['download_url']}",
    headers={"Authorization": f"Bearer {data['token']}", "x-hwid": AUTH["hwid"]},
    timeout=60,
)
dl.raise_for_status()

# 3. Vérifier le SHA-256
file_hash = hashlib.sha256(dl.content).hexdigest()
assert file_hash == data["sha256"], f"SHA-256 invalide: {file_hash}"

with open("loader.zip", "wb") as f:
    f.write(dl.content)
print("Téléchargement réussi et vérifié !")
```

---

## 6. Erreurs possibles lors du téléchargement

| Erreur (`403` / `404`) | Cause |
| --- | --- |
| `Jeton de session du loader et HWID requis.` | Header `Authorization: Bearer ...` ou `x-hwid` manquant |
| `Jeton invalide.` | Token incorrect ou mauvais `filename` |
| `Jeton déjà utilisé (usage unique).` | Le token a déjà servi une fois, redemandez-en un via `/request-token` |
| `Jeton expiré.` | Plus de 60 secondes se sont écoulées depuis `/request-token` |
| `HWID non correspondant.` | Le `x-hwid` ne correspond pas au HWID lié au token |
| `Aucune licence active pour ce produit.` | La licence du compte a expiré ou été révoquée |
| `Fichier introuvable.` | Aucun fichier enregistré sous ce `logical_name` |
