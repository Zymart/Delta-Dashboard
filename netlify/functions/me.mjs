import {
  getGlobalConfig,
  getKeysForUser,
  getLicenseStore,
  saveAccount,
} from './lib/store.mjs';
import { sanitizeKeyForClient } from './lib/license-core.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { isMailerConfigured } from './lib/mailer.mjs';

export default async (req) => {
  const store = getLicenseStore();
  const config = await getGlobalConfig(store);
  const oauthConfigured = Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
  const mailerConfigured = isMailerConfigured();
  const session = await resolveVerifiedSession(req, store);

  if (!session) {
    return json({
      authenticated: false,
      emailVerified: false,
      discordConnected: false,
      oauthConfigured,
      mailerConfigured,
      config,
    });
  }

  const rawKeys = await getKeysForUser(store, {
    accountId: session.accountId,
    discordId: session.discordId,
  });

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    if (typeof body.webhookUrl === 'string') {
      const cleaned = body.webhookUrl.trim();
      if (
        cleaned &&
        !cleaned.startsWith('https://discord.com/api/webhooks/') &&
        !cleaned.startsWith('https://canary.discord.com/api/webhooks/') &&
        !cleaned.startsWith('https://ptb.discord.com/api/webhooks/')
      ) {
        return json({ error: 'Invalid Discord Webhook URL.' }, 400);
      }
      if (session.account) {
        session.account.webhookUrl = cleaned;
        await saveAccount(store, session.account);
      }
      for (const rec of rawKeys) {
        rec.webhookUrl = cleaned;
        await store.setJson(`keys/${rec.key}`, rec);
      }
    }
  }

  // Merge notifications from account (2FA login codes, order approvals) + all owned keys (Delta key alerts)
  const mergedNotifs = [];
  if (Array.isArray(session.account?.notifications)) {
    mergedNotifs.push(...session.account.notifications);
  }
  for (const k of rawKeys) {
    if (Array.isArray(k.notifications)) {
      mergedNotifs.push(...k.notifications);
    }
  }
  mergedNotifs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  const sanitizedKeys = rawKeys.map(sanitizeKeyForClient);
  const primaryKey = sanitizedKeys[0] || null;

  return json({
    authenticated: true,
    emailVerified: session.emailVerified,
    discordConnected: session.discordConnected,
    onboardingComplete: session.emailVerified && session.discordConnected,
    oauthConfigured,
    mailerConfigured,
    isOwner: session.isOwner,
    user: {
      accountId: session.accountId,
      email: session.email,
      id: session.discordId,
      username: session.username,
      globalName: session.globalName,
      avatar: session.avatar,
      webhookUrl: session.account?.webhookUrl || primaryKey?.webhookUrl || '',
    },
    keys: sanitizedKeys,
    license: primaryKey,
    notifications: mergedNotifs.slice(0, 30),
    pendingDeltaKeyQueued: sanitizedKeys.some((k) => k.pendingDeltaKeyQueued),
    config,
  });
};
