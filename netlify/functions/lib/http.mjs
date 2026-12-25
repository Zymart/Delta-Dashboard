import { parseCookies, sha256Hex, verifySession } from './crypto.mjs';
import {
  getAccountById,
  getEffectiveOwnerDiscordIds,
  getOwnerDiscordIds,
  getSessionSecret,
} from './store.mjs';

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function getOrigin(req) {
  const url = new URL(req.url);
  const proto = req.headers.get('x-forwarded-proto') || url.protocol.replace(':', '') || 'https';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host;
  return `${proto}://${host}`;
}

export function isHttpsRequest(req) {
  return getOrigin(req).startsWith('https://');
}

export function getClientIp(req) {
  if (!req?.headers) return '';
  const candidates = [
    req.headers.get('x-vercel-forwarded-for'),
    req.headers.get('x-nf-client-connection-ip'),
    req.headers.get('cf-connecting-ip'),
    req.headers.get('x-real-ip'),
    req.headers.get('x-forwarded-for'),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const first = String(raw).split(',')[0].trim();
    if (!first) continue;
    const cleaned = first.replace(/^::ffff:/i, '').toLowerCase();
    if (cleaned && cleaned !== 'unknown') return cleaned;
  }
  return '';
}

export function getClientIpHash(req) {
  const ip = getClientIp(req);
  if (!ip) return '';
  return sha256Hex(`relife-ip-v1:${getSessionSecret()}:${ip}`);
}

export function readSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies.delta_session;
  if (!token) return null;
  const session = verifySession(token, getSessionSecret());
  if (!session || (!session.discordId && !session.accountId)) return null;
  const ownerIds = getOwnerDiscordIds();
  const isOwner = Boolean(session.discordId && ownerIds.has(String(session.discordId)));
  return {
    ...session,
    isOwner,
  };
}

/**
 * Resolves full server-verified session state (verifies tokenVersion against stored account
 * so password resets immediately revoke all old cookies).
 */
export async function resolveVerifiedSession(req, store) {
  const raw = readSessionFromRequest(req);
  if (!raw) return null;

  let account = null;
  if (raw.accountId) {
    account = await getAccountById(store, raw.accountId);
    if (!account) return null;
    if (account.banned) return null;
    if (Number(raw.tokenVersion || 1) !== Number(account.tokenVersion || 1)) {
      return null;
    }
  }

  const discordId = String(account?.discordId || raw.discordId || '');
  const rootOwnerIds = getOwnerDiscordIds();
  const effectiveOwnerIds = await getEffectiveOwnerDiscordIds(store);
  const isRootOwner = Boolean(discordId && rootOwnerIds.has(discordId));
  const isOwner = Boolean(discordId && effectiveOwnerIds.has(discordId));
  const emailVerified = account ? Boolean(account.emailVerified) : true;
  const discordConnected = Boolean(discordId);

  return {
    ...raw,
    accountId: account?.id || raw.accountId || '',
    email: account?.email || raw.email || '',
    emailVerified,
    discordConnected,
    discordId,
    username: account?.discordUsername || raw.username || (account?.email ? account.email.split('@')[0] : ''),
    globalName: account?.discordGlobalName || raw.globalName || account?.discordUsername || raw.username || '',
    avatar: account?.discordAvatar || raw.avatar || '',
    isOwner,
    isRootOwner,
    account,
  };
}
