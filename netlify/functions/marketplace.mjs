import { randomCode, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getStoreRole, getStoreRoleMap, getVerifiedSellers, isVerifiedSeller } from './lib/roles.mjs';
import { getAllAccounts, getLicenseStore } from './lib/store.mjs';
import { getPublicProfileMap } from './profile.mjs';

// Separate metadata records prevent simultaneous posts from overwriting a shared feed.
// Images live outside the catalog so browsing never reads full-size galleries.
const CATALOG = 'marketplace/catalog/';
const STORE = CATALOG + 'stores/';
const POST = CATALOG + 'posts/';
const MEDIA = 'marketplace/media/';
const IMAGE_URL = '/api/marketplace?image=';
const ID = /^[a-f0-9]{32}$/;
const MAX_CO_SELLERS = 4; // 1 main owner + up to 4 co-sellers = 5 sellers per store
const newId = () => randomCode(16).toLowerCase();

class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireSellerSession(session) {
  if (!session) throw new InputError('Sign in to manage your store.', 401);
  if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
    throw new InputError('Verify your email and connect Discord to manage a store.', 403);
  }
}

function text(value, label, length, required = true) {
  if (typeof value !== 'string' || (required && !value.trim())) {
    throw new InputError(label + ' is required.');
  }
  if (value.trim().length > length || value.includes('\0')) {
    throw new InputError('Use up to ' + length + ' characters for ' + label.toLowerCase() + '.');
  }
  return value.trim();
}

function amount(value, pattern, limit, message) {
  if (!['number', 'string'].includes(typeof value) || !pattern.test(String(value)) || Number(value) > limit) {
    throw new InputError(message);
  }
  return Number(value);
}

function paymentMethods(input, previousMedia, uploads) {
  if (!Array.isArray(input) || !input.length || input.length > 8) {
    throw new InputError('Add between 1 and 8 payment methods.');
  }
  const labels = new Set();
  return input.map((method) => {
    const label = text(method?.label, 'Payment method', 60);
    const key = label.toLowerCase().replace(/\s+/g, ' ');
    if (labels.has(key)) throw new InputError('Use a different name for each payment method.');
    labels.add(key);
    const details = text(method.details ?? '', 'Transfer details', 500, false);
    const hasMode = method.mode === 'qr' || method.mode === 'details' || method.mode === 'both';
    const qrImage = method.qrImage ? prepareImage(method.qrImage, previousMedia, uploads) : '';
    return {
      label,
      details,
      ...(hasMode ? { mode: method.mode } : {}),
      ...(qrImage ? { qrImage } : {}),
    };
  });
}

function postOptions(input) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 20) {
    throw new InputError('Add up to 20 product choices.');
  }
  const labels = new Set();
  const out = [];
  for (const item of input) {
    const rawLabel = typeof item?.label === 'string' ? item.label.trim() : '';
    const rawPrice = item?.price;
    if (!rawLabel && (rawPrice === '' || rawPrice == null)) continue;
    const label = text(rawLabel, 'Choice name', 80);
    const key = label.toLowerCase().replace(/\s+/g, ' ');
    if (labels.has(key)) throw new InputError('Use a different name for each choice.');
    labels.add(key);
    const price = amount(rawPrice, /^\d+(\.\d{1,2})?$/, 99999999.99, 'Enter a choice price from ₱0 to ₱99,999,999.99.');
    out.push({ label, price });
  }
  return out;
}

// A catalog response never contains transaction IDs. Only the authenticated
// seller's private editor receives transfer instructions & QR codes for that seller's posts.
function clientPost(post, privateStoreIds) {
  const { id, storeId, name, price, stock, description, banner, images, createdAt, updatedAt } = post;
  const canSeePrivate = privateStoreIds && privateStoreIds.has(storeId);
  return {
    id,
    storeId,
    name,
    price,
    stock,
    description,
    banner,
    images,
    createdAt,
    updatedAt,
    ...(Array.isArray(post.options) && post.options.length ? { options: post.options } : {}),
    paymentMethods: (post.paymentMethods || []).map(({ label, details, mode, qrImage }) =>
      canSeePrivate
        ? {
            label,
            details: details || '',
            ...(mode ? { mode } : {}),
            ...(qrImage ? { qrImage } : {}),
          }
        : { label },
    ),
  };
}

