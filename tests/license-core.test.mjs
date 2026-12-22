import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  attachKeyToUser,
  createMemoryStore,
  getKeysForUser,
  lookupDiscordUserAccess,
  saveGlobalConfig,
} from '../netlify/functions/lib/store.mjs';
import {
  generateLicenseKey,
  hashPassword,
  verifyPassword,
} from '../netlify/functions/lib/crypto.mjs';
import { verifyLicenseActivation } from '../netlify/functions/lib/license-core.mjs';

function makeDeviceKeypair() {
  return crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
}

function signDeviceRequest(kp, { key, nonce, timestamp, hardwareHash, widevineId, androidId }) {
  const priv = crypto.createPrivateKey({ key: kp.privateKey, format: 'der', type: 'pkcs8' });
  const msg = `${key}|${nonce}|${timestamp}|${hardwareHash}|${widevineId}|${androidId}`;
  const signer = crypto.createSign('SHA256');
  signer.update(msg);
  signer.end();
  return signer.sign(priv).toString('base64');
}

function makeServerSigningKeys() {
  return crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
}

async function issuePurchasedKey(store, { discordId = '11223344', durationDays = 7, status = 'active' } = {}) {
  const key = generateLicenseKey();
  const record = {
    key,
    ownerDiscordId: discordId,
    ownerUsername: 'buyer1',
    ownerGlobalName: 'Buyer One',
    ownerAvatar: '',
    tier: 'pro',
    maxClones: 9,
    strictOneHwid: true,
    status,
    durationDays,
    firstActivatedAt: null,
    expiresAt: null,
    createdAt: new Date().toISOString(),
    lastSeenAt: null,
    hwidBinding: null,
    spoofAttempts: 0,
    lastSpoofReason: '',
    lastSpoofAt: null,
    telemetry: null,
    webhookUrl: '',
  };
  await store.setJson(`keys/${key}`, record);
  await attachKeyToUser(store, { discordId, key });
  return record;
}

test('Discord login does NOT mint free keys and supports multiple purchased keys per user', async () => {
  const store = createMemoryStore();
  const profile = { id: '99887766', username: 'player1', global_name: 'Player One', avatar: 'abc' };

  const access = await lookupDiscordUserAccess(store, profile);
  assert.equal(access.keys.length, 0);
  assert.equal(access.primaryKey, null);

  const k1 = await issuePurchasedKey(store, { discordId: profile.id, durationDays: 7 });
  const k2 = await issuePurchasedKey(store, { discordId: profile.id, durationDays: 30 });
  assert.match(k1.key, /^RL-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const owned = await getKeysForUser(store, { discordId: profile.id });
  assert.equal(owned.length, 2);
});

test('scrypt password hashing verifies correct passwords and rejects wrong ones', () => {
  const hash = hashPassword('MySuperStrongPass123!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('MySuperStrongPass123!', hash), true);
  assert.equal(verifyPassword('WrongPass123!', hash), false);
});

test('Pending-delivery key is blocked until approved; activation-start timer begins only on first app use', async () => {
  const store = createMemoryStore();
  const srv = makeServerSigningKeys();
  const srvPrivB64 = srv.privateKey.toString('base64');
  const dev = makeDeviceKeypair();
  const now = 1_766_300_000_000;

  // 1) Unredeemed key MUST be rejected until redeemed onto a user account
  const unclaimedKey = generateLicenseKey();
  await store.setJson(`keys/${unclaimedKey}`, {
    key: unclaimedKey,
    ownerAccountId: '',
    ownerDiscordId: '',
    redeemedAt: null,
    tier: 'pro',
    maxClones: 9,
    strictOneHwid: true,
    status: 'active',
    durationDays: 7,
    firstActivatedAt: null,
    expiresAt: null,
    createdAt: new Date().toISOString(),
    hwidBinding: null,
  });
  const baseFp = {
    hardwareHash: 'hw-hash-timer-1',
    widevineId: 'drm-timer-1',
    androidId: 'android-timer-1',
    keystorePubKey: dev.publicKey.toString('base64'),
    deviceLabel: 'UGPhone Timer',
    tamperFlags: [],
  };
  const blocked = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now,
    body: {
      key: unclaimedKey,
      nonce: 'nt0',
      timestamp: now,
      fingerprint: {
        ...baseFp,
        signature: signDeviceRequest(dev, { key: unclaimedKey, nonce: 'nt0', timestamp: now, ...baseFp }),
      },
    },
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.payload.code, 'KEY_NOT_REDEEMED');

  // 2) Active 7-day key starts with expiresAt = null until first activation
  const activeRec = await issuePurchasedKey(store, { durationDays: 7, status: 'active' });
  assert.equal(activeRec.firstActivatedAt, null);
  assert.equal(activeRec.expiresAt, null);

  const actRes = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now,
    body: {
      key: activeRec.key,
      nonce: 'nt1',
      timestamp: now,
      fingerprint: {
        ...baseFp,
        signature: signDeviceRequest(dev, { key: activeRec.key, nonce: 'nt1', timestamp: now, ...baseFp }),
      },
    },
  });
  assert.equal(actRes.statusCode, 200);
  assert.equal(actRes.payload.valid, true);
  assert.equal(actRes.payload.durationDays, 7);
  assert.equal(new Date(actRes.payload.expiresAt).getTime(), now + 7 * 86400_000);

  // 3) After 7 days + 1 second, key expires cleanly
  const afterExpiry = now + 7 * 86400_000 + 1000;
  const expRes = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: afterExpiry,
    body: {
      key: activeRec.key,
      nonce: 'nt2',
      timestamp: afterExpiry,
      fingerprint: {
        ...baseFp,
        signature: signDeviceRequest(dev, { key: activeRec.key, nonce: 'nt2', timestamp: afterExpiry, ...baseFp }),
      },
    },
  });
  assert.equal(expRes.statusCode, 403);
  assert.equal(expRes.payload.code, 'KEY_EXPIRED');
});

