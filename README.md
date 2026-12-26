# Mizak Service

Plateforme complète avec boutique existante (charte bleue centralisée), backend **Node.js (Express) + SQLite**, rôles **Admin / Reseller / Client**, hébergement `.zip` protégé hors du dossier public, API loader et webhooks de paiement signés (Stripe, PayPal, Crypto).

## Installation rapide

1. Copier `.env.example` vers `.env` et renseigner les secrets (`SESSION_SECRET`, `TOKEN_SECRET`, `ADMIN_PASSWORD`, clés Stripe/PayPal/Crypto).
2. Installer les dépendances :
   ```bash
   npm install
   ```
3. Démarrer le serveur (crée et initialise automatiquement la base SQLite et le compte admin) :
   ```bash
   npm start
   ```

## Accès

- Boutique : `http://localhost:3000/`
- Dashboard Client : `http://localhost:3000/account/`
- Panel Reseller : `http://localhost:3000/reseller/`
- Panel Admin : `http://localhost:3000/admin/`

## Documentation & Exemples Loader

- API : [docs/API.md](docs/API.md)
- Exemples Loader : `docs/loader-examples/client.py`, `client.cs`, `client.cpp`

## Charte de couleur

Toutes les couleurs bleues sont centralisées dans `config/theme.css`.
