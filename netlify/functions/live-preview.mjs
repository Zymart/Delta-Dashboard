import { json, resolveVerifiedSession } from './lib/http.mjs';
import { getAccountById, getLicenseStore } from './lib/store.mjs';
import { randomCode } from './lib/crypto.mjs';
import { ownsPreview, previewBinding, roomIdForKey, verifyPreviewGrant } from './lib/live-token.mjs';

const LEASE_MS = 15_000;
const PACKET_LIMIT = 128 * 1024;
const BODY_LIMIT = 192 * 1024;
const error = (status, message) => json({ ok: false, error: message }, status);
const watchResponse = (lease) => json({
  ok: true,
  watch: lease ? { id: lease.id, focusPkg: lease.focusPkg } : null,
});

function validPackage(pkg) {
  return typeof pkg === 'string' && pkg.length <= 100 && pkg !== 'com.roblox.client'
    && /^com\.roblox\.[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)*$/.test(pkg);
}

function cleanFrame(body) {
  if (!Array.isArray(body.clones) || body.clones.length > 9 || typeof body.packet !== 'string') return null;
  const clones = [];
  const text = (v) => typeof v === 'string' ? v.trim().slice(0, 80) : '';
  for (const c of body.clones) {
    if (!validPackage(c?.pkg) || clones.some((other) => other.pkg === c.pkg)) return null;
    clones.push({
      pkg: c.pkg, slot: Number.isInteger(c.slot) && c.slot >= 1 && c.slot <= 9 ? c.slot : 0,
      label: text(c.label), username: text(c.username), status: text(c.status), gameName: text(c.gameName),
    });
  }
  if (!body.packet) return { clones, packet: '', seq: '' };
  const packet = Buffer.from(body.packet, 'base64');
  if (packet.length < 12 || packet.length > PACKET_LIMIT || packet.toString('base64') !== body.packet) return null;
  const length = packet.readUInt32BE(0);
  if (!length || length > 4096 || length + 9 > packet.length) return null;
  let meta;
  try {
    meta = JSON.parse(packet.toString('utf8', 4, 4 + length));
  } catch {
    return null;
  }
  const clone = clones.find((c) => c.pkg === meta?.pkg);
  const jpeg = packet.subarray(4 + length);
  if (!clone || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff ||
      jpeg.at(-2) !== 0xff || jpeg.at(-1) !== 0xd9) return null;
  // Whitelist the same fields the WebSocket viewer uses. Drop unrelated input.
  const header = Buffer.from(JSON.stringify({
    ...clone, w: Number.isInteger(meta.w) ? meta.w : 0, h: Number.isInteger(meta.h) ? meta.h : 0,
  }));
  if (header.length + jpeg.length + 4 > PACKET_LIMIT) return null;
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(header.length);
  return { clones, packet: Buffer.concat([prefix, header, jpeg]).toString('base64'), seq: randomCode(12) };
}

async function viewerRecord(req, store, key) {
  const session = await resolveVerifiedSession(req, store);
  if (!session) return null;
  const record = await store.getJson('keys/' + key);
  if (record?.key !== key || !ownsPreview(record, session)) return null;
  // As in /me, require the key in the user's account or Discord index, too.
  // Read only the requested license, even for users with hundreds of keys.
  if (Array.isArray(session.account?.keyIds) && session.account.keyIds.includes(key)) return record;
  const index = session.discordId && await store.getJson('users/' + session.discordId);
  return index?.key === key || (Array.isArray(index?.keys) && index.keys.includes(key)) ? record : null;
}

async function deviceRecord(req, store) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization') || '')?.[1];
  const grant = verifyPreviewGrant(token);
  if (!grant) return null;
  const record = await store.getJson('keys/' + grant.key);
  if (record?.key !== grant.key || previewBinding(record) !== grant.binding) return null;
  if (record.ownerAccountId) {
    const account = await getAccountById(store, record.ownerAccountId);
    if (!account || account.banned) return null;
  }
  return record;
}

