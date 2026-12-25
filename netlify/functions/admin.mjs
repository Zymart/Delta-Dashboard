import { generateLicenseKey, safeEqualHex, sha256Hex } from './lib/crypto.mjs';
import {
  appendKeyToIndex,
  enqueueBotEvent,
  fetchGithubLatestAppVersion,
  fetchGithubLatestReleaseNotes,
  getAccountByDiscordId,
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
import { storeIdFor } from './lib/identity.mjs';
import {
  STAFF_PERMISSIONS,
  assignStaff,
  assignSupport,
  assignVerifiedSeller,
  getAccess,
  getVerifiedSellers,
  hasKeyPermission,
  hasMemberPermission,
  hasOrderPermission,
  hasProductPermission,
  isStaffAccount,
  isSupportAccount,
  isVerifiedSeller,
  ownerIds,
  setStaffPermissions,
  setSupportPermissions,
  staffPermissions,
  supportPermissions,
} from './lib/roles.mjs';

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
  if (session?.isOwner) return getAccess(store, session);
  const secret = (process.env.ADMIN_API_SECRET || '').trim();
  const headerSecret = (req.headers.get('x-admin-secret') || '').trim();
  if (secret && headerSecret && safeEqualHex(sha256Hex(secret), sha256Hex(headerSecret))) {
    return getAccess(store, { isOwner: true, isRootOwner: true });
  }
  return getAccess(store, session);
}

async function accountRole(store, acc) {
  if (ownerIds(await getGlobalConfig(store)).has(String(acc.discordId))) return 'owner';
  if (await isStaffAccount(store, acc.id)) return 'staff';
  if (await isSupportAccount(store, acc.id)) return 'support';
  return 'member';
}

async function accountDetails(store, acc, role) {
  const verified = await isVerifiedSeller(store, storeIdFor({ accountId: acc.id }));
  return sanitizeAccount(acc, role, verified);
}

