import { getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { fetchGithubRelease, liveRelease } from './lib/releases.mjs';
import { json } from './lib/http.mjs';
import { publicConfig } from './lib/roles.mjs';
import { getLiveRelaySecret } from './lib/live-token.mjs';

let health;

// Service health only. Never expose the relay address, clients, grants or rooms.
export async function previewHealth(config) {
  const url = config.liveRelayUrl;
  if (!url || !getLiveRelaySecret(config.liveRelaySigner)) return 'unconfigured';
  // Only probe a bot-registered Quick Tunnel. No request-supplied addresses,
  // customer domains, redirects, session cookies or tokens.
  const match = /^wss:\/\/([a-z0-9-]{1,63}\.trycloudflare\.com)$/i.exec(url);
  if (!match) return 'configured';
  if (health?.url === url && Date.now() < health.until) return health.result;
  const result = (async () => {
    try {
      const res = await fetch(`https://${match[1]}/health`, {
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500),
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const status = await res.json();
        if (status?.ok === true && status.service === 'relife-live-relay') return 'online';
      }
    } catch { /* The bot may be replacing its tunnel. */ }
    return 'unreachable';
  })();
  health = { url, result, until: Date.now() + 30_000 };
  return result;
}

export default async (req) => {
  const store = getLicenseStore();
  if (req?.url && new URL(req.url).searchParams.get('preview') === 'health') {
    return json({ preview: await previewHealth(await getGlobalConfig(store)) });
  }
  const [config, github] = await Promise.all([getGlobalConfig(store), fetchGithubRelease()]);
  return json({
    ...publicConfig(config),
    githubLatestVersion: github?.version || '',
    githubLatestNotes: github?.notes || '',
    ...liveRelease(config, github),
  });
};
