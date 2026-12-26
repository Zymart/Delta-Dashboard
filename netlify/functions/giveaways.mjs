import crypto from 'node:crypto';
import { randomCode } from './lib/crypto.mjs';
import { getClientIpHash, json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getAccess } from './lib/roles.mjs';
import { getLicenseStore } from './lib/store.mjs';
import { getPublicProfileMap } from './profile.mjs';
import { ensureUserReferral, getInviteCountForUser } from './referrals.mjs';

const GIVEAWAY_PREFIX = 'giveaways/';
const VALID_ID = /^[a-f0-9]{16,32}$/;

const now = () => new Date().toISOString();

function cleanText(val, max) {
  if (typeof val !== 'string') return '';
  return val.replace(/\0/g, '').trim().slice(0, max);
}

function presentGiveaway(g, profileMap, viewerId, viewerInviteCount) {
  const entries = (Array.isArray(g.entries) ? g.entries : []).map((e) => {
    const p = profileMap.get(e.id);
    return {
      id: e.id,
      name: p?.nickname || e.name || 'Member',
      username: p?.username || '',
      avatar: p?.avatar || '',
      joinedAt: e.joinedAt || null,
    };
  });
  const winners = (Array.isArray(g.winners) ? g.winners : []).map((w) => {
    const p = profileMap.get(w.id);
    return {
      id: w.id,
      name: p?.nickname || w.name || 'Member',
      username: p?.username || '',
      avatar: p?.avatar || '',
      pickedAt: w.pickedAt || null,
    };
  });
  const creatorProf = g.createdBy?.id ? profileMap.get(g.createdBy.id) : null;
  const joined = Boolean(viewerId && entries.some((e) => e.id === viewerId));
  const minInvites = Math.max(0, Number(g.minInvites || 0));
  const eligible = viewerInviteCount >= minInvites;
  const remainingWinners = Math.max(0, Number(g.winnerCount || 1) - winners.length);
  const winnerIds = new Set(winners.map((w) => w.id));
  const remainingPoolCount = entries.filter((e) => !winnerIds.has(e.id)).length;

  return {
    id: g.id,
    prize: g.prize,
    description: g.description || '',
    winnerCount: Number(g.winnerCount || 1),
    drawAt: g.drawAt,
    minInvites,
    status: g.status || 'open',
    createdBy: {
      id: g.createdBy?.id || '',
      name: creatorProf?.nickname || g.createdBy?.name || 'Staff',
      avatar: creatorProf?.avatar || '',
    },
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
    entries,
    entryCount: entries.length,
    winners,
    joined,
    eligible,
    remainingWinners,
    remainingPoolCount,
  };
}

