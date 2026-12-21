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
  ArrowUpRight,
  Cpu,
  Zap,
  CheckCircle2,
  Bell,
} from 'lucide-react';
import AdminPanel from './components/AdminPanel.jsx';
import NotificationsPanel from './components/NotificationsPanel.jsx';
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
      setBannerErr('Unable to reach ReLife License API.');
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
    return <SplashScreen dataReady={!loading} onDone={() => setShowSplash(false)} />;
  }

  if (loading && !state) {
    return (
      <div className="relife-canvas flex min-h-screen items-center justify-center p-4">
        <div className="relife-card flex items-center gap-3 rounded-2xl px-6 py-4 text-sm text-[#94A3B8]">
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
  const appVersion = config.latestAppVersion || '';

  if (!authenticated) {
    return (
      <div className="relife-canvas min-h-screen text-[#F8FAFC]">
        <header className="glass-header sticky top-0 z-30">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
            <div className="flex items-center gap-3">
              <img
                src="/relife-logo.png"
                alt="ReLife"
                className="h-9 w-9 rounded-xl border border-white/15 bg-black object-cover"
              />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-bold tracking-[0.12em] text-white">RELIFE</h1>
                  {appVersion && (
                    <span className="whitespace-nowrap rounded-full border border-[#22C55E]/35 bg-[#22C55E]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#86EFAC]">
                      v{appVersion}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#94A3B8]">Android Cloner &amp; Auto-Rejoiner</p>
              </div>
            </div>
            {config.clonerApkUrl && (
              <a
                href={config.clonerApkUrl}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-[#22C55E]/60 hover:bg-[#22C55E]/10"
              >
                <Download className="h-3.5 w-3.5 text-[#22C55E]" />
                Download APK
              </a>
            )}
          </div>
        </header>

        <main className="mx-auto flex max-w-6xl flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
          {bannerErr && (
            <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
              {bannerErr}
            </div>
          )}

          {state?.oauthConfigured === false && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 text-sm text-amber-200">
              <strong>Setup needed on Netlify:</strong> Add <code className="font-mono">DISCORD_CLIENT_ID</code>,{' '}
              <code className="font-mono">DISCORD_CLIENT_SECRET</code>,{' '}
              <code className="font-mono">OWNER_DISCORD_IDS</code>, and{' '}
              <code className="font-mono">LICENSE_PRIVATE_KEY</code> in Netlify Site Environment Variables.
            </div>
          )}

          <section className="grid items-center gap-8 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#22C55E]/35 bg-[#22C55E]/10 px-3 py-1 text-xs font-medium text-[#86EFAC]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                  Instant Discord Auto-Key
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-xs font-medium text-[#CBD5E1]">
                  <Lock className="h-3 w-3 text-[#94A3B8]" />
                  Strict 1-HWID Lock
                </span>
              </div>

              <div className="space-y-3">
                <h2 className="text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl">
                  Keep every clone online.
                  <span className="block text-[#94A3B8]">Locked to your device.</span>
                </h2>
                <p className="max-w-xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
                  Sign in with Discord to receive your personal ReLife license key instantly. Clone up to 9 Roblox
                  instances, auto-rejoin crashes and freezes, and push silent in-place updates directly from Google Drive.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="/api/auth-discord"
                  className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-[#22C55E] px-6 py-3.5 text-sm font-bold text-[#04060A] shadow-[0_0_32px_rgba(34,197,94,0.28)] transition hover:bg-[#16A34A] focus:outline-none focus:ring-2 focus:ring-white"
                >
                  <DiscordIcon className="h-4 w-4" />
                  Continue with Discord
                  <ArrowUpRight className="h-4 w-4" />
                </a>
                {config.clonerApkUrl && (
                  <a
                    href={config.clonerApkUrl}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-5 py-3.5 text-sm font-semibold text-white transition hover:border-white/35 hover:bg-white/[0.06]"
                  >
                    <Download className="h-4 w-4 text-[#22C55E]" />
                    Download APK{appVersion ? ` • v${appVersion}` : ''}
                  </a>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relife-card overflow-hidden rounded-2xl p-5 sm:p-6">
                <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <img src="/relife-logo.png" alt="" className="h-7 w-7 rounded-lg border border-white/15" />
                    <div>
                      <div className="font-mono text-xs font-bold tracking-wider text-white">LICENSE VAULT</div>
                      <div className="text-[10.5px] text-[#64748B]">Preview • Hardware Attested</div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/15 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#86EFAC]">
                    <ShieldCheck className="h-3 w-3" />
                    ACTIVE
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  <div className="relife-subcard rounded-xl p-3.5">
                    <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#64748B]">
                      Auto-Issued Key
                    </div>
                    <div className="mt-1.5 font-mono text-base font-bold tracking-wider text-[#22C55E]">
                      DC-9F4A-2C8E-7B10
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <MiniSpec icon={<Cpu className="h-3.5 w-3.5 text-[#86EFAC]" />} label="Binding" value="1 HWID Only" />
                    <MiniSpec icon={<Zap className="h-3.5 w-3.5 text-sky-400" />} label="Updates" value="Silent OTA" />
                  </div>

                  <div className="relife-subcard flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs">
                    <span className="text-[#94A3B8]">Anti-HWID-Changer Guard</span>
                    <span className="font-mono font-semibold text-white">ENABLED</span>
                  </div>
                  <div className="relife-subcard flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs">
                    <span className="text-[#94A3B8]">In-Place Clone Updater</span>
                    <span className="font-mono font-semibold text-[#86EFAC]">NO DATA LOSS</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-3">
            <FeatureBox
              step="01"
              icon={<KeyRound className="h-5 w-5 text-[#22C55E]" />}
              title="Instant Auto-Issued Key"
              desc="No waiting or tickets. Your first Discord login provisions a personal DC-XXXX key immediately."
            />
            <FeatureBox
              step="02"
              icon={<Lock className="h-5 w-5 text-sky-400" />}
              title="Strict 1-HWID Hardware Lock"
              desc="Android Keystore ECDSA + Widevine DRM + CPU profile hashes permanently tie each key to 1 physical device."
            />
            <FeatureBox
              step="03"
              icon={<ShieldAlert className="h-5 w-5 text-amber-400" />}
              title="Anti-Spoof & Silent Updates"
              desc="Blocks HWID changers automatically while pushing seamless rooted updates straight to your clones."
            />
          </section>
        </main>
      </div>
    );
  }

  const avatarUrl =
    user?.avatar && user?.id
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
      : null;

  return (
    <div className="relife-canvas min-h-screen text-[#F8FAFC]">
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/relife-logo.png"
              alt="ReLife"
              className="h-9 w-9 rounded-xl border border-white/15 bg-black object-cover"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-[0.12em] text-white">RELIFE</h1>
                {appVersion && (
                  <span className="whitespace-nowrap rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CBD5E1]">
                    v{appVersion}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#94A3B8]">Client License Console</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-white/10 bg-black/70 p-0.5">
              <button
                type="button"
                onClick={() => setTab('license')}
                aria-pressed={tab === 'license'}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === 'license' ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                My Key
              </button>
              <button
                type="button"
                onClick={() => setTab('notifications')}
                aria-pressed={tab === 'notifications'}
                className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === 'notifications' ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                Notifications
                {(license?.notifications || []).some((n) => n.type === 'delta_key_needed' && !n.resolved) && (
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                )}
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  aria-pressed={tab === 'admin'}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    tab === 'admin' ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Crown className="h-3.5 w-3.5" />
                  Owner Admin
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
              ) : (
                <div className="h-5 w-5 rounded-full bg-white/10" />
              )}
              <span className="max-w-[140px] truncate text-xs font-medium text-white">
                {user?.globalName || user?.username}
              </span>
              {isOwner && (
                <span className="whitespace-nowrap rounded-md bg-[#22C55E]/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[#86EFAC]">
                  OWNER
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={logout}
              aria-label="Log out"
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#EF4444]/60 hover:bg-[#EF4444]/10 hover:text-[#FCA5A5]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
        {config.announcement && (
          <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
            {config.announcement}
          </div>
        )}

        {state?.newlyProvisioned && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#22C55E]/40 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Welcome to ReLife — your personal license key has been automatically generated and bound to your Discord.
          </div>
        )}

        {bannerErr && (
          <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
            {bannerErr}
          </div>
        )}

        {bannerMsg && (
          <div className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC]">
            {bannerMsg}
          </div>
        )}

        {tab === 'admin' && isOwner ? (
          <AdminPanel />
        ) : tab === 'notifications' ? (
          <NotificationsPanel
            license={license}
            onRefresh={fetchSession}
            onUpdated={(nextLicense) =>
              setState((prev) => (prev ? { ...prev, license: nextLicense } : prev))
            }
          />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard
                label="Key Status"
                value={(license?.status || 'active').toUpperCase()}
                tone={license?.status === 'banned' ? 'danger' : 'success'}
              />
              <KpiCard
                label="Plan & Limit"
                value={`${(license?.tier || 'starter').toUpperCase()} • ${license?.maxClones || 0}`}
              />
              <KpiCard
                label="Hardware Lock"
                value={license?.hwidBound ? 'BOUND (1/1)' : 'READY (0/1)'}
                tone={license?.hwidBound ? 'success' : 'info'}
              />
              <KpiCard
                label="Spoofs Blocked"
                value={String(license?.spoofAttempts || 0)}
                tone={(license?.spoofAttempts || 0) > 0 ? 'warn' : 'default'}
              />
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="space-y-5 lg:col-span-2">
                <div className="relife-card rounded-2xl p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#94A3B8]">
                      Your Personal License Key
                    </p>
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-sky-300">
                      <Lock className="h-3 w-3" />
                      1 HWID STRICT
                    </span>
                  </div>

                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <code className="relife-subcard min-w-0 flex-1 truncate rounded-xl px-4 py-3 font-mono text-lg font-bold tracking-[0.12em] text-[#22C55E] sm:text-xl">
                      {showKey ? license?.key : 'DC-••••-••••-••••'}
                    </code>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Hide license key' : 'Reveal license key'}
                        className="cursor-pointer rounded-xl border border-white/12 bg-white/[0.03] p-3 text-[#94A3B8] transition hover:border-white/30 hover:text-white"
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={copyKey}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] sm:flex-none"
                      >
                        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {copied ? 'Copied' : 'Copy Key'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <div className="relife-subcard rounded-xl p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                        <Smartphone className="h-4 w-4 text-sky-400" />
                        Bound Device (1 Max)
                      </div>
                      {license?.hwidBound ? (
                        <div className="mt-2.5 space-y-1 text-xs">
                          <div className="font-semibold text-[#86EFAC]">{license.boundDeviceLabel}</div>
                          <div className="font-mono text-[11px] text-[#94A3B8]">{license.hwidPreview}</div>
                          <div className="text-[11px] text-[#64748B]">
                            Locked {new Date(license.boundAt).toLocaleString()}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2.5 text-xs leading-relaxed text-[#94A3B8]">
                          Open ReLife on your phone and paste this key to permanently bind your 1 physical HWID.
                        </div>
                      )}
                    </div>

                    <div className="relife-subcard rounded-xl p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                        <ShieldAlert className="h-4 w-4 text-amber-400" />
                        Anti-HWID-Changer Guard
                      </div>
                      <div className="mt-2.5 space-y-1 text-xs text-[#94A3B8]">
                        <div>
                          Last check-in:{' '}
                          <span className="font-medium text-white">
                            {license?.lastSeenAt ? new Date(license.lastSeenAt).toLocaleString() : 'Never'}
                          </span>
                        </div>
                        <div className="text-[11px] leading-relaxed text-[#64748B]">
                          Self-service HWID reset is locked to prevent sharing. Clean reinstalls on the same device work automatically.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <form onSubmit={saveWebhook} className="relife-card rounded-2xl p-5 sm:p-6">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]">
                      <Webhook className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Discord Webhook Sync</h3>
                      <p className="text-xs text-[#94A3B8]">Auto-syncs into ReLife for crash, rejoin &amp; status alerts.</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="url"
                      value={webhookInput}
                      onChange={(e) => setWebhookInput(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/..."
                      className="relife-subcard min-w-0 flex-1 rounded-xl px-3.5 py-2.5 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#22C55E]/70 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingWebhook}
                      className="cursor-pointer whitespace-nowrap rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#E2E8F0] disabled:opacity-50"
                    >
                      {savingWebhook ? 'Saving...' : 'Save Webhook'}
                    </button>
                  </div>
                </form>
              </div>

              <div className="space-y-5">
                <div className="relife-card rounded-2xl p-5 sm:p-6">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Download className="h-4 w-4 text-[#22C55E]" />
                      Get ReLife App
                    </h3>
                    {appVersion && (
                      <span className="rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#CBD5E1]">
                        v{appVersion}
                      </span>
                    )}
                  </div>

                  <ol className="mt-4 space-y-3 text-xs leading-relaxed text-[#94A3B8]">
                    {[
                      'Download and install the ReLife APK.',
                      'Copy your Discord-issued key on the left.',
                      'Paste it inside ReLife to bind your device.',
                      'Use Cloner, Rejoiner & Configure tabs anytime.',
                    ].map((txt, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/12 bg-white/[0.04] font-mono text-[10px] font-bold text-[#86EFAC]">
                          {i + 1}
                        </span>
                        <span>{txt}</span>
                      </li>
                    ))}
                  </ol>

                  {config.clonerApkUrl && (
                    <a
                      href={config.clonerApkUrl}
                      className="mt-5 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-4 py-3 text-xs font-bold text-[#04060A] shadow-[0_0_24px_rgba(34,197,94,0.22)] transition hover:bg-[#16A34A]"
                    >
                      <Download className="h-4 w-4" />
                      Download ReLife APK
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function DiscordIcon({ className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

function MiniSpec({ icon, label, value }) {
  return (
    <div className="relife-subcard rounded-xl p-3">
      <div className="flex items-center gap-1.5 text-[10.5px] text-[#64748B]">
        {icon}
        {label}
      </div>
      <div className="mt-1 font-mono text-xs font-bold text-white">{value}</div>
    </div>
  );
}

function KpiCard({ label, value, tone = 'default' }) {
  const color =
    tone === 'success'
      ? 'text-[#86EFAC]'
      : tone === 'danger'
        ? 'text-[#FCA5A5]'
        : tone === 'warn'
          ? 'text-amber-300'
          : tone === 'info'
            ? 'text-sky-300'
            : 'text-white';
  return (
    <div className="relife-card rounded-2xl p-4">
      <div className="text-[11px] font-medium text-[#94A3B8]">{label}</div>
      <div className={`mt-1.5 truncate font-mono text-base font-bold sm:text-lg ${color}`}>{value}</div>
    </div>
  );
}

function FeatureBox({ step, icon, title, desc }) {
  return (
    <div className="relife-card rounded-2xl p-5 transition hover:border-white/20">
      <div className="flex items-center justify-between">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04]">
          {icon}
        </div>
        <span className="font-mono text-xs font-bold text-[#475569]">{step}</span>
      </div>
      <h3 className="mt-4 text-sm font-bold text-white">{title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">{desc}</p>
    </div>
  );
}