export async function handleLivePreview(req, store) {
  if (req.method !== 'POST') return error(405, 'Use POST.');
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) return error(415, 'JSON required.');
  const origin = req.headers.get('origin');
  if ((origin && origin !== new URL(req.url).origin) || req.headers.get('sec-fetch-site') === 'cross-site') {
    return error(403, 'Same-origin requests only.');
  }
  if (Number(req.headers.get('content-length')) > BODY_LIMIT) return error(413, 'Request too large.');
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > BODY_LIMIT) return error(413, 'Request too large.');
  let body;
  try {
    body = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return error(400, 'Invalid JSON.');
  }
  const action = body?.action;
  const device = action === 'poll' || action === 'frame';
  if (!device && action !== 'watch' && action !== 'close') return error(400, 'Unknown action.');
  if (action !== 'poll' && (typeof body.id !== 'string' || !/^[a-f0-9]{32}$/i.test(body.id))) {
    return error(400, 'Invalid viewer ID.');
  }
  const focusPkg = body.focusPkg ?? '';
  if (action === 'watch' && focusPkg !== '' && !validPackage(focusPkg)) return error(400, 'Invalid clone.');
  let record;
  if (device) {
    record = await deviceRecord(req, store);
    if (!record) return error(401, 'Device authorization expired.');
  } else {
    const key = String(body.key || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{1,64}$/.test(key)) return error(400, 'Invalid key.');
    record = await viewerRecord(req, store, key);
  }

  const binding = previewBinding(record);
  if (!binding) return error(403, 'An active linked key on your own account is required.');
  const path = 'preview/' + roomIdForKey(record.key);
  // Keep one lease and at most one frame together. Compare-and-swap ensures
  // a delayed upload cannot restore a viewer that has already closed.
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await store.getJson(path);
    const now = Date.now();
    const lease = current?.binding === binding && current.expires > now ? current : null;
    if (action === 'close' || (device && !lease)) {
      // An old poll or close may arrive during a device replacement. It must
      // never erase a newer binding's lease, even if the viewer ID was reused.
      if (current?.binding === binding && (!lease || lease.id === body.id) &&
          !(await store.compareJson(path, current, null))) continue;
      return watchResponse(null);
    }
    let next;
    if (device) {
      if (action === 'poll' || body.id !== lease.id) return watchResponse(lease);
      const frame = cleanFrame(body);
      if (!frame) return error(400, 'Invalid clone frame.');
      // Device cadence is 2s. Allow 250ms of network jitter.
      if (lease.seenAt && now - lease.seenAt < 1750) return watchResponse(lease);
      next = { ...lease, ...frame, seenAt: now };
    } else {
      if (lease && lease.id !== body.id) return error(409, 'Another preview is open. Close it or wait 15 seconds.');
      const fresh = lease && lease.seenAt > now - LEASE_MS;
      const state = fresh ? lease : { binding, id: body.id, seenAt: 0, clones: [], packet: '', seq: '' };
      next = { ...state, focusPkg, expires: now + LEASE_MS };
    }
    // Avoid rewriting an entire JPEG on every read. Refresh the lease at
    // least every five seconds, and always persist focus or freshness changes.
    const unchanged = !device && lease && lease.focusPkg === focusPkg &&
      lease.seenAt === next.seenAt && lease.expires > now + 10_000;
    const ttl = Math.max(1, Math.ceil((next.expires - now) / 1000));
    if (!unchanged && !(await store.compareJson(path, current, next, ttl))) continue;
    if (device) return watchResponse(next);
    return json({
      ok: true, online: Boolean(next.seenAt), clones: next.clones,
      packet: next.seq === body.lastSeq ? '' : next.packet, seq: next.seq,
    });
  }
  return error(503, 'Preview busy. Please retry.');
}

export default async (req) => {
  try {
    return await handleLivePreview(req, getLicenseStore());
  } catch {
    // Storage failures can contain request data. Never log or return frame contents.
    return error(503, 'Live preview is temporarily unavailable.');
  }
};
