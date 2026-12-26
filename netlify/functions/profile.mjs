import { randomCode, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getStoreRole, getVerifiedSellers } from './lib/roles.mjs';
import { getAllAccounts, getLicenseStore } from './lib/store.mjs';

const PROFILE_PREFIX = 'profiles/';
const AVATAR_MEDIA = 'profile-media/';
const AVATAR_URL = '/api/profile?avatar=';
const DEAL_PREFIX = 'marketplace/deals/';
const STORE_PREFIX = 'marketplace/catalog/stores/';
const HEX32 = /^[a-f0-9]{32}$/;

function cleanText(val, max) {
  if (typeof val !== 'string') return '';
  return val.replace(/\0/g, '').trim().slice(0, max);
}

function discordAvatarUrl(acc) {
  if (acc?.discordId && acc?.discordAvatar) {
    return `https://cdn.discordapp.com/avatars/${acc.discordId}/${acc.discordAvatar}.png?size=128`;
  }
  return '';
}

export async function getPublicProfileMap(store) {
  const [profiles, accounts] = await Promise.all([
    store.listJson(PROFILE_PREFIX),
    getAllAccounts(store),
  ]);
  const map = new Map();
  for (const acc of accounts) {
    if (!acc?.id) continue;
    const id = storeIdFor({ accountId: acc.id });
    const base = {
      id,
      nickname: acc.discordGlobalName || acc.discordUsername || 'Member',
      username: acc.discordUsername || '',
      avatar: discordAvatarUrl(acc),
      joinedAt: acc.createdAt || null,
    };
    map.set(id, base);
    if (acc.discordId) {
      const dId = storeIdFor({ discordId: acc.discordId });
      if (!map.has(dId)) map.set(dId, { ...base, id: dId });
    }
  }
  for (const p of profiles) {
    if (!p?.id) continue;
    const existing = map.get(p.id) || { id: p.id, nickname: 'Member', username: '', avatar: '', joinedAt: null };
    map.set(p.id, {
      ...existing,
      nickname: p.nickname || existing.nickname,
      username: p.username || existing.username,
      avatar: p.avatar || existing.avatar,
      bio: p.bio || '',
      robloxUsername: p.robloxUsername || '',
      activeHours: p.activeHours || '',
      contactNote: p.contactNote || '',
      updatedAt: p.updatedAt || null,
    });
  }
  return map;
}

