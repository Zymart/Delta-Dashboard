import { verifyClientKeystoreSignature, signServerResponse } from './crypto.mjs';
import { previewGrant, signLiveToken } from './live-token.mjs';
import { getAccountById, getEffectiveOwnerDiscordIds } from './store.mjs';

const BLOCKED_TAMPER_FLAGS = new Set([
  'hwid_changer_app',
  'id_hook_detected',
  'xposed_spoof',
  'keystore_spoof',
]);

/**
 * Owner-only helper to extend, reduce, set, pause/reset, expire, or set lifetime on any key.
 */
export function applyKeyTimeChange(rec, { mode = 'extend', days = 0, nowMs = Date.now() } = {}) {
  const numDays = Math.max(-3650, Math.min(3650, Math.trunc(Number(days || 0))));
  if (mode === 'lifetime') {
    rec.durationDays = 0;
    rec.expiresAt = null;
    return rec;
  }
  if (mode === 'expireNow') {
    rec.firstActivatedAt = rec.firstActivatedAt || new Date(nowMs).toISOString();
    rec.expiresAt = new Date(nowMs - 1000).toISOString();
    return rec;
  }
  if (mode === 'resetTimer') {
    // Pause timer again so it restarts on next activation
    rec.firstActivatedAt = null;
    rec.expiresAt = null;
    if (numDays > 0) rec.durationDays = numDays;
    return rec;
  }
  if (mode === 'setDays') {
    const clean = Math.max(0, numDays);
    rec.durationDays = clean;
    if (clean === 0) {
      rec.expiresAt = null;
    } else if (rec.firstActivatedAt) {
      rec.expiresAt = new Date(nowMs + clean * 86400_000).toISOString();
    } else {
      rec.expiresAt = null;
    }
    return rec;
  }
  // mode === 'extend' (adds/subtracts days cleanly on both active & paused keys!)
  if (rec.firstActivatedAt) {
    if (!rec.expiresAt) {
      // Currently lifetime: if positive, keep lifetime; if negative, ignore
      return rec;
    }
    const baseMs = Math.max(nowMs, new Date(rec.expiresAt).getTime());
    rec.expiresAt = new Date(baseMs + numDays * 86400_000).toISOString();
    rec.durationDays = Math.max(1, Number(rec.durationDays || 0) + numDays);
  } else {
    const cur = Number(rec.durationDays || 0);
    if (cur === 0 && numDays > 0) {
      // Lifetime key -> stay lifetime
      return rec;
    }
    rec.durationDays = Math.max(1, cur + numDays);
    rec.expiresAt = null;
  }
  return rec;
}

