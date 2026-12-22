import crypto from 'node:crypto';
import {
  emailKeyHash,
  generateSixDigitCode,
  hashPassword,
  makeCookie,
  normalizeEmail,
  safeEqualHex,
  sha256Hex,
  signSession,
  verifyPassword,
} from './lib/crypto.mjs';
import {
  appendAccountToIndex,
  getAccountByEmailHash,
  getAccountById,
  getGlobalConfig,
  getLicenseStore,
  getSessionSecret,
  saveAccount,
} from './lib/store.mjs';
import { getOrigin, isHttpsRequest, json, resolveVerifiedSession } from './lib/http.mjs';
import { sendEmail } from './lib/mailer.mjs';

const CODE_TTL_MS = 10 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 10 * 60 * 1000;
const MAX_LOGIN_FAILS = 5;

function buildSessionCookie(account, req) {
  const token = signSession(
    {
      accountId: account.id,
      email: account.email,
      discordId: account.discordId || '',
      username: account.discordUsername || account.email.split('@')[0],
      globalName: account.discordGlobalName || account.discordUsername || account.email.split('@')[0],
      avatar: account.discordAvatar || '',
      tokenVersion: Number(account.tokenVersion || 1),
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    },
    getSessionSecret()
  );
  return makeCookie('delta_session', token, {
    maxAge: 60 * 60 * 24 * 30,
    secure: isHttpsRequest(req),
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

export default async (req) => {
  if (req.method !== 'POST') {
    return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action || '').trim();
  const store = getLicenseStore();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  if (action === 'register') {
    const cfg = await getGlobalConfig(store);
    if (cfg.registrationsOpen === false) {
      return json({ error: 'New account registrations are currently closed.' }, 403);
    }
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');

    if (!isValidEmail(email)) {
      return json({ error: 'Enter a valid Gmail / email address.' }, 400);
    }
    if (password.length < 8 || password.length > 128) {
      return json({ error: 'Password must be at least 8 characters.' }, 400);
    }
    if (password !== confirmPassword) {
      return json({ error: 'Passwords do not match.' }, 400);
    }

    const eHash = emailKeyHash(email);
    const existing = await getAccountByEmailHash(store, eHash);
    if (existing && existing.emailVerified) {
      return json({ error: 'An account with this email already exists. Please log in.' }, 409);
    }

    const code = generateSixDigitCode();
    const accountId = existing?.id || `acc_${crypto.randomBytes(8).toString('hex')}`;
    const account = {
      id: accountId,
      email,
      emailHash: eHash,
      passwordHash: hashPassword(password),
      emailVerified: false,
      verifyCodeHash: sha256Hex(`verify:${accountId}:${code}`),
      verifyCodeExpiresAt: now + CODE_TTL_MS,
      verifyAttempts: 0,
      lastCodeSentAt: now,
      discordId: existing?.discordId || '',
      discordUsername: existing?.discordUsername || '',
      discordGlobalName: existing?.discordGlobalName || '',
      discordAvatar: existing?.discordAvatar || '',
      keyIds: Array.isArray(existing?.keyIds) ? existing.keyIds : [],
      notifications: Array.isArray(existing?.notifications) ? existing.notifications : [],
      webhookUrl: existing?.webhookUrl || '',
      failedLogins: 0,
      lockedUntil: 0,
      tokenVersion: Number(existing?.tokenVersion || 1),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    try {
      await sendEmail({
        to: email,
        subject: `ReLife Verification Code: ${code}`,
        text: `Your ReLife verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not register, ignore this email.`,
        html: `<div style="font-family:sans-serif;background:#04060a;color:#f8fafc;padding:24px;border-radius:12px;">
          <h2 style="color:#22c55e;margin:0 0 8px;">ReLife Email Verification</h2>
          <p style="color:#94a3b8;font-size:14px;">Enter this 6-digit code to verify your account:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#22c55e;margin:16px 0;font-family:monospace;">${code}</div>
          <p style="color:#64748b;font-size:12px;">Expires in 10 minutes. Never share this code with anyone.</p>
        </div>`,
      });
    } catch (ex) {
      return json({ error: ex.message || 'Could not send verification email.' }, 500);
    }

    await saveAccount(store, account);
    await appendAccountToIndex(store, accountId);
    await store.setJson(`email_index/${eHash}`, { accountId });

    return json(
      { ok: true, step: 'verify_email', email },
      200,
      { 'set-cookie': buildSessionCookie(account, req) }
    );
  }

  if (action === 'verifyEmail') {
    const sess = await resolveVerifiedSession(req, store);
    const code = String(body.code || '').replace(/\D/g, '').trim();
    const email = normalizeEmail(body.email || sess?.email || '');
    let account = sess?.account || (email ? await getAccountByEmailHash(store, emailKeyHash(email)) : null);

    if (!account) return json({ error: 'Account not found. Please register again.' }, 404);
    if (account.emailVerified) {
      return json({ ok: true, emailVerified: true, discordConnected: Boolean(account.discordId) });
    }
    if (!account.verifyCodeHash || now > Number(account.verifyCodeExpiresAt || 0)) {
      return json({ error: 'Verification code expired. Click Resend Code.' }, 400);
    }
    if (Number(account.verifyAttempts || 0) >= 5) {
      return json({ error: 'Too many wrong attempts. Click Resend Code for a new one.' }, 429);
    }

    const expected = account.verifyCodeHash;
    const actual = sha256Hex(`verify:${account.id}:${code}`);
    if (!safeEqualHex(expected, actual)) {
      account.verifyAttempts = Number(account.verifyAttempts || 0) + 1;
      await saveAccount(store, account);
      return json({ error: `Invalid verification code (${5 - account.verifyAttempts} attempts left).` }, 400);
    }

    account.emailVerified = true;
    account.verifyCodeHash = '';
    account.verifyCodeExpiresAt = 0;
    account.verifyAttempts = 0;
    account.updatedAt = nowIso;
    await saveAccount(store, account);

    return json(
      { ok: true, emailVerified: true, discordConnected: Boolean(account.discordId) },
      200,
      { 'set-cookie': buildSessionCookie(account, req) }
    );
  }

  if (action === 'resendCode') {
    const sess = await resolveVerifiedSession(req, store);
    const email = normalizeEmail(body.email || sess?.email || '');
    const account = sess?.account || (email ? await getAccountByEmailHash(store, emailKeyHash(email)) : null);
    if (!account) return json({ error: 'Account not found.' }, 404);
    if (account.emailVerified) return json({ ok: true, alreadyVerified: true });

    const elapsed = now - Number(account.lastCodeSentAt || 0);
    if (elapsed < 45_000) {
      return json({ error: `Wait ${Math.ceil((45_000 - elapsed) / 1000)}s before resending.` }, 429);
    }

    const code = generateSixDigitCode();
    try {
      await sendEmail({
        to: account.email,
        subject: `ReLife Verification Code: ${code}`,
        text: `Your new ReLife verification code is: ${code} (expires in 10 minutes).`,
        html: `<div style="font-family:sans-serif;background:#04060a;color:#f8fafc;padding:24px;border-radius:12px;">
          <h2 style="color:#22c55e;margin:0 0 8px;">ReLife Email Verification</h2>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#22c55e;margin:16px 0;font-family:monospace;">${code}</div>
          <p style="color:#64748b;font-size:12px;">Expires in 10 minutes.</p>
        </div>`,
      });
    } catch (ex) {
      return json({ error: ex.message || 'Could not resend email.' }, 500);
    }

    account.verifyCodeHash = sha256Hex(`verify:${account.id}:${code}`);
    account.verifyCodeExpiresAt = now + CODE_TTL_MS;
    account.verifyAttempts = 0;
    account.lastCodeSentAt = now;
    await saveAccount(store, account);
    return json({ ok: true, message: 'A new 6-digit code was sent to your email.' });
  }

  if (action === 'login') {
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    if (!isValidEmail(email) || !password) {
      return json({ error: 'Enter your email and password.' }, 400);
    }

    const account = await getAccountByEmailHash(store, emailKeyHash(email));
    if (!account) {
      return json({ error: 'Invalid email or password.' }, 401);
    }
    if (account.banned) {
      return json({ error: 'This account has been suspended.' }, 403);
    }
    if (Number(account.lockedUntil || 0) > now) {
      const mins = Math.ceil((Number(account.lockedUntil) - now) / 60000);
      return json({ error: `Too many failed logins. Try again in ${mins} minute(s).` }, 429);
    }
    if (!verifyPassword(password, account.passwordHash)) {
      account.failedLogins = Number(account.failedLogins || 0) + 1;
      if (account.failedLogins >= MAX_LOGIN_FAILS) {
        account.lockedUntil = now + LOCKOUT_MS;
        account.failedLogins = 0;
      }
      await saveAccount(store, account);
      return json({ error: 'Invalid email or password.' }, 401);
    }

    account.failedLogins = 0;
    account.lockedUntil = 0;
    account.lastLoginAt = nowIso;
    await saveAccount(store, account);

    return json(
      {
        ok: true,
        emailVerified: Boolean(account.emailVerified),
        discordConnected: Boolean(account.discordId),
      },
      200,
      { 'set-cookie': buildSessionCookie(account, req) }
    );
  }

  if (action === 'forgotPassword') {
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) {
      return json({ error: 'Enter a valid email address.' }, 400);
    }
    const account = await getAccountByEmailHash(store, emailKeyHash(email));
    if (account && account.emailVerified) {
      const lastReset = Number(account.lastResetSentAt || 0);
      if (now - lastReset >= 60_000) {
        const rawToken = crypto.randomBytes(32).toString('base64url');
        const tokenHash = sha256Hex(`reset:${rawToken}`);
        const origin = getOrigin(req);
        const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;

        try {
          await sendEmail({
            to: account.email,
            subject: 'Reset your ReLife Password',
            text: `Reset your ReLife password using this single-use link (expires in 15 minutes):\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
            html: `<div style="font-family:sans-serif;background:#04060a;color:#f8fafc;padding:24px;border-radius:12px;">
              <h2 style="color:#22c55e;margin:0 0 10px;">Reset your ReLife Password</h2>
              <p style="color:#94a3b8;font-size:14px;">Click the button below to set a new password (valid for 15 minutes):</p>
              <a href="${resetUrl}" style="display:inline-block;margin:16px 0;padding:12px 22px;background:#22c55e;color:#04060a;text-decoration:none;border-radius:10px;font-weight:700;">Reset Password</a>
              <p style="color:#64748b;font-size:11px;word-break:break-all;">Or open: ${resetUrl}</p>
            </div>`,
          });
          await store.setJson(`pw_resets/${tokenHash}`, {
            accountId: account.id,
            expiresAt: now + RESET_TTL_MS,
            createdAt: nowIso,
          });
          account.lastResetSentAt = now;
          await saveAccount(store, account);
        } catch (ex) {
          return json({ error: ex.message || 'Could not send reset email.' }, 500);
        }
      }
    }
    // Generic message prevents account enumeration
    return json({ ok: true, message: 'If an account exists for that email, a password reset link has been sent.' });
  }

  if (action === 'resetPassword') {
    const rawToken = String(body.token || '').trim();
    const password = String(body.password || '');
    const confirmPassword = String(body.confirmPassword || '');
    if (!rawToken) return json({ error: 'Missing reset token.' }, 400);
    if (password.length < 8 || password.length > 128) {
      return json({ error: 'New password must be at least 8 characters.' }, 400);
    }
    if (password !== confirmPassword) {
      return json({ error: 'Passwords do not match.' }, 400);
    }

    const tokenHash = sha256Hex(`reset:${rawToken}`);
    const resetRec = await store.getJson(`pw_resets/${tokenHash}`);
    if (!resetRec || !resetRec.accountId || now > Number(resetRec.expiresAt || 0)) {
      return json({ error: 'Reset link is invalid or expired. Request a new one.' }, 400);
    }

    const account = await getAccountById(store, resetRec.accountId);
    if (!account) return json({ error: 'Account no longer exists.' }, 404);

    account.passwordHash = hashPassword(password);
    account.tokenVersion = Number(account.tokenVersion || 1) + 1; // Revoke all previous sessions
    account.failedLogins = 0;
    account.lockedUntil = 0;
    account.updatedAt = nowIso;
    await saveAccount(store, account);
    await store.deleteKey(`pw_resets/${tokenHash}`);

    return json({ ok: true, message: 'Password updated! You can now log in with your new password.' });
  }

  return json({ error: 'UNKNOWN_ACTION' }, 400);
};
