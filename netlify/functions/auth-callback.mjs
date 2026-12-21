import { makeCookie, parseCookies, signSession } from './lib/crypto.mjs';
import { ensureDiscordUserKey, getLicenseStore, getSessionSecret } from './lib/store.mjs';
import { getOrigin, isHttpsRequest } from './lib/http.mjs';

function redirectWithError(origin, code) {
  return new Response(null, {
    status: 302,
    headers: { location: `${origin}/?auth_error=${encodeURIComponent(code)}` },
  });
}

export default async (req) => {
  const origin = getOrigin(req);
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthErr = url.searchParams.get('error');

  if (oauthErr) return redirectWithError(origin, oauthErr);
  if (!code || !state) return redirectWithError(origin, 'missing_code_or_state');

  const cookies = parseCookies(req);
  if (!cookies.discord_oauth_state || cookies.discord_oauth_state !== state) {
    return redirectWithError(origin, 'invalid_oauth_state');
  }

  const clientId = (process.env.DISCORD_CLIENT_ID || '').trim();
  const clientSecret = (process.env.DISCORD_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return redirectWithError(origin, 'missing_discord_env');
  }

  const redirectUri = `${origin}/api/auth-callback`;
  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenRes.ok) {
    return redirectWithError(origin, 'token_exchange_failed');
  }

  const tokenData = await tokenRes.json();
  const userRes = await fetch('https://discord.com/api/users/@me', {
    headers: { authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userRes.ok) {
    return redirectWithError(origin, 'discord_profile_failed');
  }

  const profile = await userRes.json();
  const store = getLicenseStore();
  const { record } = await ensureDiscordUserKey(store, profile);

  const sessionToken = signSession(
    {
      discordId: String(profile.id),
      username: profile.username,
      globalName: profile.global_name || profile.username,
      avatar: profile.avatar || '',
      key: record.key,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    },
    getSessionSecret()
  );

  const headers = new Headers();
  headers.set('location', `${origin}/`);
  headers.append(
    'set-cookie',
    makeCookie('delta_session', sessionToken, {
      maxAge: 60 * 60 * 24 * 30,
      secure: isHttpsRequest(req),
    })
  );
  headers.append(
    'set-cookie',
    makeCookie('discord_oauth_state', '', {
      maxAge: 0,
      secure: isHttpsRequest(req),
    })
  );

  return new Response(null, { status: 302, headers });
};
