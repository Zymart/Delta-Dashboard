import { useState } from 'react';
import {
  Bell,
  KeyRound,
  ExternalLink,
  CheckCircle2,
  Clock,
  Trash2,
  Send,
  RefreshCw,
} from 'lucide-react';

export default function NotificationsPanel({ license, onUpdated, onRefresh }) {
  const [deltaKey, setDeltaKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const notifications = Array.isArray(license?.notifications) ? license.notifications : [];
  const openCount = notifications.filter((n) => n.type === 'delta_key_needed' && !n.resolved).length;
  const queued = Boolean(license?.pendingDeltaKeyQueued);

  async function submitKey(e) {
    e.preventDefault();
    const clean = deltaKey.replace(/\s+/g, '');
    if (clean.length < 4) {
      setErr('Please paste a valid Delta key.');
      return;
    }
    setSubmitting(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/client-events', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'submitDeltaKey', deltaKey: clean }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to queue Delta key');
      setDeltaKey('');
      setMsg('Delta key queued! ReLife will write it into Delta/.license automatically within ~30s.');
      if (json.license && onUpdated) onUpdated(json.license);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function clearAll() {
    setClearing(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/client-events', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'clearNotifications' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to clear notifications');
      if (json.license && onUpdated) onUpdated(json.license);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-5">
      {err && (
        <div className="rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-[#22C55E]/50 bg-[#22C55E]/10 px-4 py-3 text-sm text-[#86EFAC]">
          {msg}
        </div>
      )}

      {/* Always-ready Put Delta Key card */}
      <form
        onSubmit={submitKey}
        className={`relife-card rounded-2xl p-5 sm:p-6 ${
          openCount > 0 ? 'border border-amber-400/50' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22C55E]/35 bg-[#22C55E]/10 text-[#22C55E]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Put Delta Key</h3>
              <p className="text-xs text-[#94A3B8]">
                Paste your Delta key here — ReLife automatically saves it into <code className="font-mono text-[#CBD5E1]">Delta/Internals/Cache/license</code>.
              </p>
            </div>
          </div>
          {queued && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/10 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-sky-300">
              <Clock className="h-3 w-3" />
              Queued for Device
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={deltaKey}
            onChange={(e) => setDeltaKey(e.target.value)}
            placeholder="KEY_xxxxxxxxxxxxxxxxxxxxxxxx"
            className="relife-subcard min-w-0 flex-1 rounded-xl px-4 py-2.5 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#22C55E]/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#22C55E] px-5 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? 'Sending...' : 'Put Delta Key'}
          </button>
        </div>
      </form>

      {/* Notification Feed */}
      <div className="relife-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">Device Notifications</h3>
            {openCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-300">
                {openCount} ACTION NEEDED
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#22C55E]/60 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                disabled={clearing}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#EF4444]/60 hover:text-[#FCA5A5] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          {notifications.length === 0 && (
            <div className="relife-subcard rounded-xl p-6 text-center text-xs text-[#94A3B8]">
              No notifications yet. When your ReLife phone detects a Delta key screen, it will notify you right here and on your Discord webhook.
            </div>
          )}

          {notifications.map((n) => {
            const isNeeded = n.type === 'delta_key_needed' && !n.resolved;
            const isApplied = n.type === 'delta_key_applied';
            return (
              <div
                key={n.id}
                className={`relife-subcard rounded-xl p-4 border ${
                  isNeeded
                    ? 'border-amber-400/50 bg-amber-500/[0.06]'
                    : isApplied
                      ? 'border-[#22C55E]/35 bg-[#22C55E]/[0.05]'
                      : 'border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isApplied ? (
                        <CheckCircle2 className="h-4 w-4 text-[#22C55E]" />
                      ) : isNeeded ? (
                        <KeyRound className="h-4 w-4 text-amber-400" />
                      ) : (
                        <Clock className="h-4 w-4 text-sky-400" />
                      )}
                      <span className="text-xs font-bold text-white">{n.title}</span>
                      {n.deviceLabel && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                          {n.deviceLabel}
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[#94A3B8]">{n.message}</p>
                    <p className="font-mono text-[10px] text-[#64748B]">
                      {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}
                    </p>
                  </div>
                  {n.keyUrl && (
                    <a
                      href={n.keyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-[#04060A] transition hover:bg-amber-300"
                    >
                      Open Key Link
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
