# ReLife dashboard

React, Vite, Tailwind and serverless functions. The official store handles payment proofs, orders and key delivery. The Marketplace is a separate catalog of member posts.

## Development

Run `npm ci` to install dependencies and `npm run dev` for the Vite frontend. Use a configured serverless environment for the API.
Run `npm test` for the Node tests and `npm run build` to generate `dist`.

## Mobile and seasonal display

Phones and tablets up to 900px wide use bottom navigation. **Menu** opens the full navigation and **Deals** opens Transactions. In an open chat, expand **Details and payment** to see the selected transfer method.

The Products and Marketplace banners follow Manila time. Christmas runs December 1–30 and New Year runs December 31–January 6. The regular layout returns January 7. The schedule in [season.js](src/lib/season.js) only changes presentation. The artwork is local and falling snow respects reduced motion.

## Owner and Staff

In **Management → Members**, use **Add role** or **Edit roles** on a verified member with a linked Discord account. Owners can grant or revoke Staff and Verified Seller independently. Verified Seller lets buyers choose a direct transaction.

**Management → Staff permissions** controls the shared Staff role. Midman starts enabled for new and existing staff. The other permissions keep their previous settings and default to off.

| Permission | Access |
|---|---|
| Members | View accounts and moderate regular members |
| License keys | Create and manage standard keys including device resets |
| Products | Manage official products and payment methods |
| Orders | Review receipts and deliver other users’ orders |
| Midman | Receive requests, claim transactions and moderate the chats you claim |

The server checks access on each request. Only owners can assign Staff or change the permissions. Only primary owners can manage co-owners.

## Member stores

Use **My store** to name a store and optionally add a description. One verified account owns one store. **New post** accepts one banner, up to three product images, a product name, PHP price, stock, description and payment methods. Sellers can edit or delete their own posts. Add a payment method to any older post to enable **Buy**. Visitors can see the seller’s Discord profile and payment method names. Transfer details appear only in an active transaction. Payments are arranged manually.

## Transactions

1. Choose **Buy** and select a quantity and payment method. Unverified sellers require a midman. For a Verified Seller, choose a direct deal or request a midman.
2. Staff with Midman access can claim a request through notifications or **Transactions**. The buyer, seller and assigned midman can chat privately. Site owners can access and moderate conversations.
3. After delivery and payment, the midman (or the seller on a direct deal) selects **Complete** or sends `/complete`. This deducts the quantity from the listing once. Opening a chat does not reserve stock.
4. The buyer submits a midman vouch first, when applicable, then a seller vouch. These appear on **Midman vouches** and **Vouches**. The moderator can then close the transaction. Closing removes chat messages and payment instructions, keeping the transaction summary and public vouches.

## Deployment

Netlify uses `netlify.toml`. Vercel serves functions through `api/[fn].mjs`. Both use `npm run build` and `dist`. Keep credentials server-side and reuse the existing signing keys and storage for an existing deployment.

- Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and the OAuth callback URL `https://your-host/api/auth-callback` in the Discord application.
- Set a persistent random `SESSION_SECRET` and comma-separated `OWNER_DISCORD_IDS`.
- Configure email with `RESEND_API_KEY` and `EMAIL_FROM`, or `GMAIL_SMTP_USER` and `GMAIL_SMTP_APP_PASSWORD`.
- Keep `LICENSE_PRIVATE_KEY` for signed device verification. For a new install, `npm run gen-keys` generates a keypair. `ADMIN_API_SECRET` is optional and grants owner access to trusted server integrations.
- Storage uses the existing Upstash Redis REST credentials, Supabase KV table, or Netlify Blobs, in that order. See [store.mjs](netlify/functions/lib/store.mjs) for the variables. Roles use `staff/`, `meta/staff_permissions` and `seller-badges/`. Member listings and transactions use `marketplace/catalog/` and `marketplace/deals/` in the same store. No import is needed.
