import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handleLivePreview } from '../netlify/functions/live-preview.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { verifyLicenseActivation } from '../netlify/functions/lib/license-core.mjs';
import { previewGrant, roomIdForKey } from '../netlify/functions/lib/live-token.mjs';
import {
  attachKeyToUser, createMemoryStore, getGlobalConfig, getLicenseStore, getSessionSecret, saveAccount,
} from '../netlify/functions/lib/store.mjs';

const url = 'https://example.test/api/live-preview';
const key = 'RL-HTTPS-PREVIEW';
const path = 'preview/' + roomIdForKey(key);
const pkg = 'com.roblox.clienv';
const id = 'a'.repeat(32);
const otherId = 'b'.repeat(32);
const watch = { action: 'watch', id, key, focusPkg: '' };
const close = { action: 'close', id, key };
const poll = { action: 'poll' };
const clones = [{ pkg, slot: 1, label: 'Clone 1' }];
function packet(pkg, suffix = 0) {
  const header = Buffer.from(JSON.stringify({ pkg, w: 320, h: 180 }));
  const size = Buffer.alloc(4);
  size.writeUInt32BE(header.length);
  return Buffer.concat([size, header, Buffer.from([255, 216, 255, 224, suffix, 255, 217])]).toString('base64');
}
const frame = { action: 'frame', id, clones, packet: packet(pkg) };

async function fixture(t) {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const store = createMemoryStore();
  const accountId = 'acct-test';
  const discordId = '123456789123456789';
  await saveAccount(store, { id: accountId, emailVerified: true, discordId, tokenVersion: 1 });
  await store.setJson('keys/' + key, { key, status: 'active', ownerAccountId: accountId, ownerDiscordId: discordId });
  await attachKeyToUser(store, { accountId, discordId, key });
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const result = await verifyLicenseActivation({
    store, globalConfig: await getGlobalConfig(store),
    body: {
      key, timestamp: now, nonce: 'test',
      fingerprint: {
        hardwareHash: 'test-device', deviceLabel: 'Demo',
        keystorePubKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
        signature: crypto.sign('SHA256', Buffer.from(`${key}|test|${now}|test-device||`), privateKey).toString('base64'),
      },
    },
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.liveRelayUrl, '/api/live-preview');
  assert.equal(Date.parse(result.payload.liveTokenExpiresAt), now + 12 * 3_600_000);
  const grant = result.payload.liveDeviceToken;
  const user = signSession({ accountId, exp: now + 86400_000 }, getSessionSecret());
  async function send(body, headers, handler = handleLivePreview) {
    const response = await handler(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    }), store);
    return { status: response.status, data: await response.json() };
  }
  const view = (body, session = user, handler) => send(body, { cookie: 'delta_session=' + session }, handler);
  const device = (body, token = grant) => send(body, { authorization: 'Bearer ' + token });
  return { send, view, device, store, grant, user, advance: (ms) => now += ms };
}

test('HTTPS fallback pairs a verified device and viewer with one private lease and one latest packet', async (t) => {
  const { view, device, store, advance, grant } = await fixture(t);
  const auth = await view({ action: 'getLiveWatchToken', key }, undefined, handleMe);
  assert.deepEqual(auth.data, { ok: true, transport: 'https', deviceLabel: 'Demo' });
  assert.equal((await device(poll)).data.watch, null);
  assert.equal((await device(frame)).data.watch, null);
  assert.equal(await store.getJson(path), null);
  assert.deepEqual((await view(watch)).data, { ok: true, online: false, packet: '', seq: '', clones: [] });
  assert.deepEqual((await device(poll)).data.watch, { id, focusPkg: '' });
  await device({ ...frame, id: otherId });
  assert.equal((await view(watch)).data.packet, '');
  await device(frame);
  const first = (await view({ ...watch, focusPkg: pkg })).data;
  assert.equal(first.online, true);
  assert.equal(first.clones[0].pkg, pkg);
  assert.ok(first.packet && first.seq);
  assert.deepEqual((await device(poll)).data.watch, { id, focusPkg: pkg });
  assert.equal((await view({ ...watch, lastSeq: first.seq })).data.packet, '');
  const second = { ...frame, packet: packet(pkg, 2) };
  await device(second);
  assert.equal((await view(watch)).data.seq, first.seq);
  advance(2000);
  await device(second);
  const next = (await view(watch)).data;
  assert.notEqual(next.seq, first.seq);
  assert.notEqual(next.packet, first.packet);
  const stored = JSON.stringify(await store.listJson('preview/'));
  for (const excluded of [grant, key, first.packet, 'test-device']) assert.ok(!stored.includes(excluded));
  assert.equal((await view({ ...watch, id: otherId })).status, 409);
  await view({ ...close, id: otherId });
  assert.equal((await device(poll)).data.watch.id, id);
  await view(close);
  assert.equal((await device(frame)).data.watch, null);
  assert.equal(await store.getJson(path), null);
});

