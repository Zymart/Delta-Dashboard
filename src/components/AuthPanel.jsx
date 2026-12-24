import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { request } from '../lib/api.js';

const headings = {
  login: 'Sign in to ReLife',
  register: 'Create an account',
  verify_email: 'Verify your email',
  connect_discord: 'Connect Discord',
  forgot: 'Reset your password',
  reset: 'Set a new password',
};
const labels = {
  login: 'Sign in',
  register: 'Create account',
  verify_email: 'Verify email',
  forgot: 'Send reset link',
  reset: 'Save password',
};
const inputClass =
  'relife-subcard min-h-12 w-full rounded-xl px-3.5 text-base text-white placeholder:text-zinc-500 sm:text-sm';
const buttonClass =
  'inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm disabled:opacity-50';
const linkClass =
  'cursor-pointer text-sm font-semibold text-[#ff777e] hover:underline disabled:text-zinc-400';

function PasswordField({ label, name, newPassword }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor={name} className="block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          required
          autoComplete={newPassword ? 'new-password' : 'current-password'}
          minLength={newPassword ? 8 : undefined}
          maxLength={128}
          placeholder={newPassword && name === 'password' ? 'At least 8 characters' : undefined}
          className={inputClass + ' pr-12'}
        />
        <button
          type="button"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}
          className="absolute inset-y-0 right-0 grid w-12 cursor-pointer place-items-center text-zinc-400 hover:text-white"
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

export default function AuthPanel({
  mode,
  initialEmail = '',
  resetToken = '',
  oauthConfigured = true,
  onNavigate,
  onAuthChanged,
  onLogout,
}) {
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const login = mode === 'login';
  const register = mode === 'register';
  const verify = mode === 'verify_email';
  const connect = mode === 'connect_discord';
  const reset = mode === 'reset';
  const missingToken = reset && !resetToken;
  const blocked = missingToken || (connect && !oauthConfigured);

  useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
  }, [initialEmail]);

  useEffect(() => {
    setError('');
    setMessage('');
    setCode('');
  }, [mode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!reset || !message) return;
    const timer = setTimeout(() => onNavigate('/login'), 1500);
    return () => clearTimeout(timer);
  }, [reset, message, onNavigate]);

  async function send(payload) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await request('auth-account', payload);
      if (payload.action === 'forgotPassword') {
        setMessage('If this email has an account, check your inbox for a reset link.');
      } else if (payload.action === 'resetPassword') {
        setMessage('Password saved. Returning to sign in…');
      } else if (payload.action === 'resendCode' && !data.alreadyVerified) {
        setCooldown(45);
        setCode('');
        setMessage('A new code was sent.');
      } else {
        if (register) setCooldown(45);
        await onAuthChanged();
        if (data.emailVerified && data.discordConnected) onNavigate('/products');
      }
    } catch (ex) {
      setError(ex.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = form.get('password');
    const confirmPassword = form.get('confirmPassword');
    if ((register || reset) && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (login) return send({ action: 'login', email, password });
    if (register) return send({ action: 'register', email, password, confirmPassword });
    if (verify) return send({ action: 'verifyEmail', email, code });
    if (reset) return send({ action: 'resetPassword', token: resetToken, password, confirmPassword });
    return send({ action: 'forgotPassword', email });
  }

  return (
    <section className="anim-enter mx-auto w-full max-w-[440px] py-4 sm:py-10">
      <div className="relife-card space-y-6 rounded-2xl p-5 text-white sm:p-8">
        <header className="space-y-2">
          {verify && <MailCheck className="mb-4 text-[#ff646a]" size={28} />}
          {connect && <ShieldCheck className="mb-4 text-[#ff646a]" size={28} />}
          <h1 className="text-2xl font-bold tracking-tight">{headings[mode]}</h1>
          {verify && (
            <p className="text-sm leading-6 text-zinc-400 [overflow-wrap:anywhere]">
              Enter the six-digit code sent to {email || 'your inbox'}.
            </p>
          )}
          {connect && (
            <p className="text-sm text-zinc-400">
              {oauthConfigured
                ? 'Link your Discord account to finish signing up.'
                : 'Discord sign-in is currently unavailable.'}
            </p>
          )}
          {missingToken && <p className="text-sm text-zinc-400">This reset link is incomplete.</p>}
        </header>

        {error && (
          <p role="alert" className="text-sm text-rose-300 [overflow-wrap:anywhere]">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-sm text-emerald-300">
            {message}
          </p>
        )}

        {missingToken && (
          <button
            type="button"
            onClick={() => onNavigate('/forgot-password')}
            className={'cta-primary ' + buttonClass}
          >
            Request a new link
          </button>
        )}
        {connect && oauthConfigured && (
          <a href="/api/auth-discord" className={'cta-primary ' + buttonClass}>
            Connect Discord <ArrowRight size={16} />
          </a>
        )}

        {!connect && !blocked && !(reset && message) && (
          <form key={mode} onSubmit={submit} className="space-y-4">
            {(login || register || mode === 'forgot') && (
              <label className="block space-y-2 text-sm font-medium">
                <span className="block">Email</span>
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={inputClass}
                />
              </label>
            )}
            {(login || register || reset) && (
              <PasswordField
                label={reset ? 'New password' : 'Password'}
                name="password"
                newPassword={!login}
              />
            )}
            {(register || reset) && (
              <PasswordField label="Confirm password" name="confirmPassword" newPassword />
            )}
            {login && (
              <div className="text-right">
                <button type="button" onClick={() => onNavigate('/forgot-password')} className={linkClass}>
                  Forgot password?
                </button>
              </div>
            )}
            {verify && (
              <input
                type="text"
                name="code"
                inputMode="numeric"
                maxLength={6}
                required
                autoComplete="one-time-code"
                aria-label="Verification code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="relife-subcard min-h-14 w-full rounded-xl text-center font-mono text-2xl tracking-[0.35em] text-white placeholder:text-zinc-600"
              />
            )}
            <button
              type="submit"
              disabled={busy || (verify && code.length !== 6)}
              className={'cta-primary ' + buttonClass}
            >
              {labels[mode]}
              {busy ? <LoaderCircle className="animate-spin" size={17} /> : <ArrowRight size={17} />}
            </button>
          </form>
        )}

        {login && oauthConfigured && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 text-xs text-zinc-400">
              <span className="h-px flex-1 bg-white/10" />
              or
              <span className="h-px flex-1 bg-white/10" />
            </div>
            <a href="/api/auth-discord" className={'cta-secondary ' + buttonClass}>
              Continue with Discord
            </a>
          </div>
        )}

        {verify || connect ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            {verify && (
              <button
                type="button"
                disabled={busy || cooldown > 0}
                onClick={() => send({ action: 'resendCode', email })}
                className={linkClass + ' inline-flex min-h-11 items-center gap-2'}
              >
                <RefreshCw size={14} /> {cooldown > 0 ? 'Resend in ' + cooldown + 's' : 'Resend code'}
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-zinc-400 hover:text-white"
              >
                <LogOut size={14} /> Switch account
              </button>
            )}
          </div>
        ) : (
          <p className="text-center text-sm text-zinc-400">
            {login ? 'New to ReLife? ' : register ? 'Already registered? ' : ''}
            <button
              type="button"
              onClick={() => onNavigate(login ? '/register' : '/login')}
              className={linkClass}
            >
              {login ? 'Create account' : register ? 'Sign in' : 'Back to sign in'}
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
