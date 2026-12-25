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
import { getClientIpHash, getOrigin, isHttpsRequest, json, resolveVerifiedSession } from './lib/http.mjs';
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

function buildVerificationEmailHtml(code) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
    <tr>
      <td style="padding:28px 28px 24px;">
        <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#16a34a;">ReLife Account</p>
        <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Verify your email address</h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;">Enter this 6-digit verification code on the ReLife website to finish setting up your account:</p>
        <div style="margin:0 0 18px;padding:16px;text-align:center;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px;font-size:30px;font-weight:800;letter-spacing:8px;color:#0f172a;font-family:'Courier New',Courier,monospace;">${code}</div>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">This code expires in 10 minutes. Never share it with anyone. If you did not request this email, you can safely ignore it.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildResetEmailHtml(resetUrl) {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:24px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
    <tr>
      <td style="padding:28px 28px 24px;">
        <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#16a34a;">ReLife Account</p>
        <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Reset your password</h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;">Click the button below to choose a new password for your ReLife account. This single-use link expires in 15 minutes.</p>
        <p style="margin:0 0 18px;"><a href="${resetUrl}" style="display:inline-block;padding:12px 22px;background:#16a34a;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">Reset Password</a></p>
        <p style="margin:0 0 10px;font-size:12px;line-height:1.5;color:#64748b;word-break:break-all;">Or copy and open this link: ${resetUrl}</p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">If you did not request a password reset, you can safely ignore this email.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export default (req) => handleAccount(req, getLicenseStore());

export async function handleAccount(req, store) {
  if (req.method !== 'POST') {
    return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action || '').trim();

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

    const clientIpHash = getClientIpHash(req);
    const accountId = existing?.id || `acc_${crypto.randomBytes(8).toString('hex')}`;
    if (clientIpHash) {
      const ipKey = `ip_accounts/${clientIpHash}`;
      const existingIp = await store.getJson(ipKey);
      if (existingIp?.accountId && existingIp.accountId !== accountId) {
        const ownerAcc = await getAccountById(store, existingIp.accountId);
        if (ownerAcc) {
          return json(
            {
              error:
                'Only 1 account per IP address is allowed. Multiple accounts from the same network are blocked to keep giveaways fair.',
            },
            403,
          );
        }
      }
    }

    const code = generateSixDigitCode();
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
      registeredIpHash: existing?.registeredIpHash || clientIpHash || '',
      lastLoginIpHash: clientIpHash || existing?.lastLoginIpHash || '',
      failedLogins: 0,
      lockedUntil: 0,
      tokenVersion: Number(existing?.tokenVersion || 1),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (clientIpHash) {
      const ipKey = `ip_accounts/${clientIpHash}`;
      const locked = await store.compareJson(ipKey, null, {
        accountId,
        createdAt: nowIso,
      });
      if (!locked) {
        const currentIp = await store.getJson(ipKey);
        if (currentIp?.accountId && currentIp.accountId !== accountId) {
          const ownerAcc = await getAccountById(store, currentIp.accountId);
          if (ownerAcc) {
            return json(
              {
                error:
                  'Only 1 account per IP address is allowed. Multiple accounts from the same network are blocked to keep giveaways fair.',
              },
              403,
            );
          }
          await store.setJson(ipKey, { accountId, createdAt: nowIso });
        }
      }
    }

    try {
      await sendEmail({
        to: email,
        subject: 'Your ReLife verification code',
        text: `Your ReLife verification code is: ${code}\n\nThis code expires in 10 minutes. Never share it with anyone.\nIf you did not register for ReLife, you can ignore this email.`,
        html: buildVerificationEmailHtml(code),
      });
    } catch (ex) {
      if (clientIpHash && !existing) {
        const curIp = await store.getJson(`ip_accounts/${clientIpHash}`);
        if (curIp?.accountId === accountId) {
          await store.deleteKey(`ip_accounts/${clientIpHash}`).catch(() => {});
        }
      }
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
        subject: 'Your ReLife verification code',
        text: `Your new ReLife verification code is: ${code}\n\nThis code expires in 10 minutes. Never share it with anyone.`,
        html: buildVerificationEmailHtml(code),
      });
    } catch (ex) {
      return json({ error: ex.message || 'Could not resend email.' }, 500);
    }

    account.verifyCodeHash = sha256Hex(`verify:${account.id}:${code}`);
    account.verifyCodeExpiresAt = now + CODE_TTL_MS;
    account.verifyAttempts = 0;
    account.lastCodeSentAt = now;
    await saveAccount(store, account);
    return json({
      ok: true,
      message: 'A new 6-digit code was sent. Check your Gmail Spam / Junk folder if it is not in Recent.',
    });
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

    const loginIpHash = getClientIpHash(req);
    account.failedLogins = 0;
    account.lockedUntil = 0;
    account.lastLoginAt = nowIso;
    if (loginIpHash) {
      account.lastLoginIpHash = loginIpHash;
      if (!account.registeredIpHash) account.registeredIpHash = loginIpHash;
      await store.compareJson(`ip_accounts/${loginIpHash}`, null, {
        accountId: account.id,
        createdAt: nowIso,
      });
    }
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
            subject: 'Reset your ReLife password',
            text: `Reset your ReLife password using this single-use link (expires in 15 minutes):\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
            html: buildResetEmailHtml(resetUrl),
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
    return json({
      ok: true,
      message:
        'If an account exists for that email, a password reset link has been sent. Check your Gmail Spam / Junk folder if you do not see it in Recent.',
    });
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
