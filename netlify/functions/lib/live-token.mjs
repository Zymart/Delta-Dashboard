import crypto from 'node:crypto';
import { sha256Hex } from './crypto.mjs';

export function getLiveRelaySecret() {
  return (process.env.BOT_BRIDGE_SECRET || process.env.ADMIN_API_SECRET || '').trim();
}

export function roomIdForKey(licenseKey) {
  return sha256Hex(String(licenseKey || '').trim().toUpperCase());
}

/**
 * Signs a stateless HMAC-SHA256 token `v1.<b64url_json>.<hex_hmac>` verified locally
 * by the Bot-Hosting.net live relay (zero Vercel callbacks during live streaming).
 * Strictly scoped to a single dedicated key room (`room = sha256(licenseKey)`).
 */
export function signLiveToken({ role, key, hwidHash = '', accountId = '', label = '', ttlSec = 900 }) {
  const secret = getLiveRelaySecret();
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
