# Delta Cloner Hub — Netlify License & Device Console

Hardware-locked License Key Dashboard for **Delta Cloner** with automatic **Discord OAuth2 key provisioning**, **Strict 1-HWID anti-spoof verification**, and an **Owner Admin Console**.

## Features
- **First Discord Login Auto-Key:** Users log in with Discord and automatically receive a personal `DC-XXXX-XXXX-XXXX` key immediately.
- **Strictly 1-HWID Hardware Lock:** First Android activation permanently locks the key to AndroidKeyStore ECDSA public key + Widevine DRM ID + CPU/board hardware profile + `ANDROID_ID`.
- **Anti-HWID-Changer Guard:** Detects `ANDROID_ID` mutations, Xposed/LSPosed hooks, and known HWID changer packages, rejecting spoof attempts and incrementing `spoofAttempts`.
- **Signed Verification Responses:** Uses ECDSA P-256 (`LICENSE_PRIVATE_KEY`) so HTTP proxies cannot forge `"valid": true`.
- **Owner Admin Console:** Create custom keys, upgrade tiers (`1..9` clones), ban/unban keys, reset HWIDs (owner only), and update global APK/Drive URLs.

## Deploy to Netlify
1. Import `Zymart/Delta-Dashboard` into Netlify (**Build command:** `npm run build`, **Publish directory:** `dist`, **Functions directory:** `netlify/functions`).
2. Generate your ECDSA P-256 keypair locally:
   ```bash
   npm run gen-keys
   ```
3. Add these **Environment Variables** in Netlify (`Site configuration -> Environment variables`):
   - `DISCORD_CLIENT_ID` — From Discord Developer Portal (`OAuth2`)
   - `DISCORD_CLIENT_SECRET` — From Discord Developer Portal (`OAuth2`)
   - `DISCORD_REDIRECT_URI` (in Discord Portal `OAuth2 -> Redirects`): `https://YOUR-SITE.netlify.app/api/auth-callback`
   - `SESSION_SECRET` — Any long random secret string
   - `OWNER_DISCORD_IDS` — Your Discord User ID(s), comma-separated
   - `LICENSE_PRIVATE_KEY` — Base64 PKCS#8 Private Key printed by `npm run gen-keys`
   - `ADMIN_API_SECRET` — Optional secret if your Discord Master Bot calls `/api/admin`
4. Trigger a deploy on Netlify and copy your `https://YOUR-SITE.netlify.app` URL into `Delta Cloner`.
