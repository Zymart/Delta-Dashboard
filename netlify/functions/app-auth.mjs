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
  getEffectiveOwnerDiscordIds,
  getKeysForUser,
  getLicenseStore,
  saveAccount,
} from './lib/store.mjs';
import { json } from './lib/http.mjs';
import { SELF_HWID_RESET_COOLDOWN_MS } from './lib/license-core.mjs';

const APP_OTP_TTL_MS = 5 * 60 * 1000;
const APP_OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const SELECT_TTL_MS = 30 * 60 * 1000;
const LOCKOUT_MS = 10 * 60 * 1000;

function maskKey(k) {
  const s = String(k || '');
  if (s.length <= 12) return s;
  return `${s.slice(0, 7)}-••••-••••-${s.slice(-4)}`;
}

function buildPickerList(keys, selectionToken, fpHash, now) {
  const keyMap = {};
  const pickerList = keys.map((k) => {
    const keyId = sha256Hex(`${selectionToken}:${k.key}`).slice(0, 16);
    keyMap[keyId] = k.key;

    const expired = Boolean(k.expiresAt && new Date(k.expiresAt).getTime() <= now);
    const banned = k.status !== 'active';
    const bound = Boolean(k.hwidBinding);
    const boundToThisDevice = Boolean(bound && fpHash && k.hwidBinding.hardwareHash === fpHash);
    const boundToOtherDevice = Boolean(bound && !boundToThisDevice);

    const selectable = !banned && !expired && (!bound || boundToThisDevice);
    const lastResetMs = k.lastSelfHwidResetAt ? Date.parse(k.lastSelfHwidResetAt) : NaN;
    const nextResetMs = Number.isFinite(lastResetMs) ? lastResetMs + SELF_HWID_RESET_COOLDOWN_MS : 0;
    const nextSelfHwidResetAt = nextResetMs > now ? new Date(nextResetMs).toISOString() : '';
    const canResetHwid = Boolean(!banned && !expired && bound && !nextSelfHwidResetAt);
    const stateReason = banned
      ? 'BANNED'
      : expired
        ? 'EXPIRED'
        : boundToOtherDevice
          ? `IN USE (${k.hwidBinding?.deviceLabel || 'Other Device'})`
          : boundToThisDevice
            ? 'THIS DEVICE'
            : 'AVAILABLE (NO DEVICE)';

    return {
      keyId,
      keyPreview: maskKey(k.key),
      label: k.label || '',
      tier: k.tier === 'owner' ? 'owner' : 'standard',
      maxClones: Number(k.maxClones || 9),
      durationDays: Number(k.durationDays || 0),
      firstActivatedAt: k.firstActivatedAt || '',
      expiresAt: k.expiresAt || '',
      hwidBound: bound,
      boundDeviceLabel: k.hwidBinding?.deviceLabel || '',
      boundToThisDevice,
      boundToOtherDevice,
      canResetHwid,
      nextSelfHwidResetAt,
      expired,
      banned,
      selectable,
      stateReason,
    };
  });
  return { keyMap, pickerList };
}

/**
 * Hardened Account-Dedicated Android App Login (NO manual key entry needed!):
 *  Step 1 (`startLogin`): verifies Gmail + scrypt password -> sends 6-digit OTP to Website Notifications tab.
 *  Step 2 (`verifyCode`): verifies single-use 6-digit OTP -> returns ALL keys redeemed on this account with live HWID lock status!
 *                         (Keys bound to another device are strictly marked `selectable: false` and cannot be picked.)
 *  Step 3 (`selectKey`): consumes single-use `selectionToken` for an available key (no HWID connected, or already bound to THIS device)
 *                        so Kotlin immediately performs full 2-way ECDSA P-256 hardware keystore attestation via `/api/verify-key`!
 */
export default (req) => handleAppAuth(req, getLicenseStore());

