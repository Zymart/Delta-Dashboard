import { generateLicenseKey, safeEqualHex, sha256Hex } from './lib/crypto.mjs';
import {
  appendKeyToIndex,
  fetchGithubLatestAppVersion,
  getAccountById,
  getAllKeyRecords,
  getGlobalConfig,
  getLicenseStore,
  saveAccount,
  saveGlobalConfig,
} from './lib/store.mjs';
import { sanitizeKeyForClient } from './lib/license-core.mjs';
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

async function isAuthorizedAdmin(req, store) {
  const session = await resolveVerifiedSession(req, store);
  if (session?.isOwner) return true;

  const secret = (process.env.ADMIN_API_SECRET || '').trim();
  const headerSecret = (req.headers.get('x-admin-secret') || '').trim();
  return Boolean(secret && headerSecret && safeEqualHex(sha256Hex(secret), sha256Hex(headerSecret)));
}

export default async (req) => {
  const store = getLicenseStore();
  if (!(await isAuthorizedAdmin(req, store))) {
    return json({ error: 'FORBIDDEN', message: 'Owner Discord account or valid admin secret required.' }, 403);
  }

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const [records, config, githubLatestVersion] = await Promise.all([
      getAllKeyRecords(store),
      getGlobalConfig(store),
      fetchGithubLatestAppVersion(forceRefresh),
    ]);
    const hasNewerGithubVersion = Boolean(
      githubLatestVersion &&
        (!config.latestAppVersion || compareSemver(githubLatestVersion, config.latestAppVersion) > 0)
    );
    const sanitized = records.map(sanitizeKeyForClient);
    const stats = {
      totalKeys: sanitized.length,
      unclaimedKeys: sanitized.filter((k) => !k.isRedeemed && k.status === 'active').length,
      boundDevices: sanitized.filter((k) => k.hwidBound).length,
      bannedKeys: sanitized.filter((k) => k.status === 'banned').length,
      blockedSpoofs: sanitized.reduce((acc, k) => acc + (k.spoofAttempts || 0), 0),
    };
    return json({ keys: sanitized, config, stats, githubLatestVersion, hasNewerGithubVersion });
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
        // Unclaimed redeemable key — NOT tied to any specific client until they redeem it in My Keys!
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
          expiresAt: null, // Timer starts ONLY when first activated in the ReLife app!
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

    if (action === 'updateKey') {
      const key = String(body.key || '').trim().toUpperCase();
      const rec = await store.getJson(`keys/${key}`);
      if (!rec) return json({ error: 'Key not found' }, 404);

      if (body.tier) rec.tier = String(body.tier);
      if (body.maxClones != null) rec.maxClones = Math.max(1, Math.min(9, Number(body.maxClones)));
      if (body.status === 'active' || body.status === 'banned') rec.status = body.status;
      if (body.daysValid != null) {
        const d = Math.max(0, Math.min(3650, Math.floor(Number(body.daysValid))));
        rec.durationDays = d;
        if (rec.firstActivatedAt) {
          rec.expiresAt = d > 0 ? new Date(Date.now() + d * 86400_000).toISOString() : null;
        } else {
          rec.expiresAt = null;
        }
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
