import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleBotBridge, RELEASE_NOTES_CHANNEL_ID } from '../netlify/functions/bot-bridge.mjs';
import { handleEvents } from '../netlify/functions/client-events.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { verifyLicenseActivation } from '../netlify/functions/lib/license-core.mjs';
import { roomIdForKey, signLiveToken } from '../netlify/functions/lib/live-token.mjs';
import { assignStaff, publicConfig, setStaffPermissions } from '../netlify/functions/lib/roles.mjs';
import { attachKeyToUser, createMemoryStore, getGlobalConfig, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';

const BOT_SECRET = 'test-relife-bot-secret-12345';
const OWNER_ID = '111111111111111111';
const STAFF_ID = '222222222222222222';
const BUYER_ID = '333333333333333333';

async function setupEnv(t) {
  process.env.BOT_BRIDGE_SECRET = BOT_SECRET;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const s = String(url);
    if (s === 'https://api.github.com/repos/Zymart/Rejoiner-App/releases/tags/latest') {
      return Response.json({
        name: 'ReLife v1.0.153', tag_name: 'latest', draft: false, prerelease: false,
        body: '## ReLife Update — v1.0.153\n- Auto release notes test!',
        assets: [{
          state: 'uploaded', size: 42000, name: 'DeltaCloner.apk',
          browser_download_url: 'https://github.com/Zymart/Rejoiner-App/releases/download/latest/DeltaCloner.apk',
        }],
      });
    }
    return new Response(null, { status: 404 });
  });

  const store = createMemoryStore();
  await store.setJson('meta/global_config', { extraOwnerDiscordIds: [OWNER_ID] });

  const accounts = [
    { id: 'acc_owner', email: 'owner@test.com', emailVerified: true, discordId: OWNER_ID, discordUsername: 'owner' },
    { id: 'acc_staff', email: 'staff@test.com', emailVerified: true, discordId: STAFF_ID, discordUsername: 'staff' },
    { id: 'acc_buyer', email: 'buyer@test.com', emailVerified: true, discordId: BUYER_ID, discordUsername: 'buyer' },
  ];
  for (const a of accounts) {
    await saveAccount(store, { ...a, keyIds: [], tokenVersion: 1 });
    await store.setJson(`discord_index/${a.discordId}`, { accountId: a.id });
  }
  await assignStaff(store, 'acc_staff', true);
  await setStaffPermissions(store, ['orders', 'keys']);

  async function callBot(body, secret = BOT_SECRET) {
    const req = new Request('https://example.test/api/bot-bridge', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(secret ? { 'x-bot-secret': secret } : {}),
      },
      body: JSON.stringify(body),
    });
    const res = await handleBotBridge(req, store);
    return { status: res.status, data: await res.json() };
  }

  async function callMeAs(accountId, payload) {
    const token = signSession({ accountId, tokenVersion: 1, exp: Date.now() + 60_000 }, getSessionSecret());
    const res = await handleMe(
      new Request('https://example.test/api/me', {
        method: 'POST',
        headers: { cookie: `delta_session=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      store,
    );
    return { status: res.status, data: await res.json() };
  }

  return { store, callBot, callMeAs };
}

test('bot-bridge rejects missing or wrong secret', async (t) => {
  const { callBot } = await setupEnv(t);
  const res1 = await callBot({ action: 'pollEvents' }, '');
  assert.equal(res1.status, 401);
  const res2 = await callBot({ action: 'pollEvents' }, 'wrong-secret');
  assert.equal(res2.status, 401);
});

test('Delta key alert queues DM event and user can submit Delta key from bot', async (t) => {
  const { store, callBot } = await setupEnv(t);
  const key = 'DC-AAAA-BBBB-CCCC';
  await store.setJson(`keys/${key}`, {
    key,
    label: 'Buyer Key',
    ownerAccountId: 'acc_buyer',
    ownerDiscordId: BUYER_ID,
    tier: 'standard',
    maxClones: 9,
    status: 'active',
    hwidBinding: { hardwareHash: 'hw-123', deviceLabel: 'Seaphone 1' },
    notifications: [],
  });
  await store.setJson('meta/key_index', { keys: [key] });
  await store.setJson(`users/${BUYER_ID}`, { key, keys: [key] });

  // Phone reports Delta key needed
  const evReq = new Request('https://example.test/api/client-events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'reportDeltaKeyNeeded',
      key,
      hardwareHash: 'hw-123',
      deviceLabel: 'Seaphone 1',
      cloneLabel: 'Roblox 1',
      keyUrl: 'https://gateway.platoboost.com/a/8?id=abc123',
    }),
  });
  const evRes = await handleEvents(evReq, store);
  assert.equal(evRes.status, 200);

  // Bot polls outbox and sees delta_key_needed DM for BUYER_ID
  const polled = await callBot({ action: 'pollEvents' });
  assert.equal(polled.status, 200);
  const dkEvent = polled.data.events.find((e) => e.type === 'delta_key_needed');
  assert.ok(dkEvent);
  assert.equal(dkEvent.discordId, BUYER_ID);
  assert.equal(dkEvent.keyUrl, 'https://gateway.platoboost.com/a/8?id=abc123');

  // Bot acks event
  const ack = await callBot({ action: 'ackEvents', ids: [dkEvent.id] });
  assert.equal(ack.data.removed, 1);

  // User submits Delta key via bot DM button/command
  const sub = await callBot({
    action: 'submitDeltaKey',
    discordId: BUYER_ID,
    deltaKey: 'FREE_delta_test_key_999',
    licenseKey: key,
  });
  assert.equal(sub.status, 200);
  assert.equal(sub.data.ok, true);
  const updatedRec = await store.getJson(`keys/${key}`);
  assert.equal(updatedRec.pendingDeltaKey, 'FREE_delta_test_key_999');
});

test('Staff can approve orders & DM buyer, but only Owner can push updates to release channel', async (t) => {
  const { store, callBot } = await setupEnv(t);
  await store.setJson('orders/ord_1', {
    id: 'ord_1',
    productId: 'p1',
    productName: 'ReLife 30d',
    includeRelifeSub: true,
    relifeDays: 30,
    quantity: 1,
    currency: 'PHP',
    totalPrice: 150,
    status: 'pending',
    accountId: 'acc_buyer',
    discordId: BUYER_ID,
    discordUsername: 'buyer',
    createdAt: new Date().toISOString(),
  });
  await store.setJson('meta/order_index', { ids: ['ord_1'] });

  // Member cannot approve orders
  const memberTry = await callBot({
    action: 'reviewOrder',
    discordId: BUYER_ID,
    orderId: 'ord_1',
    decision: 'approve',
  });
  assert.equal(memberTry.status, 403);

  // Staff with orders permission CAN approve and triggers buyer DM event
  const staffApprove = await callBot({
    action: 'reviewOrder',
    discordId: STAFF_ID,
    orderId: 'ord_1',
    decision: 'approve',
    ownerMessage: 'Enjoy your ReLife key!',
  });
  assert.equal(staffApprove.status, 200);
  assert.equal(staffApprove.data.status, 'approved');
  assert.equal(staffApprove.data.generatedCount, 1);

  // Staff CANNOT push updates
  const staffPush = await callBot({ action: 'pushUpdate', discordId: STAFF_ID });
  assert.equal(staffPush.status, 403);

  // Owner CAN push update and queues release_announcement to channel 1585655471732293733
  const ownerPush = await callBot({ action: 'pushUpdate', discordId: OWNER_ID, forceUpdate: false });
  assert.equal(ownerPush.status, 200);
  assert.equal(ownerPush.data.version, '1.0.153');
  assert.equal(ownerPush.data.channelId, RELEASE_NOTES_CHANNEL_ID);

  const polled = await callBot({ action: 'pollEvents' });
  const orderEv = polled.data.events.find((e) => e.type === 'order_approved');
  const relEv = polled.data.events.find((e) => e.type === 'release_announcement');
  assert.ok(orderEv);
  assert.equal(orderEv.discordId, BUYER_ID);
  assert.equal(orderEv.generatedKeys.length, 1);
  assert.ok(relEv);
  assert.equal(relEv.channelId, '1585655471732293733');
  assert.match(relEv.notes, /Auto release notes test/);

  // Bot daily Discord invite sync rejects bad URLs and stores valid discord.gg links
  const badInv = await callBot({ action: 'updateDiscordInvite', inviteUrl: 'https://evil.test/abc' });
  assert.equal(badInv.status, 400);
  const goodInv = await callBot({
    action: 'updateDiscordInvite',
    inviteUrl: 'https://discord.gg/ReLifeDaily99',
    serverName: 'ReLife Official',
  });
  assert.equal(goodInv.status, 200);
  assert.equal(goodInv.data.discordInviteUrl, 'https://discord.gg/ReLifeDaily99');
  const savedCfg = await store.getJson('meta/global_config');
  assert.equal(savedCfg.discordInviteUrl, 'https://discord.gg/ReLifeDaily99');
  assert.equal(savedCfg.discordServerName, 'ReLife Official');
});

test('Live device relay strictly isolates each device to its dedicated key owner only', async (t) => {
  const { store, callBot, callMeAs } = await setupEnv(t);

  // Bot publishes live relay URL (https:// automatically normalized to wss://)
  const badRelay = await callBot({ action: 'updateLiveRelay', relayUrl: 'http://insecure.test' });
  assert.equal(badRelay.status, 400);
  const goodRelay = await callBot({
    action: 'updateLiveRelay',
    relayUrl: 'https://demo-relife-relay.trycloudflare.com',
  });
  assert.equal(goodRelay.status, 200);
  assert.equal(goodRelay.data.liveRelayUrl, 'wss://demo-relife-relay.trycloudflare.com');

  const keyA = 'RL-AAAA-BBBB-CCCC-1111';
  await store.setJson(`keys/${keyA}`, {
    key: keyA,
    status: 'active',
    tier: 'standard',
    ownerAccountId: 'acc_buyer',
    ownerDiscordId: BUYER_ID,
    hwidBinding: { hardwareHash: 'hw_device_a', deviceLabel: 'UGPhone #1', boundAt: new Date().toISOString() },
  });
  await attachKeyToUser(store, { accountId: 'acc_buyer', discordId: BUYER_ID, key: keyA });

  // Dedicated key owner (acc_buyer) CAN mint a watch token strictly scoped to sha256(keyA)
  const ok = await callMeAs('acc_buyer', { action: 'getLiveWatchToken', key: keyA });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ok, true);
  assert.equal(ok.data.relayUrl, 'wss://demo-relife-relay.trycloudflare.com');
  assert.ok(ok.data.token.startsWith('v1.'));
  const decoded = JSON.parse(Buffer.from(ok.data.token.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(decoded.role, 'viewer');
  assert.equal(decoded.room, roomIdForKey(keyA));

  // Another user (acc_staff) AND even Owner (acc_owner) CANNOT watch acc_buyer's dedicated key!
  const staffTry = await callMeAs('acc_staff', { action: 'getLiveWatchToken', key: keyA });
  assert.equal(staffTry.status, 403);
  const ownerTry = await callMeAs('acc_owner', { action: 'getLiveWatchToken', key: keyA });
  assert.equal(ownerTry.status, 403);
});

test('Both Live endpoints sign with the registered relay credential across config changes', async (t) => {
  const { store, callBot, callMeAs } = await setupEnv(t);
  const admin = 'test-administrator-bridge';
  const original = process.env.ADMIN_API_SECRET;
  t.after(() => {
    if (original === undefined) delete process.env.ADMIN_API_SECRET;
    else process.env.ADMIN_API_SECRET = original;
  });
  process.env.ADMIN_API_SECRET = admin;
  const key = 'RL-TEST-BOTH-ROLES';
  const relay = { action: 'updateLiveRelay', relayUrl: 'wss://relay.example.test', liveRelaySigner: 'bot' };
  const watch = { action: 'getLiveWatchToken', key, signer: 'bot' };
  await store.setJson(`keys/${key}`, {
    key, status: 'active', ownerAccountId: 'acc_buyer', ownerDiscordId: BUYER_ID,
  });
  await attachKeyToUser(store, { accountId: 'acc_buyer', discordId: BUYER_ID, key });
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

  function checkToken(token, role, secret) {
    const [version, body, sig] = token.split('.');
    assert.equal(version, 'v1');
    assert.equal(sig, crypto.createHmac('sha256', secret).update(`v1.${body}`).digest('hex'));
    const payload = JSON.parse(Buffer.from(body, 'base64url'));
    assert.equal(payload.role, role);
    assert.equal(payload.room, roomIdForKey(key));
    assert.equal(payload.signer, undefined);
  }

  checkToken(signLiveToken({ key, role: 'device' }).token, 'device', BOT_SECRET);
  for (const [signer, credential] of [['admin', admin], ['bot', BOT_SECRET]]) {
    const registration = await callBot(relay, credential);
    assert.equal(registration.status, 200);
    assert.equal(registration.data.liveRelaySigner, undefined);
    assert.equal((await callBot(relay, 'wrong')).status, 401);
    assert.equal((await callBot({ ...relay, relayUrl: 'invalid' })).status, 400);
    await callBot({ action: 'updateDiscordInvite', inviteUrl: 'https://discord.gg/testroom' });
    const globalConfig = await getGlobalConfig(store);
    assert.equal(globalConfig.liveRelaySigner, signer);
    assert.equal(publicConfig(globalConfig).liveRelaySigner, undefined);
    const stored = JSON.stringify(await store.getJson('meta/global_config'));
    assert.ok(!stored.includes(BOT_SECRET) && !stored.includes(admin));

    const timestamp = Date.now();
    const nonce = crypto.randomUUID();
    const signature = crypto.sign('SHA256', Buffer.from(`${key}|${nonce}|${timestamp}|device-test||`), privateKey);
    const result = await verifyLicenseActivation({
      store, globalConfig,
      body: {
        key, timestamp, nonce,
        fingerprint: {
          hardwareHash: 'device-test',
          keystorePubKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
          signature: signature.toString('base64'),
        },
      },
    });
    assert.equal(result.statusCode, 200);
    checkToken(result.payload.liveDeviceToken, 'device', credential);
    const viewer = await callMeAs('acc_buyer', watch);
    assert.equal(viewer.status, 200);
    checkToken(viewer.data.token, 'viewer', credential);
    if (signer === 'admin') {
      delete process.env.ADMIN_API_SECRET;
      assert.deepEqual((await callMeAs('acc_buyer', watch)).data,
        { ok: true, transport: 'https', deviceLabel: 'Android Device' });
      process.env.ADMIN_API_SECRET = admin;
    }
  }
});