export async function verifyLicenseActivation({
  store,
  body,
  privateKeyRaw = '',
  deltaDriveUrl = '',
  globalConfig = null,
  nowMs = Date.now(),
}) {
  const key = String(body?.key || '').trim().toUpperCase();
  const nonce = String(body?.nonce || '').trim();
  const timestamp = Number(body?.timestamp || 0);
  const fp = body?.fingerprint || {};
  const hardwareHash = String(fp.hardwareHash || '').trim();
  const widevineId = String(fp.widevineId || '').trim();
  const keystorePubKey = String(fp.keystorePubKey || '').trim();
  const androidId = String(fp.androidId || '').trim();
  const deviceLabel = String(fp.deviceLabel || 'Android Device').trim().slice(0, 80);
  const signature = String(fp.signature || '').trim();
  const tamperFlags = Array.isArray(fp.tamperFlags) ? fp.tamperFlags.map(String) : [];

  const fail = (statusCode, code, message, extra = {}) => ({
    statusCode,
    payload: {
      valid: false,
      code,
      message,
      serverTime: nowMs,
      nonce,
      ...extra,
    },
  });

  if (!key || !nonce || !hardwareHash || !keystorePubKey || !signature) {
    return fail(400, 'INVALID_REQUEST', 'Missing hardware attestation fields.');
  }

  if (!Number.isFinite(timestamp) || Math.abs(nowMs - timestamp) > 5 * 60 * 1000) {
    return fail(403, 'CLOCK_SKEW', 'Device clock skew too large. Enable Automatic Date & Time.');
  }

  const record = await store.getJson(`keys/${key}`);
  if (!record) {
    return fail(404, 'KEY_NOT_FOUND', 'License key does not exist.');
  }

  if (record.status === 'banned') {
    return fail(403, 'KEY_BANNED', 'This license key has been revoked by the owner.');
  }
  if (record.status !== 'active') {
    return fail(403, 'KEY_NOT_ACTIVE', 'This license key is not active yet.');
  }
  const isClaimed = Boolean(
    record.redeemedAt ||
      record.ownerAccountId ||
      (record.ownerDiscordId && record.ownerDiscordId !== 'manual')
  );
  if (!isClaimed) {
    return fail(
      403,
      'KEY_NOT_REDEEMED',
      'Redeem this key on your ReLife Dashboard (My Keys tab) before activating in the app.'
    );
  }

  // Enforce banned account & owner-only Maintenance / Kill Switch governance!
  if (record.ownerAccountId) {
    const acc = await getAccountById(store, record.ownerAccountId);
    if (acc?.banned) {
      return fail(403, 'ACCOUNT_BANNED', 'Your ReLife account has been suspended by the owner.');
    }
  }
  const ownerIds = await getEffectiveOwnerDiscordIds(store);
  const isOwner = Boolean(
    record.tier === 'owner' ||
      (record.ownerDiscordId && ownerIds.has(String(record.ownerDiscordId)))
  );
  if (!isOwner && globalConfig?.appKillSwitch) {
    return fail(
      403,
      'APP_PAUSED',
      globalConfig.appKillMessage || 'ReLife app access is temporarily paused by the owner.'
    );
  }
  if (!isOwner && globalConfig?.maintenanceMode) {
    return fail(
      503,
      'MAINTENANCE_MODE',
      globalConfig.maintenanceMessage || 'ReLife is undergoing maintenance. Please try again shortly.'
    );
  }

  if (record.expiresAt && new Date(record.expiresAt).getTime() < nowMs) {
    return fail(403, 'KEY_EXPIRED', 'This license key has expired.');
  }

  const sigValid = verifyClientKeystoreSignature({
    key,
    nonce,
    timestamp,
    hardwareHash,
    widevineId,
    androidId,
    keystorePubKey,
    signature,
  });

  if (!sigValid) {
    record.spoofAttempts = (record.spoofAttempts || 0) + 1;
    record.lastSpoofReason = 'INVALID_KEYSTORE_ATTESTATION';
    record.lastSpoofAt = new Date(nowMs).toISOString();
    await store.setJson(`keys/${key}`, record);
    return fail(403, 'INVALID_SIGNATURE', 'Hardware keystore signature failed verification.');
  }

  const activeSpoofFlag = tamperFlags.find((f) => BLOCKED_TAMPER_FLAGS.has(f));
  if (activeSpoofFlag) {
    record.spoofAttempts = (record.spoofAttempts || 0) + 1;
    record.lastSpoofReason = `TAMPER:${activeSpoofFlag}`;
    record.lastSpoofAt = new Date(nowMs).toISOString();
    await store.setJson(`keys/${key}`, record);
    return fail(
      403,
      'HWID_CHANGER_DETECTED',
      `Device spoofing/HWID changer detected (${activeSpoofFlag}). Access denied.`
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const binding = record.hwidBinding;

  // Activation-Start Subscription Timer:
  // If this key has `durationDays > 0` and has NEVER been activated in the app before,
  // start the countdown NOW on first actual device activation!
  const durationDays = Number(record.durationDays || 0);
  if (!record.firstActivatedAt) {
    record.firstActivatedAt = nowIso;
    if (durationDays > 0 && !record.expiresAt) {
      record.expiresAt = new Date(nowMs + durationDays * 86400_000).toISOString();
    }
  }

  // Re-check expiration after activation-start calculation
  if (record.expiresAt && new Date(record.expiresAt).getTime() < nowMs) {
    return fail(403, 'KEY_EXPIRED', 'This license key subscription has expired.');
  }

  if (!binding) {
    record.hwidBinding = {
      hardwareHash,
      widevineId,
      keystorePubKey,
      androidId,
      deviceLabel,
      boundAt: nowIso,
    };
  } else {
    if (binding.widevineId && (!widevineId || binding.widevineId !== widevineId)) {
      record.spoofAttempts = (record.spoofAttempts || 0) + 1;
      record.lastSpoofReason = 'WIDEVINE_DRM_MISMATCH';
      record.lastSpoofAt = nowIso;
      await store.setJson(`keys/${key}`, record);
      return fail(
        403,
        'HWID_LOCKED_DRM_MISMATCH',
        'Hardware DRM ID mismatch. Strictly locked to 1 physical device.'
      );
    }

    if (binding.hardwareHash !== hardwareHash) {
      record.spoofAttempts = (record.spoofAttempts || 0) + 1;
      record.lastSpoofReason = 'HARDWARE_PROFILE_MISMATCH';
      record.lastSpoofAt = nowIso;
      await store.setJson(`keys/${key}`, record);
      return fail(
        403,
        'HWID_MISMATCH_HARDWARE',
        'Hardware profile changed (HWID changer detected). Locked to original device.'
      );
    }

    // Even if Widevine matches, if ANDROID_ID was mutated via HWID Changer, reject & flag!
    if (binding.androidId && (!androidId || binding.androidId !== androidId)) {
      record.spoofAttempts = (record.spoofAttempts || 0) + 1;
      record.lastSpoofReason = 'ANDROID_ID_SPOOFED';
      record.lastSpoofAt = nowIso;
      await store.setJson(`keys/${key}`, record);
      return fail(
        403,
        'HWID_SPOOF_DETECTED',
        'Android ID mutation detected (HWID changer bypass blocked).'
      );
    }

    // Allow clean APK uninstall + reinstall on the EXACT same physical device
    // (only when hardwareHash + Widevine/AndroidID anchors verified identically).
    if (binding.keystorePubKey !== keystorePubKey) {
      const hasStrongAnchor =
        (Boolean(binding.widevineId) && binding.widevineId === widevineId) ||
        (Boolean(binding.androidId) && binding.androidId === androidId);
      if (!hasStrongAnchor) {
        record.spoofAttempts = (record.spoofAttempts || 0) + 1;
        record.lastSpoofReason = `DEVICE_MISMATCH_KEYSTORE (${deviceLabel})`;
        record.lastSpoofAt = nowIso;
        await store.setJson(`keys/${key}`, record);
        return fail(
          403,
          'HWID_LOCKED_OTHER_DEVICE',
          `Strictly locked to 1 device (${binding.deviceLabel}). Another device cannot activate this key.`
        );
      }
      binding.keystorePubKey = keystorePubKey;
      binding.reinstalledAt = nowIso;
    }
  }

  record.lastSeenAt = nowIso;
  if (body?.telemetry && typeof body.telemetry === 'object') {
    record.telemetry = {
      cloneCount: Number(body.telemetry.cloneCount || 0),
      appVersion: String(body.telemetry.appVersion || '').slice(0, 32),
      deviceModel: deviceLabel,
      updatedAt: nowIso,
    };
  }
  await store.setJson(`keys/${key}`, record);

  const globalCap = Math.max(1, Math.min(9, Number(globalConfig?.appGlobalMaxClones || 9)));
  const effectiveMaxClones = isOwner
    ? Math.max(1, Math.min(9, Number(record.maxClones || 9)))
    : Math.max(1, Math.min(globalCap, Number(record.maxClones || 9)));

  const liveRelayUrl = String(globalConfig?.liveRelayUrl || '').trim();
  const liveDeviceSigned = liveRelayUrl
    ? signLiveToken({
        role: 'device',
        signer: globalConfig.liveRelaySigner,
        key: record.key,
        hwidHash: record.hwidBinding.hardwareHash || hardwareHash,
        label: record.hwidBinding.deviceLabel || deviceLabel,
        ttlSec: 86400,
      })
    : null;

  const responsePayload = {
    valid: true,
    code: 'OK',
    message: binding ? 'Device verified (1-HWID lock active).' : 'Device bound strictly to this 1 HWID.',
    key: record.key,
    tier: isOwner ? 'owner' : (record.tier || 'standard'),
    isOwner,
    maxClones: effectiveMaxClones,
    strictOneHwid: true,
    boundDeviceLabel: record.hwidBinding.deviceLabel,
    boundAt: record.hwidBinding.boundAt,
    durationDays: Number(record.durationDays || 0),
    firstActivatedAt: record.firstActivatedAt || '',
    expiresAt: record.expiresAt || '',
    webhookUrl: record.webhookUrl || '',
    pendingDeltaKey: record.pendingDeltaKey || '',
    deltaDriveUrl: deltaDriveUrl || globalConfig?.deltaDriveUrl || '',
    ...(liveDeviceSigned
      ? {
          liveRelayUrl,
          liveDeviceToken: liveDeviceSigned.token,
          liveTokenExpiresAt: liveDeviceSigned.expiresAt,
        }
      : previewGrant(record)),
    ownerAppConfig: globalConfig
      ? {
          broadcastBanner: globalConfig.appBroadcastBanner || '',
          allowCustomScripts: isOwner ? true : globalConfig.appAllowCustomScripts !== false,
          rejoinIntervalSec: Number(globalConfig.appRejoinIntervalSec || 15),
          freezeTimeoutSec: Number(globalConfig.appFreezeTimeoutSec || 45),
          maintenanceMode: Boolean(globalConfig.maintenanceMode),
          appKillSwitch: Boolean(globalConfig.appKillSwitch),
          supportDiscordUrl: globalConfig.supportDiscordUrl || '',
        }
      : null,
    appUpdate: globalConfig
      ? {
          latestAppVersion: globalConfig.latestAppVersion || '',
          minAppVersion: globalConfig.minAppVersion || '',
          forceUpdate: Boolean(globalConfig.forceUpdate),
          updateNotes: globalConfig.updateNotes || '',
          clonerApkUrl: globalConfig.clonerApkUrl || '',
          updateEpoch: Number(globalConfig.updateEpoch || 0),
        }
      : null,
    serverTime: nowMs,
    nonce,
    hardwareHash,
  };

  responsePayload.sig = signServerResponse(responsePayload, privateKeyRaw);
  return { statusCode: 200, payload: responsePayload };
}

export const SELF_HWID_RESET_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function sanitizeKeyForClient(rec) {
  if (!rec) return null;
  const isRedeemed = Boolean(
    rec.redeemedAt ||
      rec.ownerAccountId ||
      (rec.ownerDiscordId && rec.ownerDiscordId !== 'manual')
  );
  const lastResetMs = rec.lastSelfHwidResetAt ? Date.parse(rec.lastSelfHwidResetAt) : NaN;
  const nextResetMs = Number.isFinite(lastResetMs) ? lastResetMs + SELF_HWID_RESET_COOLDOWN_MS : 0;
  return {
    key: rec.key,
    label: rec.label || '',
    isRedeemed,
    redeemedAt: rec.redeemedAt || null,
    ownerDiscordId: rec.ownerDiscordId || '',
    ownerUsername: rec.ownerUsername || '',
    ownerGlobalName: rec.ownerGlobalName || '',
    ownerAvatar: rec.ownerAvatar || '',
    tier: rec.tier,
    maxClones: rec.maxClones,
    strictOneHwid: Boolean(rec.strictOneHwid),
    status: rec.status,
    durationDays: Number(rec.durationDays || 0),
    firstActivatedAt: rec.firstActivatedAt || null,
    expiresAt: rec.expiresAt || null,
    createdAt: rec.createdAt,
    lastSeenAt: rec.lastSeenAt,
    hwidBound: Boolean(rec.hwidBinding),
    boundDeviceLabel: rec.hwidBinding?.deviceLabel || '',
    boundAt: rec.hwidBinding?.boundAt || null,
    hwidPreview: rec.hwidBinding?.hardwareHash
      ? `${rec.hwidBinding.hardwareHash.slice(0, 10)}...${rec.hwidBinding.hardwareHash.slice(-6)}`
      : '',
    lastSelfHwidResetAt: rec.lastSelfHwidResetAt || null,
    nextSelfHwidResetAt: nextResetMs > Date.now() ? new Date(nextResetMs).toISOString() : null,
    spoofAttempts: rec.spoofAttempts || 0,
    lastSpoofReason: rec.lastSpoofReason || '',
    lastSpoofAt: rec.lastSpoofAt || null,
    telemetry: rec.telemetry || null,
    webhookUrl: rec.webhookUrl || '',
    pendingDeltaKeyQueued: Boolean(rec.pendingDeltaKey),
    pendingDeltaKeyAt: rec.pendingDeltaKeyAt || null,
    notifications: Array.isArray(rec.notifications) ? rec.notifications : [],
  };
}
