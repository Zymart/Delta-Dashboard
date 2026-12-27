import crypto from 'node:crypto';
import { sha256Hex, signSession, verifySession } from './crypto.mjs';
import { getSessionSecret } from './store.mjs';

export const PREVIEW_PATH = '/api/live-preview';

// Reinstalling, rebinding or transferring a key invalidates earlier grants
// and prevents the next viewer from seeing any previous device's frame.
export function previewBinding(record) {
  const hwid = record?.hwidBinding;
  if (!hwid?.hardwareHash || !record.key || record.status !== 'active' ||
      (record.expiresAt && !(Date.parse(record.expiresAt) > Date.now()))) return '';
  return sha256Hex(JSON.stringify([
    record.key, record.ownerAccountId, record.ownerDiscordId,
    hwid.hardwareHash, hwid.boundAt, hwid.keystorePubKey, hwid.androidId, hwid.widevineId,
  ]));
}

export function ownsPreview(record, session) {
  if (!session || (!session.isOwner && (!session.emailVerified || !session.discordConnected))) return false;
  return record?.ownerAccountId
    ? record.ownerAccountId === session.accountId
    : Boolean(session.discordId && record?.ownerDiscordId === session.discordId);
}

function deviceGrantSecret() {
  return crypto.createHmac('sha256', getSessionSecret()).update('relife:live-preview:device:v1').digest();
}

export function previewGrant(record) {
  const binding = previewBinding(record);
  if (!binding) return {};
  const exp = Math.min(Date.now() + 12 * 60 * 60_000, record.expiresAt ? Date.parse(record.expiresAt) : Infinity);
  return {
    liveRelayUrl: PREVIEW_PATH,
    liveDeviceToken: signSession({ key: record.key, binding, exp }, deviceGrantSecret()),
    liveTokenExpiresAt: new Date(exp).toISOString(),
  };
}

export function verifyPreviewGrant(token) {
  if (!token || token.length > 1024) return null;
  const grant = verifySession(token, deviceGrantSecret());
  return grant?.key && grant.binding && grant.exp > Date.now() ? grant : null;
}

export function getLiveRelaySecret(signer) {
  const bot = (process.env.BOT_BRIDGE_SECRET || '').trim();
  const admin = (process.env.ADMIN_API_SECRET || '').trim();
  // Existing registrations predate signer selection. New registrations must
  // use the same credential that the running relay proved it has.
  if (!signer) return bot || admin;
  if (signer === 'bot') return bot;
  if (signer === 'admin') return admin;
  return '';
}

export function roomIdForKey(licenseKey) {
  return sha256Hex(String(licenseKey || '').trim().toUpperCase());
}

/**
 * Signs a stateless HMAC-SHA256 token `v1.<b64url_json>.<hex_hmac>` verified locally
 * by the Bot-Hosting.net live relay (zero Vercel callbacks during live streaming).
 * Strictly scoped to a single dedicated key room (`room = sha256(licenseKey)`).
 */
export function signLiveToken({ role, key, signer, hwidHash = '', accountId = '', label = '', ttlSec = 900 }) {
  const secret = getLiveRelaySecret(signer);
  const cleanKey = String(key || '').trim().toUpperCase();
  if (!secret || !cleanKey || !['device', 'viewer'].includes(role)) return null;

  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.min(86400, Number(ttlSec || 900)));
  const payload = {
    role,
    room: roomIdForKey(cleanKey),
    exp,
    ...(role === 'device' && hwidHash ? { hwid: sha256Hex(String(hwidHash)) } : {}),
    ...(role === 'device' && label ? { label: String(label).trim().slice(0, 80) } : {}),
    ...(role === 'viewer' && accountId ? { uid: String(accountId).slice(0, 64) } : {}),
  };
  const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigHex = crypto.createHmac('sha256', secret).update(`v1.${bodyB64}`).digest('hex');
  return {
    token: `v1.${bodyB64}.${sigHex}`,
    room: payload.room,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

/**
 * Signs a stateless HMAC-SHA256 token `v1.<b64url_json>.<hex_hmac>` strictly scoped to ONE
 * transaction chat (`dealId`), verified locally by the Bot-Hosting.net webhook relay
 * (zero ongoing Vercel invocations while viewing or receiving webhook messages).
 */
export function signDealWebhookToken({
  dealId,
  accountId = '',
  canManage = false,
  dealName = '',
  signer,
  ttlSec = 3600,
}) {
  const secret = getLiveRelaySecret(signer);
  const cleanDealId = String(dealId || '').trim().toLowerCase();
  if (!secret || !/^[a-f0-9]{32}$/.test(cleanDealId)) return null;

  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.min(86400, Number(ttlSec || 3600)));
  const payload = {
    role: 'deal_webhook',
    dealId: cleanDealId,
    uid: String(accountId || '').slice(0, 64),
    canManage: Boolean(canManage),
    ...(dealName ? { dealName: String(dealName).trim().slice(0, 100) } : {}),
    exp,
  };
  const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigHex = crypto.createHmac('sha256', secret).update(`v1.${bodyB64}`).digest('hex');
  return {
    token: `v1.${bodyB64}.${sigHex}`,
    dealId: cleanDealId,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