function presentStore(entry, verifiedSet, roleMap, profileMap) {
  const prof = profileMap?.get(entry.id);
  const coSellers = Array.isArray(entry.coSellers) && entry.coSellers.length
    ? entry.coSellers.map((c) => {
        const cp = profileMap?.get(c.id);
        return {
          id: c.id,
          name: cp?.nickname || c.name || c.username || 'Seller',
          username: cp?.username || c.username || '',
          ...(cp?.avatar ? { avatar: cp.avatar } : {}),
          verified: verifiedSet.has(c.id),
          role: roleMap.get(c.id) || 'member',
        };
      })
    : null;
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    owner: prof?.nickname || entry.owner,
    username: prof?.username || entry.username || '',
    ...(prof?.avatar ? { avatar: prof.avatar } : {}),
    verified: verifiedSet.has(entry.id),
    role: roleMap.get(entry.id) || 'member',
    ...(coSellers ? { coSellers } : {}),
  };
}

async function browse(store, session, mine) {
  if (mine) requireSellerSession(session);
  const ownId = session ? storeIdFor(session) : null;
  const [catalog, verified, roleMap, profileMap] = await Promise.all([
    store.listJson(CATALOG),
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
  ]);
  const allStores = catalog.filter((entry) => !entry.storeId);
  const managedStoreIds = new Set();
  if (ownId) {
    for (const s of allStores) {
      if (s.id === ownId || (Array.isArray(s.coSellers) && s.coSellers.some((c) => c.id === ownId))) {
        managedStoreIds.add(s.id);
      }
    }
  }
  const stores = allStores
    .filter((entry) => !mine || managedStoreIds.has(entry.id))
    .map((entry) => presentStore(entry, verified, roleMap, profileMap));
  const posts = catalog
    .filter((entry) => entry.storeId && (!mine || managedStoreIds.has(entry.storeId)))
    .map((entry) => clientPost(entry, mine ? managedStoreIds : null))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const myStore = stores.find((s) => s.id === ownId) || (mine ? stores[0] || null : null);
  return json({
    stores,
    posts,
    myStore,
    ...(mine ? { myStores: stores } : {}),
  });
}

async function saveStore(store, session, id, body) {
  if (body.id && body.id !== id) throw new InputError('You can only edit your own store.', 403);
  const existing = await store.getJson(STORE + id);
  const profile = await store.getJson('profiles/' + id);
  // Account sessions can use an email prefix as a fallback. Only publish Discord/profile fields.
  const username = session.account ? session.account.discordUsername : session.username;
  const displayName = profile?.nickname || (session.account ? session.account.discordGlobalName : session.globalName);
  const shop = {
    id,
    name: text(body.name, 'Store name', 60),
    description: text(body.description ?? '', 'Store description', 500, false),
    owner: displayName || username || 'Seller',
    username: username || '',
    ...(existing?.coSellers?.length ? { coSellers: existing.coSellers } : {}),
  };
  const [verifiedSet, roleMap, profileMap] = await Promise.all([
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
  ]);
  await store.setJson(STORE + id, shop);
  return json({ ok: true, store: presentStore(shop, verifiedSet, roleMap, profileMap) });
}

