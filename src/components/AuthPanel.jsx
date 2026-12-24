import { useEffect, useState } from 'react';
import {
  Mail,
  Lock,
  ShieldCheck,
  ArrowRight,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  LogOut,
  AlertTriangle,
} from 'lucide-react';

export default function AuthPanel({
  mode, // 'login' | 'register' | 'verify_email' | 'connect_discord' | 'forgot' | 'reset'
  initialEmail = '',
  resetToken = '',
  oauthConfigured = true,
  onNavigate,
  onAuthChanged,
  onLogout,
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (initialEmail && !email) setEmail(initialEmail);
  }, [initialEmail]);

  useEffect(() => {
    setErr('');
    setMsg('');
  }, [mode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  async function postAccount(payload) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/auth-account', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.message || 'Request failed');
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    try {
      const data = await postAccount({
        action: 'register',
        email,
        password,
        confirmPassword,
      });
      setResendCooldown(45);
      setMsg(
        `Verification code sent to ${data.email}. If you don't see it in Recent / Inbox, check your Gmail Spam folder.`
      );
      await onAuthChanged();
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleVerifyEmail(e) {
    e.preventDefault();
    try {
      const data = await postAccount({
        action: 'verifyEmail',
        email,
        code,
      });
      setMsg('Email verified!');
      await onAuthChanged();
      if (data.discordConnected) {
        onNavigate('/products');
      }
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    try {
      const data = await postAccount({ action: 'resendCode', email });
      setResendCooldown(45);
      setMsg(
        data.message ||
          'New code sent. Check your Gmail Spam / Junk folder if it does not show in Recent.'
      );
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    try {
      const data = await postAccount({ action: 'login', email, password });
      await onAuthChanged();
      if (data.emailVerified && data.discordConnected) {
        onNavigate('/products');
      }
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleForgot(e) {
    e.preventDefault();
    try {
      const data = await postAccount({ action: 'forgotPassword', email });
      setMsg(
        data.message ||
          'Reset link sent! Check your Gmail Spam / Junk folder if you do not see it in Recent.'
      );
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function handleReset(e) {
    e.preventDefault();
    try {
      const data = await postAccount({
        action: 'resetPassword',
        token: resetToken,
        password,
        confirmPassword,
      });
      setMsg(data.message || 'Password updated! Redirecting to sign in...');
      setPassword('');
      setConfirmPassword('');
      setTimeout(() => onNavigate('/login'), 1500);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="relife-card rounded-2xl p-6 sm:p-7 space-y-5">
        <div className="text-center space-y-1.5">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#22C55E]/35 bg-[#22C55E]/10 text-[#22C55E]">
            {mode === 'connect_discord' ? (
              <ShieldCheck className="h-5 w-5" />
            ) : mode === 'forgot' || mode === 'reset' ? (
              <KeyRound className="h-5 w-5" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <h2 className="text-xl font-bold text-white">
            {mode === 'login' && 'Sign in to ReLife'}
            {mode === 'register' && 'Create Account'}
            {mode === 'verify_email' && 'Verify Your Email'}
            {mode === 'connect_discord' && 'Connect Discord'}
            {mode === 'forgot' && 'Reset Password'}
            {mode === 'reset' && 'Set New Password'}
          </h2>
          <p className="text-xs text-[#94A3B8]">
            {mode === 'login' && 'Sign in with your Gmail and ReLife password.'}
            {mode === 'register' && 'Enter your Gmail and create a password for ReLife.'}
            {mode === 'verify_email' && `Enter the 6-digit code sent to ${email || 'your email'}.`}
            {mode === 'connect_discord' && 'Link your Discord account to complete setup.'}
            {mode === 'forgot' && 'We will send a password reset link to your Gmail.'}
            {mode === 'reset' && 'Enter a new password for your ReLife account.'}
          </p>
        </div>

        {err && (
          <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
            {err}
          </div>
        )}

        {msg && (
          <div className="flex items-start gap-2 rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-3.5 py-2.5 text-xs text-[#86EFAC]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Gmail</label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#64748B]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="relife-subcard w-full rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#CBD5E1]">Password</label>
                <button
                  type="button"
                  onClick={() => onNavigate('/forgot-password')}
                  className="cursor-pointer text-[11px] font-semibold text-sky-300 hover:text-sky-200"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#64748B]" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="relife-subcard w-full rounded-xl py-2.5 pl-10 pr-3.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
            >
              {busy ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="h-4 w-4" />
            </button>

            {oauthConfigured && (
              <>
                <div className="flex items-center gap-3 py-1">
                  <div className="h-px flex-1 bg-white/10" />
                  <span className="text-[10.5px] font-medium uppercase tracking-wider text-[#64748B]">or</span>
                  <div className="h-px flex-1 bg-white/10" />
                </div>
                <a
                  href="/api/auth-discord"
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs font-bold text-white transition hover:border-[#5865F2] hover:bg-[#5865F2]/15"
                >
                  Continue with Discord
                </a>
              </>
            )}

            <p className="pt-1 text-center text-xs text-[#94A3B8]">
              Don&apos;t have an account?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="cursor-pointer font-bold text-[#22C55E] hover:underline"
              >
                Register
              </button>
            </p>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Gmail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Confirm Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
            >
              {busy ? 'Creating Account...' : 'Create Account'}
              <ArrowRight className="h-4 w-4" />
            </button>

            <p className="pt-1 text-center text-xs text-[#94A3B8]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="cursor-pointer font-bold text-[#22C55E] hover:underline"
              >
                Sign In
              </button>
            </p>
          </form>
        )}

        {mode === 'verify_email' && (
          <form onSubmit={handleVerifyEmail} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-3 text-xs leading-relaxed text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-bold text-amber-300">
                  Don&apos;t see the code in Recent / Inbox?
                </p>
                <p className="mt-0.5 text-amber-100/90">
                  Open Gmail &rarr; <strong>Spam / Junk</strong> folder to find your ReLife code.
                  Tap <strong>&ldquo;Report not spam&rdquo;</strong> so future codes go straight to
                  your Inbox.
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">6-Digit Code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="relife-subcard mt-1.5 w-full rounded-xl px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-[#22C55E] placeholder-[#334155] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
            >
              {busy ? 'Verifying...' : 'Verify Email'}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={handleResend}
                disabled={busy || resendCooldown > 0}
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-sky-300 hover:text-sky-200 disabled:text-[#64748B]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex cursor-pointer items-center gap-1 text-[#94A3B8] hover:text-[#FCA5A5]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Switch Account
                </button>
              )}
            </div>
          </form>
        )}

        {mode === 'connect_discord' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5 rounded-xl border border-[#22C55E]/35 bg-[#22C55E]/10 px-4 py-3 text-xs text-[#86EFAC]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                You are verified! Connect your Discord account to continue.
              </span>
            </div>

            <a
              href="/api/auth-discord"
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5865F2] px-5 py-3 text-xs font-bold text-white shadow-[0_0_24px_rgba(88,101,242,0.3)] transition hover:bg-[#4752C4]"
            >
              Connect Discord
              <ArrowRight className="h-4 w-4" />
            </a>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 py-2 text-xs text-[#94A3B8] hover:text-[#FCA5A5]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Log Out
              </button>
            )}
          </div>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="space-y-3.5">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                If the reset email doesn&apos;t appear in Recent / Primary, check your Gmail{' '}
                <strong>Spam / Junk</strong> folder and tap <strong>Report not spam</strong>.
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Gmail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
            >
              {busy ? 'Sending...' : 'Send Reset Link'}
            </button>

            <p className="text-center text-xs text-[#94A3B8]">
              Remembered your password?{' '}
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="cursor-pointer font-bold text-[#22C55E] hover:underline"
              >
                Sign In
              </button>
            </p>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleReset} className="space-y-3.5">
            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !resetToken}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
            >
              {busy ? 'Updating...' : 'Save New Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
