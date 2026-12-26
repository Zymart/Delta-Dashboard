import {
  attachKeyToUser,
  getGlobalConfig,
  getKeysForUser,
  getLicenseStore,
  saveAccount,
} from './lib/store.mjs';
import { SELF_HWID_RESET_COOLDOWN_MS, sanitizeKeyForClient } from './lib/license-core.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { isMailerConfigured } from './lib/mailer.mjs';
import { getAccess, isVerifiedSeller, publicConfig } from './lib/roles.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { signLiveToken } from './lib/live-token.mjs';
import { ensureUserReferral } from './referrals.mjs';

export default (req) => handleMe(req, getLicenseStore());

export async function handleMe(req, store) {
  const rawConfig = await getGlobalConfig(store);
  const config = publicConfig(rawConfig);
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

  let rawKeys = await getKeysForUser(store, {
    accountId: session.accountId,
    discordId: session.discordId,
  });

  let redeemedKey = '';
  let resetHwidKey = '';

  if (req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').trim();

    if (action === 'redeemKey') {
      if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
        return json(
          { error: 'Verify your Gmail and connect your Discord account before redeeming a key.' },
          403
        );
      }

      const code = String(body.key || '').trim().toUpperCase().replace(/\s+/g, '');
      if (!code || code.length < 8 || code.length > 64) {
        return json({ error: 'Enter a valid ReLife key.' }, 400);
      }

      const rec = await store.getJson(`keys/${code}`);
      if (!rec) {
        return json({ error: 'Invalid key — check for typos and try again.' }, 404);
      }
      if (rec.status === 'banned') {
        return json({ error: 'This key has been revoked by the owner.' }, 403);
      }
      if (rec.status !== 'active') {
        return json({ error: 'This key is not active.' }, 403);
      }
      if (rec.expiresAt && new Date(rec.expiresAt).getTime() <= Date.now()) {
        return json({ error: 'This key has already expired.' }, 403);
      }

      const alreadyOwnedByMe =
        (session.accountId && rec.ownerAccountId === session.accountId) ||
        (session.discordId && rec.ownerDiscordId === session.discordId);
      if (alreadyOwnedByMe) {
        return json({ error: 'This key is already redeemed on your account.' }, 409);
      }

      const isAlreadyClaimed = Boolean(
        rec.redeemedAt ||
          rec.ownerAccountId ||
          (rec.ownerDiscordId && rec.ownerDiscordId !== 'manual') ||
          rec.hwidBinding
      );
      if (isAlreadyClaimed) {
        return json({ error: 'This key has already been redeemed by another account.' }, 409);
      }

      const nowIso = new Date().toISOString();
      rec.ownerAccountId = String(session.accountId || '');
      rec.ownerEmail = String(session.email || '');
      rec.ownerDiscordId = String(session.discordId || '');
      rec.ownerUsername = String(session.username || '');
      rec.ownerGlobalName = String(session.globalName || session.username || '');
      rec.ownerAvatar = String(session.avatar || '');
      rec.redeemedAt = nowIso;
      if (!rec.webhookUrl && session.account?.webhookUrl) {
        rec.webhookUrl = session.account.webhookUrl;
      }

      await store.setJson(`keys/${rec.key}`, rec);
      await attachKeyToUser(store, {
        accountId: session.accountId,
        discordId: session.discordId,
        key: rec.key,
      });

      redeemedKey = rec.key;
      rawKeys = await getKeysForUser(store, {
        accountId: session.accountId,
        discordId: session.discordId,
      });
    } else if (action === 'resetOwnHwid') {
      if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
        return json(
          { error: 'Verify your Gmail and connect your Discord account first.' },
          403,
        );
      }
      const code = String(body.key || '').trim().toUpperCase().replace(/\s+/g, '');
      const owned = rawKeys.find((k) => k && k.key === code);
      if (!owned) {
        return json({ error: 'License key not found on your account.' }, 404);
      }
      if (owned.status !== 'active') {
        return json({ error: 'Only active keys can reset HWID.' }, 403);
      }
      if (owned.expiresAt && new Date(owned.expiresAt).getTime() <= Date.now()) {
        return json({ error: 'This key has expired.' }, 403);
      }
      if (!owned.hwidBinding) {
        return json({ error: 'No device is currently linked to this key.' }, 400);
      }
      const nowMs = Date.now();
      const lastResetMs = owned.lastSelfHwidResetAt ? Date.parse(owned.lastSelfHwidResetAt) : NaN;
      if (Number.isFinite(lastResetMs) && nowMs - lastResetMs < SELF_HWID_RESET_COOLDOWN_MS) {
        const remainMs = SELF_HWID_RESET_COOLDOWN_MS - (nowMs - lastResetMs);
        const hrs = Math.floor(remainMs / 3600_000);
        const mins = Math.ceil((remainMs % 3600_000) / 60_000);
        const label = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
        return json(
          { error: `Free HWID reset is limited to 1 per day. Next reset available in ${label}.` },
          429,
        );
      }
      owned.hwidBinding = null;
      owned.lastSelfHwidResetAt = new Date(nowMs).toISOString();
      owned.selfHwidResetCount = Number(owned.selfHwidResetCount || 0) + 1;
      await store.setJson(`keys/${owned.key}`, owned);
      resetHwidKey = owned.key;
      rawKeys = await getKeysForUser(store, {
        accountId: session.accountId,
        discordId: session.discordId,
      });
    } else if (action === 'getLiveWatchToken') {
      if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
        return json(
          { error: 'Verify your Gmail and connect your Discord account first.' },
          403,
        );
      }
      const code = String(body.key || '').trim().toUpperCase().replace(/\s+/g, '');
      // STRICT 1-to-1 ownership check: ONLY the owner of THIS dedicated key can watch THIS device!
      const owned = rawKeys.find((k) => k && k.key === code);
      if (!owned) {
        return json({ error: 'This device key does not belong to your account.' }, 403);
      }
      if (owned.status !== 'active') {
        return json({ error: 'Only active keys can stream live device previews.' }, 403);
      }
      if (owned.expiresAt && new Date(owned.expiresAt).getTime() <= Date.now()) {
        return json({ error: 'This license key has expired.' }, 403);
      }
      if (!owned.hwidBinding) {
        return json({ error: 'Link your cloud phone to this key first before watching live.' }, 400);
      }
      const relayUrl = String(rawConfig.liveRelayUrl || '').trim();
      if (!relayUrl) {
        return json(
          { error: 'Live preview relay is starting up on the bot server. Please try again in a moment.' },
          503,
        );
      }
      const signed = signLiveToken({
        role: 'viewer',
        signer: rawConfig.liveRelaySigner,
        key: owned.key,
        accountId: session.accountId || session.discordId || '',
        ttlSec: 900, // 15-minute strict single-key session
      });
      if (!signed) {
        return json({ error: 'Live relay secret is not configured on the server.' }, 503);
      }
      return json({
        ok: true,
        relayUrl,
        token: signed.token,
        expiresAt: signed.expiresAt,
        deviceLabel: owned.hwidBinding?.deviceLabel || 'Cloud Phone',
      });
    } else if (typeof body.webhookUrl === 'string') {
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
  const myStoreId = storeIdFor(session);
  const ready = session.isOwner || (session.emailVerified && session.discordConnected);
  const [access, verified, customProfile, referral] = await Promise.all([
    getAccess(store, session),
    isVerifiedSeller(store, myStoreId),
    myStoreId ? store.getJson(`profiles/${myStoreId}`) : null,
    ready && myStoreId ? ensureUserReferral(store, myStoreId) : null,
  ]);
  const profileConfigured = Boolean(customProfile?.configured || customProfile?.updatedAt);
  const discoveryAnswered = Boolean(referral?.onboardingDone || referral?.discoverySource);

  return json({
    authenticated: true,
    emailVerified: session.emailVerified,
    discordConnected: session.discordConnected,
    onboardingComplete: session.emailVerified && session.discordConnected,
    profileConfigured,
    discoveryAnswered,
    inviteCode: referral?.code || '',
    inviteCount: Array.isArray(referral?.invitees) ? referral.invitees.length : 0,
    oauthConfigured,
    mailerConfigured,
    ...access,
    isVerifiedSeller: verified,
    redeemedKey,
    resetHwidKey,
    user: {
      accountId: session.accountId,
      profileId: myStoreId || '',
      email: session.email,
      id: session.discordId,
      username: session.username,
      globalName: customProfile?.nickname || session.globalName,
      avatar: session.avatar,
      customAvatar: customProfile?.avatar || '',
      webhookUrl: session.account?.webhookUrl || primaryKey?.webhookUrl || '',
      inviteCode: referral?.code || '',
      inviteCount: Array.isArray(referral?.invitees) ? referral.invitees.length : 0,
    },
    keys: sanitizedKeys,
    license: primaryKey,
    notifications: mergedNotifs.slice(0, 30),
    pendingDeltaKeyQueued: sanitizedKeys.some((k) => k.pendingDeltaKeyQueued),
    config,
  });
}
