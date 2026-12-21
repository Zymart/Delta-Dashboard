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
} from 'lucide-react';

export default function AdminPanel() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const [newLabel, setNewLabel] = useState('');
  const [newTier, setNewTier] = useState('pro');
  const [newMaxClones, setNewMaxClones] = useState(9);
  const [newDays, setNewDays] = useState(30);

  const [driveUrl, setDriveUrl] = useState('');
  const [apkUrl, setApkUrl] = useState('');
  const [announcement, setAnnouncement] = useState('');

  async function loadAdmin() {
    setLoading(true);
    setErr('');
    try {
      const res = await fetch('/api/admin', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to load admin data');
      setData(json);
      setDriveUrl(json.config?.deltaDriveUrl || '');
      setApkUrl(json.config?.clonerApkUrl || '');
      setAnnouncement(json.config?.announcement || '');
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmin();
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
      <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-6 text-sm text-[#94A3B8]">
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

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <Plus className="h-4 w-4 text-[#22C55E]" />
            Generate Custom Key
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Buyer name / Discord tag"
              className="col-span-2 rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
            />
            <select
              value={newTier}
              onChange={(e) => setNewTier(e.target.value)}
              className="rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
            >
              <option value="starter">Starter</option>
              <option value="pro">Pro</option>
              <option value="owner">Owner</option>
            </select>
            <input
              type="number"
              min={1}
              max={9}
              value={newMaxClones}
              onChange={(e) => setNewMaxClones(Number(e.target.value))}
              aria-label="Max clones per device"
              className="rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
            />
            <input
              type="number"
              min={0}
              value={newDays}
              onChange={(e) => setNewDays(Number(e.target.value))}
              placeholder="Days (0 = lifetime)"
              aria-label="Valid days (0 for lifetime)"
              className="rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
            />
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
                  'Created new strictly 1-HWID license key.'
                )
              }
              className="cursor-pointer rounded-lg bg-[#22C55E] px-4 py-2 text-sm font-semibold text-[#0F172A] transition hover:opacity-90"
            >
              Create Key
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-4">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#F8FAFC]">
            <Save className="h-4 w-4 text-[#22C55E]" />
            Global APK &amp; Drive Links
          </h3>
          <div className="space-y-2.5">
            <input
              type="url"
              value={apkUrl}
              onChange={(e) => setApkUrl(e.target.value)}
              placeholder="DeltaCloner.apk download URL"
              className="w-full rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
            />
            <input
              type="url"
              value={driveUrl}
              onChange={(e) => setDriveUrl(e.target.value)}
              placeholder="Google Drive Delta APK folder/file link"
              className="w-full rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Dashboard banner notice (optional)"
                className="min-w-0 flex-1 rounded-lg border border-[#475569] bg-[#0F172A] px-3 py-2 text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  postAdmin(
                    {
                      action: 'updateConfig',
                      clonerApkUrl: apkUrl,
                      deltaDriveUrl: driveUrl,
                      announcement,
                    },
                    'Saved global config.'
                  )
                }
                className="shrink-0 cursor-pointer rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#0F172A] transition hover:opacity-90"
              >
                Save Config
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">All Issued Keys ({keys.length})</h3>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#94A3B8]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search key, Discord user, device..."
              className="w-full rounded-lg border border-[#475569] bg-[#0F172A] py-1.5 pl-9 pr-3 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          {keys.length === 0 && (
            <div className="rounded-lg border border-[#475569]/40 bg-[#0F172A] p-6 text-center text-sm text-[#94A3B8]">
              No matching license keys found.
            </div>
          )}
          {keys.map((k) => (
            <div
              key={k.key}
              className="flex flex-col gap-3 rounded-lg border border-[#475569]/50 bg-[#0F172A] p-3.5 md:flex-row md:items-center md:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#F8FAFC]">{k.key}</span>
                  <button
                    type="button"
                    onClick={() => copyText(k.key)}
                    aria-label={`Copy key ${k.key}`}
                    className="cursor-pointer rounded border border-[#475569] p-1 text-[#94A3B8] transition hover:border-[#22C55E] hover:text-[#22C55E]"
                  >
                    {copiedKey === k.key ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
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
                  <span className="whitespace-nowrap rounded-full bg-[#272F42] px-2 py-0.5 text-[11px] font-medium text-[#F8FAFC] uppercase">
                    {k.tier} • {k.maxClones} clones
                  </span>
                  {k.spoofAttempts > 0 && (
                    <span className="whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                      {k.spoofAttempts} spoof blocked
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                  <span>User: {k.ownerGlobalName || k.ownerUsername} ({k.ownerDiscordId})</span>
                  <span>
                    HWID:{' '}
                    {k.hwidBound ? (
                      <span className="text-[#86EFAC]">{k.boundDeviceLabel} ({k.hwidPreview})</span>
                    ) : (
                      <span className="text-sky-300">Unbound (1-device slot ready)</span>
                    )}
                  </span>
                  {k.lastSpoofReason && <span className="text-amber-300">Alert: {k.lastSpoofReason}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                  className="cursor-pointer whitespace-nowrap rounded-lg border border-[#475569] bg-[#1B2336] px-2.5 py-1.5 text-xs font-medium text-[#F8FAFC] transition hover:border-[#22C55E]"
                >
                  {k.tier === 'pro' ? 'Set Starter (4)' : 'Upgrade Pro (9)'}
                </button>
                {k.hwidBound && (
                  <button
                    type="button"
                    onClick={() => postAdmin({ action: 'resetHwid', key: k.key }, `Cleared 1-HWID lock on ${k.key}.`)}
                    className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-[#475569] bg-[#1B2336] px-2.5 py-1.5 text-xs font-medium text-sky-300 transition hover:border-sky-400"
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
                  className="cursor-pointer rounded-lg border border-[#475569] bg-[#1B2336] p-1.5 text-[#94A3B8] transition hover:border-[#EF4444] hover:text-[#EF4444]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value }) {
  return (
    <div className="rounded-xl border border-[#475569]/60 bg-[#1B2336] p-3.5">
      <div className="flex items-center justify-between text-xs text-[#94A3B8]">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 font-mono text-2xl font-bold text-[#F8FAFC]">{value}</div>
    </div>
  );
}