async function manageCoSeller(store, ownerStoreId, body) {
  const shop = await store.getJson(STORE + ownerStoreId);
  if (!shop) throw new InputError('Create your store first.', 403);
  const current = Array.isArray(shop.coSellers) ? shop.coSellers : [];

  let nextCoSellers = current;
  if (body.action === 'addCoSeller') {
    if (current.length >= MAX_CO_SELLERS) {
      throw new InputError(`A store can have up to ${MAX_CO_SELLERS + 1} sellers total (1 owner + ${MAX_CO_SELLERS} co-sellers).`);
    }
    const rawHandle = text(body.username, 'Co-seller username', 60).replace(/^@+/, '').toLowerCase();
    const [accounts, profileMap] = await Promise.all([getAllAccounts(store), getPublicProfileMap(store)]);
    const targetAcc = accounts.find((acc) => {
      if (!acc?.id) return false;
      const p = profileMap.get(storeIdFor({ accountId: acc.id }));
      return (
        String(acc.discordUsername || '').toLowerCase() === rawHandle ||
        String(p?.username || '').toLowerCase() === rawHandle ||
        String(p?.nickname || '').toLowerCase() === rawHandle
      );
    });
    if (!targetAcc) throw new InputError('No user found with that username.', 404);
    if (targetAcc.banned || !targetAcc.emailVerified || !targetAcc.discordId) {
      throw new InputError('Co-sellers must have an active verified account with Discord linked.', 400);
    }
    const memberStoreId = storeIdFor({ accountId: targetAcc.id });
    if (memberStoreId === ownerStoreId) throw new InputError('You are already the owner of this store.');
    if (current.some((c) => c.id === memberStoreId)) throw new InputError('That user is already a co-seller.');
    const prof = profileMap.get(memberStoreId);
    nextCoSellers = [
      ...current,
      {
        id: memberStoreId,
        name: prof?.nickname || targetAcc.discordGlobalName || targetAcc.discordUsername || 'Seller',
        username: targetAcc.discordUsername || '',
      },
    ];
  } else if (body.action === 'removeCoSeller') {
    const memberId = String(body.memberId || '').trim();
    if (!ID.test(memberId)) throw new InputError('Invalid co-seller ID.');
    nextCoSellers = current.filter((c) => c.id !== memberId);
  }

  const updated = {
    ...shop,
    ...(nextCoSellers.length ? { coSellers: nextCoSellers } : {}),
  };
  if (!nextCoSellers.length) delete updated.coSellers;
  await store.setJson(STORE + ownerStoreId, updated);
  const [verifiedSet, roleMap, profileMap] = await Promise.all([
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
  ]);
  return json({ ok: true, store: presentStore(updated, verifiedSet, roleMap, profileMap) });
}

