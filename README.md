# ReLife dashboard

React, Vite, Tailwind and serverless functions. The official store handles payment proofs, orders and key delivery. The Marketplace is a separate catalog of member posts.

## Development

Run `npm ci` to install dependencies and `npm run dev` for the Vite frontend. Use a configured serverless environment for the API.
Run `npm test` for the Node tests and `npm run build` to generate `dist`.

## Owner and Staff

In **Management → Members**, choose **Add role** on a verified member with a linked Discord account. Confirm **Add Staff role**. Choose **Remove role** to revoke it.

**Management → Staff permissions** controls the shared Staff role. All permissions start off.

| Permission | Access |
|---|---|
| Members | View accounts and moderate regular members |
| License keys | Create and manage standard keys including device resets |
| Products | Manage official products and payment methods |
| Orders | Review receipts and deliver other users’ orders |

The server checks access on each request. Only owners can assign Staff or change the permissions. Only primary owners can manage co-owners.

## Member stores

Use **My store** to name a store and optionally add a description. One verified account owns one store. **New post** accepts one banner, up to three product images, a product name, PHP price, stock and description. Sellers can change the store and edit or delete their own posts. Browsing is public and includes the seller's Discord display name and username. Open a listing to see all images and visit the seller’s store. Marketplace listings have no payment or license workflow.

## Deployment

Netlify uses `netlify.toml`. Vercel serves functions through `api/[fn].mjs`. Both use `npm run build` and `dist`. Keep credentials server-side and reuse the existing signing keys and storage for an existing deployment.

- Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and the OAuth callback URL `https://your-host/api/auth-callback` in the Discord application.
- Set a persistent random `SESSION_SECRET` and comma-separated `OWNER_DISCORD_IDS`.
- Configure email with `RESEND_API_KEY` and `EMAIL_FROM`, or `GMAIL_SMTP_USER` and `GMAIL_SMTP_APP_PASSWORD`.
- Keep `LICENSE_PRIVATE_KEY` for signed device verification. For a new install, `npm run gen-keys` generates a keypair. `ADMIN_API_SECRET` is optional and grants owner access to trusted server integrations.
- Storage uses the existing Upstash Redis REST credentials, Supabase KV table, or Netlify Blobs, in that order. See [store.mjs](netlify/functions/lib/store.mjs) for the variables. The new records use `staff/`, `meta/staff_permissions` and `marketplace/` in the same store. No import is needed.
