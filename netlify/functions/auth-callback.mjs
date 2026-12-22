import { makeCookie, parseCookies, signSession } from './lib/crypto.mjs';
import {
  getAccountByDiscordId,
  getEffectiveOwnerDiscordIds,
  getLicenseStore,
  getSessionSecret,
  lookupDiscordUserAccess,
  saveAccount,
} from './lib/store.mjs';
import { getOrigin, isHttpsRequest, resolveVerifiedSession } from './lib/http.mjs';

function redirectWithError(origin, code, path = '/login') {
  return new Response(null, {
    status: 302,
    headers: { location: `${origin}${path}?auth_error=${encodeURIComponent(code)}` },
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
  const discordId = String(profile.id);
  const store = getLicenseStore();
  const currentSess = await resolveVerifiedSession(req, store);

  let linkedAccount = currentSess?.account || null;

  if (linkedAccount) {
    // Linking Discord onto an existing Gmail+Password account (mandatory onboarding step)
    const otherOwner = await getAccountByDiscordId(store, discordId);
    if (otherOwner && otherOwner.id !== linkedAccount.id) {
      return redirectWithError(origin, 'discord_already_linked_to_another_account');
    }
    linkedAccount.discordId = discordId;
    linkedAccount.discordUsername = profile.username;
    linkedAccount.discordGlobalName = profile.global_name || profile.username;
    linkedAccount.discordAvatar = profile.avatar || '';
    linkedAccount.updatedAt = new Date().toISOString();
    await saveAccount(store, linkedAccount);
    await store.setJson(`discord_index/${discordId}`, { accountId: linkedAccount.id });
  } else {
    // Direct Discord login: ONLY allowed if this Discord is already linked to a registered account
    // (prevents registering via Discord-only without Gmail + Password!)
    linkedAccount = await getAccountByDiscordId(store, discordId);
    const isOwner = (await getEffectiveOwnerDiscordIds(store)).has(discordId);
    if (!linkedAccount && !isOwner) {
      return redirectWithError(origin, 'register_first', '/register');
    }
    if (linkedAccount) {
      linkedAccount.discordUsername = profile.username;
      linkedAccount.discordGlobalName = profile.global_name || profile.username;
      linkedAccount.discordAvatar = profile.avatar || '';
      await saveAccount(store, linkedAccount);
    }
  }

  // Sync profile onto any existing purchased/owner keys without issuing free keys
  await lookupDiscordUserAccess(store, profile);

  const sessionToken = signSession(
    {
      accountId: linkedAccount?.id || '',
      email: linkedAccount?.email || '',
      discordId,
      username: profile.username,
      globalName: profile.global_name || profile.username,
      avatar: profile.avatar || '',
      tokenVersion: Number(linkedAccount?.tokenVersion || 1),
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    },
    getSessionSecret()
  );

  const headers = new Headers();
  headers.set('location', `${origin}/products`);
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
