import crypto from 'node:crypto';
import {
  appendStockFeed,
  getLicenseStore,
  getProducts,
  getStockFeed,
  saveProducts,
} from './lib/store.mjs';
import { convertToUsd, getUsdRates, SUPPORTED_CURRENCIES } from './lib/fx.mjs';
import { safeEqualHex, sha256Hex, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { getAccess, hasProductPermission } from './lib/roles.mjs';

async function resolveProductAccess(req, store) {
  const secret = (process.env.ADMIN_API_SECRET || '').trim();
  const hdr = (req.headers.get('x-admin-secret') || '').trim();
  if (secret && hdr && safeEqualHex(sha256Hex(secret), sha256Hex(hdr))) {
    return { isOwner: true, permissions: ['products'] };
  }
  const session = await resolveVerifiedSession(req, store);
  return getAccess(store, session);
}

export default (req) => handleProducts(req, getLicenseStore());

export async function handleProducts(req, store) {
  if (req.method === 'GET') {
    const [items, rates, stockFeed] = await Promise.all([
      getProducts(store),
      getUsdRates(),
      getStockFeed(store),
    ]);
    // Re-compute USD equivalents freshly server-side
    const enriched = items.map((p) => {
      const code = String(p.currency || 'USD').toUpperCase();
      const rate = Number(rates[code] || 1);
      const toUsd = (amt) =>
        code === 'USD'
          ? Math.round(Number(amt || 0) * 100) / 100
          : Math.round((Number(amt || 0) / (rate || 1)) * 100) / 100;
      const options = Array.isArray(p.options)
        ? p.options.map((opt) => ({ ...opt, priceUsd: toUsd(opt.price) }))
        : [];
      return { ...p, priceUsd: toUsd(p.price), options, createChatOnOrder: Boolean(p.createChatOnOrder) };
    });
    return json({ products: enriched, stockFeed, currencies: SUPPORTED_CURRENCIES, rates });
  }

  if (req.method === 'POST') {
    const access = await resolveProductAccess(req, store);
    if (!access.isOwner && !hasProductPermission(access.permissions, 'view')) {
      return json({ error: 'FORBIDDEN', message: 'Official store product permission required.' }, 403);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return json({ error: 'INVALID_JSON' }, 400);
    }

    const action = String(body.action || '');
    const items = await getProducts(store);

    if (action === 'deleteProduct') {
      if (!access.isOwner && !hasProductPermission(access.permissions, 'delete')) {
        return json({ error: 'FORBIDDEN', message: 'Delete official product permission required.' }, 403);
      }
      const id = String(body.id || '').trim();
      const next = items.filter((p) => p.id !== id);
      await saveProducts(store, next);
      return json({ ok: true, products: next, stockFeed: await getStockFeed(store) });
    }

    if (action === 'saveProduct') {
      const input = body.product || body;
      const existingIdPre = String(input.id || '').trim();
      const isEditing = Boolean(existingIdPre && items.some((p) => p.id === existingIdPre));
      const neededPerm = isEditing ? 'edit' : 'add';
      if (!access.isOwner && !hasProductPermission(access.permissions, neededPerm)) {
        return json(
          {
            error: 'FORBIDDEN',
            message: isEditing
              ? 'Edit official product permission required.'
              : 'Add official product permission required.',
          },
          403,
        );
      }
      const name = String(input.name || '').trim().slice(0, 100);
      const description = String(input.description || '').trim().slice(0, 400);
      const currency = String(input.currency || 'PHP').trim().toUpperCase();
      const stock = Math.max(0, Math.min(999999, Math.floor(Number(input.stock || 0))));
      const includeRelifeSub = Boolean(input.includeRelifeSub);
      const createChatOnOrder = Boolean(input.createChatOnOrder);
      const relifeTier = 'standard';
      const relifeMaxClones = 9;
      const relifeDays = Math.max(0, Math.min(3650, Math.floor(Number(input.relifeDays || 0))));

      if (!name) return json({ error: 'Product name is required.' }, 400);
      if (!SUPPORTED_CURRENCIES.some((c) => c.code === currency)) {
        return json({ error: 'Unsupported currency.' }, 400);
      }

      const rawOptions = Array.isArray(input.options) ? input.options : [];
      const options = [];
      const seenLabels = new Set();
      for (const opt of rawOptions.slice(0, 20)) {
        const label = String(opt?.label || '').trim().slice(0, 80);
        const rawOptPrice = opt?.price;
        if (!label && (rawOptPrice === '' || rawOptPrice == null)) continue;
        if (!label) return json({ error: 'Each choice must have a name (e.g. 7 days pilot).' }, 400);
        const key = label.toLowerCase().replace(/\s+/g, ' ');
        if (seenLabels.has(key)) return json({ error: `Duplicate choice name: "${label}".` }, 400);
        seenLabels.add(key);
        const optPrice = Number(rawOptPrice);
        if (!Number.isFinite(optPrice) || optPrice <= 0 || optPrice > 99999999.99) {
          return json({ error: `Choice "${label}" price must be greater than 0.` }, 400);
        }
        const entry = {
          id: String(opt?.id || `opt_${crypto.randomBytes(4).toString('hex')}`),
          label,
          price: Math.round(optPrice * 100) / 100,
        };
        if (includeRelifeSub && opt?.relifeDays !== '' && opt?.relifeDays != null) {
          const d = Math.floor(Number(opt.relifeDays));
          if (Number.isFinite(d) && d >= 0 && d <= 3650) entry.relifeDays = d;
        }
        options.push(entry);
      }

      const price = options.length > 0 ? Math.min(...options.map((o) => o.price)) : Number(input.price);
      if (!Number.isFinite(price) || price <= 0) return json({ error: 'Price must be greater than 0.' }, 400);

      let bannerImage = '';
      if (input.bannerImage) {
        const chk = validateImageDataUrl(String(input.bannerImage), 1_500_000);
        if (!chk.ok) return json({ error: `Banner image: ${chk.error}` }, 400);
        bannerImage = chk.dataUrl;
      }

      const rawMethods = Array.isArray(input.paymentOptions) ? input.paymentOptions : [];
      const paymentOptions = [];
      for (const m of rawMethods.slice(0, 8)) {
        const label = String(m?.label || '').trim().slice(0, 60);
        if (!label) continue;
        const mode = m?.mode === 'qr' || m?.mode === 'details' || m?.mode === 'both' ? m.mode : 'both';
        const accountDetails = String(m?.accountDetails || '').trim().slice(0, 200);
        let qrImage = '';
        if ((mode === 'qr' || mode === 'both') && m?.qrImage) {
          const qrChk = validateImageDataUrl(String(m.qrImage), 1_200_000);
          if (!qrChk.ok) return json({ error: `QR (${label}): ${qrChk.error}` }, 400);
          qrImage = qrChk.dataUrl;
        }
        paymentOptions.push({
          id: String(m?.id || `pm_${crypto.randomBytes(4).toString('hex')}`),
          label,
          mode,
          accountDetails,
          qrImage,
        });
      }

      if (paymentOptions.length === 0) {
        return json({ error: 'Add at least 1 payment option (e.g. GCash or PayPal).' }, 400);
      }

      const priceUsd = await convertToUsd(price, currency);
      const nowIso = new Date().toISOString();
      const existingId = String(input.id || '').trim();
      const existingIdx = existingId ? items.findIndex((p) => p.id === existingId) : -1;
      const prevStock = existingIdx >= 0 ? Number(items[existingIdx].stock || 0) : 0;

      const product = {
        id: existingIdx >= 0 ? existingId : `prod_${crypto.randomBytes(6).toString('hex')}`,
        name,
        description,
        price: Math.round(price * 100) / 100,
        currency,
        priceUsd,
        stock,
        options,
        createChatOnOrder,
        includeRelifeSub,
        relifeTier,
        relifeMaxClones,
        relifeDays,
        bannerImage: bannerImage || (existingIdx >= 0 ? items[existingIdx].bannerImage : ''),
        paymentOptions,
        createdAt: existingIdx >= 0 ? items[existingIdx].createdAt : nowIso,
        updatedAt: nowIso,
      };

      if (existingIdx >= 0) {
        items[existingIdx] = product;
        if (stock > prevStock) {
          const added = stock - prevStock;
          await appendStockFeed(store, {
            kind: 'restock',
            productId: product.id,
            productName: product.name,
            delta: added,
            stock,
            message: `${product.name} got stock x${added} (${stock} available)`,
          });
        }
      } else {
        items.unshift(product);
        if (stock > 0) {
          await appendStockFeed(store, {
            kind: 'new_product',
            productId: product.id,
            productName: product.name,
            delta: stock,
            stock,
            message: `${product.name} got stock x${stock}`,
          });
        }
      }

      await saveProducts(store, items);
      return json({
        ok: true,
        product,
        products: items,
        stockFeed: await getStockFeed(store),
      });
    }

    return json({ error: 'UNKNOWN_ACTION' }, 400);
  }

  return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
}
