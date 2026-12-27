import test from 'node:test';
import assert from 'node:assert/strict';
import { startLiveViewer, viewerUrl, readLiveFrame } from '../src/lib/liveViewer.js';
import { previewHealth } from '../netlify/functions/config.mjs';

const pkg = 'com.roblox.live2';
const other = 'com.roblox.clienv';
const clones = [{ pkg, slot: 2 }, { pkg: other, slot: 1 }];
const grant = { ok: true, relayUrl: 'wss://relay.example', token: 'session' };

function frame(name = pkg) {
  const header = new TextEncoder().encode(JSON.stringify({ pkg: name, slot: 2, label: 'Phone 🎮' }));
  const data = new Uint8Array(4 + header.length + 5);
  new DataView(data.buffer).setUint32(0, header.length);
  data.set(header, 4);
  data.set([255, 216, 32, 255, 217], 4 + header.length);
  return data.buffer;
}

async function setup(t, authorize = async () => grant, exchange) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1000000 });
  const sockets = [];
  const states = [];
  const viewer = startLiveViewer({
    authorize,
    exchange,
    onChange: (value) => states.push(value),
    openSocket: (url) => {
      const ws = {
        url, readyState: 1, sent: [],
        send(value) { this.sent.push(JSON.parse(value)); },
        message(value) { this.onmessage({ data: JSON.stringify(value) }); },
        close() { this.readyState = 3; },
      };
      sockets.push(ws);
      return ws;
    },
  });
  t.after(() => viewer.close());
  const tick = async (ms) => {
    t.mock.timers.tick(ms);
    await Promise.resolve();
    await Promise.resolve();
  };
  await tick(0);
  return { viewer, sockets, tick, state: () => states.at(-1) };
}

test('parses JPEG packets only for clones, rejecting main screen, invalid data and invalid relay URLs', () => {
  assert.equal(viewerUrl('https://relay.example/path/', 'a&b'), 'wss://relay.example/path/ws/view?token=a%26b');
  assert.throws(() => viewerUrl('http://relay.example', 'secret'));
  assert.throws(() => viewerUrl('wss://user@relay.example', 'secret'));
  const tile = readLiveFrame(frame());
  assert.equal(tile.pkg, pkg);
  assert.equal(tile.label, 'Phone 🎮');
  assert.equal(tile.image.type, 'image/jpeg');
  assert.equal(readLiveFrame(frame('main_screen')), undefined);
  assert.equal(readLiveFrame(frame().slice(0, -1)), undefined);
  assert.equal(readLiveFrame(new ArrayBuffer(6)), undefined);
  const broken = frame();
  new DataView(broken).setUint32(0, 9999);
  assert.equal(readLiveFrame(broken), undefined);
});

test('renders active clones, clears removed frames, releases focus and recovers after a device restart', async (t) => {
  const { viewer, sockets, state } = await setup(t);
  const ws = sockets[0];
  ws.onopen();
  ws.message({ type: 'status', online: false, clones });
  assert.equal(state().phase, 'waiting');
  assert.equal(state().tiles.length, 0);
  ws.message({ type: 'clones', online: true, clones });
  assert.equal(state().phase, 'connected');
  assert.equal(state().tiles[0].pkg, other);
  ws.onmessage({ data: frame() });
  assert.equal(state().phase, 'live');
  viewer.focus(pkg);
  assert.deepEqual(ws.sent.at(-1), { cmd: 'focus', pkg });
  ws.message({ type: 'clones', online: true, clones: [clones[1]] });
  assert.deepEqual(ws.sent.at(-1), { cmd: 'focus', pkg: '' });
  assert.equal(state().tiles.length, 1);
  assert.equal(state().focusPkg, '');
  ws.message({ type: 'status', online: false });
  assert.equal(state().tiles.length, 0);
  ws.message({ type: 'status', online: true, clones: [] });
  assert.equal(state().phase, 'connected');
  ws.onmessage({ data: frame() });
  assert.equal(state().phase, 'live');
  viewer.close();
  assert.equal(ws.readyState, 3);
});

test('network errors and session expiry fetch fresh grants and ignore stale sockets', async (t) => {
  let count = 0;
  const { sockets, tick, state } = await setup(t, async () => ({ ...grant, token: String(++count) }));
  const old = sockets[0];
  const delayed = old.onmessage;
  const close = old.onclose;
  old.onerror();
  close({ code: 1006 });
  assert.equal(state().phase, 'retrying');
  await tick(1000);
  assert.match(sockets[1].url, /token=2$/);
  delayed({ data: frame() });
  assert.equal(state().tiles.length, 0);
  sockets[1].onclose({ code: 4004 });
  await tick(2500);
  assert.match(sockets[2].url, /token=3$/);
  sockets[2].onclose({ code: 4003 });
  await tick(60000);
  assert.equal(sockets.length, 3);
  assert.equal(state().phase, 'error');
});

