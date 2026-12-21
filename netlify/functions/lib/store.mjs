import { getStore } from '@netlify/blobs';
import { generateLicenseKey } from './crypto.mjs';

const STORE_NAME = 'delta-cloner-licenses';

export function createMemoryStore() {
  const map = new Map();
  return {
    async getJson(key) {
      return map.has(key) ? JSON.parse(map.get(key)) : null;
    },
    async setJson(key, value) {
      map.set(key, JSON.stringify(value));
    },
    async deleteKey(key) {
      map.delete(key);
    },
  };
}

export function getLicenseStore() {
  const blobs = getStore({ name: STORE_NAME, consistency: 'strong' });
  return {
    async getJson(key) {
      const val = await blobs.get(key, { type: 'json' });
      return val ?? null;
    },
    async setJson(key, value) {
      await blobs.setJSON(key, value);
    },
    async deleteKey(key) {
      await blobs.delete(key);
    },
  };
}

export function getOwnerDiscordIds() {
  return new Set(
    (process.env.OWNER_DISCORD_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function getSessionSecret() {
  return (
    process.env.SESSION_SECRET ||
    process.env.DISCORD_CLIENT_SECRET ||
    'dev-fallback-change-session-secret-on-netlify'
  );
}

export async function getAllKeyRecords(store) {
  const index = (await store.getJson('meta/key_index')) || { keys: [] };
  const list = [];
  for (const k of index.keys) {
    const rec = await store.getJson(`keys/${k}`);
    if (rec) list.push(rec);
  }
  return list;
}

export async function appendKeyToIndex(store, key) {
  const index = (await store.getJson('meta/key_index')) || { keys: [] };
  if (!index.keys.includes(key)) {
    index.keys.unshift(key);
    await store.setJson('meta/key_index', index);
  }
}

let _ghVerCache = { value: '', fetchedAt: 0 };

export async function fetchGithubLatestAppVersion(force = false) {
  const now = Date.now();
  if (!force && _ghVerCache.value && now - _ghVerCache.fetchedAt < 20_000) {
    return _ghVerCache.value;
  }
  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/Zymart/Rejoiner-App/main/pubspec.yaml?t=${now}`,
      { headers: { 'user-agent': 'ReLife-Dashboard', 'cache-control': 'no-cache' } }
    );
    if (res.ok) {
      const txt = await res.text();
      const m = txt.match(/^version:\s*([0-9]+\.[0-9]+\.[0-9]+)/m);
      if (m && m[1]) {
        _ghVerCache = { value: m[1].trim(), fetchedAt: now };
        return _ghVerCache.value;
      }
    }
  } catch {
    // ignore transient network errors
  }
  return _ghVerCache.value || '';
}

export async function getGlobalConfig(store) {
  const stored = (await store.getJson('meta/global_config')) || {};
  return {
    deltaDriveUrl: stored.deltaDriveUrl ?? (process.env.DEFAULT_DELTA_DRIVE_URL || ''),
    clonerApkUrl:
      stored.clonerApkUrl ||
      process.env.CLONER_APK_DOWNLOAD_URL ||
      'https://github.com/Zymart/Rejoiner-App/releases/download/latest/DeltaCloner.apk',
    announcement: stored.announcement || '',
    latestAppVersion: stored.latestAppVersion || '',
    minAppVersion: stored.minAppVersion || '',
    forceUpdate: Boolean(stored.forceUpdate),
    updateNotes: stored.updateNotes || '',
    updateEpoch: Number(stored.updateEpoch || 0),
    updatedAt: stored.updatedAt || null,
  };
}

export async function saveGlobalConfig(store, patch) {
  const cur = await getGlobalConfig(store);
  const cleanPatch = Object.fromEntries(
    Object.entries(patch || {}).filter(([, val]) => val !== undefined)
  );
  const bumpEpoch = Boolean(cleanPatch.bumpEpoch);
  delete cleanPatch.bumpEpoch;
  const next = {
    ...cur,
    ...cleanPatch,
    updateEpoch: bumpEpoch ? (Number(cur.updateEpoch || 0) + 1) : Number(cleanPatch.updateEpoch ?? cur.updateEpoch ?? 0),
    updatedAt: new Date().toISOString(),
  };
  await store.setJson('meta/global_config', next);
  return next;
}

export async function ensureDiscordUserKey(store, profile) {
  const ownerIds = getOwnerDiscordIds();
  const isOwner = ownerIds.has(String(profile.id));
  const userLink = await store.getJson(`users/${profile.id}`);

  if (userLink && userLink.key) {
    const existing = await store.getJson(`keys/${userLink.key}`);
    if (existing) {
      let changed = false;
      if (existing.ownerUsername !== profile.username) {
        existing.ownerUsername = profile.username;
        changed = true;
      }
      if (existing.ownerGlobalName !== (profile.global_name || profile.username)) {
        existing.ownerGlobalName = profile.global_name || profile.username;
        changed = true;
      }
      if (existing.ownerAvatar !== (profile.avatar || '')) {
        existing.ownerAvatar = profile.avatar || '';
        changed = true;
      }
      if (isOwner && existing.tier !== 'owner') {
        existing.tier = 'owner';
        existing.maxClones = 9;
        changed = true;
      }
      if (changed) {
        await store.setJson(`keys/${existing.key}`, existing);
      }
      return { record: existing, newlyProvisioned: false, isOwner };
    }
  }

  let newKey = generateLicenseKey();
  while (await store.getJson(`keys/${newKey}`)) {
    newKey = generateLicenseKey();
  }

  const now = new Date().toISOString();
  const record = {
    key: newKey,
    ownerDiscordId: String(profile.id),
    ownerUsername: profile.username,
    ownerGlobalName: profile.global_name || profile.username,
    ownerAvatar: profile.avatar || '',
    tier: isOwner ? 'owner' : 'starter',
    maxClones: isOwner ? 9 : 4,
    strictOneHwid: true,
    status: 'active',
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

  await store.setJson(`keys/${newKey}`, record);
  await store.setJson(`users/${profile.id}`, { key: newKey, createdAt: now });
  await appendKeyToIndex(store, newKey);
  return { record, newlyProvisioned: true, isOwner };
}
