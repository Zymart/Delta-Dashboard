import { sha256Hex } from './lib/crypto.mjs';
import { getClientIpHash, json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getLicenseStore } from './lib/store.mjs';
import { getPublicProfileMap } from './profile.mjs';

const REF_USER_PREFIX = 'referrals/users/';
const REF_CODE_PREFIX = 'referrals/codes/';
const REF_IP_PREFIX = 'ip_referrals/';
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const DISCOVERY_SOURCES = ['facebook', 'tiktok', 'discord', 'friend'];

const now = () => new Date().toISOString();

export function normalizeInviteCode(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('RL-')) return cleaned;
  if (/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(cleaned)) {
    return `RL-${cleaned}`;
  }
  return cleaned;
}

export function deriveInviteCode(storeId, salt = 0) {
  const hex = sha256Hex(`relife-invite-v1:${storeId}:${salt}`);
  let out = '';
  for (let i = 0; i < 6; i++) {
    const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    out += ALPHABET[byte % ALPHABET.length];
  }
  return `RL-${out}`;
}

export async function ensureUserReferral(store, storeId) {
  if (!storeId) return null;
  const userKey = REF_USER_PREFIX + storeId;
  const existing = await store.getJson(userKey);
  if (existing && existing.code) {
    const codeRec = await store.getJson(REF_CODE_PREFIX + existing.code);
    if (!codeRec) {
      await store.setJson(REF_CODE_PREFIX + existing.code, {
        code: existing.code,
        ownerId: storeId,
        createdAt: existing.createdAt || now(),
      });
    }
    return existing;
  }

  let code = '';
  for (let salt = 0; salt < 12; salt++) {
    const candidate = deriveInviteCode(storeId, salt);
    const codeKey = REF_CODE_PREFIX + candidate;
    const claimed = await store.compareJson(codeKey, null, {
      code: candidate,
      ownerId: storeId,
      createdAt: now(),
    });
    if (claimed) {
      code = candidate;
      break;
    }
    const existingOwner = await store.getJson(codeKey);
    if (existingOwner?.ownerId === storeId) {
      code = candidate;
      break;
    }
  }
  if (!code) code = deriveInviteCode(storeId, Date.now());

  const created = {
    id: storeId,
    code,
    discoverySource: existing?.discoverySource || '',
    referredBy: existing?.referredBy || '',
    referredByCode: existing?.referredByCode || '',
    onboardingDone: Boolean(existing?.onboardingDone),
    invitees: Array.isArray(existing?.invitees) ? existing.invitees : [],
    createdAt: existing?.createdAt || now(),
    updatedAt: now(),
  };
  await store.setJson(userKey, created);
  return created;
}

export async function getInviteCountForUser(store, storeId) {
  if (!storeId) return 0;
  const rec = await store.getJson(REF_USER_PREFIX + storeId);
  return Array.isArray(rec?.invitees) ? rec.invitees.length : 0;
}

async function creditInviter(store, inviterId, invitee) {
  const key = REF_USER_PREFIX + inviterId;
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = (await ensureUserReferral(store, inviterId)) || null;
    if (!current) return false;
    const list = Array.isArray(current.invitees) ? current.invitees : [];
    if (list.some((x) => x.id === invitee.id)) return true;
    const next = {
      ...current,
      invitees: [invitee, ...list],
      updatedAt: now(),
    };
    if (await store.compareJson(key, current, next)) return true;
  }
  return false;
}

async function resolveActorDisplay(store, session, storeId) {
  const custom = await store.getJson(`profiles/${storeId}`);
  const fallback =
    (session.account ? session.account.discordGlobalName || session.account.discordUsername : session.globalName || session.username) ||
    'Member';
  return custom?.nickname || fallback;
}