export async function handleGiveaways(req, store) {
  try {
    const session = await resolveVerifiedSession(req, store);
    const ready = Boolean(session && (session.isOwner || (session.emailVerified && session.discordConnected)));
    const viewerId = ready ? storeIdFor(session) : '';

    let canManage = false;
    let viewerInviteCount = 0;
    let viewerInviteCode = '';
    let profileConfigured = false;

    if (ready && viewerId) {
      const [access, refRec, customProfile] = await Promise.all([
        getAccess(store, session),
        ensureUserReferral(store, viewerId),
        store.getJson(`profiles/${viewerId}`),
      ]);
      canManage = Boolean(access.isOwner || access.isStaff);
      viewerInviteCount = Array.isArray(refRec?.invitees) ? refRec.invitees.length : 0;
      viewerInviteCode = refRec?.code || '';
      profileConfigured = Boolean(access.isOwner || customProfile?.configured || customProfile?.updatedAt);
    }

    if (req.method === 'GET') {
      const [list, profileMap] = await Promise.all([
        store.listJson(GIVEAWAY_PREFIX),
        getPublicProfileMap(store),
      ]);
      const statusRank = { open: 0, completed: 1, cancelled: 2 };
      const giveaways = list
        .filter((g) => g && g.id)
        .sort((a, b) => {
          const ra = statusRank[a.status] ?? 3;
          const rb = statusRank[b.status] ?? 3;
          if (ra !== rb) return ra - rb;
          if (a.status === 'open') {
            return Date.parse(a.drawAt || 0) - Date.parse(b.drawAt || 0);
          }
          return Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0);
        })
        .map((g) => presentGiveaway(g, profileMap, viewerId, viewerInviteCount));

      return json({
        giveaways,
        viewer: {
          authenticated: ready,
          id: viewerId,
          canManage,
          inviteCount: viewerInviteCount,
          inviteCode: viewerInviteCode,
          profileConfigured,
        },
      });
    }

    if (req.method === 'POST') {
      if (!ready || !viewerId) {
        return json({ error: 'Sign in and verify your account first.' }, 401);
      }
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON.' }, 400);
      const action = String(body.action || '').trim();

      if (action === 'create') {
        if (!canManage) {
          return json({ error: 'Only Staff and Owner can create giveaways.' }, 403);
        }
        const prize = cleanText(body.prize, 140);
        if (prize.length < 2) return json({ error: 'Enter the giveaway prize (at least 2 characters).' }, 400);
        const winnerCount = Number(body.winnerCount);
        if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 20) {
          return json({ error: 'Winners must be a whole number between 1 and 20.' }, 400);
        }
        const minInvites = Number(body.minInvites ?? 0);
        if (!Number.isInteger(minInvites) || minInvites < 0 || minInvites > 500) {
          return json({ error: 'Minimum invites must be between 0 and 500.' }, 400);
        }
        const drawMs = Date.parse(String(body.drawAt || ''));
        if (!Number.isFinite(drawMs)) {
          return json({ error: 'Choose a valid schedule date and time.' }, 400);
        }
        const description = cleanText(body.description, 500);
        const [profileMap, customProfile] = await Promise.all([
          getPublicProfileMap(store),
          store.getJson(`profiles/${viewerId}`),
        ]);
        const creatorName =
          customProfile?.nickname ||
          (session.account ? session.account.discordGlobalName || session.account.discordUsername : session.globalName || session.username) ||
          'Staff';
        const id = randomCode(16).toLowerCase();
        const ts = now();
        const giveaway = {
          id,
          prize,
          description,
          winnerCount,
          drawAt: new Date(drawMs).toISOString(),
          minInvites,
          status: 'open',
          createdBy: { id: viewerId, name: creatorName },
          createdAt: ts,
          updatedAt: ts,
          entries: [],
          winners: [],
        };
        await store.setJson(GIVEAWAY_PREFIX + id, giveaway);
        return json({ ok: true, giveaway: presentGiveaway(giveaway, profileMap, viewerId, viewerInviteCount) });
      }

      const id = String(body.id || '').trim().toLowerCase();
      if (!VALID_ID.test(id)) return json({ error: 'Invalid giveaway ID.' }, 400);
      const key = GIVEAWAY_PREFIX + id;

      if (action === 'join') {
        if (!profileConfigured) {
          return json({ error: 'Please configure your profile first before joining giveaways.' }, 403);
        }
        const liveInviteCount = await getInviteCountForUser(store, viewerId);
        const customProfile = await store.getJson(`profiles/${viewerId}`);
        const displayName =
          customProfile?.nickname ||
          (session.account ? session.account.discordGlobalName || session.account.discordUsername : session.globalName || session.username) ||
          'Member';
        const reqIpHash = getClientIpHash(req);
        const myIpHashes = Array.from(
          new Set(
            [reqIpHash, session.account?.registeredIpHash, session.account?.lastLoginIpHash].filter(Boolean),
          ),
        );

        for (let attempt = 0; attempt < 5; attempt++) {
          const current = await store.getJson(key);
          if (!current) return json({ error: 'Giveaway not found.' }, 404);
          if (current.status !== 'open') return json({ error: 'This giveaway is no longer open.' }, 409);
          const required = Math.max(0, Number(current.minInvites || 0));
          if (liveInviteCount < required) {
            return json(
              {
                error: `You need at least ${required} invite${required === 1 ? '' : 's'} to join this giveaway (you currently have ${liveInviteCount}).`,
              },
              403,
            );
          }
          const entries = Array.isArray(current.entries) ? current.entries : [];
          if (entries.some((e) => e.id === viewerId)) {
            return json({ error: 'You already joined this giveaway!' }, 409);
          }
          if (
            myIpHashes.length > 0 &&
            entries.some(
              (e) =>
                Array.isArray(e.ipHashes) && e.ipHashes.some((h) => myIpHashes.includes(h)),
            )
          ) {
            return json(
              { error: 'Only 1 entry per IP address is allowed in this giveaway.' },
              403,
            );
          }
          const next = {
            ...current,
            entries: [
              ...entries,
              {
                id: viewerId,
                name: displayName,
                joinedAt: now(),
                ...(myIpHashes.length ? { ipHashes: myIpHashes } : {}),
              },
            ],
            updatedAt: now(),
          };
          if (await store.compareJson(key, current, next)) {
            const profileMap = await getPublicProfileMap(store);
            return json({ ok: true, giveaway: presentGiveaway(next, profileMap, viewerId, liveInviteCount) });
          }
        }
        return json({ error: 'Giveaway is busy. Please try joining again.' }, 409);
      }

      if (action === 'spin') {
        if (!canManage) {
          return json({ error: 'Only Staff and Owner can spin the giveaway wheel.' }, 403);
        }
        for (let attempt = 0; attempt < 5; attempt++) {
          const current = await store.getJson(key);
          if (!current) return json({ error: 'Giveaway not found.' }, 404);
          if (current.status !== 'open') {
            return json({ error: 'This giveaway has already ended.' }, 409);
          }
          const entries = Array.isArray(current.entries) ? current.entries : [];
          const winners = Array.isArray(current.winners) ? current.winners : [];
          const winnerIds = new Set(winners.map((w) => w.id));
          const pool = entries.filter((e) => !winnerIds.has(e.id));
          if (pool.length === 0) {
            return json({ error: 'No eligible participants left to spin.' }, 400);
          }
          if (winners.length >= Number(current.winnerCount || 1)) {
            return json({ error: 'All winners have already been drawn.' }, 409);
          }

          const pickIdx = crypto.randomInt(pool.length);
          const chosen = pool[pickIdx];
          const pickedRecord = {
            id: chosen.id,
            name: chosen.name,
            pickedAt: now(),
          };
          const nextWinners = [...winners, pickedRecord];
          const finished = nextWinners.length >= Number(current.winnerCount || 1) || pool.length <= 1;
          const next = {
            ...current,
            winners: nextWinners,
            status: finished ? 'completed' : 'open',
            updatedAt: now(),
          };
          if (await store.compareJson(key, current, next)) {
            const profileMap = await getPublicProfileMap(store);
            const p = profileMap.get(chosen.id);
            return json({
              ok: true,
              pickedWinner: {
                id: chosen.id,
                name: p?.nickname || chosen.name || 'Member',
                username: p?.username || '',
                avatar: p?.avatar || '',
                pickedAt: pickedRecord.pickedAt,
              },
              winnerIndex: pickIdx,
              giveaway: presentGiveaway(next, profileMap, viewerId, viewerInviteCount),
            });
          }
        }
        return json({ error: 'Giveaway is busy. Try spinning again.' }, 409);
      }

      if (action === 'cancel') {
        if (!canManage) return json({ error: 'Only Staff and Owner can cancel giveaways.' }, 403);
        const current = await store.getJson(key);
        if (!current) return json({ error: 'Giveaway not found.' }, 404);
        const next = { ...current, status: 'cancelled', updatedAt: now() };
        await store.setJson(key, next);
        const profileMap = await getPublicProfileMap(store);
        return json({ ok: true, giveaway: presentGiveaway(next, profileMap, viewerId, viewerInviteCount) });
      }

      if (action === 'reopen') {
        if (!canManage) return json({ error: 'Only Staff and Owner can reopen giveaways.' }, 403);
        const current = await store.getJson(key);
        if (!current) return json({ error: 'Giveaway not found.' }, 404);
        const clearWinners = body.clearWinners === true || current.status === 'completed';
        const next = {
          ...current,
          status: 'open',
          ...(clearWinners ? { winners: [] } : {}),
          updatedAt: now(),
        };
        await store.setJson(key, next);
        const profileMap = await getPublicProfileMap(store);
        return json({ ok: true, giveaway: presentGiveaway(next, profileMap, viewerId, viewerInviteCount) });
      }

      if (action === 'delete') {
        if (!canManage) return json({ error: 'Only Staff and Owner can delete giveaways.' }, 403);
        await store.deleteKey(key);
        return json({ ok: true, deletedId: id });
      }

      return json({ error: 'Unknown giveaway action.' }, 400);
    }

    return json({ error: 'Method not allowed.' }, 405);
  } catch (err) {
    console.error('Giveaways error', err?.name);
    return json({ error: 'Giveaways unavailable. Please retry.' }, 500);
  }
}

export default (req) => handleGiveaways(req, getLicenseStore());
