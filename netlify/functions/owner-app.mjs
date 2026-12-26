import { generateLicenseKey, verifyClientKeystoreSignature } from './lib/crypto.mjs';
import {
  appendKeyToIndex,
  getAllKeyRecords,
  getAllOrders,
  getEffectiveOwnerDiscordIds,
  getGlobalConfig,
  getLicenseStore,
  saveGlobalConfig,
} from './lib/store.mjs';
import { applyKeyTimeChange, sanitizeKeyForClient } from './lib/license-core.mjs';
import { fetchGithubRelease, releaseForPush } from './lib/releases.mjs';
import { json } from './lib/http.mjs';

/**
 * Hardware-Keystore-Authenticated OWNER-ONLY Android App API (`/api/owner-app`).
 * Zero admin secrets inside the APK! Every request must prove physical possession of an
 * active Owner key bound to this device's Android Keystore + Widevine/HWID + verified Owner Discord ID.
 */
async function verifyOwnerDeviceRequest(store, body) {
  const key = String(body?.ownerKey || '').trim().toUpperCase();
  const nonce = String(body?.nonce || '').trim();
  const timestamp = Number(body?.timestamp || 0);
  const fp = body?.fingerprint || {};
  const hardwareHash = String(fp.hardwareHash || '').trim();
  const widevineId = String(fp.widevineId || '').trim();
  const androidId = String(fp.androidId || '').trim();
  const keystorePubKey = String(fp.keystorePubKey || '').trim();
  const signature = String(fp.signature || '').trim();

  if (!key || !nonce || !hardwareHash || !keystorePubKey || !signature) {
    return { ok: false, status: 400, error: 'Missing owner device attestation.' };
  }
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > 5 * 60 * 1000) {
    return { ok: false, status: 403, error: 'Device clock skew too large.' };
  }

  const record = await store.getJson(`keys/${key}`);
  if (!record || record.status !== 'active' || !record.hwidBinding) {
    return { ok: false, status: 403, error: 'Invalid or unbound owner key.' };
  }

  const ownerIds = await getEffectiveOwnerDiscordIds(store);
  const isOwner = Boolean(
    record.tier === 'owner' &&
      record.ownerDiscordId &&
      ownerIds.has(String(record.ownerDiscordId))
  );
  if (!isOwner) {
    return { ok: false, status: 403, error: 'Owner privilege required.' };
  }

  if (record.hwidBinding.hardwareHash !== hardwareHash) {
    return { ok: false, status: 403, error: 'Owner device HWID mismatch.' };
  }
  if (record.hwidBinding.widevineId && record.hwidBinding.widevineId !== widevineId) {
    return { ok: false, status: 403, error: 'Owner device DRM mismatch.' };
  }
  if (record.hwidBinding.keystorePubKey !== keystorePubKey) {
    return { ok: false, status: 403, error: 'Owner Keystore keypair mismatch.' };
  }

  const sigOk = verifyClientKeystoreSignature({
    key,
    nonce,
    timestamp,
    hardwareHash,
    widevineId,
    androidId,
    keystorePubKey,
    signature,
  });
  if (!sigOk) {
    return { ok: false, status: 403, error: 'Owner cryptographic signature invalid.' };
  }

  return { ok: true, record };
}

