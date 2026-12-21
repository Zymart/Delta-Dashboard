import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createMemoryStore, ensureDiscordUserKey, saveGlobalConfig } from '../netlify/functions/lib/store.mjs';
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

test('First Discord login automatically generates a single key and reuses it on repeat login', async () => {
  const store = createMemoryStore();
  const profile = { id: '99887766', username: 'player1', global_name: 'Player One', avatar: 'abc' };

  const first = await ensureDiscordUserKey(store, profile);
  assert.equal(first.newlyProvisioned, true);
  assert.match(first.record.key, /^DC-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(first.record.strictOneHwid, true);

  const second = await ensureDiscordUserKey(store, profile);
  assert.equal(second.newlyProvisioned, false);
  assert.equal(second.record.key, first.record.key);
});

test('Strict 1-HWID binds first device, rejects 2nd device, and blocks HWID changer ID mutation', async () => {
  const store = createMemoryStore();
  const srv = makeServerSigningKeys();
  const srvPrivB64 = srv.privateKey.toString('base64');

  const { record } = await ensureDiscordUserKey(store, {
    id: '11223344',
    username: 'buyer1',
    global_name: 'Buyer One',
    avatar: '',
  });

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

  // 2b) Reinstalling app on the SAME Device 1 (new Keystore keypair, matching DRM/hardware/androidId) MUST SUCCEED
  // and sync deltaDriveUrl automatically!
  const dev1Reinstalled = makeDeviceKeypair();
  const fpReinstall = {
    ...baseFp,
    keystorePubKey: dev1Reinstalled.publicKey.toString('base64'),
  };
  const globalCfg = await saveGlobalConfig(store, {
    deltaDriveUrl: 'https://drive.google.com/drive/folders/test-folder',
    latestAppVersion: '1.0.2',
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
  assert.equal(resReinstall.payload.appUpdate.latestAppVersion, '1.0.2');
  assert.equal(resReinstall.payload.appUpdate.updateEpoch, 1);
  assert.equal(resReinstall.payload.appUpdate.forceUpdate, true);

  // 3) Same device tries running HWID changer (mutating androidId while widevine matches) -> BLOCKED!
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

  // 4) Unmodified Device 1 (after reinstall) still works!
  const res4 = await verifyLicenseActivation({
    store,
    privateKeyRaw: srvPrivB64,
    nowMs: now + 12000,
    body: {
      key: record.key,
      nonce: 'n4',
      timestamp: now + 12000,
      fingerprint: {
        ...fpReinstall,
        signature: signDeviceRequest(dev1Reinstalled, {
          key: record.key,
          nonce: 'n4',
          timestamp: now + 12000,
          ...fpReinstall,
        }),
      },
    },
  });
  assert.equal(res4.statusCode, 200);
  assert.equal(res4.payload.valid, true);
});
