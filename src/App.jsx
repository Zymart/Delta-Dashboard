import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Lock,
  Smartphone,
  Copy,
  Check,
  Eye,
  EyeOff,
  LogOut,
  Download,
  Webhook,
  ShieldAlert,
  Crown,
  RefreshCw,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel.jsx';
import SplashScreen from './components/SplashScreen.jsx';

export default function App() {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [tab, setTab] = useState('license');
  const [showKey, setShowKey] = useState(true);
  const [copied, setCopied] = useState(false);
  const [webhookInput, setWebhookInput] = useState('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [bannerErr, setBannerErr] = useState('');

  async function fetchSession() {
    setLoading(true);
    try {
      const res = await fetch('/api/me', { credentials: 'include' });
      const data = await res.json();
      setState(data);
      setWebhookInput(data.license?.webhookUrl || '');
    } catch {
      setBannerErr('Unable to reach Netlify License API.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    if (authErr) {
      setBannerErr(`Discord login error: ${authErr}`);
      window.history.replaceState({}, '', '/');
    }
    fetchSession();
  }, []);

  function copyKey() {
    if (!state?.license?.key) return;
    navigator.clipboard.writeText(state.license.key);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function saveWebhook(e) {
    e.preventDefault();
    setSavingWebhook(true);
    setBannerErr('');
    setBannerMsg('');
    try {
      const res = await fetch('/api/me', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save webhook');
      setState(data);
      setBannerMsg('Discord Webhook URL saved to your license profile.');
    } catch (err) {
      setBannerErr(err.message);
    } finally {
      setSavingWebhook(false);
    }
  }

  async function logout() {
    await fetch('/api/auth-logout', { method: 'POST', credentials: 'include' });
    setTab('license');
    fetchSession();
  }

  if (showSplash) {
    return (
      <SplashScreen
        dataReady={!loading}
        onDone={() => setShowSplash(false)}
      />
    );
  }

  if (loading && !state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black p-4">
        <div className="flex items-center gap-3 rounded-xl border border-[#475569]/60 bg-[#1B2336] px-5 py-4 text-sm text-[#94A3B8]">
          <RefreshCw className="h-4 w-4 animate-spin text-[#22C55E]" />
          Loading ReLife Console...
        </div>
      </div>
    );
  }

  const authenticated = Boolean(state?.authenticated);
  const license = state?.license;
  const user = state?.user;
  const config = state?.config || {};
  const isOwner = Boolean(state?.isOwner);

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[#0F172A] text-[#F8FAFC]">
        <header className="border-b border-[#475569]/50 bg-[#1B2336]/80 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <img
                src="/relife-logo.png"
                alt="ReLife"
                className="h-9 w-9 rounded-lg border border-[#475569]/70 object-cover"
              />
              <div>
                <h1 className="text-sm font-bold tracking-wide text-[#F8FAFC]">RELIFE HUB</h1>
                <p className="text-[11px] text-[#94A3B8]">Hardware-Locked License Console</p>
              </div>
            </div>
            {config.clonerApkUrl && (
              <a
                href={config.clonerApkUrl}
                className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#475569] bg-[#272F42] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] transition hover:border-[#22C55E]"
              >
                <Download className="h-3.5 w-3.5 text-[#22C55E]" />
                Download APK
              </a>
            )}
          </div>
        </header>

        <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-12">
          {bannerErr && (
            <div className="rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
              {bannerErr}
            </div>
          )}

          {state?.oauthConfigured === false && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-sm text-amber-200">
              <strong>Setup needed on Netlify:</strong> Add <code className="font-mono">DISCORD_CLIENT_ID</code>,{' '}
              <code className="font-mono">DISCORD_CLIENT_SECRET</code>,{' '}
              <code className="font-mono">OWNER_DISCORD_IDS</code>, and{' '}
              <code className="font-mono">LICENSE_PRIVATE_KEY</code> in Netlify Site Environment Variables, with redirect URI{' '}
              <code className="font-mono">{window.location.origin}/api/auth-callback</code>.
            </div>
          )}

          <div className="rounded-2xl border border-[#475569]/60 bg-[#1B2336] p-6 sm:p-8">
            <div className="mb-4 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-1 text-xs font-semibold text-[#86EFAC]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                Instant Auto-Key on First Login
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#475569] bg-[#272F42] px-3 py-1 text-xs font-medium text-[#94A3B8]">
                <Lock className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                Strictly 1-HWID Hardware Lock
              </span>
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl">
              Sign in with Discord to Claim Your License Key
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#94A3B8]">
              On your very first Discord login, this dashboard automatically creates your personal ReLife license
              key. Your first device activation permanently binds the key using Android Keystore + Widevine DRM + CPU
              hardware attestation so HWID changers cannot bypass or share it.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href="/api/auth-discord"
                className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-[#22C55E] px-6 py-3 text-sm font-bold text-[#0F172A] shadow-lg transition hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-white"
              >
                <KeyRound className="h-4 w-4" />
                Login with Discord &amp; Get Key
              </a>
              {config.clonerApkUrl && (
                <a
                  href={config.clonerApkUrl}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#475569] bg-[#0F172A] px-5 py-3 text-sm font-semibold text-[#F8FAFC] transition hover:border-[#22C55E]"
                >
                  <Download className="h-4 w-4 text-[#22C55E]" />
                  Download ReLife APK
                </a>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FeatureBox
              icon={<KeyRound className="h-5 w-5 text-[#22C55E]" />}
              title="1. Auto-Issued Key"
              desc="No waiting — logging in with Discord provisions your DC-XXXX key immediately."
            />
            <FeatureBox
              icon={<Lock className="h-5 w-5 text-sky-400" />}
              title="2. Strict 1 HWID Only"
              desc="Keystore ECDSA + Widevine DRM + hardware hashes lock strictly to 1 device."
            />
            <FeatureBox
              icon={<ShieldAlert className="h-5 w-5 text-amber-400" />}
              title="3. Anti-HWID Changer"
              desc="Mutating Android ID or running spoofing tools immediately blocks & flags the session."
            />
          </div>
        </main>
      </div>
    );
  }

  const avatarUrl =
    user?.avatar && user?.id
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : null;

  return (
    <div className="min-h-screen bg-[#0F172A] text-[#F8FAFC]">
      <header className="border-b border-[#475569]/50 bg-[#1B2336]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/relife-logo.png"
              alt="ReLife"
              className="h-9 w-9 rounded-lg border border-[#475569]/70 object-cover"
            />
            <div>
              <h1 className="text-sm font-bold tracking-wide">RELIFE HUB</h1>
              <p className="text-[11px] text-[#94A3B8]">Strict 1-HWID License Console</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOwner && (
              <div className="flex rounded-lg border border-[#475569] bg-[#0F172A] p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('license')}
                  aria-pressed={tab === 'license'}
                  className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition ${
                    tab === 'license' ? 'bg-[#22C55E] text-[#0F172A]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  My Key
                </button>
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  aria-pressed={tab === 'admin'}
                  className={`flex cursor-pointer items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold transition ${
                    tab === 'admin' ? 'bg-[#22C55E] text-[#0F172A]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Crown className="h-3.5 w-3.5" />
                  Owner Admin
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 rounded-lg border border-[#475569]/60 bg-[#0F172A] px-2.5 py-1.5">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
              ) : (
                <div className="h-5 w-5 rounded-full bg-[#272F42]" />
              )}
              <span className="max-w-[140px] truncate text-xs font-medium text-[#F8FAFC]">
                {user?.globalName || user?.username}
              </span>
              {isOwner && (
                <span className="whitespace-nowrap rounded bg-[#22C55E]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#86EFAC]">
                  OWNER
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={logout}
              aria-label="Log out"
              className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#475569]/60 bg-[#272F42] px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#EF4444] hover:text-[#FCA5A5]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        {config.announcement && (
          <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sm text-sky-200">
            {config.announcement}
          </div>
        )}

        {state?.newlyProvisioned && (
          <div className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC]">
            First Discord login complete — your personal License Key has been created and assigned below.
          </div>
        )}

        {bannerErr && (
          <div className="rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 px-4 py-2.5 text-sm text-[#FCA5A5]">
            {bannerErr}
          </div>
        )}

        {bannerMsg && (
          <div className="rounded-xl border border-[#22C55E]/60 bg-[#22C55E]/10 px-4 py-2.5 text-sm text-[#86EFAC]">
            {bannerMsg}
          </div>
        )}

        {tab === 'admin' && isOwner ? (
          <AdminPanel />
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                      Your Active License Key
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2.5">
                      <code className="rounded-lg border border-[#475569] bg-[#0F172A] px-3.5 py-2 font-mono text-lg font-bold tracking-wider text-[#22C55E] sm:text-xl">
                        {showKey ? license?.key : 'DC-••••-••••-••••'}
                      </code>
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Hide license key' : 'Reveal license key'}
                        className="cursor-pointer rounded-lg border border-[#475569] bg-[#0F172A] p-2.5 text-[#94A3B8] transition hover:border-[#22C55E] hover:text-[#F8FAFC]"
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={copyKey}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-2.5 text-xs font-bold text-[#0F172A] transition hover:opacity-90"
                      >
                        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {copied ? 'Copied' : 'Copy Key'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <span
                      className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold uppercase ${
                        license?.status === 'banned'
                          ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                          : 'bg-[#22C55E]/15 text-[#86EFAC]'
                      }`}
                    >
                      {license?.status || 'active'}
                    </span>
                    <span className="whitespace-nowrap rounded-full bg-[#272F42] px-2.5 py-1 text-xs font-semibold uppercase text-[#F8FAFC]">
                      {license?.tier} • {license?.maxClones} clones
                    </span>
                    <span className="whitespace-nowrap rounded-full border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300">
                      1 HWID STRICT
                    </span>
                  </div>
                </div>

                <div className="mt-5 grid gap-3 border-t border-[#475569]/40 pt-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#475569]/40 bg-[#0F172A] p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#94A3B8]">
                      <Smartphone className="h-4 w-4 text-sky-400" />
                      Hardware Binding (1 Device Max)
                    </div>
                    {license?.hwidBound ? (
                      <div className="mt-2 space-y-1 text-xs">
                        <div className="font-semibold text-[#86EFAC]">{license.boundDeviceLabel}</div>
                        <div className="font-mono text-[#94A3B8]">{license.hwidPreview}</div>
                        <div className="text-[#94A3B8]">
                          Locked since {new Date(license.boundAt).toLocaleString()}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 text-xs leading-relaxed text-sky-300">
                        Not bound yet. Paste your key into ReLife on your target phone — it will permanently lock
                        to that 1 physical HWID.
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#475569]/40 bg-[#0F172A] p-3.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#94A3B8]">
                      <ShieldAlert className="h-4 w-4 text-amber-400" />
                      Anti-HWID-Changer Guard
                    </div>
                    <div className="mt-2 space-y-1 text-xs text-[#94A3B8]">
                      <div>
                        Blocked spoof attempts:{' '}
                        <span className="font-mono font-bold text-[#F8FAFC]">{license?.spoofAttempts || 0}</span>
                      </div>
                      <div>
                        Last check-in:{' '}
                        <span className="text-[#F8FAFC]">
                          {license?.lastSeenAt ? new Date(license.lastSeenAt).toLocaleString() : 'Never'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        Self-service HWID reset is disabled to prevent sharing or spoofing.
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={saveWebhook} className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <Webhook className="h-4 w-4 text-[#22C55E]" />
                  Discord Webhook Sync (Optional)
                </h3>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Attach your personal Discord Webhook URL for status &amp; alerts inside ReLife.
                </p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    value={webhookInput}
                    onChange={(e) => setWebhookInput(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="min-w-0 flex-1 rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={savingWebhook}
                    className="cursor-pointer whitespace-nowrap rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#0F172A] transition hover:opacity-90 disabled:opacity-50"
                  >
                    {savingWebhook ? 'Saving...' : 'Save Webhook'}
                  </button>
                </div>
              </form>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-5">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                  <Download className="h-4 w-4 text-[#22C55E]" />
                  App Download &amp; Setup
                </h3>
                <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#94A3B8]">
                  <li>1. Download and install the ReLife APK below.</li>
                  <li>2. Copy your Discord-linked license key above.</li>
                  <li>3. Open ReLife and paste your key on the lock screen.</li>
                  <li>4. Keep Automatic Date &amp; Time enabled and do not run HWID spoofing apps.</li>
                </ol>
                {config.clonerApkUrl && (
                  <a
                    href={config.clonerApkUrl}
                    className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#22C55E] px-4 py-2.5 text-xs font-bold text-[#0F172A] transition hover:opacity-90"
                  >
                    <Download className="h-4 w-4" />
                    Download ReLife APK
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function FeatureBox({ icon, title, desc }) {
  return (
    <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-4">
      <div className="mb-2">{icon}</div>
      <h3 className="text-sm font-semibold text-[#F8FAFC]">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{desc}</p>
    </div>
  );
}
