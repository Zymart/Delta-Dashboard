import { verifyClientKeystoreSignature, signServerResponse } from './crypto.mjs';

const BLOCKED_TAMPER_FLAGS = new Set([
  'hwid_changer_app',
  'id_hook_detected',
  'xposed_spoof',
  'keystore_spoof',
]);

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

  const responsePayload = {
    valid: true,
    code: 'OK',
    message: binding ? 'Device verified (1-HWID lock active).' : 'Device bound strictly to this 1 HWID.',
    key: record.key,
    tier: record.tier || 'starter',
    maxClones: Number(record.maxClones || 4),
    strictOneHwid: true,
    boundDeviceLabel: record.hwidBinding.deviceLabel,
    boundAt: record.hwidBinding.boundAt,
    durationDays: Number(record.durationDays || 0),
    firstActivatedAt: record.firstActivatedAt || '',
    expiresAt: record.expiresAt || '',
    webhookUrl: record.webhookUrl || '',
    pendingDeltaKey: record.pendingDeltaKey || '',
    deltaDriveUrl: deltaDriveUrl || globalConfig?.deltaDriveUrl || '',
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

export function sanitizeKeyForClient(rec) {
  if (!rec) return null;
  const isRedeemed = Boolean(
    rec.redeemedAt ||
      rec.ownerAccountId ||
      (rec.ownerDiscordId && rec.ownerDiscordId !== 'manual')
  );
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