test('HTTPS previews request only one frame at a time and release the watch when hidden', async (t) => {
  const calls = [];
  const packet = Buffer.from(frame()).toString('base64');
  let delay;
  const { viewer, sockets, state, tick } = await setup(t, async () => ({ ok: true, transport: 'https' }), async (body) => {
    calls.push(body);
    if (calls.length === 1) return { ok: true, online: false, clones: [] };
    if (calls.length === 2) return { ok: true, online: true, clones, seq: '1', packet };
    if (body.action === 'watch') return new Promise((resolve) => { delay = resolve; });
    return { ok: true };
  });
  assert.equal(state().phase, 'waiting');
  assert.equal(sockets.length, 0);
  assert.match(calls[0].id, /^[a-f0-9]{32}$/);
  await tick(2000);
  assert.equal(state().phase, 'live');
  assert.equal(state().tiles[1].image.type, 'image/jpeg');
  viewer.focus(pkg);
  await tick(2000);
  assert.equal(calls[2].focusPkg, pkg);
  assert.equal(calls[2].lastSeq, '1');
  await tick(5000);
  assert.equal(calls.length, 3);
  viewer.pause();
  assert.deepEqual(calls.at(-1), { action: 'close', id: calls[0].id });
  delay({ ok: true, online: true, clones, seq: '2', packet });
  await tick(15000);
  assert.equal(calls.length, 4);
  assert.equal(state().phase, 'paused');
  assert.equal(state().tiles.length, 0);
});

test('HTTPS retries keep the same lease, but a competing viewer response stops polling', async (t) => {
  const calls = [];
  const { tick, state } = await setup(t, async () => ({ ok: true, transport: 'https' }), async (body) => {
    calls.push(body);
    if (calls.length === 1) throw new Error('Offline');
    if (body.action === 'watch') throw Object.assign(new Error('Already watching'), { status: 409 });
    return { ok: true };
  });
  await tick(1000);
  await tick(60000);
  assert.equal(state().error, 'Already watching');
  assert.deepEqual(calls.map((c) => c.action), ['watch', 'watch', 'close']);
  assert.equal(new Set(calls.map((c) => c.id)).size, 1);
});

test('authorization failures stop immediately and transport retries are bounded', async (t) => {
  const { sockets, tick, state } = await setup(t, async () => {
    throw Object.assign(new Error('Access denied'), { status: 403 });
  });
  await tick(60000);
  assert.equal(sockets.length, 0);
  assert.equal(state().error, 'Access denied');
});

test('opening and frame timeouts stop at the retry limit instead of showing a frozen preview', async (t) => {
  const { sockets, tick, state } = await setup(t);
  await tick(17000);
  assert.equal(sockets[0].readyState, 3);
  await tick(1000);
  const ws = sockets.at(-1);
  ws.onopen();
  ws.message({ type: 'clones', online: true, clones });
  await tick(26000);
  assert.equal(state().phase, 'retrying');
  for (const wait of [2500, 6000, 12000]) {
    await tick(wait);
    sockets.at(-1).onerror();
  }
  assert.equal(state().phase, 'error');
  assert.equal(sockets.length, 5);
});

test('idle viewer closes its socket and clears frames without retrying', async (t) => {
  const { sockets, tick, state } = await setup(t);
  const ws = sockets[0];
  ws.onopen();
  for (let i = 0; i < 15; i++) {
    ws.onmessage({ data: frame() });
    await tick(20000);
  }
  assert.equal(state().phase, 'paused');
  assert.equal(ws.readyState, 3);
  assert.equal(state().tiles.length, 0);
});

test('relay health exposes only availability and sends no grants, cookies or custom URLs', async (t) => {
  const old = process.env.BOT_BRIDGE_SECRET;
  process.env.BOT_BRIDGE_SECRET = 'test-local-only';
  t.after(() => { if (old === undefined) delete process.env.BOT_BRIDGE_SECRET; else process.env.BOT_BRIDGE_SECRET = old; });
  let probes = 0;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    probes++;
    assert.equal(url, 'https://example-replaceable.trycloudflare.com/health');
    assert.equal(opts.redirect, 'error');
    assert.equal(opts.headers, undefined);
    return Response.json({ ok: true, service: 'relife-live-relay' });
  });
  assert.equal(await previewHealth({}), 'https');
  assert.equal(await previewHealth({ liveRelayUrl: 'wss://private.example' }), 'configured');
  assert.equal(await previewHealth({ liveRelayUrl: 'wss://x.trycloudflare.com/secret' }), 'configured');
  const config = { liveRelayUrl: 'wss://example-replaceable.trycloudflare.com' };
  assert.equal(await previewHealth(config), 'online');
  assert.equal(await previewHealth(config), 'online');
  assert.equal(probes, 1);
});