test('HTTP viewer checks session and current key ownership every time, refusing stale indexes and resets', async (t) => {
  const { send, view, device, store, grant, user } = await fixture(t);
  await view(watch);
  await device(frame);
  assert.equal((await device(poll, user)).status, 401);
  assert.equal((await view(watch, grant)).status, 403);
  assert.equal((await send(watch, { origin: 'https://other.test', cookie: 'delta_session=' + user })).status, 403);
  const old = await store.getJson('keys/' + key);
  await store.setJson('keys/' + key, { ...old, ownerAccountId: 'other' });
  assert.equal((await view(watch)).status, 403);
  assert.equal((await device(poll)).status, 401);
  for (const patch of [{ status: 'banned' }, { expiresAt: new Date(0) }, { hwidBinding: null }]) {
    await store.setJson('keys/' + key, { ...old, ...patch });
    assert.equal((await view(watch)).status, 403);
    assert.equal((await device(frame)).status, 401);
  }
  const rebound = { ...old, hwidBinding: { ...old.hwidBinding, boundAt: new Date(Date.now() + 1).toISOString() } };
  await store.setJson('keys/' + key, rebound);
  assert.equal((await device(poll)).status, 401);
  assert.equal((await view(watch)).data.packet, '');
  assert.equal((await device(poll, previewGrant(rebound).liveDeviceToken)).data.watch.id, id);
  await store.setJson('accounts/acct-test', { id: 'acct-test', banned: true });
  assert.equal((await device(frame, previewGrant(rebound).liveDeviceToken)).status, 401);
  assert.equal((await view(watch)).status, 403);
});

test('Device request cannot override a grant room or send invalid or phone-wide frames', async (t) => {
  const { view, device, store } = await fixture(t);
  await view(watch);
  const other = { ...await store.getJson('keys/' + key), key: 'RL-SECOND-KEY' };
  await store.setJson('keys/' + other.key, other);
  const forged = { ...frame, role: 'viewer', key, room: roomIdForKey(key) };
  assert.equal((await device(forged, previewGrant(other).liveDeviceToken)).data.watch, null);
  for (const invalid of [
    { packet: 'bad packet' }, { packet: packet('main_screen') },
    { clones: [{ pkg: 'main_screen' }], packet: packet('main_screen') },
    { packet: packet('com.roblox.liveOther') },
    { packet: Buffer.alloc(128 * 1024 + 1).toString('base64') },
  ]) assert.equal((await device({ ...frame, ...invalid })).status, 400);
  assert.equal((await view({ ...watch, focusPkg: 'main_screen' })).status, 400);
  assert.equal((await view(watch)).data.packet, '');
  assert.equal((await device({ ...frame, packet: '' })).status, 200);
  assert.equal((await view(watch)).data.online, true);
});

test('Frames age out even while watching. Expired leases and grants cannot restart uploads', async (t) => {
  const { view, device, store, advance } = await fixture(t);
  await view(watch);
  await device(frame);
  advance(10_000);
  assert.ok((await view(watch)).data.packet);
  advance(6_000);
  assert.equal((await view(watch)).data.online, false);
  assert.equal((await store.getJson(path)).packet, '');
  await device(frame);
  advance(15_001);
  assert.equal((await device(poll)).data.watch, null);
  assert.equal(await store.getJson(path), null);
  advance(12 * 3_600_000);
  assert.equal((await device(poll)).status, 401);
});

test('A racing frame cannot restore data after the viewer closes', async (t) => {
  const { view, device, store } = await fixture(t);
  await view(watch);
  const compare = store.compareJson;
  store.compareJson = async (...args) => {
    store.compareJson = compare;
    await view(close);
    return compare(...args);
  };
  assert.equal((await device(frame)).data.watch, null);
  assert.equal(await store.getJson(path), null);
});

test('Redis sets native lease TTL for both new and refreshed previews', async (t) => {
  const before = process.env;
  process.env = { UPSTASH_REDIS_REST_URL: 'https://kv.example.test', UPSTASH_REDIS_REST_TOKEN: 'test-only' };
  t.after(() => { process.env = before; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    assert.equal(endpoint, 'https://kv.example.test');
    calls.push(JSON.parse(options.body));
    return Response.json({ result: calls.length === 1 ? 'OK' : 1 });
  });
  const store = getLicenseStore();
  assert.ok(await store.compareJson(path, null, { viewer: 1 }, 15));
  assert.ok(await store.compareJson(path, { viewer: 1 }, { viewer: 2 }, 14));
  assert.deepEqual(calls[0].slice(-3), ['NX', 'EX', 15]);
  assert.equal(calls[1][0], 'EVAL');
  assert.equal(calls[1].at(-1), 14);
  assert.match(calls[1][1], /'EX', ARGV\[3\]/);
});
