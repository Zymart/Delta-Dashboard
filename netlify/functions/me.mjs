import { ensureDiscordUserKey, getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { sanitizeKeyForClient } from './lib/license-core.mjs';
import { json, readSessionFromRequest } from './lib/http.mjs';

export default async (req) => {
  const session = readSessionFromRequest(req);
  const store = getLicenseStore();
  const config = await getGlobalConfig(store);
  const oauthConfigured = Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);

  if (!session) {
    return json({
      authenticated: false,
      oauthConfigured,
      config,
    });
  }

  const { record, newlyProvisioned, isOwner } = await ensureDiscordUserKey(store, {
    id: session.discordId,
    username: session.username,
    global_name: session.globalName,
    avatar: session.avatar,
  });

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    if (typeof body.webhookUrl === 'string') {
      const cleaned = body.webhookUrl.trim();
      if (cleaned && !cleaned.startsWith('https://discord.com/api/webhooks/') && !cleaned.startsWith('https://canary.discord.com/api/webhooks/') && !cleaned.startsWith('https://ptb.discord.com/api/webhooks/')) {
        return json({ error: 'Invalid Discord Webhook URL.' }, 400);
      }
      record.webhookUrl = cleaned;
      await store.setJson(`keys/${record.key}`, record);
    }
  }

  return json({
    authenticated: true,
    oauthConfigured,
    isOwner,
    newlyProvisioned,
    user: {
      id: session.discordId,
      username: record.ownerUsername,
      globalName: record.ownerGlobalName,
      avatar: record.ownerAvatar,
    },
    license: sanitizeKeyForClient(record),
    config,
  });
};
