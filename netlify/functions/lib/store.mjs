import { getStore } from '@netlify/blobs';
import { isDeepStrictEqual } from 'node:util';
import { generateLicenseKey, randomCode } from './crypto.mjs';

const STORE_NAME = 'delta-cloner-licenses';

export function createMemoryStore() {
  const map = new Map();
  return {
    async compareJson(key, expected, value) {
      if ((map.get(key) ?? null) !== (expected === null ? null : JSON.stringify(expected))) return false;
      if (value === null) map.delete(key);
      else map.set(key, JSON.stringify(value));
      return true;
    },
    async listJson(prefix) {
      return Array.from(map.keys()).filter((key) => key.startsWith(prefix)).map((key) => JSON.parse(map.get(key)));
    },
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
  const redisUrl = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const redisToken = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (redisUrl && redisToken) {
    const prefix = (process.env.KV_KEY_PREFIX || 'relife:').trim();
    const run = async (cmd) => {
      const res = await fetch(redisUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${redisToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(cmd),
      });
      if (!res.ok) {
        throw new Error(`Upstash Redis failed (${res.status}): ${await res.text().catch(() => '')}`);
      }
      const data = await res.json();
      if (data?.error) throw new Error(`Upstash Redis error: ${data.error}`);
      return data?.result;
    };
    return {
      // Compare and write inside Redis. Claims and stock changes cannot race across functions.
      async compareJson(key, expected, value) {
        if (expected === null) return (await run(['SET', prefix + key, JSON.stringify(value), 'NX'])) === 'OK';
        const script = `
          if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
          if ARGV[2] == 'null' then redis.call('DEL', KEYS[1])
          else redis.call('SET', KEYS[1], ARGV[2]) end
          return 1`;
        return Number(await run(['EVAL', script, 1, prefix + key, JSON.stringify(expected), JSON.stringify(value)])) === 1;
      },
      async listJson(path) {
        const pattern = (prefix + path).replace(/[\\*?[\]]/g, '\\$&') + '*';
        const keys = new Set();
        let cursor = '0';
        do {
          const [next, batch] = await run(['SCAN', cursor, 'MATCH', pattern, 'COUNT', 500]);
          for (const key of batch) keys.add(key);
          cursor = String(next);
        } while (cursor !== '0');
        const values = [];
        const names = [...keys];
        for (let i = 0; i < names.length; i += 100) {
          const batch = await run(['MGET', ...names.slice(i, i + 100)]);
          for (const raw of batch) {
            if (raw != null) values.push(typeof raw === 'string' ? JSON.parse(raw) : raw);
          }
        }
        return values;
      },
      async getJson(key) {
        const raw = await run(['GET', `${prefix}${key}`]);
        if (raw === null || raw === undefined) return null;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      },
      async setJson(key, value) {
        await run(['SET', `${prefix}${key}`, JSON.stringify(value)]);
      },
      async deleteKey(key) {
        await run(['DEL', `${prefix}${key}`]);
      },
    };
  }

  const sbUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const sbKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (sbUrl && sbKey) {
    const table = (process.env.SUPABASE_KV_TABLE || 'relife_kv').trim();
    const base = `${sbUrl}/rest/v1/${encodeURIComponent(table)}`;
    const headers = (extra = {}) => ({
      apikey: sbKey,
      authorization: `Bearer ${sbKey}`,
      'content-type': 'application/json',
      ...extra,
    });
    return {
      async compareJson(key, expected, value) {
        const target = base + '?key=eq.' + encodeURIComponent(key);
        let url = base;
        let revision = Date.now();
        if (expected !== null) {
          const read = await fetch(target + '&select=value,updated_at', {headers: headers()});
          if (!read.ok) throw Error('Could not read record revision.');
          const [row] = await read.json();
          if (!row || !isDeepStrictEqual(row.value, expected)) return false;
          revision = Math.max(revision, Date.parse(row.updated_at) + 1);
          url = target + '&updated_at=eq.' + encodeURIComponent(row.updated_at);
        }
        const updated_at = new Date(revision).toISOString();
        const response = await fetch(url, {
          method: expected === null ? 'POST' : value === null ? 'DELETE' : 'PATCH',
          headers: headers({ prefer: 'return=representation' }),
          body: value === null ? undefined : JSON.stringify({key, value, updated_at}),
        });
        if (response.status === 409) return false;
        if (!response.ok) throw Error('Could not save record revision.');
        return (await response.json()).length === 1;
      },
      async listJson(prefix) {
        const values = [];
        const query = new URLSearchParams({
          key: 'like.' + prefix.replace(/[\\%_]/g, '\\$&') + '*',
          select: 'key,value', order: 'key.asc', limit: '250',
        });
        while (true) {
          const res = await fetch(base + '?' + query, { headers: headers({ 'cache-control': 'no-store' }) });
          if (!res.ok) throw new Error('Supabase list failed (' + res.status + ')');
          const rows = await res.json();
          for (const row of rows) values.push(row.value);
          if (rows.length < 250) break;
          query.set('and', '(key.gt.' + rows.at(-1).key + ')');
        }
        return values;
      },
      async getJson(key) {
        const res = await fetch(`${base}?key=eq.${encodeURIComponent(key)}&select=value`, {
          method: 'GET',
          headers: headers({ 'cache-control': 'no-store' }),
        });
        if (!res.ok) {
          throw new Error(`Supabase GET failed (${res.status}): ${await res.text().catch(() => '')}`);
        }
        const rows = await res.json();
        return Array.isArray(rows) && rows.length > 0 ? rows[0].value ?? null : null;
      },
      async setJson(key, value) {
        const res = await fetch(base, {
          method: 'POST',
          headers: headers({ prefer: 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify([{ key, value, updated_at: new Date().toISOString() }]),
        });
        if (!res.ok) {
          throw new Error(`Supabase SET failed (${res.status}): ${await res.text().catch(() => '')}`);
        }
      },
      async deleteKey(key) {
        const res = await fetch(`${base}?key=eq.${encodeURIComponent(key)}`, {
          method: 'DELETE',
          headers: headers(),
        });
        if (!res.ok) {
          throw new Error(`Supabase DELETE failed (${res.status}): ${await res.text().catch(() => '')}`);
        }
      },
    };
  }

  const blobs = getStore({ name: STORE_NAME, consistency: 'strong' });
  return {
    async compareJson(key, expected, value) {
      if (expected === null) return (await blobs.setJSON(key, value, {onlyIfNew:true})).modified;
      const row = await blobs.getWithMetadata(key, {type:'json'});
      if (!row || !isDeepStrictEqual(row.data, expected)) return false;
      let etag = row.etag;
      // Some blob endpoints expose ETags on listings only. Re-read after the
      // revision lookup so a newer revision cannot authorize an older change.
      if (!etag) {
        const entries = await blobs.list({prefix:key});
        etag = entries.blobs.find(b=>b.key === key)?.etag;
        if (!etag || !isDeepStrictEqual(await blobs.get(key, {type:'json'}), expected)) return false;
      }
      const result = await blobs.setJSON(key, value, {onlyIfMatch:etag});
      // Only random, non-reused post IDs use conditional delete.
      if (result.modified && value === null) await blobs.delete(key);
      return result.modified;
    },
    async listJson(prefix) {
      const values = [];
      const { blobs: entries } = await blobs.list({ prefix });
      for (let i = 0; i < entries.length; i += 12) {
        const rows = await Promise.all(entries.slice(i, i + 12).map(({ key }) => blobs.get(key, { type: 'json' })));
        values.push(...rows.filter(Boolean));
      }
      return values;
    },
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

export async function getEffectiveOwnerDiscordIds(store) {
  const ids = getOwnerDiscordIds();
  try {
    const cfg = (await store.getJson('meta/global_config')) || {};
    if (Array.isArray(cfg.extraOwnerDiscordIds)) {
      for (const id of cfg.extraOwnerDiscordIds) {
        const clean = String(id || '').trim();
        if (clean) ids.add(clean);
      }
    }
  } catch {
    // ignore
  }
  return ids;
}

// A process-local fallback for tests. Deployments must share a persistent secret.
const ephemeralSecret = randomCode(32);
export function getSessionSecret() {
  return (
    process.env.SESSION_SECRET ||
    process.env.DISCORD_CLIENT_SECRET ||
    ephemeralSecret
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

export async function getProducts(store) {
  const data = await store.getJson('store/products');
  return Array.isArray(data?.items) ? data.items : [];
}

export async function saveProducts(store, items) {
  await store.setJson('store/products', { items, updatedAt: new Date().toISOString() });
  return items;
}

export async function getOrderIndex(store) {
  const idx = await store.getJson('meta/order_index');
  return Array.isArray(idx?.ids) ? idx.ids : [];
}

export async function appendOrderToIndex(store, id) {
  const ids = await getOrderIndex(store);
  if (!ids.includes(id)) {
    ids.unshift(id);
    await store.setJson('meta/order_index', { ids: ids.slice(0, 500) });
  }
}

export async function getAllOrders(store) {
  const ids = await getOrderIndex(store);
  const out = [];
  for (const id of ids) {
    const o = await store.getJson(`orders/${id}`);
    if (o) out.push(o);
  }
  return out;
}

export async function getOrdersForUser(store, discordId) {
  const idx = await store.getJson(`user_orders/${discordId}`);
  const ids = Array.isArray(idx?.ids) ? idx.ids : [];
  const out = [];
  for (const id of ids) {
    const o = await store.getJson(`orders/${id}`);
    if (o && o.discordId === String(discordId)) out.push(o);
  }
  return out;
}

export async function appendOrderToUser(store, discordId, orderId) {
  const key = `user_orders/${discordId}`;
  const idx = (await store.getJson(key)) || { ids: [] };
  const ids = Array.isArray(idx.ids) ? idx.ids : [];
  if (!ids.includes(orderId)) {
    ids.unshift(orderId);
    await store.setJson(key, { ids: ids.slice(0, 100) });
  }
}

export async function isRefUsed(store, refHash) {
  const existing = await store.getJson(`used_refs/${refHash}`);
  return Boolean(existing);
}

export async function markRefUsed(store, refHash, orderId) {
  await store.setJson(`used_refs/${refHash}`, { orderId, createdAt: new Date().toISOString() });
}

export async function getStockFeed(store) {
  const data = await store.getJson('meta/stock_feed');
  return Array.isArray(data?.events) ? data.events : [];
}

export async function appendStockFeed(store, event) {
  const events = await getStockFeed(store);
  events.unshift({
    id: `sf_${Date.now()}_${Math.floor(Math.random() * 999)}`,
    ...event,
    createdAt: new Date().toISOString(),
  });
  await store.setJson('meta/stock_feed', { events: events.slice(0, 12) });
}

// --- Hardened User Account Store (Gmail + Password + Mandatory Discord + Multi-Key) ---
export async function getAccountById(store, accountId) {
  if (!accountId) return null;
  return await store.getJson(`accounts/${accountId}`);
}

export async function saveAccount(store, account) {
  await store.setJson(`accounts/${account.id}`, account);
  return account;
}

export async function appendAccountToIndex(store, accountId) {
  if (!accountId) return;
  const idx = (await store.getJson('meta/account_index')) || { ids: [] };
  const ids = Array.isArray(idx.ids) ? idx.ids : [];
  if (!ids.includes(accountId)) {
    ids.unshift(accountId);
    await store.setJson('meta/account_index', { ids: ids.slice(0, 2000) });
  }
}

export async function getAllAccounts(store) {
  const idx = (await store.getJson('meta/account_index')) || { ids: [] };
  const ids = Array.isArray(idx.ids) ? idx.ids : [];
  const out = [];
  for (const id of ids) {
    const acc = await getAccountById(store, id);
    if (acc) out.push(acc);
  }
  return out;
}

export async function getAccountByEmailHash(store, emailHash) {
  const link = await store.getJson(`email_index/${emailHash}`);
  if (!link?.accountId) return null;
  return await getAccountById(store, link.accountId);
}

export async function getAccountByDiscordId(store, discordId) {
  if (!discordId) return null;
  const link = await store.getJson(`discord_index/${discordId}`);
  if (!link?.accountId) return null;
  return await getAccountById(store, link.accountId);
}

export async function getKeysForUser(store, { accountId = '', discordId = '' } = {}) {
  const keyCodes = new Set();
  if (accountId) {
    const acc = await getAccountById(store, accountId);
    if (Array.isArray(acc?.keyIds)) acc.keyIds.forEach((k) => keyCodes.add(k));
  }
  if (discordId) {
    const link = await store.getJson(`users/${discordId}`);
    if (link?.key) keyCodes.add(link.key);
    if (Array.isArray(link?.keys)) link.keys.forEach((k) => keyCodes.add(k));
  }
  const out = [];
  for (const code of keyCodes) {
    const rec = await store.getJson(`keys/${code}`);
    if (rec) out.push(rec);
  }
  return out.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

export async function attachKeyToUser(store, { accountId = '', discordId = '', key }) {
  if (!key) return;
  if (accountId) {
    const acc = await getAccountById(store, accountId);
    if (acc) {
      const list = Array.isArray(acc.keyIds) ? acc.keyIds : [];
      if (!list.includes(key)) {
        list.unshift(key);
        acc.keyIds = list;
        await saveAccount(store, acc);
      }
    }
  }
  if (discordId) {
    const link = (await store.getJson(`users/${discordId}`)) || {};
    const list = Array.isArray(link.keys) ? link.keys : link.key ? [link.key] : [];
    if (!list.includes(key)) list.unshift(key);
    await store.setJson(`users/${discordId}`, {
      ...link,
      key: list[0],
      keys: list,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function appendAccountNotification(store, { accountId = '', discordId = '', notification }) {
  const MAX_NOTIFS = 30;
  let acc = accountId ? await getAccountById(store, accountId) : null;
  if (!acc && discordId) acc = await getAccountByDiscordId(store, discordId);
  if (acc) {
    const list = Array.isArray(acc.notifications) ? acc.notifications : [];
    list.unshift(notification);
    acc.notifications = list.slice(0, MAX_NOTIFS);
    await saveAccount(store, acc);
  }
}

export async function appendKeyToIndex(store, key) {
  const index = (await store.getJson('meta/key_index')) || { keys: [] };
  if (!index.keys.includes(key)) {
    index.keys.unshift(key);
    await store.setJson('meta/key_index', index);
  }
}

let _ghVerCache = { value: '', fetchedAt: 0 };
let _ghNotesCache = { value: '', fetchedAt: 0 };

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

export async function fetchGithubLatestReleaseNotes(force = false) {
  const now = Date.now();
  if (!force && _ghNotesCache.value && now - _ghNotesCache.fetchedAt < 20_000) {
    return _ghNotesCache.value;
  }
  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/Zymart/Rejoiner-App/main/RELEASE_NOTES.md?t=${now}`,
      { headers: { 'user-agent': 'ReLife-Dashboard', 'cache-control': 'no-cache' } }
    );
    if (res.ok) {
      const txt = (await res.text()).replace(/\r\n/g, '\n').trim();
      if (txt) {
        _ghNotesCache = { value: txt.slice(0, 3800), fetchedAt: now };
        return _ghNotesCache.value;
      }
    }
  } catch {
    // ignore transient network errors
  }
  return _ghNotesCache.value || '';
}

const BOT_OUTBOX_PREFIX = 'bot/outbox/';

export async function enqueueBotEvent(store, event) {
  if (!store || !event || typeof event !== 'object') return null;
  const id = `be_${Date.now()}_${randomCode(6)}`;
  const record = {
    id,
    createdAt: new Date().toISOString(),
    ...event,
  };
  try {
    await store.setJson(`${BOT_OUTBOX_PREFIX}${id}`, record);
  } catch {
    return null;
  }
  return record;
}

export async function listPendingBotEvents(store, limit = 30) {
  const items = await store.listJson(BOT_OUTBOX_PREFIX);
  return items
    .filter((item) => item && item.id)
    .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
    .slice(0, Math.max(1, Math.min(100, limit)));
}

export async function ackBotEvents(store, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  let removed = 0;
  for (const rawId of ids.slice(0, 100)) {
    const id = String(rawId || '').trim();
    if (!id || !/^be_[A-Za-z0-9_-]+$/.test(id)) continue;
    await store.deleteKey(`${BOT_OUTBOX_PREFIX}${id}`);
    removed++;
  }
  return removed;
}

export async function resolveOwnerDiscordIdForKey(store, rec) {
  if (!rec) return '';
  const direct = String(rec.ownerDiscordId || '').replace(/\D/g, '');
  if (direct.length >= 15) return direct;
  if (rec.ownerAccountId) {
    const acc = await getAccountById(store, rec.ownerAccountId);
    const linked = String(acc?.discordId || '').replace(/\D/g, '');
    if (linked.length >= 15) return linked;
  }
  return '';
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
    // Owner-only site & app governance controls
    maintenanceMode: Boolean(stored.maintenanceMode),
    maintenanceMessage:
      stored.maintenanceMessage || 'ReLife is undergoing scheduled maintenance. Please check back shortly.',
    storeOpen: stored.storeOpen !== false,
    registrationsOpen: stored.registrationsOpen !== false,
    supportDiscordUrl: stored.supportDiscordUrl || '',
    discordInviteUrl: stored.discordInviteUrl || '',
    discordServerName: stored.discordServerName || '',
    discordInviteUpdatedAt: stored.discordInviteUpdatedAt || null,
    liveRelayUrl: stored.liveRelayUrl || '',
    liveRelayUpdatedAt: stored.liveRelayUpdatedAt || null,
    extraOwnerDiscordIds: Array.isArray(stored.extraOwnerDiscordIds) ? stored.extraOwnerDiscordIds : [],
    appKillSwitch: Boolean(stored.appKillSwitch),
    appKillMessage:
      stored.appKillMessage || 'ReLife app access is temporarily paused by the owner.',
    appBroadcastBanner: stored.appBroadcastBanner || '',
    appGlobalMaxClones: Math.max(1, Math.min(9, Number(stored.appGlobalMaxClones || 9))),
    appAllowCustomScripts: stored.appAllowCustomScripts !== false,
    appRejoinIntervalSec: Math.max(5, Math.min(120, Number(stored.appRejoinIntervalSec || 15))),
    appFreezeTimeoutSec: Math.max(15, Math.min(300, Number(stored.appFreezeTimeoutSec || 45))),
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

/**
 * Looks up a Discord user's existing keys WITHOUT issuing a free key!
 * Non-owners start with 0 keys and must purchase a product or receive a key from the owner.
 */
export async function lookupDiscordUserAccess(store, profile) {
  const ownerIds = getOwnerDiscordIds();
  const isOwner = ownerIds.has(String(profile.id));
  const keys = await getKeysForUser(store, { discordId: String(profile.id) });
  // Keep profile metadata synced on existing keys
  for (const rec of keys) {
    let changed = false;
    if (rec.ownerUsername !== profile.username) {
      rec.ownerUsername = profile.username;
      changed = true;
    }
    if (rec.ownerGlobalName !== (profile.global_name || profile.username)) {
      rec.ownerGlobalName = profile.global_name || profile.username;
      changed = true;
    }
    if (changed) await store.setJson(`keys/${rec.key}`, rec);
  }
  return { keys, primaryKey: keys[0] || null, isOwner };
}