function sanitizeAccount(acc, role, verified) {
  return {
    id: acc.id,
    role,
    isVerifiedSeller: verified,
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

function sanitizeAdminKey(rec, auth) {
  const key = sanitizeKeyForClient(rec);
  if (!auth.isOwner) {
    delete key.webhookUrl;
    delete key.notifications;
    delete key.telemetry;
  }
  return key;
}

function canManageKey(rec, owners) {
  return rec.tier !== 'owner' && !owners.has(String(rec.ownerDiscordId));
}

const SINGLE_KEY_ACTIONS = ['extendKeyTime', 'updateKey', 'resetHwid', 'deleteKey'];
const KEY_ACTIONS = [...SINGLE_KEY_ACTIONS, 'createKey', 'extendAllKeys'];

export default (req) => handleAdmin(req, getLicenseStore());

export async function handleAdmin(req, store) {
  const auth = await resolveAdminAuth(req, store);
  const canViewKeys = auth.isOwner || hasKeyPermission(auth.permissions, 'view');
  const canViewMembers = auth.isOwner || hasMemberPermission(auth.permissions, 'view');
  const canViewOrders = auth.isOwner || hasOrderPermission(auth.permissions, 'view');
  const canViewProducts = auth.isOwner || hasProductPermission(auth.permissions, 'view');
  if (!canViewKeys && !canViewMembers && !canViewOrders && !canViewProducts) {
    return json({ error: 'FORBIDDEN', message: 'Administrative access required.' }, 403);
  }

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const [
      records,
      config,
      githubLatestVersion,
      githubLatestNotes,
      accounts,
      orders,
      staff,
      support,
      permissions,
      supPermissions,
      sellers,
    ] = await Promise.all([
      canViewKeys ? getAllKeyRecords(store) : [],
      getGlobalConfig(store),
      auth.isOwner ? fetchGithubLatestAppVersion(forceRefresh) : '',
      auth.isOwner ? fetchGithubLatestReleaseNotes(forceRefresh) : '',
      canViewMembers ? getAllAccounts(store) : [],
      canViewOrders ? getAllOrders(store) : [],
      canViewMembers ? store.listJson('staff/') : [],
      canViewMembers ? store.listJson('support/') : [],
      auth.isOwner ? staffPermissions(store) : auth.permissions,
      auth.isOwner ? supportPermissions(store) : [],
      canViewMembers ? getVerifiedSellers(store) : new Set(),
    ]);
    const owners = ownerIds(config);
    const staffIds = new Set(staff.map((entry) => entry.accountId));
    const supportIds = new Set(support.map((entry) => entry.accountId));
    const users = accounts.map((acc) => {
      const role = owners.has(String(acc.discordId))
        ? 'owner'
        : staffIds.has(acc.id)
          ? 'staff'
          : supportIds.has(acc.id)
            ? 'support'
            : 'member';
      return sanitizeAccount(acc, role, sellers.has(storeIdFor({ accountId: acc.id })));
    });
    const hasNewerGithubVersion = Boolean(
      githubLatestVersion &&
        (!config.latestAppVersion || compareSemver(githubLatestVersion, config.latestAppVersion) > 0)
    );
    const sanitized = records
      .filter((rec) => auth.isOwner || canManageKey(rec, owners))
      .map((rec) => sanitizeAdminKey(rec, auth));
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
      ...auth,
      staffPermissions: permissions,
      supportPermissions: supPermissions,
      keys: sanitized,
      users,
      config: auth.isOwner ? config : {},
      stats,
      rootOwnerIds: auth.isOwner ? Array.from(getOwnerDiscordIds()) : [],
      githubLatestVersion,
      githubLatestNotes,
      hasNewerGithubVersion,
    });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    // All new actions default to owner-only until explicitly delegated.
    if (!auth.isOwner) {
      let allowed = false;
      if (action === 'manageUser') {
        const sub = String(body.subAction || '').trim();
        allowed =
          sub === 'unlock'
            ? hasMemberPermission(auth.permissions, 'unlock')
            : (sub === 'ban' || sub === 'unban') && hasMemberPermission(auth.permissions, 'ban');
      }
      if (KEY_ACTIONS.includes(action)) {
        allowed = hasKeyPermission(auth.permissions, action);
        if (action === 'updateKey' && body.daysValid != null && !hasKeyPermission(auth.permissions, 'time')) {
          allowed = false;
        }
      }
      if (!allowed) return json({ error: 'Permission denied.' }, 403);
      if (body.tier != null && body.tier !== 'standard') {
        return json({ error: 'Only owners can assign elevated key tiers.' }, 403);
      }
    }

    if (action === 'setStaffPermissions') {
      if (!Array.isArray(body.permissions) || body.permissions.some((p) => !STAFF_PERMISSIONS.includes(p))) {
        return json({ error: 'Invalid Staff permissions.' }, 400);
      }
      return json({ ok: true, staffPermissions: await setStaffPermissions(store, body.permissions) });
    }

    if (action === 'setSupportPermissions') {
      if (!Array.isArray(body.permissions) || body.permissions.some((p) => !STAFF_PERMISSIONS.includes(p))) {
        return json({ error: 'Invalid Support permissions.' }, 400);
      }
      return json({ ok: true, supportPermissions: await setSupportPermissions(store, body.permissions) });
    }

    if (action === 'setVerifiedSeller') {
      if (typeof body.verified !== 'boolean') return json({ error: 'Choose whether to verify this seller.' }, 400);
      const acc = await getAccountById(store, String(body.accountId || '').trim());
      if (!acc) return json({ error: 'Account not found.' }, 404);
      if (body.verified && (acc.banned || !acc.emailVerified || !acc.discordId)) {
        return json({ error: 'Verified Sellers need an active account with verified email and linked Discord.' }, 400);
      }
      const role = await accountRole(store, acc);
      await assignVerifiedSeller(store, acc.id, body.verified);
      return json({ ok: true, user: sanitizeAccount(acc, role, body.verified) });
    }

    if (action === 'setMemberRole') {
      if (!['staff', 'support', 'member'].includes(body.role)) {
        return json({ error: 'Choose Staff, Support or Member.' }, 400);
      }
      const acc = await getAccountById(store, String(body.accountId || '').trim());
      if (!acc) return json({ error: 'Account not found.' }, 404);
      if (ownerIds(await getGlobalConfig(store)).has(String(acc.discordId))) {
        return json({ error: 'Owner roles cannot be changed here.' }, 403);
      }
      if ((body.role === 'staff' || body.role === 'support') && (acc.banned || !acc.emailVerified || !acc.discordId)) {
        return json({ error: 'Staff and Support need an active account with verified email and linked Discord.' }, 400);
      }
      if (body.role === 'staff') {
        await assignStaff(store, acc.id, true);
      } else if (body.role === 'support') {
        await assignSupport(store, acc.id, true);
      } else {
        await assignStaff(store, acc.id, false);
        await assignSupport(store, acc.id, false);
      }
      return json({ ok: true, user: await accountDetails(store, acc, body.role) });
    }

    const key = String(body?.key || '').trim().toUpperCase();
    let rec;
    if (SINGLE_KEY_ACTIONS.includes(action)) {
      rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);
      if (!auth.isOwner && !canManageKey(rec, ownerIds(await getGlobalConfig(store)))) {
        return json({ error: 'Owner keys are protected.' }, 403);
      }
    }

    if (action === 'createKey') {
      const now = new Date().toISOString();
      const durationDays = Math.max(0, Math.min(3650, Math.floor(Number(body.daysValid || 0))));
      const quantity = Math.max(1, Math.min(20, Math.floor(Number(body.quantity || 1))));
      const label = String(body.label || '').trim().slice(0, 80);
      const tier = body.tier === 'owner' ? 'owner' : 'standard';
      const maxClones = 9;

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
        created.push(sanitizeAdminKey(rec, auth));
      }
      return json({ ok: true, license: created[0], licenses: created });
    }

    if (action === 'extendKeyTime') {
      const mode = String(body.mode || 'extend').trim();
      const days = Number(body.days || 0);
      applyKeyTimeChange(rec, { mode, days, nowMs: Date.now() });
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeAdminKey(rec, auth) });
    }

    if (action === 'extendAllKeys') {
      const days = Math.max(-365, Math.min(365, Math.trunc(Number(body.days || 0))));
      if (days === 0) return json({ error: 'Days must be non-zero.' }, 400);
      const all = await getAllKeyRecords(store);
      const owners = auth.isOwner ? null : ownerIds(await getGlobalConfig(store));
      const nowMs = Date.now();
      let updated = 0;
      for (const rec of all) {
        if (!auth.isOwner && !canManageKey(rec, owners)) continue;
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
      if (body.tier) rec.tier = String(body.tier);
      if (body.maxClones != null) rec.maxClones = Math.max(1, Math.min(9, Number(body.maxClones)));
      if (body.status === 'active' || body.status === 'banned') rec.status = body.status;
      if (body.daysValid != null) {
        applyKeyTimeChange(rec, { mode: 'setDays', days: Number(body.daysValid), nowMs: Date.now() });
      }
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeAdminKey(rec, auth) });
    }

    if (action === 'resetHwid') {
      rec.hwidBinding = null;
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, license: sanitizeAdminKey(rec, auth) });
    }

    if (action === 'deleteKey') {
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
        const account = await getAccountByDiscordId(store, discordId);
        if (account) {
          await assignStaff(store, account.id, false);
          await assignSupport(store, account.id, false);
        }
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
      const role = await accountRole(store, acc);
      const allowedTarget = auth.isOwner || (auth.isStaff ? (role === 'member' || role === 'support') : role === 'member');
      if (!allowedTarget) {
        return json({ error: 'You cannot moderate accounts with equal or higher role.' }, 403);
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
      return json({ ok: true, user: await accountDetails(store, acc, role) });
    }

    if (action === 'updateConfig' || action === 'pushUpdateAll') {
      let requestedVer = typeof body.latestAppVersion === 'string' ? body.latestAppVersion.trim() : undefined;
      let requestedNotes = typeof body.updateNotes === 'string' ? body.updateNotes.trim() : undefined;
      if (action === 'pushUpdateAll') {
        const [ghVer, ghNotes] = await Promise.all([
          fetchGithubLatestAppVersion(true),
          fetchGithubLatestReleaseNotes(true),
        ]);
        if (ghVer && (!requestedVer || compareSemver(ghVer, requestedVer) > 0)) {
          requestedVer = ghVer;
        }
        if (ghNotes && !requestedNotes) {
          requestedNotes = ghNotes;
        }
      }
      const next = await saveGlobalConfig(store, {
        deltaDriveUrl: typeof body.deltaDriveUrl === 'string' ? body.deltaDriveUrl.trim() : undefined,
        clonerApkUrl: typeof body.clonerApkUrl === 'string' ? body.clonerApkUrl.trim() : undefined,
        announcement: typeof body.announcement === 'string' ? body.announcement.trim() : undefined,
        latestAppVersion: requestedVer,
        minAppVersion: typeof body.minAppVersion === 'string' ? body.minAppVersion.trim() : undefined,
        updateNotes: requestedNotes,
        forceUpdate: typeof body.forceUpdate === 'boolean' ? body.forceUpdate : undefined,
        bumpEpoch: action === 'pushUpdateAll' || body.bumpEpoch === true,
      });
      if (action === 'pushUpdateAll') {
        await enqueueBotEvent(store, {
          type: 'release_announcement',
          channelId: '1585655471732293733',
          version: next.latestAppVersion,
          notes: next.updateNotes,
          forceUpdate: Boolean(next.forceUpdate),
          updateEpoch: Number(next.updateEpoch || 0),
        });
      }
      return json({ ok: true, config: next });
    }

    return json({ error: 'Unknown action' }, 400);
  }

  return json({ error: 'Method not allowed' }, 405);
}
