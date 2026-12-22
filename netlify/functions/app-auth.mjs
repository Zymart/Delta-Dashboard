import crypto from 'node:crypto';
import {
  emailKeyHash,
  generateLicenseKey,
  generateSixDigitCode,
  normalizeEmail,
  safeEqualHex,
  sha256Hex,
  verifyPassword,
} from './lib/crypto.mjs';
import {
  appendAccountNotification,
  appendKeyToIndex,
  attachKeyToUser,
  getAccountByEmailHash,
  getAccountById,
  getGlobalConfig,
  getKeysForUser,
  getLicenseStore,
  getOwnerDiscordIds,
  saveAccount,
} from './lib/store.mjs';
import { verifyLicenseActivation } from './lib/license-core.mjs';
import { json } from './lib/http.mjs';

const APP_OTP_TTL_MS = 5 * 60 * 1000;
const LOCKOUT_MS = 10 * 60 * 1000;

/**
 * Hardened Android App Login with Website Notification 2FA Code:
 *  Step 1 (`startLogin`): verifies Gmail + scrypt password -> sends 6-digit OTP to Website Notifications tab.
 *  Step 2 (`verifyCode`): verifies single-use 6-digit OTP -> selects user's own key & runs strict 1-HWID attestation!
 */
export default async (req) => {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action || '').trim();
  const store = getLicenseStore();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  if (action === 'startLogin') {
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    const deviceLabel = String(body.deviceLabel || 'Android Device').trim().slice(0, 80);
    const hardwareHash = String(body.hardwareHash || '').trim();

    if (!email || !password) {
      return json({ ok: false, message: 'Enter your Gmail and password.' }, 400);
    }

    const account = await getAccountByEmailHash(store, emailKeyHash(email));
    if (!account) {
      return json({ ok: false, message: 'Invalid email or password.' }, 401);
    }
    if (Number(account.lockedUntil || 0) > now) {
      return json({ ok: false, message: 'Account temporarily locked after too many failed attempts.' }, 429);
    }
    if (!verifyPassword(password, account.passwordHash)) {
      account.failedLogins = Number(account.failedLogins || 0) + 1;
      if (account.failedLogins >= 5) {
        account.lockedUntil = now + LOCKOUT_MS;
        account.failedLogins = 0;
      }
      await saveAccount(store, account);
      return json({ ok: false, message: 'Invalid email or password.' }, 401);
    }

    if (!account.emailVerified) {
      return json({ ok: false, message: 'Verify your email on the ReLife website first.' }, 403);
    }
    if (!account.discordId) {
      return json({ ok: false, message: 'Connect your Discord on the ReLife website first.' }, 403);
    }

    // Confirm the user actually owns at least 1 active, non-expired ReLife key
    const keys = await getKeysForUser(store, { accountId: account.id, discordId: account.discordId });
    const usable = keys.filter(
      (k) => k.status === 'active' && (!k.expiresAt || new Date(k.expiresAt).getTime() > now)
    );
    const ownerIds = getOwnerDiscordIds();
    const isOwner = ownerIds.has(String(account.discordId));
    if (usable.length === 0 && !isOwner) {
      return json(
        {
          ok: false,
          code: 'NO_SUBSCRIPTION',
          message: 'No active ReLife Subscription key found on your account. Buy a subscription on the website first.',
        },
        403
      );
    }

    account.failedLogins = 0;
    account.lockedUntil = 0;
    await saveAccount(store, account);

    const code = generateSixDigitCode();
    const challengeId = `otp_${crypto.randomBytes(12).toString('hex')}`;
    await store.setJson(`app_otp/${challengeId}`, {
      accountId: account.id,
      discordId: account.discordId,
      deviceLabel,
      hardwareHash,
      codeHash: sha256Hex(`app_otp:${challengeId}:${code}`),
      attempts: 0,
      expiresAt: now + APP_OTP_TTL_MS,
      used: false,
      createdAt: nowIso,
    });

    // Deliver the 6-digit login code straight into the client's Website Notifications tab!
    await appendAccountNotification(store, {
      accountId: account.id,
      discordId: account.discordId,
      notification: {
        id: `login_${now}`,
        type: 'app_login_code',
        title: `${deviceLabel} Login Verification Code`,
        message: `Enter this 6-digit code in the ReLife app to authorize ${deviceLabel}. Expires in 5 minutes. Ignore if this was not you.`,
        loginCode: code,
        deviceLabel,
        createdAt: nowIso,
        expiresAt: new Date(now + APP_OTP_TTL_MS).toISOString(),
        resolved: false,
      },
    });

    return json({
      ok: true,
      challengeId,
      expiresInSec: 300,
      message: 'Verification code sent to your ReLife website Notifications tab!',
    });
  }

  if (action === 'verifyCode') {
    const challengeId = String(body.challengeId || '').trim();
    const code = String(body.code || '').replace(/\D/g, '').trim();
    const requestedKey = String(body.selectedKey || '').trim().toUpperCase();

    if (!challengeId || code.length !== 6) {
      return json({ valid: false, code: 'INVALID_CODE', message: 'Enter the 6-digit code from your website Notifications.' }, 400);
    }

    const challenge = await store.getJson(`app_otp/${challengeId}`);
    if (!challenge || challenge.used || now > Number(challenge.expiresAt || 0)) {
      return json({ valid: false, code: 'CODE_EXPIRED', message: 'Login code expired. Please sign in again.' }, 400);
    }
    if (Number(challenge.attempts || 0) >= 5) {
      await store.deleteKey(`app_otp/${challengeId}`);
      return json({ valid: false, code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong codes. Please sign in again.' }, 429);
    }

    const expected = challenge.codeHash;
    const actual = sha256Hex(`app_otp:${challengeId}:${code}`);
    if (!safeEqualHex(expected, actual)) {
      challenge.attempts = Number(challenge.attempts || 0) + 1;
      await store.setJson(`app_otp/${challengeId}`, challenge);
      return json({ valid: false, code: 'INVALID_CODE', message: `Wrong code (${5 - challenge.attempts} attempts left).` }, 401);
    }

    // Single-use consume
    challenge.used = true;
    await store.deleteKey(`app_otp/${challengeId}`);

    const account = await getAccountById(store, challenge.accountId);
    if (!account) {
      return json({ valid: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' }, 404);
    }

    // Mark notification resolved
    if (Array.isArray(account.notifications)) {
      for (const n of account.notifications) {
        if (n.type === 'app_login_code' && !n.resolved) {
          n.resolved = true;
          n.loginCode = '';
        }
      }
      await saveAccount(store, account);
    }

    const keys = await getKeysForUser(store, { accountId: account.id, discordId: account.discordId });
    const fpHash = String(body?.fingerprint?.hardwareHash || challenge.hardwareHash || '').trim();
    const usable = keys.filter(
      (k) => k.status === 'active' && (!k.expiresAt || new Date(k.expiresAt).getTime() > now)
    );

    // Choose key strictly from this user's own keys:
    // 1) Explicit selectedKey if owned by this user
    // 2) Key already bound to this device's hardwareHash
    // 3) First unbound key (starts its subscription timer on first activation!)
    let chosen =
      (requestedKey && usable.find((k) => k.key === requestedKey)) ||
      (fpHash && usable.find((k) => k.hwidBinding?.hardwareHash === fpHash)) ||
      usable.find((k) => !k.hwidBinding) ||
      usable[0] ||
      null;

    if (!chosen) {
      const ownerIds = getOwnerDiscordIds();
      if (ownerIds.has(String(account.discordId))) {
        let newKey = generateLicenseKey();
        while (await store.getJson(`keys/${newKey}`)) {
          newKey = generateLicenseKey();
        }
        chosen = {
          key: newKey,
          ownerAccountId: account.id,
          ownerEmail: account.email,
          ownerDiscordId: String(account.discordId),
          ownerUsername: account.discordUsername || account.email.split('@')[0],
          ownerGlobalName: account.discordGlobalName || account.discordUsername || 'Owner',
          ownerAvatar: account.discordAvatar || '',
          tier: 'owner',
          maxClones: 9,
          strictOneHwid: true,
          status: 'active',
          durationDays: 0,
          firstActivatedAt: null,
          expiresAt: null,
          createdAt: nowIso,
          lastSeenAt: null,
          hwidBinding: null,
          spoofAttempts: 0,
          lastSpoofReason: '',
          lastSpoofAt: null,
          telemetry: null,
          webhookUrl: account.webhookUrl || '',
        };
        await store.setJson(`keys/${newKey}`, chosen);
        await appendKeyToIndex(store, newKey);
        await attachKeyToUser(store, {
          accountId: account.id,
          discordId: account.discordId,
          key: newKey,
        });
      } else {
        return json(
          {
            valid: false,
            code: 'NO_ACTIVE_KEY',
            message: 'No active ReLife key available on your account. Buy a subscription on the website.',
          },
          403
        );
      }
    }

    if (body.handshakeOnly === true || !body?.fingerprint?.signature) {
      return json({
        ok: true,
        valid: true,
        key: chosen.key,
        message: '2FA verified — completing 1-HWID hardware attestation.',
      });
    }

    const config = await getGlobalConfig(store);
    const privateKeyRaw = process.env.LICENSE_PRIVATE_KEY || '';
    const { statusCode, payload } = await verifyLicenseActivation({
      store,
      body: {
        ...body,
        key: chosen.key,
      },
      privateKeyRaw,
      deltaDriveUrl: config.deltaDriveUrl || '',
      globalConfig: config,
      nowMs: now,
    });

    return json(payload, statusCode);
  }

  return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);
};
