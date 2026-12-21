import { randomCode, makeCookie } from './lib/crypto.mjs';
import { getOrigin, isHttpsRequest, json } from './lib/http.mjs';

export default async (req) => {
  const clientId = (process.env.DISCORD_CLIENT_ID || '').trim();
  if (!clientId) {
    return json(
      {
        error: 'DISCORD_OAUTH_NOT_CONFIGURED',
        message: 'Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET in Netlify Environment Variables first.',
      },
      500
    );
  }

  const origin = getOrigin(req);
  const redirectUri = `${origin}/api/auth-callback`;
  const state = randomCode(16);

  const authUrl = new URL('https://discord.com/oauth2/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'identify');
  authUrl.searchParams.set('state', state);

  return new Response(null, {
    status: 302,
    headers: {
      location: authUrl.toString(),
      'set-cookie': makeCookie('discord_oauth_state', state, {
        maxAge: 600,
        secure: isHttpsRequest(req),
      }),
    },
  });
};
