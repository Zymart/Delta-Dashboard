import { randomCode, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getAccess, getStoreRole, getStoreRoleMap, getVerifiedSellers, isVerifiedSeller } from './lib/roles.mjs';
import { appendAccountNotification, getAccountById, getAllAccounts, getLicenseStore, saveAccount } from './lib/store.mjs';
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
export const CO_SELLER_PERMISSIONS = Object.freeze(['create_post', 'edit_post', 'delete_post', 'chat']);
export const DEFAULT_CO_SELLER_PERMISSIONS = Object.freeze(['create_post', 'edit_post', 'chat']);
const newId = () => randomCode(16).toLowerCase();

function normalizeCoSellerPermissions(list) {
  if (!Array.isArray(list)) return [...DEFAULT_CO_SELLER_PERMISSIONS];
  return CO_SELLER_PERMISSIONS.filter((p) => list.includes(p));
}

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

function postTags(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) {
    throw new InputError('Invalid tags list.');
  }
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().replace(/^#+/, '').replace(/[^A-Za-z0-9_-]+/g, '');
    if (!cleaned) continue;
    if (cleaned.length > 30) {
      throw new InputError('Use up to 30 characters per tag.');
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (out.length >= 5) {
      throw new InputError('Add up to 5 tags per post.');
    }
    out.push(cleaned);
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
    ...(post.pinned ? { pinned: true, pinnedAt: post.pinnedAt || updatedAt } : {}),
    ...(Array.isArray(post.tags) && post.tags.length ? { tags: post.tags } : {}),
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

function presentStore(entry, verifiedSet, roleMap, profileMap, includePrivateInvites = false, viewerId = null) {
  const prof = profileMap?.get(entry.id);
  const coSellers = Array.isArray(entry.coSellers) && entry.coSellers.length
    ? entry.coSellers.map((c) => {
        const cp = profileMap?.get(c.id);
        const showPerms = includePrivateInvites || (viewerId && viewerId === c.id);
        return {
          id: c.id,
          name: cp?.nickname || c.name || c.username || 'Seller',
          username: cp?.username || c.username || '',
          ...(cp?.avatar ? { avatar: cp.avatar } : {}),
          verified: verifiedSet.has(c.id),
          role: roleMap.get(c.id) || 'member',
          ...(showPerms ? { permissions: normalizeCoSellerPermissions(c.permissions) } : {}),
        };
      })
    : null;
  const pendingInvites =
    includePrivateInvites && Array.isArray(entry.pendingInvites) && entry.pendingInvites.length
      ? entry.pendingInvites.map((inv) => ({
          inviteId: inv.inviteId,
          id: inv.id,
          name: inv.name,
          username: inv.username || '',
          invitedAt: inv.invitedAt || '',
        }))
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
    ...(pendingInvites ? { pendingInvites } : {}),
  };
}

async function browse(store, session, mine) {
  if (mine) requireSellerSession(session);
  const ownId = session ? storeIdFor(session) : null;
  const [catalog, verified, roleMap, profileMap, access] = await Promise.all([
    store.listJson(CATALOG),
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
    session && (session.isOwner || (session.emailVerified && session.discordConnected))
      ? getAccess(store, session)
      : null,
  ]);
  const canPin = Boolean(access?.isOwner || access?.isStaff);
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
    .map((entry) => presentStore(entry, verified, roleMap, profileMap, mine && entry.id === ownId, ownId));
  const posts = catalog
    .filter((entry) => entry.storeId && (!mine || managedStoreIds.has(entry.storeId)))
    .map((entry) => clientPost(entry, mine ? managedStoreIds : null))
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (a.pinned && b.pinned) {
        const pinCmp = String(b.pinnedAt || '').localeCompare(String(a.pinnedAt || ''));
        if (pinCmp !== 0) return pinCmp;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  const myStore = stores.find((s) => s.id === ownId) || (mine ? stores[0] || null : null);
  return json({
    stores,
    posts,
    myStore,
    ...(canPin ? { canPin: true } : {}),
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
    ...(existing?.pendingInvites?.length ? { pendingInvites: existing.pendingInvites } : {}),
  };
  const [verifiedSet, roleMap, profileMap] = await Promise.all([
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
  ]);
  await store.setJson(STORE + id, shop);
  return json({ ok: true, store: presentStore(shop, verifiedSet, roleMap, profileMap, false) });
}

async function manageCoSeller(store, session, ownerStoreId, body) {
  const shop = await store.getJson(STORE + ownerStoreId);
  if (!shop) throw new InputError('Create your store first.', 403);
  const current = Array.isArray(shop.coSellers) ? shop.coSellers : [];
  const pending = Array.isArray(shop.pendingInvites) ? shop.pendingInvites : [];

  let nextCoSellers = current;
  let nextPending = pending;
  let message = '';

  if (body.action === 'addCoSeller') {
    if (current.length + pending.length >= MAX_CO_SELLERS) {
      throw new InputError(`A store can have up to ${MAX_CO_SELLERS + 1} sellers total (1 owner + ${MAX_CO_SELLERS} co-sellers/pending invites).`);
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
    if (pending.some((inv) => inv.id === memberStoreId)) {
      throw new InputError('An invitation is already pending for that user.');
    }
    const targetProf = profileMap.get(memberStoreId);
    const inviterProf = profileMap.get(ownerStoreId);
    const inviterName = inviterProf?.nickname || shop.owner || 'Store owner';
    const inviteId = randomCode(12).toLowerCase();
    const nowIso = new Date().toISOString();
    const invite = {
      inviteId,
      id: memberStoreId,
      accountId: targetAcc.id,
      name: targetProf?.nickname || targetAcc.discordGlobalName || targetAcc.discordUsername || 'Seller',
      username: targetAcc.discordUsername || '',
      invitedAt: nowIso,
    };
    nextPending = [...pending, invite];

    await appendAccountNotification(store, {
      accountId: targetAcc.id,
      discordId: targetAcc.discordId,
      notification: {
        id: `tandem_${inviteId}`,
        type: 'tandem_invite',
        inviteId,
        storeId: ownerStoreId,
        storeName: shop.name,
        inviterName,
        title: `Tandem Store Invite: ${shop.name}`,
        message: `${inviterName} is inviting you to join "${shop.name}" as a tandem co-seller. Accept or reject below.`,
        createdAt: nowIso,
        resolved: false,
      },
    });
    message = `Invitation sent to ${invite.name}! Waiting for them to accept.`;
  } else if (body.action === 'cancelCoSellerInvite') {
    const inviteId = String(body.inviteId || '').trim();
    const targetInv = pending.find((inv) => inv.inviteId === inviteId);
    nextPending = pending.filter((inv) => inv.inviteId !== inviteId);
    if (targetInv?.accountId) {
      const acc = await getAccountById(store, targetInv.accountId);
      if (acc && Array.isArray(acc.notifications)) {
        acc.notifications = acc.notifications.map((n) =>
          n.inviteId === inviteId ? { ...n, resolved: true, message: 'This tandem invitation was cancelled.' } : n,
        );
        await saveAccount(store, acc);
      }
    }
    message = 'Invitation cancelled.';
  } else if (body.action === 'removeCoSeller') {
    const memberId = String(body.memberId || '').trim();
    if (!ID.test(memberId)) throw new InputError('Invalid co-seller ID.');
    nextCoSellers = current.filter((c) => c.id !== memberId);
    message = 'Co-seller removed.';
  } else if (body.action === 'setCoSellerPermissions') {
    const memberId = String(body.memberId || '').trim();
    if (!ID.test(memberId)) throw new InputError('Invalid co-seller ID.');
    if (!Array.isArray(body.permissions) || body.permissions.some((p) => !CO_SELLER_PERMISSIONS.includes(p))) {
      throw new InputError('Invalid co-seller permissions.');
    }
    if (!current.some((c) => c.id === memberId)) {
      throw new InputError('Co-seller not found.', 404);
    }
    const cleanPerms = normalizeCoSellerPermissions(body.permissions);
    nextCoSellers = current.map((c) => (c.id === memberId ? { ...c, permissions: cleanPerms } : c));
    message = 'Co-seller permissions updated.';
  }

  const updated = {
    ...shop,
    ...(nextCoSellers.length ? { coSellers: nextCoSellers } : {}),
    ...(nextPending.length ? { pendingInvites: nextPending } : {}),
  };
  if (!nextCoSellers.length) delete updated.coSellers;
  if (!nextPending.length) delete updated.pendingInvites;
  await store.setJson(STORE + ownerStoreId, updated);
  const [verifiedSet, roleMap, profileMap] = await Promise.all([
    getVerifiedSellers(store),
    getStoreRoleMap(store),
    getPublicProfileMap(store),
  ]);
  return json({ ok: true, message, store: presentStore(updated, verifiedSet, roleMap, profileMap, true) });
}

async function respondCoSellerInvite(store, session, actorStoreId, body) {
  const targetStoreId = String(body.storeId || '').trim();
  const inviteId = String(body.inviteId || '').trim();
  const accept = Boolean(body.accept);
  if (!ID.test(targetStoreId) || !inviteId) throw new InputError('Invalid invitation.');

  const shop = await store.getJson(STORE + targetStoreId);
  if (!shop) throw new InputError('This store no longer exists.', 404);
  const pending = Array.isArray(shop.pendingInvites) ? shop.pendingInvites : [];
  const inv = pending.find((i) => i.inviteId === inviteId && i.id === actorStoreId);
  if (!inv) throw new InputError('This invitation is no longer active.', 404);

  const current = Array.isArray(shop.coSellers) ? shop.coSellers : [];
  if (accept && current.length >= MAX_CO_SELLERS) {
    throw new InputError(`This store already reached the maximum of ${MAX_CO_SELLERS + 1} sellers.`);
  }

  const nextPending = pending.filter((i) => i.inviteId !== inviteId);
  const nextCoSellers =
    accept && !current.some((c) => c.id === actorStoreId)
      ? [
          ...current,
          {
            id: inv.id,
            name: inv.name,
            username: inv.username || '',
            permissions: [...DEFAULT_CO_SELLER_PERMISSIONS],
          },
        ]
      : current;

  const updated = {
    ...shop,
    ...(nextCoSellers.length ? { coSellers: nextCoSellers } : {}),
    ...(nextPending.length ? { pendingInvites: nextPending } : {}),
  };
  if (!nextCoSellers.length) delete updated.coSellers;
  if (!nextPending.length) delete updated.pendingInvites;
  await store.setJson(STORE + targetStoreId, updated);

  // Mark the invite notification resolved on the invited user's account
  if (session.accountId) {
    const acc = await getAccountById(store, session.accountId);
    if (acc && Array.isArray(acc.notifications)) {
      acc.notifications = acc.notifications.map((n) =>
        n.inviteId === inviteId
          ? {
              ...n,
              resolved: true,
              inviteStatus: accept ? 'accepted' : 'rejected',
              message: accept
                ? `You accepted the tandem invite and joined "${shop.name}"!`
                : `You rejected the tandem invite for "${shop.name}".`,
            }
          : n,
      );
      await saveAccount(store, acc);
    }
  }

  // Notify the store owner of the response
  const accounts = await getAllAccounts(store);
  const ownerAcc = accounts.find(
    (a) =>
      a?.id &&
      (storeIdFor({ accountId: a.id }) === targetStoreId ||
        (a.discordId && storeIdFor({ discordId: a.discordId }) === targetStoreId)),
  );
  if (ownerAcc) {
    await appendAccountNotification(store, {
      accountId: ownerAcc.id,
      discordId: ownerAcc.discordId,
      notification: {
        id: `tandem_res_${inviteId}`,
        type: accept ? 'order_approved' : 'order_rejected',
        title: accept
          ? `${inv.name} joined ${shop.name}`
          : `${inv.name} declined your tandem invite`,
        message: accept
          ? `${inv.name} accepted your invitation and is now a tandem co-seller in "${shop.name}".`
          : `${inv.name} rejected your tandem co-seller invitation for "${shop.name}".`,
        createdAt: new Date().toISOString(),
        resolved: true,
      },
    });
  }

  return json({
    ok: true,
    accepted: accept,
    storeName: shop.name,
  });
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

async function hasStorePermission(store, targetStoreId, actorStoreId, perm) {
  const shop = await store.getJson(STORE + targetStoreId);
  if (!shop) return false;
  if (shop.id === actorStoreId) return true;
  const co = Array.isArray(shop.coSellers) ? shop.coSellers.find((c) => c.id === actorStoreId) : null;
  if (!co) return false;
  return normalizeCoSellerPermissions(co.permissions).includes(perm);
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
    const needed = deleting ? 'delete_post' : 'edit_post';
    if (!(await hasStorePermission(store, targetStoreId, actorStoreId, needed))) {
      throw new InputError(
        deleting
          ? 'You do not have permission to delete posts in this store.'
          : 'You do not have permission to edit posts in this store.',
        403,
      );
    }
    if (body.updatedAt !== undefined && existing.updatedAt !== body.updatedAt) throw conflict();
  } else {
    if (typeof body.storeId === 'string' && ID.test(body.storeId)) {
      if (!(await hasStorePermission(store, body.storeId, actorStoreId, 'create_post'))) {
        throw new InputError('You do not have permission to create posts in this store.', 403);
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
  const tags = postTags(body.tags);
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
    ...(tags.length ? { tags } : {}),
    ...(options.length ? { options } : {}),
    paymentMethods: paymentMethods(body.paymentMethods, previous, uploads),
    sales: existing?.sales || [],
    banner: prepareImage(body.banner, previous, uploads),
    images: images.map((value) => prepareImage(value, previous, uploads)),
    ...(existing?.pinned ? { pinned: true, pinnedAt: existing.pinnedAt || now } : {}),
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

async function pinPost(store, session, body) {
  const access = await getAccess(store, session);
  if (!access.isOwner && !access.isStaff) {
    throw new InputError('Only Staff and Owner can pin marketplace posts.', 403);
  }
  if (typeof body.id !== 'string' || !ID.test(body.id)) throw new InputError('Invalid post ID.');
  const key = POST + body.id;
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await store.getJson(key);
    if (!existing) throw new InputError('This post no longer exists.', 404);
    const nextPinned = typeof body.pinned === 'boolean' ? body.pinned : !existing.pinned;
    const nowIso = new Date(Math.max(Date.now(), (Date.parse(existing.updatedAt) || 0) + 1)).toISOString();
    const updated = { ...existing, updatedAt: nowIso };
    if (nextPinned) {
      updated.pinned = true;
      updated.pinnedAt = nowIso;
    } else {
      delete updated.pinned;
      delete updated.pinnedAt;
    }
    if (await store.compareJson(key, existing, updated)) {
      return json({ ok: true, post: clientPost(updated, null) });
    }
  }
  throw new InputError('This post has changed. Refresh and try again.', 409);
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
    if (['addCoSeller', 'removeCoSeller', 'cancelCoSellerInvite', 'setCoSellerPermissions'].includes(body.action))
      return await manageCoSeller(store, session, storeId, body);
    if (body.action === 'respondCoSellerInvite')
      return await respondCoSellerInvite(store, session, storeId, body);
    if (body.action === 'pinPost') return await pinPost(store, session, body);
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
