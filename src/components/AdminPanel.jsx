import { useEffect, useState } from 'react';
import {
  ShieldAlert,
  KeyRound,
  Smartphone,
  Ban,
  CheckCircle2,
  RotateCcw,
  Trash2,
  Plus,
  Save,
  Search,
  Copy,
  Check,
  Rocket,
  Bot,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { formatCountdown, formatDurationLabel } from '../lib/timeUtils.js';

function compareSemver(a, b) {
  const pa = String(a || '').match(/\d+/g)?.map(Number) || [];
  const pb = String(b || '').match(/\d+/g)?.map(Number) || [];
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

export default function AdminPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [adminTab, setAdminTab] = useState('keys');
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [newLabel, setNewLabel] = useState('');
  const [newTier, setNewTier] = useState('pro');
  const [newMaxClones, setNewMaxClones] = useState(9);
  const [newDays, setNewDays] = useState(30);

  const [driveUrl, setDriveUrl] = useState('');
  const [apkUrl, setApkUrl] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [latestAppVersion, setLatestAppVersion] = useState('');
  const [minAppVersion, setMinAppVersion] = useState('');
  const [updateNotes, setUpdateNotes] = useState('');
  const [forceUpdate, setForceUpdate] = useState(false);

  async function loadAdmin(forceRefresh = false) {
    setLoading(true);
    setErr('');
    try {
      const res = await fetch(`/api/admin${forceRefresh ? '?refresh=1' : ''}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to load admin data');
      setData(json);
      setDriveUrl(json.config?.deltaDriveUrl || '');
      setApkUrl(json.config?.clonerApkUrl || '');
      setAnnouncement(json.config?.announcement || '');
      const savedVer = json.config?.latestAppVersion || '';
      const ghVer = json.githubLatestVersion || '';
      const autoVer =
        ghVer && (!savedVer || compareSemver(ghVer, savedVer) > 0) ? ghVer : savedVer || ghVer;
      setLatestAppVersion(autoVer);
      setMinAppVersion(json.config?.minAppVersion || '');
      setUpdateNotes(json.config?.updateNotes || '');
      setForceUpdate(Boolean(json.config?.forceUpdate));
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmin();
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  async function postAdmin(payload, msg) {
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || json.message || 'Action failed');
      setNotice(msg || 'Updated');
      await loadAdmin();
    } catch (e) {
      setErr(e.message);
    }
  }

  function copyText(text) {
    navigator.clipboard.writeText(text);
    setCopiedKey(text);
    setTimeout(() => setCopiedKey(''), 1800);
  }

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-6 text-sm text-[#94A3B8]">
        Loading owner console...
      </div>
    );
  }

  const keys = (data?.keys || []).filter((k) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      k.key.toLowerCase().includes(q) ||
      (k.ownerUsername || '').toLowerCase().includes(q) ||
      (k.ownerDiscordId || '').toLowerCase().includes(q) ||
      (k.boundDeviceLabel || '').toLowerCase().includes(q)
    );
  });

  const stats = data?.stats || { totalKeys: 0, boundDevices: 0, blockedSpoofs: 0, bannedKeys: 0 };
  const updateEpoch = data?.config?.updateEpoch || 0;
  const savedAppVersion = data?.config?.latestAppVersion || '';
  const githubLatestVersion = data?.githubLatestVersion || '';
  const hasNewerGithubVersion = Boolean(
    data?.hasNewerGithubVersion ||
      (githubLatestVersion && (!savedAppVersion || compareSemver(githubLatestVersion, savedAppVersion) > 0))
  );
  const activeDevices = (data?.keys || []).filter((k) => k.hwidBound && k.telemetry);

  return (
    <div className="space-y-4">
      {err && (
        <div className="rounded-lg border border-[#EF4444]/60 bg-[#EF4444]/10 px-4 py-2.5 text-sm text-[#FCA5A5]">
          {err}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-[#22C55E]/60 bg-[#22C55E]/10 px-4 py-2.5 text-sm text-[#86EFAC]">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<KeyRound className="h-4 w-4 text-[#22C55E]" />} label="Total Keys" value={stats.totalKeys} />
        <StatCard icon={<Smartphone className="h-4 w-4 text-sky-400" />} label="1-HWID Bound" value={stats.boundDevices} />
        <StatCard icon={<ShieldAlert className="h-4 w-4 text-amber-400" />} label="Spoofs Blocked" value={stats.blockedSpoofs} />
        <StatCard icon={<Ban className="h-4 w-4 text-[#EF4444]" />} label="Banned Keys" value={stats.bannedKeys} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0E15] p-2">
        <div className="flex flex-wrap gap-1.5">
          <TabPill
            active={adminTab === 'keys'}
            onClick={() => setAdminTab('keys')}
            icon={<KeyRound className="h-3.5 w-3.5" />}
            label={`Keys & HWIDs (${data?.keys?.length || 0})`}
          />
          <TabPill
            active={adminTab === 'updates'}
            onClick={() => setAdminTab('updates')}
            icon={<Rocket className="h-3.5 w-3.5" />}
            label={
              hasNewerGithubVersion
                ? `Update All (v${githubLatestVersion} New!)`
                : `Update All (OTA #${updateEpoch})`
            }
          />
          <TabPill
            active={adminTab === 'bot'}
            onClick={() => setAdminTab('bot')}
            icon={<Bot className="h-3.5 w-3.5" />}
            label="Bot Connection"
          />
        </div>
        <button
          type="button"
          onClick={() => loadAdmin(true)}
          aria-label="Refresh admin data"
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#04070C] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#22C55E] hover:text-[#F8FAFC]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#22C55E]' : ''}`} />
          Refresh
        </button>
      </div>

      {adminTab === 'updates' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 rounded-xl border border-white/10 bg-[#0A0E15] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-[#F8FAFC]">
                  <Rocket className="h-4 w-4 text-[#22C55E]" />
                  Push Update All (ReLife OTA)
                </h3>
                <p className="mt-0.5 text-xs text-[#94A3B8]">
                  Every connected ReLife phone detects the new version/signal automatically and downloads &amp; installs silently.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {githubLatestVersion && (
                  <button
                    type="button"
                    onClick={() => setLatestAppVersion(githubLatestVersion)}
                    className={`cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                      hasNewerGithubVersion
                        ? 'border-[#22C55E]/50 bg-[#22C55E]/15 text-[#86EFAC] hover:bg-[#22C55E]/25'
                        : 'border-sky-400/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                    }`}
                  >
                    {hasNewerGithubVersion
                      ? `New on GitHub: v${githubLatestVersion}${savedAppVersion ? ` (live v${savedAppVersion})` : ''}`
                      : `GitHub Latest: v${githubLatestVersion}`}
                  </button>
                )}
                <span className="whitespace-nowrap rounded-full bg-[#22C55E]/15 px-2.5 py-1 font-mono text-xs font-semibold text-[#86EFAC]">
                  Signal #{updateEpoch}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#94A3B8]">Latest ReLife App Version</label>
                  {githubLatestVersion && latestAppVersion !== githubLatestVersion && (
                    <button
                      type="button"
                      onClick={() => setLatestAppVersion(githubLatestVersion)}
                      className="cursor-pointer text-[11px] font-semibold text-sky-300 hover:text-sky-200"
                    >
                      Use v{githubLatestVersion}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={latestAppVersion}
                  onChange={(e) => setLatestAppVersion(e.target.value)}
                  placeholder={githubLatestVersion || 'Auto from GitHub'}
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Min Required Version (Optional)</label>
                <input
                  type="text"
                  value={minAppVersion}
                  onChange={(e) => setMinAppVersion(e.target.value)}
                  placeholder="1.0.0"
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#94A3B8]">
                ReLife APK Download URL (GitHub Release, Direct .apk, or Google Drive link)
              </label>
              <input
                type="url"
                value={apkUrl}
                onChange={(e) => setApkUrl(e.target.value)}
                placeholder="https://github.com/Zymart/Rejoiner-App/releases/download/latest/DeltaCloner.apk"
                className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#94A3B8]">
                Delta Executor Google Drive Folder URL (Auto-synced to all phones)
              </label>
              <input
                type="url"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/..."
                className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Changelog / Update Notes</label>
                <input
                  type="text"
                  value={updateNotes}
                  onChange={(e) => setUpdateNotes(e.target.value)}
                  placeholder="Faster cloner, new Delta fix..."
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#94A3B8]">Dashboard Banner Notice</label>
                <input
                  type="text"
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  placeholder="Optional banner message..."
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-white/10 bg-[#04070C] px-3.5 py-2.5 text-xs text-[#F8FAFC]">
              <input
                type="checkbox"
                checked={forceUpdate}
                onChange={(e) => setForceUpdate(e.target.checked)}
                className="h-4 w-4 accent-[#22C55E]"
              />
              Force Update (require users on older versions to update before using ReLife)
            </label>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() =>
                  postAdmin(
                    {
                      action: 'pushUpdateAll',
                      clonerApkUrl: apkUrl,
                      deltaDriveUrl: driveUrl,
                      announcement,
                      latestAppVersion,
                      minAppVersion,
                      updateNotes,
                      forceUpdate,
                    },
                    `Pushed Update All signal (#${updateEpoch + 1}) to all connected ReLife devices!`
                  )
                }
                className="flex cursor-pointer items-center gap-2 rounded-lg bg-[#22C55E] px-5 py-2.5 text-xs font-bold text-[#0F172A] transition hover:opacity-90"
              >
                <Rocket className="h-4 w-4" />
                Push Update All to Every Device
              </button>
              <button
                type="button"
                onClick={() =>
                  postAdmin(
                    {
                      action: 'updateConfig',
                      clonerApkUrl: apkUrl,
                      deltaDriveUrl: driveUrl,
                      announcement,
                      latestAppVersion,
                      minAppVersion,
                      updateNotes,
                      forceUpdate,
                    },
                    'Saved config without incrementing force-reinstall signal.'
                  )
                }
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-[#04070C] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] transition hover:border-[#22C55E]"
              >
                <Save className="h-4 w-4 text-[#22C55E]" />
                Save Config Only
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-5">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">
              Connected Device Versions ({activeDevices.length})
            </h3>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Devices check in on launch &amp; activation with their installed ReLife version.
            </p>
            <div className="mt-3 space-y-2">
              {activeDevices.length === 0 && (
                <div className="rounded-lg border border-white/8 bg-[#04070C] p-4 text-xs text-[#94A3B8]">
                  No devices have reported telemetry yet.
                </div>
              )}
              {activeDevices.map((k) => (
                <div
                  key={k.key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#04070C] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#F8FAFC]">{k.boundDeviceLabel}</div>
                    <div className="truncate text-[#94A3B8]">{k.ownerGlobalName || k.ownerUsername}</div>
                  </div>
                  <span className="shrink-0 whitespace-nowrap rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#86EFAC]">
                    v{k.telemetry?.appVersion || '1.0.0'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {adminTab === 'bot' && (
        <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-5 space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#F8FAFC]">
            <Bot className="h-4 w-4 text-[#22C55E]" />
            App &lt;-&gt; Website &lt;-&gt; ReLife Discord Bot Architecture
          </h3>
          <p className="text-xs leading-relaxed text-[#94A3B8]">
            The <strong>ReLife APK</strong> talks directly to this <strong>Netlify Website</strong>{' '}
            (<code className="font-mono text-[#F8FAFC]">https://relife-app.netlify.app</code>) for account login + 2FA,
            Strict 1-HWID checks, Drive links, and Update All OTA pushes.
          </p>
          <div className="rounded-lg border border-white/10 bg-[#04070C] p-4 text-xs text-[#94A3B8] space-y-2">
            <div className="font-semibold text-[#F8FAFC]">Bot API Secret Integration</div>
            <div>
              Set <code className="font-mono text-[#86EFAC]">ADMIN_API_SECRET</code> in Netlify Environment Variables, then
              send <code className="font-mono text-[#F8FAFC]">POST https://relife-app.netlify.app/api/admin</code> with
              header <code className="font-mono text-[#F8FAFC]">x-admin-secret</code>.
            </div>
          </div>
        </div>
      )}

      {adminTab === 'keys' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                <Plus className="h-4 w-4 text-[#22C55E]" />
                Generate Custom Key
              </h3>
              <span className="text-[11px] text-sky-300">
                Timer only starts when the client first activates the key in the ReLife app.
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-5 items-end">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Buyer Label / Discord Tag</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Buyer name / Discord tag"
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Plan Tier</label>
                <select
                  value={newTier}
                  onChange={(e) => setNewTier(e.target.value)}
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="starter">Starter</option>
                  <option value="pro">Pro</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Max Clones</label>
                  <input
                    type="number"
                    min={1}
                    max={9}
                    value={newMaxClones}
                    onChange={(e) => setNewMaxClones(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Timer (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={newDays}
                    onChange={(e) => setNewDays(Number(e.target.value))}
                    placeholder="0 = Lifetime"
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  postAdmin(
                    {
                      action: 'createKey',
                      label: newLabel || 'Customer Key',
                      tier: newTier,
                      maxClones: newMaxClones,
                      daysValid: newDays,
                    },
                    `Created 1-HWID key (${formatDurationLabel(newDays)} — starts on first app activation).`
                  )
                }
                className="cursor-pointer rounded-lg bg-[#22C55E] px-4 py-2 text-sm font-semibold text-[#0F172A] transition hover:opacity-90"
              >
                Create Key
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">All Issued Keys ({keys.length})</h3>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search key, Discord user, device..."
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] py-1.5 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {keys.length === 0 && (
                <div className="rounded-lg border border-white/8 bg-[#04070C] p-6 text-center text-sm text-[#94A3B8]">
                  No matching license keys found.
                </div>
              )}
              {keys.map((k) => {
                const cd = k.expiresAt ? formatCountdown(k.expiresAt, nowMs) : null;
                return (
                  <div
                    key={k.key}
                    className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#04070C] p-3.5 md:flex-row md:items-center md:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#F8FAFC]">{k.key}</span>
                        <button
                          type="button"
                          onClick={() => copyText(k.key)}
                          aria-label={`Copy key ${k.key}`}
                          className="cursor-pointer rounded border border-white/15 p-1 text-[#94A3B8] transition hover:border-[#22C55E] hover:text-[#22C55E]"
                        >
                          {copiedKey === k.key ? (
                            <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            k.status === 'banned'
                              ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                              : k.status === 'pending_delivery'
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-[#22C55E]/15 text-[#86EFAC]'
                          }`}
                        >
                          {k.status}
                        </span>
                        <span className="whitespace-nowrap rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium uppercase text-[#F8FAFC]">
                          {k.tier} • {k.maxClones} clones
                        </span>

                        {/* Live Subscription Timer Badge */}
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                            cd?.expired
                              ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                              : cd?.urgent
                                ? 'bg-amber-500/15 text-amber-300'
                                : k.firstActivatedAt && k.expiresAt
                                  ? 'bg-[#22C55E]/15 text-[#86EFAC]'
                                  : 'bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          <Timer className="h-3 w-3" />
                          {k.firstActivatedAt && k.expiresAt
                            ? cd.expired
                              ? 'EXPIRED'
                              : `${cd.label} left`
                            : Number(k.durationDays || 0) > 0
                              ? `Starts on first use (${k.durationDays}d)`
                              : 'Lifetime'}
                        </span>

                        {k.spoofAttempts > 0 && (
                          <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            {k.spoofAttempts} spoof blocked
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                        <span>
                          User: {k.ownerGlobalName || k.ownerUsername} ({k.ownerDiscordId})
                        </span>
                        <span>
                          HWID:{' '}
                          {k.hwidBound ? (
                            <span className="text-[#86EFAC]">
                              {k.boundDeviceLabel} ({k.hwidPreview})
                            </span>
                          ) : (
                            <span className="text-sky-300">Unbound (1-device slot ready)</span>
                          )}
                        </span>
                        {k.lastSpoofReason && <span className="text-amber-300">Alert: {k.lastSpoofReason}</span>}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          postAdmin(
                            {
                              action: 'updateKey',
                              key: k.key,
                              tier: k.tier === 'pro' ? 'starter' : 'pro',
                              maxClones: k.tier === 'pro' ? 4 : 9,
                            },
                            `Updated ${k.key} tier.`
                          )
                        }
                        className="cursor-pointer whitespace-nowrap rounded-lg border border-white/15 bg-[#0A0E15] px-2.5 py-1.5 text-xs font-medium text-[#F8FAFC] transition hover:border-[#22C55E]"
                      >
                        {k.tier === 'pro' ? 'Set Starter (4)' : 'Upgrade Pro (9)'}
                      </button>
                      {k.hwidBound && (
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin({ action: 'resetHwid', key: k.key }, `Cleared 1-HWID lock on ${k.key}.`)
                          }
                          className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-white/15 bg-[#0A0E15] px-2.5 py-1.5 text-xs font-medium text-sky-300 transition hover:border-sky-400"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reset HWID
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          postAdmin(
                            {
                              action: 'updateKey',
                              key: k.key,
                              status: k.status === 'banned' ? 'active' : 'banned',
                            },
                            k.status === 'banned' ? `Unbanned ${k.key}.` : `Banned ${k.key}.`
                          )
                        }
                        className={`flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                          k.status === 'banned'
                            ? 'border-[#22C55E]/60 bg-[#22C55E]/10 text-[#86EFAC]'
                            : 'border-[#EF4444]/60 bg-[#EF4444]/10 text-[#FCA5A5]'
                        }`}
                      >
                        {k.status === 'banned' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                        {k.status === 'banned' ? 'Unban' : 'Ban'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete key ${k.key}`}
                        onClick={() => postAdmin({ action: 'deleteKey', key: k.key }, `Deleted ${k.key}.`)}
                        className="cursor-pointer rounded-lg border border-white/15 bg-[#0A0E15] p-1.5 text-[#94A3B8] transition hover:border-[#EF4444] hover:text-[#EF4444]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TabPill({ active, onClick, icon, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
        active ? 'bg-[#22C55E] text-[#0F172A]' : 'text-[#94A3B8] hover:bg-[#04070C]/60 hover:text-[#F8FAFC]'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function StatCard({ icon, label, value }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-3.5">
      <div className="flex items-center justify-between text-xs text-[#94A3B8]">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 font-mono text-2xl font-bold text-[#F8FAFC]">{value}</div>
    </div>
  );
}
