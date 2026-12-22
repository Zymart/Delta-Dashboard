import { generateLicenseKey, safeEqualHex, sha256Hex } from './lib/crypto.mjs';
import {
  appendKeyToIndex,
  fetchGithubLatestAppVersion,
  getAccountById,
  getAllAccounts,
  getAllKeyRecords,
  getAllOrders,
  getGlobalConfig,
  getLicenseStore,
  getOwnerDiscordIds,
  saveAccount,
  saveGlobalConfig,
} from './lib/store.mjs';
import { applyKeyTimeChange, sanitizeKeyForClient } from './lib/license-core.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';

function compareSemver(a, b) {
  const pa = String(a || '').match(/\d+/g)?.map(Number) || [];
  const pb = String(b || '').match(/\d+/g)?.map(Number) || [];
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

async function resolveAdminAuth(req, store) {
  const session = await resolveVerifiedSession(req, store);
  if (session?.isOwner) {
    return { ok: true, isRootOwner: Boolean(session.isRootOwner), session };
  }
  const secret = (process.env.ADMIN_API_SECRET || '').trim();
  const headerSecret = (req.headers.get('x-admin-secret') || '').trim();
  if (secret && headerSecret && safeEqualHex(sha256Hex(secret), sha256Hex(headerSecret))) {
    return { ok: true, isRootOwner: true, session: null };
  }
  return { ok: false, isRootOwner: false, session: null };
}

function sanitizeAccountForOwner(acc) {
  return {
    id: acc.id,
    email: acc.email || '',
    emailVerified: Boolean(acc.emailVerified),
    discordId: acc.discordId || '',
    discordUsername: acc.discordUsername || '',
    discordGlobalName: acc.discordGlobalName || '',
    keyCount: Array.isArray(acc.keyIds) ? acc.keyIds.length : 0,
    banned: Boolean(acc.banned),
    locked: Number(acc.lockedUntil || 0) > Date.now(),
    createdAt: acc.createdAt || null,
    lastLoginAt: acc.lastLoginAt || null,
  };
}

export default async (req) => {
  const store = getLicenseStore();
  const auth = await resolveAdminAuth(req, store);
  if (!auth.ok) {
    return json({ error: 'FORBIDDEN', message: 'Owner access required.' }, 403);
  }

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const [records, config, githubLatestVersion, accounts, orders] = await Promise.all([
      getAllKeyRecords(store),
      getGlobalConfig(store),
      fetchGithubLatestAppVersion(forceRefresh),
      getAllAccounts(store),
      getAllOrders(store),
    ]);
    const hasNewerGithubVersion = Boolean(
      githubLatestVersion &&
        (!config.latestAppVersion || compareSemver(githubLatestVersion, config.latestAppVersion) > 0)
    );
    const sanitized = records.map(sanitizeKeyForClient);
    const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
    const stats = {
      totalKeys: sanitized.length,
      unclaimedKeys: sanitized.filter((k) => !k.isRedeemed && k.status === 'active').length,
      boundDevices: sanitized.filter((k) => k.hwidBound).length,
      bannedKeys: sanitized.filter((k) => k.status === 'banned').length,
      blockedSpoofs: sanitized.reduce((acc, k) => acc + (k.spoofAttempts || 0), 0),
      totalUsers: accounts.length,
      pendingOrders: pendingOrdersCount,
    };
    return json({
      keys: sanitized,
      users: accounts.map(sanitizeAccountForOwner),
      config,
      stats,
      isRootOwner: auth.isRootOwner,
      rootOwnerIds: Array.from(getOwnerDiscordIds()),
      githubLatestVersion,
      hasNewerGithubVersion,
    });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');

    if (action === 'createKey') {
      const now = new Date().toISOString();
      const durationDays = Math.max(0, Math.min(3650, Math.floor(Number(body.daysValid || 0))));
      const quantity = Math.max(1, Math.min(20, Math.floor(Number(body.quantity || 1))));
      const label = String(body.label || '').trim().slice(0, 80);
      const tier = ['starter', 'pro', 'owner'].includes(String(body.tier || '')) ? String(body.tier) : 'pro';
      const maxClones = Math.max(1, Math.min(9, Number(body.maxClones || (tier === 'starter' ? 4 : 9))));

      const created = [];
      for (let i = 0; i < quantity; i++) {
        let newKey = generateLicenseKey();
        while (await store.getJson(`keys/${newKey}`)) {
          newKey = generateLicenseKey();
        }
        const rec = {
          key: newKey,
          label,
          ownerAccountId: '',
          ownerEmail: '',
          ownerDiscordId: '',
          ownerUsername: '',
          ownerGlobalName: '',
          ownerAvatar: '',
          redeemedAt: null,
          tier,
          maxClones,
          strictOneHwid: true,
          status: 'active',
          durationDays,
          firstActivatedAt: null,
          expiresAt: null,
          createdAt: now,
          lastSeenAt: null,
          hwidBinding: null,
          spoofAttempts: 0,
          lastSpoofReason: '',
          lastSpoofAt: null,
          telemetry: null,
          webhookUrl: '',
        };
        await store.setJson(`keys/${newKey}`, rec);
        await appendKeyToIndex(store, newKey);
        created.push(sanitizeKeyForClient(rec));
      }
      return json({ ok: true, license: created[0], licenses: created });
    }

    if (action === 'extendKeyTime') {
      const key = String(body.key || '').trim().toUpperCase();
      const mode = String(body.mode || 'extend').trim();
      const days = Number(body.days || 0);
      const rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);
      applyKeyTimeChange(rec, { mode, days, nowMs: Date.now() });
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeKeyForClient(rec) });
    }

    if (action === 'extendAllKeys') {
      const days = Math.max(-365, Math.min(365, Math.trunc(Number(body.days || 0))));
      if (days === 0) return json({ error: 'Days must be non-zero.' }, 400);
      const all = await getAllKeyRecords(store);
      const nowMs = Date.now();
      let updated = 0;
      for (const rec of all) {
        if (rec.status !== 'active') continue;
        // Skip lifetime keys & already-expired keys when compensating active subscriptions
        const isLifetime = !rec.expiresAt && Number(rec.durationDays || 0) === 0;
        const isExpired = Boolean(rec.expiresAt && new Date(rec.expiresAt).getTime() <= nowMs);
        if (isLifetime || isExpired) continue;
        applyKeyTimeChange(rec, { mode: 'extend', days, nowMs });
        await store.setJson(`keys/${rec.key}`, rec);
        updated++;
      }
      return json({ ok: true, updated });
    }

    if (action === 'updateKey') {
      const key = String(body.key || '').trim().toUpperCase();
      const rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);

      if (body.tier) rec.tier = String(body.tier);
      if (body.maxClones != null) rec.maxClones = Math.max(1, Math.min(9, Number(body.maxClones)));
      if (body.status === 'active' || body.status === 'banned') rec.status = body.status;
      if (body.daysValid != null) {
        applyKeyTimeChange(rec, { mode: 'setDays', days: Number(body.daysValid), nowMs: Date.now() });
      }
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeKeyForClient(rec) });
    }

    if (action === 'resetHwid') {
      const key = String(body.key || '').trim().toUpperCase();
      const rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);
      rec.hwidBinding = null;
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeKeyForClient(rec) });
    }

    if (action === 'deleteKey') {
      const key = String(body.key || '').trim().toUpperCase();
      const rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);
      await store.deleteKey(`keys/${key}`);
      const index = (await store.getJson('meta/key_index')) || { keys: [] };
      index.keys = index.keys.filter((k) => k !== key);
      await store.setJson('meta/key_index', index);
      if (rec.ownerDiscordId && rec.ownerDiscordId !== 'manual') {
        const link = await store.getJson(`users/${rec.ownerDiscordId}`);
        if (link) {
          const nextKeys = (Array.isArray(link.keys) ? link.keys : link.key ? [link.key] : []).filter(
            (k) => k !== key
          );
          if (nextKeys.length === 0) {
            await store.deleteKey(`users/${rec.ownerDiscordId}`);
          } else {
            await store.setJson(`users/${rec.ownerDiscordId}`, {
              ...link,
              key: nextKeys[0],
              keys: nextKeys,
            });
          }
        }
      }
      if (rec.ownerAccountId) {
        const acc = await getAccountById(store, rec.ownerAccountId);
        if (acc && Array.isArray(acc.keyIds)) {
          acc.keyIds = acc.keyIds.filter((k) => k !== key);
          await saveAccount(store, acc);
        }
      }
      return json({ ok: true });
    }

    if (action === 'updateOwnerControl') {
      const patch = {};
      if (typeof body.maintenanceMode === 'boolean') patch.maintenanceMode = body.maintenanceMode;
      if (typeof body.maintenanceMessage === 'string')
        patch.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 300);
      if (typeof body.storeOpen === 'boolean') patch.storeOpen = body.storeOpen;
      if (typeof body.registrationsOpen === 'boolean') patch.registrationsOpen = body.registrationsOpen;
      if (typeof body.supportDiscordUrl === 'string')
        patch.supportDiscordUrl = body.supportDiscordUrl.trim().slice(0, 200);
      if (typeof body.announcement === 'string') patch.announcement = body.announcement.trim().slice(0, 300);
      if (typeof body.appKillSwitch === 'boolean') patch.appKillSwitch = body.appKillSwitch;
      if (typeof body.appKillMessage === 'string')
        patch.appKillMessage = body.appKillMessage.trim().slice(0, 300);
      if (typeof body.appBroadcastBanner === 'string')
        patch.appBroadcastBanner = body.appBroadcastBanner.trim().slice(0, 240);
      if (body.appGlobalMaxClones != null)
        patch.appGlobalMaxClones = Math.max(1, Math.min(9, Math.floor(Number(body.appGlobalMaxClones))));
      if (typeof body.appAllowCustomScripts === 'boolean')
        patch.appAllowCustomScripts = body.appAllowCustomScripts;
      if (body.appRejoinIntervalSec != null)
        patch.appRejoinIntervalSec = Math.max(5, Math.min(120, Math.floor(Number(body.appRejoinIntervalSec))));
      if (body.appFreezeTimeoutSec != null)
        patch.appFreezeTimeoutSec = Math.max(15, Math.min(300, Math.floor(Number(body.appFreezeTimeoutSec))));

      const next = await saveGlobalConfig(store, patch);
      return json({ ok: true, config: next });
    }

    if (action === 'manageOwners') {
      if (!auth.isRootOwner) {
        return json({ error: 'Only the primary Root Owner can add or remove Co-Owners.' }, 403);
      }
      const subAction = String(body.subAction || '');
      const discordId = String(body.discordId || '').replace(/\D/g, '').trim();
      if (discordId.length < 15 || discordId.length > 25) {
        return json({ error: 'Enter a valid numeric Discord User ID.' }, 400);
      }
      const cfg = await getGlobalConfig(store);
      const list = new Set(cfg.extraOwnerDiscordIds || []);
      if (subAction === 'add') {
        list.add(discordId);
      } else if (subAction === 'remove') {
        list.delete(discordId);
      } else {
        return json({ error: 'Invalid subAction.' }, 400);
      }
      const next = await saveGlobalConfig(store, { extraOwnerDiscordIds: Array.from(list) });
      return json({ ok: true, config: next });
    }

    if (action === 'manageUser') {
      const accountId = String(body.accountId || '').trim();
      const subAction = String(body.subAction || '').trim();
      const acc = await getAccountById(store, accountId);
      if (!acc) return json({ error: 'Account not found.' }, 404);
      const rootOwners = getOwnerDiscordIds();
      if (acc.discordId && rootOwners.has(String(acc.discordId))) {
        return json({ error: 'Cannot ban or lock a primary Root Owner account.' }, 403);
      }
      if (subAction === 'ban') {
        acc.banned = true;
        acc.tokenVersion = Number(acc.tokenVersion || 1) + 1; // Instant session revocation
      } else if (subAction === 'unban') {
        acc.banned = false;
      } else if (subAction === 'unlock') {
        acc.failedLogins = 0;
        acc.lockedUntil = 0;
      } else {
        return json({ error: 'Unknown user action.' }, 400);
      }
      acc.updatedAt = new Date().toISOString();
      await saveAccount(store, acc);
      return json({ ok: true, user: sanitizeAccountForOwner(acc) });
    }

    if (action === 'updateConfig' || action === 'pushUpdateAll') {
      let requestedVer = typeof body.latestAppVersion === 'string' ? body.latestAppVersion.trim() : undefined;
      if (action === 'pushUpdateAll') {
        const ghVer = await fetchGithubLatestAppVersion();
        if (ghVer && (!requestedVer || compareSemver(ghVer, requestedVer) > 0)) {
          requestedVer = ghVer;
        }
      }
      const next = await saveGlobalConfig(store, {
        deltaDriveUrl: typeof body.deltaDriveUrl === 'string' ? body.deltaDriveUrl.trim() : undefined,
        clonerApkUrl: typeof body.clonerApkUrl === 'string' ? body.clonerApkUrl.trim() : undefined,
        announcement: typeof body.announcement === 'string' ? body.announcement.trim() : undefined,
        latestAppVersion: requestedVer,
        minAppVersion: typeof body.minAppVersion === 'string' ? body.minAppVersion.trim() : undefined,
        updateNotes: typeof body.updateNotes === 'string' ? body.updateNotes.trim() : undefined,
        forceUpdate: typeof body.forceUpdate === 'boolean' ? body.forceUpdate : undefined,
        bumpEpoch: action === 'pushUpdateAll' || body.bumpEpoch === true,
      });
      return json({ ok: true, config: next });
    }

    return json({ error: 'Unknown action' }, 400);
  }

  return json({ error: 'Method not allowed' }, 405);
};