async function readAvatar(store, id) {
  if (!HEX32.test(id)) return json({ error: 'Avatar not found.' }, 404);
  const data = await store.getJson(AVATAR_MEDIA + id);
  if (!data) return json({ error: 'Avatar not found.' }, 404);
  return new Response(Buffer.from(data.base64, 'base64'), {
    headers: {
      'content-type': data.mime,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

async function buildPublicBackground(store, targetId) {
  if (!HEX32.test(targetId)) return null;
  const [profileMap, role, verifiedSet, deals, shop] = await Promise.all([
    getPublicProfileMap(store),
    getStoreRole(store, targetId),
    getVerifiedSellers(store),
    store.listJson(DEAL_PREFIX),
    store.getJson(STORE_PREFIX + targetId),
  ]);
  const base = profileMap.get(targetId);
  if (!base && !shop) return null;

  const nickname = base?.nickname || shop?.owner || 'Member';
  const username = base?.username || shop?.username || '';
  const avatar = base?.avatar || '';
  const lowerUser = username.toLowerCase();
  const lowerNick = nickname.toLowerCase();

  let sellerDeals = 0;
  let buyerDeals = 0;
  let midmanDeals = 0;
  const vouches = [];

  for (const d of deals) {
    if (!d) continue;
    const finished = ['completed', 'vouched', 'closed'].includes(d.status);
    if (finished && d.kind !== 'store_order') {
      if (d.seller?.id === targetId || (Array.isArray(d.coSellerIds) && d.coSellerIds.includes(targetId))) {
        sellerDeals++;
      }
      if (d.buyer?.id === targetId) buyerDeals++;
      if (d.midman?.id === targetId) midmanDeals++;
    }
    if (Array.isArray(d.vouches)) {
      for (const v of d.vouches) {
        const matchesId = v.recipientId && v.recipientId === targetId;
        const matchesLegacy =
          !v.recipientId &&
          ((lowerUser && String(v.recipientUsername || '').toLowerCase() === lowerUser) ||
            (lowerNick && String(v.recipient || '').toLowerCase() === lowerNick));
        if (matchesId || matchesLegacy) {
          vouches.push({
            id: v.id,
            type: v.type,
            author: v.author,
            product: v.product,
            rating: v.rating,
            text: v.text,
            ...(v.proofImage ? { proofImage: v.proofImage } : {}),
            ...(v.buyerReview ? { buyerReview: v.buyerReview } : {}),
            ...(v.sellerReview ? { sellerReview: v.sellerReview } : {}),
            ...(v.dealAmount != null ? { dealAmount: v.dealAmount, currency: v.currency || 'PHP' } : {}),
            createdAt: v.createdAt,
          });
        }
      }
    }
  }

  vouches.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  const totalVouches = vouches.length;
  const avgRating = totalVouches
    ? Math.round((vouches.reduce((sum, v) => sum + Number(v.rating || 0), 0) / totalVouches) * 10) / 10
    : 0;

  return {
    id: targetId,
    nickname,
    username,
    avatar,
    bio: base?.bio || '',
    robloxUsername: base?.robloxUsername || '',
    activeHours: base?.activeHours || '',
    contactNote: base?.contactNote || '',
    role,
    verified: verifiedSet.has(targetId),
    joinedAt: base?.joinedAt || null,
    storeName: shop?.name || '',
    stats: {
      totalVouches,
      avgRating,
      sellerVouches: vouches.filter((v) => v.type === 'seller').length,
      buyerVouches: vouches.filter((v) => v.type === 'buyer').length,
      midmanVouches: vouches.filter((v) => v.type === 'midman').length,
      completedDeals: sellerDeals + buyerDeals + midmanDeals,
      sellerDeals,
      buyerDeals,
      midmanDeals,
    },
    vouches: vouches.slice(0, 30),
  };
}

export async function handleProfile(req, store) {
  try {
    const url = new URL(req.url);
    const params = url.searchParams;

    if (req.method === 'GET') {
      const avatarId = params.get('avatar');
      if (avatarId !== null) return await readAvatar(store, avatarId);

      const targetId = (params.get('id') || '').trim();
      if (targetId) {
        const background = await buildPublicBackground(store, targetId);
        if (!background) return json({ error: 'Profile not found.' }, 404);
        return json({ profile: background });
      }

      const session = await resolveVerifiedSession(req, store);
      if (!session) return json({ error: 'Sign in to view your profile.' }, 401);
      const id = storeIdFor(session);
      const background = await buildPublicBackground(store, id);
      if (background) return json({ profile: background });

      const username = session.account ? session.account.discordUsername : session.username;
      const displayName = session.account ? session.account.discordGlobalName : session.globalName;
      return json({
        profile: {
          id,
          nickname: displayName || username || 'Member',
          username: username || '',
          avatar: session.avatar && session.discordId
            ? `https://cdn.discordapp.com/avatars/${session.discordId}/${session.avatar}.png?size=128`
            : '',
          bio: '',
          robloxUsername: '',
          activeHours: '',
          contactNote: '',
          role: session.isOwner ? 'owner' : 'member',
          verified: false,
          joinedAt: session.account?.createdAt || null,
          storeName: '',
          stats: {
            totalVouches: 0,
            avgRating: 0,
            sellerVouches: 0,
            buyerVouches: 0,
            midmanVouches: 0,
            completedDeals: 0,
            sellerDeals: 0,
            buyerDeals: 0,
            midmanDeals: 0,
          },
          vouches: [],
        },
      });
    }

    if (req.method === 'POST') {
      const session = await resolveVerifiedSession(req, store);
      if (!session) return json({ error: 'Sign in to edit your profile.' }, 401);
      if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
        return json({ error: 'Verify your email and link Discord to edit your profile.' }, 403);
      }
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON.' }, 400);

      const id = storeIdFor(session);
      const existing = (await store.getJson(PROFILE_PREFIX + id)) || {};
      const defaultUsername = session.account ? session.account.discordUsername : session.username;
      const defaultName = session.account ? session.account.discordGlobalName : session.globalName;

      const nickname = cleanText(body.nickname, 40) || defaultName || defaultUsername || 'Member';
      const bio = cleanText(body.bio, 500);
      const robloxUsername = cleanText(body.robloxUsername, 40);
      const activeHours = cleanText(body.activeHours, 80);
      const contactNote = cleanText(body.contactNote, 600);

      let avatar = existing.avatar || '';
      let oldAvatarToDelete = '';
      if (body.clearAvatar === true) {
        if (avatar.startsWith(AVATAR_URL)) oldAvatarToDelete = avatar.slice(AVATAR_URL.length);
        avatar = '';
      } else if (typeof body.avatar === 'string' && body.avatar.startsWith('data:image/')) {
        const checked = validateImageDataUrl(body.avatar, 750_000);
        if (!checked.ok) return json({ error: `Avatar: ${checked.error}` }, 400);
        const mediaId = randomCode(16).toLowerCase();
        await store.setJson(AVATAR_MEDIA + mediaId, {
          mime: checked.mime,
          base64: checked.buffer.toString('base64'),
        });
        if (avatar.startsWith(AVATAR_URL)) oldAvatarToDelete = avatar.slice(AVATAR_URL.length);
        avatar = AVATAR_URL + mediaId;
      }

      const record = {
        id,
        nickname,
        username: defaultUsername || existing.username || '',
        avatar,
        bio,
        robloxUsername,
        activeHours,
        contactNote,
        configured: true,
        updatedAt: new Date().toISOString(),
      };
      await store.setJson(PROFILE_PREFIX + id, record);
      if (oldAvatarToDelete) {
        await store.deleteKey(AVATAR_MEDIA + oldAvatarToDelete).catch(() => {});
      }

      // Keep user's Marketplace store display owner name in sync if they have a store
      const shop = await store.getJson(STORE_PREFIX + id);
      if (shop && shop.owner !== nickname) {
        await store.setJson(STORE_PREFIX + id, { ...shop, owner: nickname });
      }

      const background = await buildPublicBackground(store, id);
      return json({ ok: true, profile: background || record });
    }

    return json({ error: 'Method not allowed.' }, 405);
  } catch (err) {
    console.error('Profile error', err?.name);
    return json({ error: 'Could not load profile. Please try again.' }, 500);
  }
}

export default (req) => handleProfile(req, getLicenseStore());