export async function handleReferrals(req, store) {
  try {
    const session = await resolveVerifiedSession(req, store);
    if (!session) return json({ error: 'Sign in to view your invite code.' }, 401);
    if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
      return json({ error: 'Verify your email and connect Discord first.' }, 403);
    }

    const myId = storeIdFor(session);
    const myRef = await ensureUserReferral(store, myId);
    const reqIpHash = getClientIpHash(req);
    const myIpHashes = Array.from(
      new Set(
        [
          reqIpHash,
          session.account?.registeredIpHash,
          session.account?.lastLoginIpHash,
          ...(Array.isArray(myRef.ipHashes) ? myRef.ipHashes : []),
        ].filter(Boolean),
      ),
    );
    if (myIpHashes.length > (Array.isArray(myRef.ipHashes) ? myRef.ipHashes.length : 0)) {
      myRef.ipHashes = myIpHashes.slice(0, 6);
      await store.setJson(REF_USER_PREFIX + myId, myRef);
    }

    if (req.method === 'GET') {
      const [allUsers, profileMap] = await Promise.all([
        store.listJson(REF_USER_PREFIX),
        getPublicProfileMap(store),
      ]);

      const invitees = (Array.isArray(myRef.invitees) ? myRef.invitees : []).map((inv) => {
        const p = profileMap.get(inv.id);
        return {
          id: inv.id,
          name: p?.nickname || inv.name || 'Member',
          username: p?.username || '',
          avatar: p?.avatar || '',
          joinedAt: inv.joinedAt || null,
        };
      });

      const referrerProf = myRef.referredBy ? profileMap.get(myRef.referredBy) : null;

      const leaderboard = allUsers
        .filter((u) => u && u.id && Array.isArray(u.invitees) && u.invitees.length > 0)
        .map((u) => {
          const p = profileMap.get(u.id);
          return {
            id: u.id,
            name: p?.nickname || 'Member',
            username: p?.username || '',
            avatar: p?.avatar || '',
            inviteCount: u.invitees.length,
            isMe: u.id === myId,
          };
        })
        .sort((a, b) => b.inviteCount - a.inviteCount || a.name.localeCompare(b.name))
        .slice(0, 10);

      return json({
        referral: {
          id: myId,
          code: myRef.code,
          inviteCount: invitees.length,
          discoverySource: myRef.discoverySource || '',
          onboardingDone: Boolean(myRef.onboardingDone || myRef.discoverySource),
          referredBy: myRef.referredBy || '',
          referredByCode: myRef.referredByCode || '',
          referredByName: referrerProf?.nickname || '',
          referredByAvatar: referrerProf?.avatar || '',
          invitees,
        },
        leaderboard,
      });
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'Invalid JSON.' }, 400);
      const action = String(body.action || '').trim();

      if (action === 'completeOnboarding') {
        if (myRef.onboardingDone || myRef.discoverySource) {
          return json({ error: 'Onboarding is only available for new users.' }, 409);
        }
        const rawSource = String(body.discoverySource || '').trim().toLowerCase();
        if (!DISCOVERY_SOURCES.includes(rawSource)) {
          return json({ error: 'Please choose where you found this website.' }, 400);
        }

        const rawCode = normalizeInviteCode(body.inviteCode);
        let inviterId = '';
        let appliedCode = '';

        if (rawSource === 'friend') {
          if (myRef.referredBy) {
            return json({ error: 'You already redeemed an invite code on this account.' }, 409);
          }
          if (!rawCode) {
            return json({ error: 'Enter your friend’s invite code.' }, 400);
          }
          const codeRec = await store.getJson(REF_CODE_PREFIX + rawCode);
          if (!codeRec || !codeRec.ownerId) {
            return json({ error: 'Invite code not found. Double-check the code with your friend.' }, 404);
          }
          if (codeRec.ownerId === myId) {
            return json({ error: 'You cannot use your own invite code.' }, 400);
          }
          // Block alt-account invite farming from the same IP address
          const inviterRef = await store.getJson(REF_USER_PREFIX + codeRec.ownerId);
          const inviterIps = new Set(Array.isArray(inviterRef?.ipHashes) ? inviterRef.ipHashes : []);
          if (myIpHashes.some((h) => inviterIps.has(h))) {
            return json({ error: 'You cannot use an invite code from the same IP address.' }, 403);
          }
          for (const h of myIpHashes) {
            const usedIp = await store.getJson(REF_IP_PREFIX + h);
            if (usedIp && usedIp.accountId !== myId) {
              return json({ error: 'An invite code has already been redeemed from this IP address.' }, 403);
            }
          }
          inviterId = codeRec.ownerId;
          appliedCode = codeRec.code;
        }

        const updated = {
          ...myRef,
          discoverySource: rawSource,
          referredBy: inviterId,
          referredByCode: appliedCode,
          ipHashes: myIpHashes.slice(0, 6),
          onboardingDone: true,
          updatedAt: now(),
        };
        await store.setJson(REF_USER_PREFIX + myId, updated);

        if (inviterId && !myRef.referredBy) {
          for (const h of myIpHashes) {
            await store.compareJson(REF_IP_PREFIX + h, null, {
              accountId: myId,
              inviterId,
              createdAt: now(),
            });
          }
          const myName = await resolveActorDisplay(store, session, myId);
          await creditInviter(store, inviterId, {
            id: myId,
            name: myName,
            joinedAt: now(),
          });
        }

        return json({
          ok: true,
          referral: {
            id: myId,
            code: updated.code,
            inviteCount: Array.isArray(updated.invitees) ? updated.invitees.length : 0,
            discoverySource: updated.discoverySource,
            onboardingDone: true,
            referredBy: updated.referredBy,
            referredByCode: updated.referredByCode,
          },
        });
      }

      return json({ error: 'Unknown referral action.' }, 400);
    }

    return json({ error: 'Method not allowed.' }, 405);
  } catch (err) {
    console.error('Referrals error', err?.name);
    return json({ error: 'Could not process invite request. Please try again.' }, 500);
  }
}

export default (req) => handleReferrals(req, getLicenseStore());
