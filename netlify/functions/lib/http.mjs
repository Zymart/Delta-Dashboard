import { parseCookies, verifySession } from './crypto.mjs';
import { getOwnerDiscordIds, getSessionSecret } from './store.mjs';

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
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

export function readSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const token = cookies.delta_session;
  if (!token) return null;
  const session = verifySession(token, getSessionSecret());
  if (!session || !session.discordId) return null;
  const ownerIds = getOwnerDiscordIds();
  return {
    ...session,
    isOwner: ownerIds.has(String(session.discordId)),
  };
}
