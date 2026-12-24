import nodemailer from 'nodemailer';

/**
 * Sends transactional emails (registration verification code, password reset link).
 * Supports EITHER:
 *  1) Resend HTTPS API (`RESEND_API_KEY`, optional `EMAIL_FROM`)
 *  2) Gmail SMTP (`GMAIL_SMTP_USER` + `GMAIL_SMTP_APP_PASSWORD`)
 */
export function isMailerConfigured() {
  const hasResend = Boolean((process.env.RESEND_API_KEY || '').trim());
  const hasGmail = Boolean(
    (process.env.GMAIL_SMTP_USER || '').trim() && (process.env.GMAIL_SMTP_APP_PASSWORD || '').trim()
  );
  return hasResend || hasGmail;
}

export async function sendEmail({ to, subject, html, text, replyTo }) {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const gmailUser = (process.env.GMAIL_SMTP_USER || '').trim();
  const gmailPass = (process.env.GMAIL_SMTP_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  const fromAddr =
    (process.env.EMAIL_FROM || '').trim() ||
    (gmailUser ? `ReLife <${gmailUser}>` : 'ReLife <onboarding@resend.dev>');
  const envReplyTo = (process.env.EMAIL_REPLY_TO || '').trim();
  const resolvedReplyTo = replyTo || envReplyTo || gmailUser || undefined;

  if (resendKey) {
    const payload = {
      from: fromAddr,
      to: [to],
      subject,
      html,
      text,
      headers: {
        'X-Auto-Response-Suppress': 'OOF, AutoReply',
      },
    };
    if (resolvedReplyTo) payload.reply_to = resolvedReplyTo;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${resendKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Email send failed (Resend ${res.status}): ${errText.slice(0, 140)}`);
    }
    return { ok: true, provider: 'resend' };
  }

  if (gmailUser && gmailPass) {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: gmailUser, pass: gmailPass },
    });
    await transporter.sendMail({
      from: fromAddr,
      to,
      replyTo: resolvedReplyTo,
      subject,
      html,
      text,
      headers: {
        'X-Auto-Response-Suppress': 'OOF, AutoReply',
      },
    });
    return { ok: true, provider: 'gmail' };
  }

  throw new Error(
    'EMAIL_NOT_CONFIGURED: Set RESEND_API_KEY + EMAIL_FROM (recommended) or GMAIL_SMTP_USER + GMAIL_SMTP_APP_PASSWORD in Environment Variables.'
  );
}
