# Mizak Service — Documentation API

## 1. Authentification Web (`/api/auth`)
- `POST /api/auth/register` — `{ username, password }`
- `POST /api/auth/login` — `{ username, password, totp_code? }`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/2fa/setup` *(admin)* — Génère le secret TOTP et l'URI `otpauth://`
- `POST /api/auth/2fa/verify` *(admin)* — `{ code }`

## 2. Client (`/api/client`)
- `GET /api/client/products` — Liste tous les produits (`owned: true/false`, `locked: true/false`)
- `GET /api/client/keys` — Liste les clés liées au compte
- `POST /api/client/keys/redeem` — `{ key }` — Lie la clé et démarre la durée

## 3. Reseller (`/api/reseller`)
- `GET /api/reseller/overview` — Crédits, quota et produits autorisés
- `GET /api/reseller/keys` — Uniquement les clés du reseller
- `POST /api/reseller/keys` — `{ product_id, plan_id?, count }`
- `POST /api/reseller/keys/:id/reset-hwid`
- `POST /api/reseller/keys/:id/reset-ip`
- `POST /api/reseller/keys/:id/add-time` — `{ seconds, cost_cents }`
- `GET /api/reseller/versions`

## 4. Admin (`/api/admin`)
- Utilisateurs : `GET /users?q=`, `POST /users/:id/ban`, `POST /users/:id/reset-password`
- Clés : `GET /keys`, `POST /keys`, `POST /keys/:id/time`, `POST /keys/:id/reset-hwid`, `POST /keys/:id/reset-ip`, `POST /keys/:id/status`, `DELETE /keys/:id`
- Produits & Offres : `GET/POST /products`, `PUT/DELETE /products/:id`, `POST /products/:id/plans`, `PUT/DELETE /plans/:id`
- Versions : `GET/POST /versions`
- Fichiers `.zip` (hors public) : `GET /api/admin/files`, `POST /api/admin/files/upload` (`multipart/form-data`), `DELETE /api/admin/files/:id`
- Resellers : `GET/POST /resellers`, `PUT /resellers/:id`
- Audit : `GET /logs`

## 5. API Loader (`/api/loader`)
- `POST /api/loader/login` — Lie le `hwid` au premier login ; refuse tout autre HWID tant que non réinitialisé
- `GET /api/loader/products` — Headers `x-username`, `x-password`, `x-hwid`
- `POST /api/loader/activate` — `{ username, password, hwid, key }`
- `POST /api/loader/check-license` — `{ username, password, hwid, product_id }`
- `POST /api/loader/request-token` — `{ username, password, hwid, product_id, filename }` → retourne un jeton **court terme (60s) et à usage unique**
- `GET /:filename.zip` (ou `GET /api/loader/download/:filename`) — Exige `Authorization: Bearer <token>` + `x-hwid: <hwid>`. Aucun cache (`no-store`). Aucun téléchargement direct par navigateur.
- `GET /api/loader/check-update?product_id=1`

## 6. Paiements (`/api/payments`)
- `POST /api/payments/create-checkout` — `{ product_id, plan_id, provider: "stripe"|"paypal"|"crypto" }`
- `POST /api/payments/webhook/stripe` — Signature HMAC `stripe-signature` vérifiée
- `POST /api/payments/webhook/paypal` — Signature `paypal-transmission-sig` vérifiée
- `POST /api/payments/webhook/crypto` — Signature HMAC-SHA512 vérifiée (`CRYPTO_WEBHOOK_HEADER`)

> Une clé n'est **jamais** générée depuis le navigateur : uniquement après webhook signé valide côté serveur.
