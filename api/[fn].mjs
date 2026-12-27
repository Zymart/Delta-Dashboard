import admin from '../netlify/functions/admin.mjs';
import appAuth from '../netlify/functions/app-auth.mjs';
import authAccount from '../netlify/functions/auth-account.mjs';
import authCallback from '../netlify/functions/auth-callback.mjs';
import authDiscord from '../netlify/functions/auth-discord.mjs';
import authLogout from '../netlify/functions/auth-logout.mjs';
import botBridge from '../netlify/functions/bot-bridge.mjs';
import clientEvents from '../netlify/functions/client-events.mjs';
import deals from '../netlify/functions/deals.mjs';
import config from '../netlify/functions/config.mjs';
import giveaways from '../netlify/functions/giveaways.mjs';
import livePreview from '../netlify/functions/live-preview.mjs';
import marketplace from '../netlify/functions/marketplace.mjs';
import me from '../netlify/functions/me.mjs';
import orders from '../netlify/functions/orders.mjs';
import ownerApp from '../netlify/functions/owner-app.mjs';
import products from '../netlify/functions/products.mjs';
import profile from '../netlify/functions/profile.mjs';
import referrals from '../netlify/functions/referrals.mjs';
import verifyKey from '../netlify/functions/verify-key.mjs';

const ROUTES = {
  admin,
  'app-auth': appAuth,
  'auth-account': authAccount,
  'auth-callback': authCallback,
  'auth-discord': authDiscord,
  'auth-logout': authLogout,
  'bot-bridge': botBridge,
  'client-events': clientEvents,
  config,
  deals,
  giveaways,
  'live-preview': livePreview,
  marketplace,
  me,
  orders,
  'owner-app': ownerApp,
  products,
  profile,
  referrals,
  'verify-key': verifyKey,
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `${proto}://${host}`);
  const rawFn = Array.isArray(req.query?.fn) ? req.query.fn[0] : req.query?.fn;
  const fnName = String(rawFn || url.pathname.replace(/^\/api\//, '').split('/')[0] || '').trim();
  const fn = Object.hasOwn(ROUTES, fnName) && ROUTES[fnName];

  if (!fn) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: `Unknown endpoint: ${fnName}` }));
    return;
  }

  try {
    const method = (req.method || 'GET').toUpperCase();
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers || {})) {
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, String(item));
      } else {
        headers.set(k, String(v));
      }
    }

    const init = { method, headers };
    if (method !== 'GET' && method !== 'HEAD') {
      const body = await readRawBody(req);
      if (body.length > 0) init.body = body;
    }

    const webReq = new Request(url.toString(), init);
    const webRes = await fn(webReq);

    res.statusCode = webRes.status;
    const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
    webRes.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      res.setHeader(key, value);
    });
    if (setCookies.length > 0) {
      res.setHeader('set-cookie', setCookies);
    }

    const outBuf = Buffer.from(await webRes.arrayBuffer());
    res.end(outBuf);
  } catch (err) {
    console.error(`[api/${fnName}]`, err);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: err?.message || 'Internal server error' }));
  }
}