test('Strict 1-HWID binds first device, rejects 2nd device, and blocks HWID changer ID mutation', async () => {
  const store = createMemoryStore();
  const srv = makeServerSigningKeys();
  const srvPrivB64 = srv.privateKey.toString('base64');
  const record = await issuePurchasedKey(store, { discordId: '11223344', durationDays: 0 });

  const dev1 = makeDeviceKeypair();
  const now = 1_766_300_000_000;
  const baseFp = {
    hardwareHash: 'hw-hash-device-1',
    widevineId: 'drm-id-device-1',
    androidId: 'android-id-original',
    keystorePubKey: dev1.publicKey.toString('base64'),
    deviceLabel: 'UGPhone Node 1',
    tamperFlags: [],
  };

  // 1) Initial activation binds permanently to Device 1
  const res1 = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now,
    body: {
      key: record.key,
      nonce: 'n1',
      timestamp: now,
      fingerprint: {
        ...baseFp,
        signature: signDeviceRequest(dev1, { key: record.key, nonce: 'n1', timestamp: now, ...baseFp }),
      },
    },
  });
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.payload.valid, true);
  assert.ok(res1.payload.sig.length > 20);

  // Verify server ECDSA signature using public key
  const srvPub = crypto.createPublicKey({ key: srv.publicKey, format: 'der', type: 'spki' });
  const v = crypto.createVerify('SHA256');
  const p = res1.payload;
  v.update(`1|${p.key}|${p.nonce}|${p.serverTime}|${p.tier}|${p.maxClones}|${p.expiresAt}|${p.hardwareHash}`);
  v.end();
  assert.equal(v.verify(srvPub, Buffer.from(p.sig, 'base64')), true);

  // 2) Second device with different keystore/hardware MUST be rejected
  const dev2 = makeDeviceKeypair();
  const fp2 = {
    hardwareHash: 'hw-hash-device-2',
    widevineId: 'drm-id-device-2',
    androidId: 'android-id-2',
    keystorePubKey: dev2.publicKey.toString('base64'),
    deviceLabel: 'Second Phone',
    tamperFlags: [],
  };
  const res2 = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now + 5000,
    body: {
      key: record.key,
      nonce: 'n2',
      timestamp: now + 5000,
      fingerprint: {
        ...fp2,
        signature: signDeviceRequest(dev2, { key: record.key, nonce: 'n2', timestamp: now + 5000, ...fp2 }),
      },
    },
  });
  assert.equal(res2.statusCode, 403);
  assert.equal(res2.payload.valid, false);
  assert.equal(res2.payload.code, 'HWID_LOCKED_DRM_MISMATCH');

  // 2b) Reinstalling app on the SAME Device 1 succeeds & syncs config
  const dev1Reinstalled = makeDeviceKeypair();
  const fpReinstall = {
    ...baseFp,
    keystorePubKey: dev1Reinstalled.publicKey.toString('base64'),
  };
  const globalCfg = await saveGlobalConfig(store, {
    deltaDriveUrl: 'https://drive.google.com/drive/folders/test-folder',
    latestAppVersion: '1.0.29',
    forceUpdate: true,
    updateNotes: 'OTA test',
    bumpEpoch: true,
  });
  assert.equal(globalCfg.updateEpoch, 1);

  const resReinstall = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    deltaDriveUrl: globalCfg.deltaDriveUrl,
    globalConfig: globalCfg,
    nowMs: now + 7000,
    body: {
      key: record.key,
      nonce: 'n2b',
      timestamp: now + 7000,
      fingerprint: {
        ...fpReinstall,
        signature: signDeviceRequest(dev1Reinstalled, {
          key: record.key,
          nonce: 'n2b',
          timestamp: now + 7000,
          ...fpReinstall,
        }),
      },
    },
  });
  assert.equal(resReinstall.statusCode, 200);
  assert.equal(resReinstall.payload.valid, true);
  assert.equal(resReinstall.payload.deltaDriveUrl, 'https://drive.google.com/drive/folders/test-folder');
  assert.equal(resReinstall.payload.appUpdate.latestAppVersion, '1.0.29');
  assert.equal(resReinstall.payload.appUpdate.updateEpoch, 1);

  // 3) HWID changer mutating androidId -> BLOCKED!
  const spoofFp = {
    ...fpReinstall,
    androidId: 'android-id-spoofed-by-changer',
  };
  const res3 = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now + 9000,
    body: {
      key: record.key,
      nonce: 'n3',
      timestamp: now + 9000,
      fingerprint: {
        ...spoofFp,
        signature: signDeviceRequest(dev1Reinstalled, {
          key: record.key,
          nonce: 'n3',
          timestamp: now + 9000,
          ...spoofFp,
        }),
      },
    },
  });
  assert.equal(res3.statusCode, 403);
  assert.equal(res3.payload.valid, false);
  assert.equal(res3.payload.code, 'HWID_SPOOF_DETECTED');
});
