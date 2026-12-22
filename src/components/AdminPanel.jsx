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
  Sliders,
  Users,
  Crown,
  Unlock,
  Clock,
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
  const [adminTab, setAdminTab] = useState('keys'); // keys | controls | users | updates | bot
  const [query, setQuery] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Key generator state
  const [newLabel, setNewLabel] = useState('');
  const [newTier, setNewTier] = useState('pro');
  const [newMaxClones, setNewMaxClones] = useState(9);
  const [newDays, setNewDays] = useState(30);
  const [newQty, setNewQty] = useState(1);
  const [justCreatedKeys, setJustCreatedKeys] = useState([]);
  const [keyFilter, setKeyFilter] = useState('all');

  // Time extend / edit state
  const [bulkDays, setBulkDays] = useState(1);
  const [editingTimeKey, setEditingTimeKey] = useState('');
  const [customTimeDays, setCustomTimeDays] = useState(7);

  // OTA / Drive config state
  const [driveUrl, setDriveUrl] = useState('');
  const [apkUrl, setApkUrl] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [latestAppVersion, setLatestAppVersion] = useState('');
  const [minAppVersion, setMinAppVersion] = useState('');
  const [updateNotes, setUpdateNotes] = useState('');
  const [forceUpdate, setForceUpdate] = useState(false);

  // Owner-only Site & App Controls state
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [storeOpen, setStoreOpen] = useState(true);
  const [registrationsOpen, setRegistrationsOpen] = useState(true);
  const [supportDiscordUrl, setSupportDiscordUrl] = useState('');
  const [appKillSwitch, setAppKillSwitch] = useState(false);
  const [appKillMessage, setAppKillMessage] = useState('');
  const [appBroadcastBanner, setAppBroadcastBanner] = useState('');
  const [appGlobalMaxClones, setAppGlobalMaxClones] = useState(9);
  const [appAllowCustomScripts, setAppAllowCustomScripts] = useState(true);
  const [appRejoinIntervalSec, setAppRejoinIntervalSec] = useState(15);
  const [appFreezeTimeoutSec, setAppFreezeTimeoutSec] = useState(45);
  const [newCoOwnerId, setNewCoOwnerId] = useState('');

  async function loadAdmin(forceRefresh = false) {
    setLoading(true);
    setErr('');
    try {
      const res = await fetch(`/api/admin${forceRefresh ? '?refresh=1' : ''}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to load owner console');
      setData(json);
      const c = json.config || {};
      setDriveUrl(c.deltaDriveUrl || '');
      setApkUrl(c.clonerApkUrl || '');
      setAnnouncement(c.announcement || '');
      const savedVer = c.latestAppVersion || '';
      const ghVer = json.githubLatestVersion || '';
      const autoVer =
        ghVer && (!savedVer || compareSemver(ghVer, savedVer) > 0) ? ghVer : savedVer || ghVer;
      setLatestAppVersion(autoVer);
      setMinAppVersion(c.minAppVersion || '');
      setUpdateNotes(c.updateNotes || '');
      setForceUpdate(Boolean(c.forceUpdate));

      // Owner controls
      setMaintenanceMode(Boolean(c.maintenanceMode));
      setMaintenanceMessage(c.maintenanceMessage || '');
      setStoreOpen(c.storeOpen !== false);
      setRegistrationsOpen(c.registrationsOpen !== false);
      setSupportDiscordUrl(c.supportDiscordUrl || '');
      setAppKillSwitch(Boolean(c.appKillSwitch));
      setAppKillMessage(c.appKillMessage || '');
      setAppBroadcastBanner(c.appBroadcastBanner || '');
      setAppGlobalMaxClones(Number(c.appGlobalMaxClones || 9));
      setAppAllowCustomScripts(c.appAllowCustomScripts !== false);
      setAppRejoinIntervalSec(Number(c.appRejoinIntervalSec || 15));
      setAppFreezeTimeoutSec(Number(c.appFreezeTimeoutSec || 45));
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
      if (payload.action === 'createKey' && Array.isArray(json.licenses)) {
        setJustCreatedKeys(json.licenses.map((x) => x.key));
      }
      if (payload.action === 'extendAllKeys') {
        setNotice(`Extended ${json.updated || 0} active key(s) by ${payload.days > 0 ? `+${payload.days}` : payload.days} day(s)!`);
      } else {
        setNotice(msg || 'Updated');
      }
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
    if (keyFilter === 'unclaimed' && k.isRedeemed) return false;
    if (keyFilter === 'redeemed' && !k.isRedeemed) return false;
    if (keyFilter === 'bound' && !k.hwidBound) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      k.key.toLowerCase().includes(q) ||
      (k.label || '').toLowerCase().includes(q) ||
      (k.ownerUsername || '').toLowerCase().includes(q) ||
      (k.ownerDiscordId || '').toLowerCase().includes(q) ||
      (k.boundDeviceLabel || '').toLowerCase().includes(q)
    );
  });

  const users = (data?.users || []).filter((u) => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.email || '').toLowerCase().includes(q) ||
      (u.discordUsername || '').toLowerCase().includes(q) ||
      (u.discordGlobalName || '').toLowerCase().includes(q) ||
      (u.discordId || '').toLowerCase().includes(q)
    );
  });

  const stats = data?.stats || {
    totalKeys: 0,
    unclaimedKeys: 0,
    boundDevices: 0,
    blockedSpoofs: 0,
    bannedKeys: 0,
    totalUsers: 0,
  };
  const updateEpoch = data?.config?.updateEpoch || 0;
  const savedAppVersion = data?.config?.latestAppVersion || '';
  const githubLatestVersion = data?.githubLatestVersion || '';
  const hasNewerGithubVersion = Boolean(
    data?.hasNewerGithubVersion ||
      (githubLatestVersion && (!savedAppVersion || compareSemver(githubLatestVersion, savedAppVersion) > 0))
  );
  const activeDevices = (data?.keys || []).filter((k) => k.hwidBound && k.telemetry);
  const extraOwners = data?.config?.extraOwnerDiscordIds || [];
  const rootOwnerIds = data?.rootOwnerIds || [];
  const isRootOwner = Boolean(data?.isRootOwner);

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
        <StatCard icon={<KeyRound className="h-4 w-4 text-[#22C55E]" />} label="Total / Unclaimed Keys" value={`${stats.totalKeys} / ${stats.unclaimedKeys || 0}`} />
        <StatCard icon={<Smartphone className="h-4 w-4 text-sky-400" />} label="Bound Devices" value={stats.boundDevices} />
        <StatCard icon={<Users className="h-4 w-4 text-emerald-300" />} label="Registered Users" value={stats.totalUsers || 0} />
        <StatCard icon={<ShieldAlert className="h-4 w-4 text-amber-400" />} label="Spoofs Blocked" value={stats.blockedSpoofs} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0E15] p-2">
        <div className="flex flex-wrap gap-1.5">
          <TabPill
            active={adminTab === 'keys'}
            onClick={() => setAdminTab('keys')}
            icon={<KeyRound className="h-3.5 w-3.5" />}
            label={`Keys & Time (${data?.keys?.length || 0})`}
          />
          <TabPill
            active={adminTab === 'controls'}
            onClick={() => setAdminTab('controls')}
            icon={<Sliders className="h-3.5 w-3.5" />}
            label="Site & App Controls"
          />
          <TabPill
            active={adminTab === 'users'}
            onClick={() => setAdminTab('users')}
            icon={<Users className="h-3.5 w-3.5" />}
            label={`Users (${data?.users?.length || 0})`}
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
            label="Bot API"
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

      {/* OWNER-ONLY SITE & APP CONTROLS */}
      {adminTab === 'controls' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Website Governance */}
            <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Crown className="h-4 w-4 text-[#22C55E]" />
                <h3 className="text-sm font-bold text-[#F8FAFC]">Website Controls (Owner Only)</h3>
              </div>

              <div className="space-y-2.5">
                <ToggleRow
                  label="Maintenance Mode"
                  desc="Shows a maintenance screen to clients on both Website & App. Owners bypass automatically."
                  checked={maintenanceMode}
                  danger
                  onChange={setMaintenanceMode}
                />
                <input
                  type="text"
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  placeholder="Maintenance message shown to clients..."
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
                />

                <ToggleRow
                  label="Store Open for Orders"
                  desc="Turn off to pause new customer orders while keeping products visible."
                  checked={storeOpen}
                  onChange={setStoreOpen}
                />

                <ToggleRow
                  label="Allow New Registrations"
                  desc="Turn off to stop new accounts from registering."
                  checked={registrationsOpen}
                  onChange={setRegistrationsOpen}
                />

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    Website Top Announcement Banner
                  </label>
                  <input
                    type="text"
                    value={announcement}
                    onChange={(e) => setAnnouncement(e.target.value)}
                    placeholder="Optional notice displayed at top of site..."
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    Support Discord Invite URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={supportDiscordUrl}
                    onChange={(e) => setSupportDiscordUrl(e.target.value)}
                    placeholder="https://discord.gg/..."
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-xs text-white focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* ReLife App Remote Config */}
            <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-bold text-[#F8FAFC]">ReLife App Remote Controls (Owner Only)</h3>
              </div>

              <div className="space-y-2.5">
                <ToggleRow
                  label="Emergency App Kill Switch"
                  desc="Instantly pauses all non-owner ReLife app sessions on next check-in. Owners bypass."
                  checked={appKillSwitch}
                  danger
                  onChange={setAppKillSwitch}
                />
                <input
                  type="text"
                  value={appKillMessage}
                  onChange={(e) => setAppKillMessage(e.target.value)}
                  placeholder="Message shown in app when Kill Switch is active..."
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
                />

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    Live In-App Broadcast Banner (Shown inside ReLife APK)
                  </label>
                  <input
                    type="text"
                    value={appBroadcastBanner}
                    onChange={(e) => setAppBroadcastBanner(e.target.value)}
                    placeholder="e.g. Roblox updated — tap Update Clones!"
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
                  />
                </div>

                <ToggleRow
                  label="Allow Client AutoExecute Scripts"
                  desc="Toggle whether regular clients can use script hubs/autoexecute."
                  checked={appAllowCustomScripts}
                  onChange={setAppAllowCustomScripts}
                />

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">Global Max Clones</label>
                    <input
                      type="number"
                      min={1}
                      max={9}
                      value={appGlobalMaxClones}
                      onChange={(e) => setAppGlobalMaxClones(Math.max(1, Math.min(9, Number(e.target.value) || 9)))}
                      className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">Rejoin Check (s)</label>
                    <input
                      type="number"
                      min={5}
                      max={120}
                      value={appRejoinIntervalSec}
                      onChange={(e) => setAppRejoinIntervalSec(Math.max(5, Number(e.target.value) || 15))}
                      className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">Freeze Timeout (s)</label>
                    <input
                      type="number"
                      min={15}
                      max={300}
                      value={appFreezeTimeoutSec}
                      onChange={(e) => setAppFreezeTimeoutSec(Math.max(15, Number(e.target.value) || 45))}
                      className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 font-mono text-xs text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              postAdmin(
                {
                  action: 'updateOwnerControl',
                  maintenanceMode,
                  maintenanceMessage,
                  storeOpen,
                  registrationsOpen,
                  supportDiscordUrl,
                  announcement,
                  appKillSwitch,
                  appKillMessage,
                  appBroadcastBanner,
                  appGlobalMaxClones,
                  appAllowCustomScripts,
                  appRejoinIntervalSec,
                  appFreezeTimeoutSec,
                },
                'Saved Owner Site & App Controls! Changes take effect immediately.'
              )
            }
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#22C55E] px-6 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A]"
          >
            <Save className="h-4 w-4" />
            Save All Site &amp; App Controls
          </button>

          {/* Co-Owners Management (Root Owner Only) */}
          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Crown className="h-4 w-4 text-amber-400" />
                Owner Access Management
              </h3>
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-amber-300">
                {isRootOwner ? 'ROOT OWNER' : 'CO-OWNER'}
              </span>
            </div>
            <div className="text-xs text-[#94A3B8]">
              Primary Root Owner IDs: <code className="font-mono text-white">{rootOwnerIds.join(', ') || 'Configured via Env'}</code>
            </div>
            {extraOwners.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {extraOwners.map((id) => (
                  <div
                    key={id}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#04070C] px-3 py-1.5 font-mono text-xs text-white"
                  >
                    <span>{id}</span>
                    {isRootOwner && (
                      <button
                        type="button"
                        onClick={() =>
                          postAdmin({ action: 'manageOwners', subAction: 'remove', discordId: id }, `Removed Co-Owner ${id}.`)
                        }
                        className="cursor-pointer text-[#FCA5A5] hover:text-[#EF4444]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {isRootOwner && (
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={newCoOwnerId}
                  onChange={(e) => setNewCoOwnerId(e.target.value.replace(/\D/g, ''))}
                  placeholder="Discord User ID to grant Owner access..."
                  className="min-w-[220px] flex-1 rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-xs text-white focus:border-[#22C55E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newCoOwnerId.trim()) return;
                    postAdmin(
                      { action: 'manageOwners', subAction: 'add', discordId: newCoOwnerId.trim() },
                      `Added Co-Owner ${newCoOwnerId.trim()}.`
                    );
                    setNewCoOwnerId('');
                  }}
                  className="cursor-pointer rounded-lg bg-white px-4 py-2 text-xs font-bold text-[#04060A] hover:bg-[#E2E8F0]"
                >
                  Add Co-Owner
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* REGISTERED USERS MANAGEMENT */}
      {adminTab === 'users' && (
        <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">Registered Accounts ({users.length})</h3>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
              <input
                type="text"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search Gmail, Discord, ID..."
                className="w-full rounded-lg border border-white/15 bg-[#04070C] py-1.5 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-2">
            {users.length === 0 && (
              <div className="rounded-lg border border-white/8 bg-[#04070C] p-6 text-center text-xs text-[#94A3B8]">
                No registered email accounts yet.
              </div>
            )}
            {users.map((u) => (
              <div
                key={u.id}
                className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#04070C] p-3.5 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">{u.email}</span>
                    {u.banned ? (
                      <span className="rounded-full bg-[#EF4444]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FCA5A5]">
                        BANNED
                      </span>
                    ) : u.emailVerified ? (
                      <span className="rounded-full bg-[#22C55E]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#86EFAC]">
                        VERIFIED
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                        UNVERIFIED
                      </span>
                    )}
                    {u.locked && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                        LOGIN LOCKED
                      </span>
                    )}
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                      {u.keyCount} key(s)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                    <span>
                      Discord:{' '}
                      <strong className="text-white">
                        {u.discordId ? `${u.discordGlobalName || u.discordUsername} (${u.discordId})` : 'Not linked'}
                      </strong>
                    </span>
                    {u.lastLoginAt && <span>Last login: {new Date(u.lastLoginAt).toLocaleString()}</span>}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {u.locked && (
                    <button
                      type="button"
                      onClick={() =>
                        postAdmin({ action: 'manageUser', accountId: u.id, subAction: 'unlock' }, `Unlocked ${u.email}.`)
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-300"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      Unlock
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      postAdmin(
                        { action: 'manageUser', accountId: u.id, subAction: u.banned ? 'unban' : 'ban' },
                        u.banned ? `Unbanned ${u.email}.` : `Banned ${u.email} and revoked active sessions.`
                      )
                    }
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                      u.banned
                        ? 'border-[#22C55E]/60 bg-[#22C55E]/10 text-[#86EFAC]'
                        : 'border-[#EF4444]/60 bg-[#EF4444]/10 text-[#FCA5A5]'
                    }`}
                  >
                    {u.banned ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    {u.banned ? 'Unban Account' : 'Ban Account'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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
            Bot API Integration
          </h3>
          <p className="text-xs leading-relaxed text-[#94A3B8]">
            Set <code className="font-mono text-[#86EFAC]">ADMIN_API_SECRET</code> in Netlify Environment Variables, then
            send <code className="font-mono text-[#F8FAFC]">POST https://relife-app.netlify.app/api/admin</code> with
            header <code className="font-mono text-[#F8FAFC]">x-admin-secret</code> to automate keys, time extensions, or OTA pushes.
          </p>
        </div>
      )}

      {adminTab === 'keys' && (
        <div className="space-y-4">
          {/* Generate Redeemable Keys */}
          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
                <Plus className="h-4 w-4 text-[#22C55E]" />
                Generate Redeemable Keys (Unclaimed)
              </h3>
              <span className="text-[11px] text-sky-300">
                Not tied to any client until redeemed in My Keys • Timer starts only on first app login.
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-6 items-end">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Note / Batch Label (Optional)</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Monthly Pro Stock"
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Plan Tier</label>
                <select
                  value={newTier}
                  onChange={(e) => {
                    const t = e.target.value;
                    setNewTier(t);
                    setNewMaxClones(t === 'starter' ? 4 : 9);
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="starter">Starter (4)</option>
                  <option value="pro">Pro (9)</option>
                  <option value="owner">Owner (9)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Timer (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={newDays}
                    onChange={(e) => setNewDays(Math.max(0, Number(e.target.value)))}
                    placeholder="0 = Lifetime"
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#94A3B8]">Qty (1-20)</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newQty}
                    onChange={(e) => setNewQty(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                    className="w-full rounded-lg border border-white/15 bg-[#04070C] px-2.5 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <div className="flex flex-wrap gap-1">
                  {[
                    { l: '7d', d: 7 },
                    { l: '14d', d: 14 },
                    { l: '30d', d: 30 },
                    { l: 'Lifetime', d: 0 },
                  ].map((p) => (
                    <button
                      key={p.l}
                      type="button"
                      onClick={() => setNewDays(p.d)}
                      className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        Number(newDays) === p.d
                          ? 'border-[#22C55E] bg-[#22C55E]/20 text-[#86EFAC]'
                          : 'border-white/12 bg-black/40 text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {p.l}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    postAdmin(
                      {
                        action: 'createKey',
                        label: newLabel,
                        tier: newTier,
                        maxClones: newMaxClones,
                        daysValid: newDays,
                        quantity: newQty,
                      },
                      `Generated ${newQty} redeemable key(s) (${formatDurationLabel(newDays)} • unclaimed until redeemed).`
                    )
                  }
                  className="cursor-pointer rounded-lg bg-[#22C55E] px-4 py-2 text-sm font-semibold text-[#0F172A] transition hover:opacity-90"
                >
                  Generate {newQty > 1 ? `${newQty} Keys` : 'Key'}
                </button>
              </div>
            </div>

            {justCreatedKeys.length > 0 && (
              <div className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/[0.07] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#86EFAC]">
                    Ready to Send (Copy &amp; paste into an Order Queue message):
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(justCreatedKeys.join('\n'))}
                    className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#22C55E] px-2.5 py-1 text-[11px] font-bold text-[#04060A]"
                  >
                    {copiedKey === justCreatedKeys.join('\n') ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {justCreatedKeys.length > 1 ? 'Copy All' : 'Copy Key'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {justCreatedKeys.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => copyText(code)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#22C55E]/30 bg-black/60 px-2.5 py-1 font-mono text-xs font-bold text-white hover:border-[#22C55E]"
                    >
                      {code}
                      {copiedKey === code ? <Check className="h-3 w-3 text-[#22C55E]" /> : <Copy className="h-3 w-3 text-[#94A3B8]" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bulk Extend All Active Keys (Maintenance Compensation) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] px-4 py-3">
            <div className="flex items-center gap-2 text-xs">
              <Clock className="h-4 w-4 text-sky-400" />
              <div>
                <span className="font-bold text-white">Bulk Extend All Active Keys</span>
                <span className="ml-2 text-[#94A3B8]">Compensate all active timed keys at once</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 3, 7].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => postAdmin({ action: 'extendAllKeys', days: d })}
                  className="cursor-pointer rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 font-mono text-xs font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  +{d}d All
                </button>
              ))}
              <input
                type="number"
                value={bulkDays}
                onChange={(e) => setBulkDays(Number(e.target.value))}
                className="w-16 rounded-lg border border-white/15 bg-[#04070C] px-2 py-1 text-center font-mono text-xs text-white"
              />
              <button
                type="button"
                onClick={() => postAdmin({ action: 'extendAllKeys', days: bulkDays })}
                className="cursor-pointer rounded-lg bg-sky-400 px-3 py-1 text-xs font-bold text-[#04060A] hover:bg-sky-300"
              >
                Apply Days
              </button>
            </div>
          </div>

          {/* All Issued Keys List with Per-Key Time Extend / Change */}
          <div className="rounded-xl border border-white/10 bg-[#0A0E15] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#F8FAFC]">All Issued Keys ({keys.length})</h3>
                <div className="flex gap-1 rounded-lg border border-white/10 bg-[#04070C] p-0.5">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'unclaimed', label: 'Unclaimed' },
                    { id: 'redeemed', label: 'Redeemed' },
                    { id: 'bound', label: 'HWID Bound' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setKeyFilter(f.id)}
                      className={`cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                        keyFilter === f.id ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search key, label, user, device..."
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
                const isEditingTime = editingTimeKey === k.key;
                return (
                  <div
                    key={k.key}
                    className="rounded-lg border border-white/10 bg-[#04070C] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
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
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                          <span>
                            {k.isRedeemed ? (
                              <>
                                Redeemed by:{' '}
                                <span className="font-semibold text-white">
                                  {k.ownerGlobalName || k.ownerUsername || k.ownerDiscordId}
                                </span>
                              </>
                            ) : (
                              <span className="font-semibold text-sky-300">
                                UNCLAIMED (Ready to Redeem{k.label ? ` • ${k.label}` : ''})
                              </span>
                            )}
                          </span>
                          <span>
                            HWID:{' '}
                            {k.hwidBound ? (
                              <span className="text-[#86EFAC]">
                                {k.boundDeviceLabel} ({k.hwidPreview})
                              </span>
                            ) : (
                              <span className="text-sky-300">No device connected</span>
                            )}
                          </span>
                          {k.lastSpoofReason && <span className="text-amber-300">Alert: {k.lastSpoofReason}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {/* Quick Extend + Time Editor */}
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'extend', days: 7 },
                              `Extended ${k.key} by +7 days.`
                            )
                          }
                          className="cursor-pointer rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-2 py-1.5 font-mono text-xs font-bold text-[#86EFAC] hover:bg-[#22C55E]/20"
                        >
                          +7d
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTimeKey(isEditingTime ? '' : k.key);
                            setCustomTimeDays(Number(k.durationDays || 7) || 7);
                          }}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                            isEditingTime
                              ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                              : 'border-white/15 bg-[#0A0E15] text-sky-300 hover:border-sky-400'
                          }`}
                        >
                          <Timer className="h-3.5 w-3.5" />
                          Time
                        </button>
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
                          {k.tier === 'pro' ? 'Starter (4)' : 'Pro (9)'}
                        </button>
                        {k.hwidBound && (
                          <button
                            type="button"
                            onClick={() =>
                              postAdmin({ action: 'resetHwid', key: k.key }, `Cleared HWID lock on ${k.key}.`)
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

                    {/* Inline Per-Key Time Change / Extend Controls */}
                    {isEditingTime && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/[0.06] p-3 text-xs">
                        <span className="font-semibold text-sky-200">Change / Extend Time:</span>
                        <input
                          type="number"
                          value={customTimeDays}
                          onChange={(e) => setCustomTimeDays(Number(e.target.value))}
                          placeholder="Days"
                          className="w-20 rounded-md border border-white/15 bg-black/60 px-2 py-1 text-center font-mono text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'extend', days: customTimeDays },
                              `Adjusted ${k.key} by ${customTimeDays > 0 ? `+${customTimeDays}` : customTimeDays} day(s).`
                            )
                          }
                          className="cursor-pointer rounded-md bg-[#22C55E] px-2.5 py-1 font-bold text-[#04060A]"
                        >
                          Add/Sub Days
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'setDays', days: Math.max(0, customTimeDays) },
                              `Set ${k.key} timer to ${formatDurationLabel(Math.max(0, customTimeDays))}.`
                            )
                          }
                          className="cursor-pointer rounded-md border border-sky-400/50 bg-sky-500/15 px-2.5 py-1 font-semibold text-sky-200"
                        >
                          Set Exact Days
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'lifetime' },
                              `Set ${k.key} to Lifetime.`
                            )
                          }
                          className="cursor-pointer rounded-md border border-[#22C55E]/50 bg-[#22C55E]/15 px-2.5 py-1 font-semibold text-[#86EFAC]"
                        >
                          Lifetime
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'resetTimer', days: Math.max(1, customTimeDays) },
                              `Paused/Reset timer on ${k.key} (starts on next activation).`
                            )
                          }
                          className="cursor-pointer rounded-md border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-200"
                        >
                          Pause/Reset
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            postAdmin(
                              { action: 'extendKeyTime', key: k.key, mode: 'expireNow' },
                              `Expired ${k.key} immediately.`
                            )
                          }
                          className="cursor-pointer rounded-md border border-[#EF4444]/50 bg-[#EF4444]/15 px-2.5 py-1 font-semibold text-[#FCA5A5]"
                        >
                          Expire Now
                        </button>
                      </div>
                    )}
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

function ToggleRow({ label, desc, checked, onChange, danger = false }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#04070C] px-3.5 py-2.5">
      <div className="space-y-0.5">
        <div className="text-xs font-bold text-white">{label}</div>
        <div className="text-[11px] text-[#94A3B8]">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className={`mt-1 h-4 w-4 shrink-0 ${danger ? 'accent-[#EF4444]' : 'accent-[#22C55E]'}`}
      />
    </label>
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