export default async (req) => {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const store = getLicenseStore();
  const auth = await verifyOwnerDeviceRequest(store, body);
  if (!auth.ok) {
    return json({ ok: false, error: auth.error }, auth.status);
  }

  const action = String(body.action || '').trim();
  const nowMs = Date.now();

  if (action === 'getSummary') {
    const [records, config, orders, github] = await Promise.all([
      getAllKeyRecords(store),
      getGlobalConfig(store),
      getAllOrders(store),
      fetchGithubRelease(),
    ]);
    const sanitized = records.map(sanitizeKeyForClient);
    return json({
      ok: true,
      stats: {
        totalKeys: sanitized.length,
        unclaimedKeys: sanitized.filter((k) => !k.isRedeemed && k.status === 'active').length,
        boundDevices: sanitized.filter((k) => k.hwidBound).length,
        pendingOrders: orders.filter((o) => o.status === 'pending').length,
        blockedSpoofs: sanitized.reduce((a, k) => a + (k.spoofAttempts || 0), 0),
      },
      config,
      githubLatestVersion: github?.version || '',
      githubLatestNotes: github?.notes || '',
      keys: sanitized.slice(0, 60),
    });
  }

  if (action === 'createKey') {
    const durationDays = Math.max(0, Math.min(3650, Math.floor(Number(body.daysValid || 0))));
    const tier = body.tier === 'owner' ? 'owner' : 'standard';
    const maxClones = 9;
    const label = String(body.label || 'Mobile Mint').trim().slice(0, 80);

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
      createdAt: new Date(nowMs).toISOString(),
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
    return json({ ok: true, key: newKey, license: sanitizeKeyForClient(rec) });
  }

  if (action === 'extendKeyTime') {
    const targetKey = String(body.targetKey || '').trim().toUpperCase();
    const mode = String(body.mode || 'extend').trim();
    const days = Number(body.days || 0);
    const rec = await store.getJson(`keys/${targetKey}`);
    if (!rec) return json({ ok: false, error: 'Key not found.' }, 404);
    applyKeyTimeChange(rec, { mode, days, nowMs });
    await store.setJson(`keys/${targetKey}`, rec);
    return json({ ok: true, license: sanitizeKeyForClient(rec) });
  }

  if (action === 'extendAllKeys') {
    const days = Math.max(-365, Math.min(365, Math.trunc(Number(body.days || 0))));
    if (days === 0) return json({ ok: false, error: 'Days must be non-zero.' }, 400);
    const all = await getAllKeyRecords(store);
    let updated = 0;
    for (const rec of all) {
      if (rec.status !== 'active') continue;
      const isLifetime = !rec.expiresAt && Number(rec.durationDays || 0) === 0;
      const isExpired = Boolean(rec.expiresAt && new Date(rec.expiresAt).getTime() <= nowMs);
      if (isLifetime || isExpired) continue;
      applyKeyTimeChange(rec, { mode: 'extend', days, nowMs });
      await store.setJson(`keys/${rec.key}`, rec);
      updated++;
    }
    return json({ ok: true, updated });
  }

  if (action === 'resetHwid') {
    const targetKey = String(body.targetKey || '').trim().toUpperCase();
    const rec = await store.getJson(`keys/${targetKey}`);
    if (!rec) return json({ ok: false, error: 'Key not found.' }, 404);
    rec.hwidBinding = null;
    await store.setJson(`keys/${targetKey}`, rec);
    return json({ ok: true, license: sanitizeKeyForClient(rec) });
  }

  if (action === 'toggleBanKey') {
    const targetKey = String(body.targetKey || '').trim().toUpperCase();
    const rec = await store.getJson(`keys/${targetKey}`);
    if (!rec) return json({ ok: false, error: 'Key not found.' }, 404);
    rec.status = rec.status === 'banned' ? 'active' : 'banned';
    await store.setJson(`keys/${targetKey}`, rec);
    return json({ ok: true, license: sanitizeKeyForClient(rec) });
  }

  if (action === 'updateOwnerControl') {
    const patch = {};
    if (typeof body.maintenanceMode === 'boolean') patch.maintenanceMode = body.maintenanceMode;
    if (typeof body.maintenanceMessage === 'string')
      patch.maintenanceMessage = body.maintenanceMessage.trim().slice(0, 300);
    if (typeof body.storeOpen === 'boolean') patch.storeOpen = body.storeOpen;
    if (typeof body.registrationsOpen === 'boolean') patch.registrationsOpen = body.registrationsOpen;
    if (typeof body.appKillSwitch === 'boolean') patch.appKillSwitch = body.appKillSwitch;
    if (typeof body.appKillMessage === 'string')
      patch.appKillMessage = body.appKillMessage.trim().slice(0, 300);
    if (typeof body.appBroadcastBanner === 'string')
      patch.appBroadcastBanner = body.appBroadcastBanner.trim().slice(0, 240);
    if (body.appGlobalMaxClones != null)
      patch.appGlobalMaxClones = Math.max(1, Math.min(9, Math.floor(Number(body.appGlobalMaxClones))));
    if (typeof body.appAllowCustomScripts === 'boolean')
      patch.appAllowCustomScripts = body.appAllowCustomScripts;

    const next = await saveGlobalConfig(store, patch);
    return json({ ok: true, config: next });
  }

  if (action === 'pushUpdateAll') {
    const github = await fetchGithubRelease(true);
    const release = releaseForPush(await getGlobalConfig(store), github);
    if (release.error) return json({ ok: false, error: release.error }, 409);
    const next = await saveGlobalConfig(store, {
      ...release,
      forceUpdate: typeof body.forceUpdate === 'boolean' ? body.forceUpdate : true,
      bumpEpoch: true,
    });
    return json({ ok: true, config: next });
  }

  return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);
};