async function readImage(store, id) {
  const data = ID.test(id) && (await store.getJson(MEDIA + id));
  if (!data) throw new InputError('Image not found.', 404);
  return new Response(Buffer.from(data.base64, 'base64'), {
    headers: {
      'content-type': data.mime,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

function prepareImage(value, previous, uploads) {
  if (previous.includes(value)) return value;
  if (typeof value !== 'string' || !value) throw new InputError('Choose an image to upload.');
  if (value.length > 900_000) throw new InputError('Choose a smaller image.', 413);
  const checked = validateImageDataUrl(value);
  if (!checked.ok) throw new InputError(checked.error);

  const { mime, buffer } = checked;
  const actual = buffer[0] === 0x89 ? 'image/png' : buffer[0] === 0xff ? 'image/jpeg' : 'image/webp';
  const base64 = buffer.toString('base64');
  if (mime !== actual || !value.endsWith(',' + base64)) throw new InputError('Invalid image format.');
  const id = newId();
  uploads.push({ id, data: { mime, base64 } });
  return IMAGE_URL + id;
}

async function discardMedia(store, urls) {
  // A cleanup error must not cause the client to republish a successful post.
  const validUrls = urls.filter((u) => typeof u === 'string' && u.startsWith(IMAGE_URL));
  const results = await Promise.allSettled(
    validUrls.map((url) => store.deleteKey(MEDIA + url.slice(IMAGE_URL.length))),
  );
  if (results.some((result) => result.status === 'rejected'))
    console.warn('Marketplace image cleanup failed.');
}

async function canEditStore(store, targetStoreId, actorStoreId) {
  const shop = await store.getJson(STORE + targetStoreId);
  if (!shop) return false;
  if (shop.id === actorStoreId) return true;
  return Array.isArray(shop.coSellers) && shop.coSellers.some((c) => c.id === actorStoreId);
}

async function changePost(store, actorStoreId, body, mine) {
  const deleting = body.action === 'deletePost';
  const conflict = () => new InputError('This post has changed. Refresh and try again.', 409);
  let existing = null;
  let targetStoreId = actorStoreId;

  if (deleting || body.id) {
    if (typeof body.id !== 'string' || !ID.test(body.id)) throw new InputError('Invalid post ID.');
    existing = await store.getJson(POST + body.id);
    if (!existing) throw new InputError('This post no longer exists.', 404);
    targetStoreId = existing.storeId;
    if (!(await canEditStore(store, targetStoreId, actorStoreId))) {
      throw new InputError('You can only change your own posts.', 403);
    }
    if (body.updatedAt !== undefined && existing.updatedAt !== body.updatedAt) throw conflict();
  } else {
    if (typeof body.storeId === 'string' && ID.test(body.storeId)) {
      if (!(await canEditStore(store, body.storeId, actorStoreId))) {
        throw new InputError('You can only post in your own or tandem store.', 403);
      }
      targetStoreId = body.storeId;
    } else if (!(await store.getJson(STORE + actorStoreId))) {
      throw new InputError('Create your store first.', 403);
    }
  }

  const prevQrUrls = existing ? (existing.paymentMethods || []).map((m) => m.qrImage).filter(Boolean) : [];
  const previous = existing ? [existing.banner, ...existing.images, ...prevQrUrls] : [];
  if (deleting) {
    if (!(await store.compareJson(POST + existing.id, existing, null))) throw conflict();
    await discardMedia(store, previous);
    return json({ ok: true });
  }

  const images = body.images ?? [];
  if (!Array.isArray(images) || images.length > 3) throw new InputError('Choose up to 3 product images.');
  if (!body.banner) throw new InputError('Choose a product banner.');
  const uploads = [];
  const options = postOptions(body.options);
  const basePrice = options.length
    ? Math.min(...options.map((o) => o.price))
    : amount(body.price, /^\d+(\.\d{1,2})?$/, 99999999.99, 'Enter a price from ₱0 to ₱99,999,999.99.');
  const now = new Date(Math.max(Date.now(), (Date.parse(existing?.updatedAt) || 0) + 1)).toISOString();
  const post = {
    id: existing?.id || newId(),
    storeId: targetStoreId,
    name: text(body.name, 'Product name', 100),
    price: basePrice,
    stock: amount(body.stock, /^\d+$/, 999999, 'Enter a whole stock count from 0 to 999,999.'),
    description: text(body.description, 'Description', 3000),
    ...(options.length ? { options } : {}),
    paymentMethods: paymentMethods(body.paymentMethods, previous, uploads),
    sales: existing?.sales || [],
    banner: prepareImage(body.banner, previous, uploads),
    images: images.map((value) => prepareImage(value, previous, uploads)),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  // Validate everything before writing. Replace the live post only after all uploads succeed.
  try {
    const writes = await Promise.allSettled(uploads.map(({ id, data }) => store.setJson(MEDIA + id, data)));
    const failed = writes.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    if (existing) {
      if (!(await store.compareJson(POST + post.id, existing, post))) throw conflict();
    } else {
      await store.setJson(POST + post.id, post);
    }
  } catch (error) {
    await discardMedia(
      store,
      uploads.map(({ id }) => IMAGE_URL + id),
    );
    throw error;
  }

  const nextQrUrls = (post.paymentMethods || []).map((m) => m.qrImage).filter(Boolean);
  const keep = new Set([post.banner, ...post.images, ...nextQrUrls]);
  await discardMedia(
    store,
    previous.filter((url) => !keep.has(url)),
  );
  return json({ ok: true, post: clientPost(post, mine ? new Set([targetStoreId]) : null) });
}

export async function handleMarketplace(req, store) {
  try {
    const params = new URL(req.url).searchParams;
    const mine = params.get('mine') === '1';
    if (req.method === 'GET') {
      const image = params.get('image');
      if (image !== null) return await readImage(store, image);
      return await browse(store, await resolveVerifiedSession(req, store), mine);
    }
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { allow: 'GET, POST' });

    const session = await resolveVerifiedSession(req, store);
    requireSellerSession(session);
    if (!session.isOwner && (await store.getJson('meta/global_config'))?.maintenanceMode) {
      throw new InputError('The site is under maintenance. Please try again later.', 503);
    }
    if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new InputError('Send a JSON request.', 415);
    }
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new InputError('Invalid JSON.');
    const storeId = storeIdFor(session);
    if (body.action === 'saveStore') return await saveStore(store, session, storeId, body);
    if (body.action === 'addCoSeller' || body.action === 'removeCoSeller')
      return await manageCoSeller(store, storeId, body);
    if (body.action === 'savePost' || body.action === 'deletePost')
      return await changePost(store, storeId, body, mine);
    throw new InputError('Unknown marketplace action.');
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    console.error('Marketplace request failed.', error?.name);
    return json({ error: 'Could not access the marketplace. Please try again.' }, 500);
  }
}

export default (req) => handleMarketplace(req, getLicenseStore());
