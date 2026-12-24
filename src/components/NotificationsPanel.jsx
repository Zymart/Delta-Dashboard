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
  ShieldCheck,
  Copy,
  Check,
  ShoppingBag,
  XCircle,
} from 'lucide-react';

export default function NotificationsPanel({
  notifications = [],
  pendingDeltaKeyQueued = false,
  onRefresh,
}) {
  const [keyDrafts, setKeyDrafts] = useState({});
  const [submittingId, setSubmittingId] = useState('');
  const [clearing, setClearing] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const list = Array.isArray(notifications) ? notifications : [];
  const openCount = list.filter(
    (n) => (n.type === 'delta_key_needed' || n.type === 'app_login_code') && !n.resolved
  ).length;

  function copyCode(text, id) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  async function submitKey(notif, e) {
    e.preventDefault();
    const clean = String(keyDrafts[notif.id] || '').replace(/\s+/g, '');
    if (clean.length < 4) {
      setErr('Please paste a valid Delta key.');
      return;
    }
    setSubmittingId(notif.id);
    setErr('');
    setMsg('');
    try {
      const res = await fetch('/api/client-events', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'submitDeltaKey',
          deltaKey: clean,
          licenseKey: notif.licenseKey || '',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Failed to queue Delta key');
      setKeyDrafts((prev) => ({ ...prev, [notif.id]: '' }));
      setMsg('Delta key queued! Your device will write it into Delta/.license automatically within ~30s.');
      if (onRefresh) onRefresh();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSubmittingId('');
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
      if (onRefresh) onRefresh();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-5 anim-enter">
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

      <div className="relife-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#8B5CF6]/35 bg-[#8B5CF6]/15 text-[#A78BFA]">
              <Bell className="h-4 w-4" />
            </div>
            <h3 className="font-display text-base font-bold text-white">Notifications &amp; Security Codes</h3>
            {openCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-300">
                {openCount} ACTION NEEDED
              </span>
            )}
            {pendingDeltaKeyQueued && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                <Clock className="h-3 w-3" />
                Key Queued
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
            {list.length > 0 && (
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

        <div className="mt-4 space-y-3">
          {list.length === 0 && (
            <div className="relife-subcard rounded-xl p-6 text-center text-xs text-[#94A3B8]">
              No notifications yet. App login verification codes, order approvals, and Delta key requests from your device will appear here automatically.
            </div>
          )}

          {list.map((n) => {
            const isLoginOtp = n.type === 'app_login_code' && !n.resolved && Boolean(n.loginCode);
            const isNeeded = n.type === 'delta_key_needed' && !n.resolved;
            const isApplied = n.type === 'delta_key_applied' || n.type === 'order_approved';
            const isRejected = n.type === 'order_rejected';
            const deviceName = n.deviceLabel || 'Your Device';

            return (
              <div
                key={n.id}
                className={`relife-subcard rounded-xl p-4 border space-y-3 ${
                  isLoginOtp
                    ? 'border-[#22C55E]/60 bg-[#22C55E]/[0.07]'
                    : isNeeded
                      ? 'border-amber-400/50 bg-amber-500/[0.06]'
                      : isApplied
                        ? 'border-[#22C55E]/35 bg-[#22C55E]/[0.05]'
                        : isRejected
                          ? 'border-[#EF4444]/40 bg-[#EF4444]/[0.05]'
                          : 'border-white/10'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isLoginOtp ? (
                        <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
                      ) : n.type === 'order_approved' ? (
                        <ShoppingBag className="h-4 w-4 text-[#22C55E]" />
                      ) : isRejected ? (
                        <XCircle className="h-4 w-4 text-[#FCA5A5]" />
                      ) : isApplied ? (
                        <CheckCircle2 className="h-4 w-4 text-[#22C55E]" />
                      ) : isNeeded ? (
                        <KeyRound className="h-4 w-4 text-amber-400" />
                      ) : (
                        <Clock className="h-4 w-4 text-sky-400" />
                      )}
                      <span className="text-xs font-bold text-white">
                        {n.type === 'delta_key_needed' ? `${deviceName} needs a Delta key` : n.title}
                      </span>
                      {n.deviceLabel && (
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                          {deviceName}
                        </span>
                      )}
                    </div>
                    <p className="break-words text-xs leading-relaxed text-[#94A3B8]">
                      {n.type === 'delta_key_needed'
                        ? n.keyUrl
                          ? `${deviceName} requested a Delta key. Open or copy the link below, complete verification, then paste your key here.`
                          : `${deviceName} requested a Delta key (no key link was captured for this alert — tap Receive Key on the clone or update ReLife to v1.0.35).`
                        : n.message}
                    </p>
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

                {/* Highlighted Delta Key URL box with Copy button */}
                {n.type === 'delta_key_needed' && n.keyUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-black/60 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        Delta Key Link
                      </div>
                      <a
                        href={n.keyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 block select-all break-all font-mono text-xs font-semibold text-amber-100 underline decoration-amber-400/50 hover:text-amber-300"
                      >
                        {n.keyUrl}
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyCode(n.keyUrl, `url_${n.id}`)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-[11px] font-bold text-amber-200 border border-amber-400/45 hover:bg-amber-400 hover:text-[#04060A]"
                    >
                      {copiedId === `url_${n.id}` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId === `url_${n.id}` ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                )}

                {/* App Login 2FA 6-digit code */}
                {isLoginOtp && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#22C55E]/40 bg-black/70 px-4 py-3">
                    <div>
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#86EFAC]">
                        App Login Verification Code
                      </div>
                      <div className="mt-0.5 font-mono text-2xl font-extrabold tracking-[0.35em] text-[#22C55E]">
                        {n.loginCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyCode(n.loginCode, n.id)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#04060A] hover:bg-[#16A34A]"
                    >
                      {copiedId === n.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedId === n.id ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>
                )}

                {/* Put Delta Key input ONLY appears inside an active key-request notification! */}
                {isNeeded && (
                  <form onSubmit={(e) => submitKey(n, e)} className="flex flex-col gap-2 pt-1 sm:flex-row">
                    <input
                      type="text"
                      value={keyDrafts[n.id] || ''}
                      onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [n.id]: e.target.value }))}
                      placeholder={`Paste Delta key for ${deviceName}...`}
                      className="min-w-0 flex-1 rounded-lg border border-amber-400/40 bg-black/60 px-3.5 py-2 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={submittingId === n.id}
                      className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submittingId === n.id ? 'Sending...' : 'Put Delta Key'}
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