export async function handleAppAuth(req, store) {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action || '').trim();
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

    if (account.banned) {
      return json({ ok: false, message: 'This account has been suspended.' }, 403);
    }
    if (!account.emailVerified) {
      return json({ ok: false, message: 'Verify your email on the ReLife website first.' }, 403);
    }
    if (!account.discordId) {
      return json({ ok: false, message: 'Connect your Discord on the ReLife website first.' }, 403);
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
      lastSentAt: now,
      expiresAt: now + APP_OTP_TTL_MS,
      used: false,
      createdAt: nowIso,
    });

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
      cooldownSec: 30,
      message: 'Verification code sent to your ReLife website Notifications tab!',
    });
  }

  if (action === 'resendCode') {
    const challengeId = String(body.challengeId || '').trim();
    if (!challengeId) {
      return json({ ok: false, code: 'INVALID_CHALLENGE', message: 'Sign in again to request a new code.' }, 400);
    }
    const challenge = await store.getJson(`app_otp/${challengeId}`);
    if (!challenge || challenge.used) {
      return json({ ok: false, code: 'CODE_EXPIRED', message: 'Login session expired. Tap Back and sign in again.' }, 400);
    }
    const elapsed = now - Number(challenge.lastSentAt || Date.parse(challenge.createdAt || '') || 0);
    if (elapsed < APP_OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((APP_OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      return json(
        { ok: false, code: 'RESEND_COOLDOWN', waitSec, message: `Wait ${waitSec}s before resending a new code.` },
        429,
      );
    }
    const account = await getAccountById(store, challenge.accountId);
    if (!account || account.banned) {
      return json({ ok: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account unavailable.' }, 403);
    }
    if (Array.isArray(account.notifications)) {
      for (const n of account.notifications) {
        if (n.type === 'app_login_code' && !n.resolved) {
          n.resolved = true;
          n.loginCode = '';
        }
      }
      await saveAccount(store, account);
    }

    const code = generateSixDigitCode();
    const deviceLabel = String(challenge.deviceLabel || 'Android Device');
    await store.setJson(`app_otp/${challengeId}`, {
      ...challenge,
      codeHash: sha256Hex(`app_otp:${challengeId}:${code}`),
      attempts: 0,
      lastSentAt: now,
      expiresAt: now + APP_OTP_TTL_MS,
      used: false,
    });

    await appendAccountNotification(store, {
      accountId: account.id,
      discordId: account.discordId,
      notification: {
        id: `login_${now}`,
        type: 'app_login_code',
        title: `${deviceLabel} Login Verification Code`,
        message: `Enter this new 6-digit code in the ReLife app to authorize ${deviceLabel}. Expires in 5 minutes.`,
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
      cooldownSec: 30,
      message: 'A new 6-digit verification code was sent to your website Notifications tab!',
    });
  }

  if (action === 'verifyCode') {
    const challengeId = String(body.challengeId || '').trim();
    const code = String(body.code || '').replace(/\D/g, '').trim();

    if (!challengeId || code.length !== 6) {
      return json(
        { ok: false, valid: false, code: 'INVALID_CODE', message: 'Enter the 6-digit code from your website Notifications.' },
        400
      );
    }

    const challenge = await store.getJson(`app_otp/${challengeId}`);
    if (!challenge || challenge.used || now > Number(challenge.expiresAt || 0)) {
      return json(
        { ok: false, valid: false, code: 'CODE_EXPIRED', message: 'Login code expired. Please sign in again.' },
        400
      );
    }
    if (Number(challenge.attempts || 0) >= 5) {
      await store.deleteKey(`app_otp/${challengeId}`);
      return json(
        { ok: false, valid: false, code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong codes. Please sign in again.' },
        429
      );
    }

    const expected = challenge.codeHash;
    const actual = sha256Hex(`app_otp:${challengeId}:${code}`);
    if (!safeEqualHex(expected, actual)) {
      challenge.attempts = Number(challenge.attempts || 0) + 1;
      await store.setJson(`app_otp/${challengeId}`, challenge);
      return json(
        { ok: false, valid: false, code: 'INVALID_CODE', message: `Wrong code (${5 - challenge.attempts} attempts left).` },
        401
      );
    }

    // Single-use consume OTP
    await store.deleteKey(`app_otp/${challengeId}`);

    const account = await getAccountById(store, challenge.accountId);
    if (!account) {
      return json({ ok: false, valid: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' }, 404);
    }

    // Mark notification resolved & wipe plaintext code
    if (Array.isArray(account.notifications)) {
      for (const n of account.notifications) {
        if (n.type === 'app_login_code' && !n.resolved) {
          n.resolved = true;
          n.loginCode = '';
        }
      }
      await saveAccount(store, account);
    }

    let keys = await getKeysForUser(store, { accountId: account.id, discordId: account.discordId });
    const fpHash = String(body?.fingerprint?.hardwareHash || challenge.hardwareHash || '').trim();

    // Ensure verified owner always has at least 1 key to select
    const ownerIds = await getEffectiveOwnerDiscordIds(store);
    if (keys.length === 0 && ownerIds.has(String(account.discordId))) {
      let newKey = generateLicenseKey();
      while (await store.getJson(`keys/${newKey}`)) {
        newKey = generateLicenseKey();
      }
      const ownerRec = {
        key: newKey,
        label: 'Owner Master Key',
        ownerAccountId: account.id,
        ownerEmail: account.email,
        ownerDiscordId: String(account.discordId),
        ownerUsername: account.discordUsername || account.email.split('@')[0],
        ownerGlobalName: account.discordGlobalName || account.discordUsername || 'Owner',
        ownerAvatar: account.discordAvatar || '',
        redeemedAt: nowIso,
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
      await store.setJson(`keys/${newKey}`, ownerRec);
      await appendKeyToIndex(store, newKey);
      await attachKeyToUser(store, { accountId: account.id, discordId: account.discordId, key: newKey });
      keys = [ownerRec];
    }

    const selectionToken = `sel_${crypto.randomBytes(16).toString('hex')}`;
    const { keyMap, pickerList } = buildPickerList(keys, selectionToken, fpHash, now);

    await store.setJson(`app_select/${selectionToken}`, {
      accountId: account.id,
      discordId: account.discordId,
      hardwareHash: fpHash,
      keyMap,
      expiresAt: now + SELECT_TTL_MS,
      createdAt: nowIso,
    });

    return json({
      ok: true,
      step: 'select_key',
      selectionToken,
      email: account.email,
      username: account.discordGlobalName || account.discordUsername || account.email,
      keys: pickerList,
      message:
        pickerList.length === 0
          ? 'No registered or redeemed key inside your account. You must redeem it first on the website.'
          : 'Code verified! Click an available key and tap Use Key.',
    });
  }

  if (action === 'refreshKeys') {
    const selectionToken = String(body.selectionToken || '').trim();
    const fpHash = String(body.hardwareHash || '').trim();
    if (!selectionToken) {
      return json({ ok: false, code: 'INVALID_SESSION', message: 'Sign in again.' }, 400);
    }
    const sel = await store.getJson(`app_select/${selectionToken}`);
    if (!sel || now > Number(sel.expiresAt || 0)) {
      return json({ ok: false, code: 'SESSION_EXPIRED', message: 'Session expired. Sign in again.' }, 400);
    }
    if (sel.hardwareHash && fpHash && sel.hardwareHash !== fpHash) {
      return json({ ok: false, code: 'DEVICE_MISMATCH', message: 'Device fingerprint mismatch.' }, 403);
    }

    const effectiveFp = fpHash || sel.hardwareHash || '';
    const keys = await getKeysForUser(store, { accountId: sel.accountId, discordId: sel.discordId });
    const { keyMap, pickerList } = buildPickerList(keys, selectionToken, effectiveFp, now);

    await store.setJson(`app_select/${selectionToken}`, {
      ...sel,
      hardwareHash: effectiveFp,
      keyMap,
      expiresAt: now + SELECT_TTL_MS,
    });

    return json({
      ok: true,
      keys: pickerList,
      message:
        pickerList.length === 0
          ? 'No registered or redeemed key inside your account. You must redeem it first on the website.'
          : `${pickerList.length} key(s) synced!`,
    });
  }

  if (action === 'resetKeyHwid') {
    const selectionToken = String(body.selectionToken || '').trim();
    const keyId = String(body.keyId || '').trim();
    const fpHash = String(body.hardwareHash || '').trim();

    if (!selectionToken || !keyId) {
      return json({ ok: false, code: 'INVALID_SELECTION', message: 'Pick a key to reset first.' }, 400);
    }
    const sel = await store.getJson(`app_select/${selectionToken}`);
    if (!sel || now > Number(sel.expiresAt || 0)) {
      return json({ ok: false, code: 'SESSION_EXPIRED', message: 'Session expired. Sign in again.' }, 400);
    }
    if (sel.hardwareHash && fpHash && sel.hardwareHash !== fpHash) {
      return json({ ok: false, code: 'DEVICE_MISMATCH', message: 'Device fingerprint mismatch.' }, 403);
    }

    const rawKey = sel.keyMap?.[keyId];
    if (!rawKey) {
      return json({ ok: false, code: 'KEY_NOT_FOUND', message: 'Selected key not found.' }, 404);
    }
    const rec = await store.getJson(`keys/${rawKey}`);
    if (!rec) {
      return json({ ok: false, code: 'KEY_NOT_FOUND', message: 'License key no longer exists.' }, 404);
    }

    const owned =
      (sel.accountId && rec.ownerAccountId === sel.accountId) ||
      (sel.discordId && rec.ownerDiscordId === sel.discordId);
    if (!owned) {
      return json({ ok: false, code: 'FORBIDDEN', message: 'Key does not belong to this account.' }, 403);
    }
    if (rec.status !== 'active') {
      return json({ ok: false, code: 'KEY_BANNED', message: 'Only active keys can reset HWID.' }, 403);
    }
    if (rec.expiresAt && new Date(rec.expiresAt).getTime() <= now) {
      return json({ ok: false, code: 'KEY_EXPIRED', message: 'This key has expired.' }, 403);
    }
    if (!rec.hwidBinding) {
      return json({ ok: false, code: 'NOT_BOUND', message: 'This key is not linked to any device yet.' }, 400);
    }

    const lastResetMs = rec.lastSelfHwidResetAt ? Date.parse(rec.lastSelfHwidResetAt) : NaN;
    if (Number.isFinite(lastResetMs) && now - lastResetMs < SELF_HWID_RESET_COOLDOWN_MS) {
      const remainMs = SELF_HWID_RESET_COOLDOWN_MS - (now - lastResetMs);
      const hrs = Math.floor(remainMs / 3600_000);
      const mins = Math.ceil((remainMs % 3600_000) / 60_000);
      const label = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
      return json(
        {
          ok: false,
          code: 'RESET_COOLDOWN',
          message: `Free HWID reset is limited to 1 per day. Next reset available in ${label}.`,
        },
        429,
      );
    }

    rec.hwidBinding = null;
    rec.lastSelfHwidResetAt = nowIso;
    rec.selfHwidResetCount = Number(rec.selfHwidResetCount || 0) + 1;
    await store.setJson(`keys/${rec.key}`, rec);

    const effectiveFp = fpHash || sel.hardwareHash || '';
    const keys = await getKeysForUser(store, { accountId: sel.accountId, discordId: sel.discordId });
    const { keyMap, pickerList } = buildPickerList(keys, selectionToken, effectiveFp, now);

    await store.setJson(`app_select/${selectionToken}`, {
      ...sel,
      hardwareHash: effectiveFp,
      keyMap,
      expiresAt: now + SELECT_TTL_MS,
    });

    return json({
      ok: true,
      resetKeyId: keyId,
      keys: pickerList,
      message: 'HWID reset! Select this key and tap Use Key to link your device.',
    });
  }

  if (action === 'selectKey') {
    const selectionToken = String(body.selectionToken || '').trim();
    const keyId = String(body.keyId || '').trim();
    const fpHash = String(body.hardwareHash || '').trim();

    if (!selectionToken || !keyId) {
      return json({ ok: false, valid: false, code: 'INVALID_SELECTION', message: 'Select an available key first.' }, 400);
    }

    const sel = await store.getJson(`app_select/${selectionToken}`);
    if (!sel || now > Number(sel.expiresAt || 0)) {
      return json({ ok: false, valid: false, code: 'SESSION_EXPIRED', message: 'Key selection timed out. Sign in again.' }, 400);
    }
    if (sel.hardwareHash && fpHash && sel.hardwareHash !== fpHash) {
      return json({ ok: false, valid: false, code: 'DEVICE_MISMATCH', message: 'Device fingerprint mismatch.' }, 403);
    }

    const rawKey = sel.keyMap?.[keyId];
    if (!rawKey) {
      return json({ ok: false, valid: false, code: 'KEY_NOT_FOUND', message: 'Selected key not found.' }, 404);
    }

    const rec = await store.getJson(`keys/${rawKey}`);
    if (!rec) {
      return json({ ok: false, valid: false, code: 'KEY_NOT_FOUND', message: 'License key no longer exists.' }, 404);
    }

    // Strict server-side ownership & non-used enforcement!
    const owned =
      (sel.accountId && rec.ownerAccountId === sel.accountId) ||
      (sel.discordId && rec.ownerDiscordId === sel.discordId);
    if (!owned) {
      return json({ ok: false, valid: false, code: 'FORBIDDEN', message: 'Key does not belong to this account.' }, 403);
    }
    if (rec.status !== 'active') {
      return json({ ok: false, valid: false, code: 'KEY_BANNED', message: 'This key is revoked or inactive.' }, 403);
    }
    if (rec.expiresAt && new Date(rec.expiresAt).getTime() <= now) {
      return json({ ok: false, valid: false, code: 'KEY_EXPIRED', message: 'This key has expired.' }, 403);
    }
    if (rec.hwidBinding && (!fpHash || rec.hwidBinding.hardwareHash !== fpHash)) {
      return json(
        {
          ok: false,
          valid: false,
          code: 'KEY_IN_USE',
          message: `This key is already connected to ${rec.hwidBinding.deviceLabel || 'another device'}. Pick an unused key.`,
        },
        403
      );
    }

    // Consume single-use selectionToken
    await store.deleteKey(`app_select/${selectionToken}`);

    return json({
      ok: true,
      valid: true,
      key: rec.key,
      message: 'Key selected — completing hardware attestation.',
    });
  }

  return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);
};
