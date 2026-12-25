import { useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { request } from '../lib/api.js';
import Dialog from './Dialog.jsx';

const control =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-sm disabled:opacity-50';
const types = {
  app_login_code: [ShieldCheck, 'text-[#ff777e]'],
  order_approved: [ShoppingBag, 'text-emerald-300'],
  order_rejected: [XCircle, 'text-rose-300'],
  delta_key_needed: [KeyRound, 'text-amber-300'],
  delta_key_queued: [KeyRound, 'text-zinc-300'],
  delta_key_applied: [CheckCircle2, 'text-emerald-300'],
  tandem_invite: [Users, 'text-cyan-300'],
};

function CopyButton({ value, label }) {
  const [state, setState] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('Copied');
    } catch {
      setState('Select the text to copy it manually.');
    }
    setTimeout(() => setState(''), 2400);
  }
  return (
    <button type="button" aria-live="polite" onClick={copy} className={'cta-secondary ' + control}>
      {state === 'Copied' ? <Check size={15} /> : <Copy size={15} />} {state || label}
    </button>
  );
}

function KeyRequest({ notification, onRefresh }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const key = draft.replace(/\s+/g, '');
  const url = /^https?:\/\//i.test(notification.keyUrl) && notification.keyUrl;

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await request('client-events', {
        action: 'submitDeltaKey',
        deltaKey: key,
        licenseKey: notification.licenseKey || '',
      });
      setSent(true);
      setDraft('');
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <p role="status" className="text-sm text-emerald-300">
        Key queued
      </p>
    );
  return (
    <div className="space-y-3">
      {url && (
        <div className="flex flex-wrap items-center gap-2">
          <a
            className="inline-flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm font-medium text-white hover:underline"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink className="shrink-0 text-[#ff777e]" size={16} />
            <span className="select-all truncate">{url}</span>
          </a>
          <CopyButton label="Copy link" value={url} />
        </div>
      )}
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input
          type="text"
          required
          maxLength={256}
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={'Delta key for ' + (notification.deviceLabel || 'your device')}
          placeholder="Paste Delta key"
          className="relife-subcard min-h-11 min-w-0 flex-1 basis-52 rounded-xl px-3.5 text-base text-white sm:text-sm"
        />
        <button type="submit" disabled={busy || key.length < 4} className={'cta-primary ' + control}>
          <Send size={15} /> {busy ? 'Sending…' : 'Send key'}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}

function TandemInviteActions({ notification, onRefresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function respond(accept) {
    setError('');
    setBusy(true);
    try {
      await request('marketplace', {
        action: 'respondCoSellerInvite',
        inviteId: notification.inviteId,
        storeId: notification.storeId,
        accept,
      });
      await onRefresh();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => respond(true)} className={'cta-primary ' + control}>
          <Check size={15} /> {busy ? 'Updating…' : 'Accept'}
        </button>
        <button type="button" disabled={busy} onClick={() => respond(false)} className={'cta-secondary ' + control}>
          <XCircle size={15} /> Reject
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}

function Notification({ item, onRefresh }) {
  const isLogin = item.type === 'app_login_code';
  const isRequest = item.type === 'delta_key_needed';
  const isTandemInvite = item.type === 'tandem_invite';
  const expired = isLogin && Date.parse(item.expiresAt) <= Date.now();
  const [Icon, color] = types[item.type] || [Bell, 'text-zinc-300'];
  const device = item.deviceLabel || 'Your device';
  const title = isRequest
    ? item.resolved
      ? 'Delta key request completed'
      : device + ' needs a Delta key'
    : item.title;
  const message =
    isLogin && (item.resolved || expired)
      ? item.resolved
        ? 'Code used'
        : 'Code expired'
      : isRequest
        ? ''
        : item.message;

  return (
    <article className="flex items-start gap-3 px-4 py-5 sm:gap-4 sm:px-5">
      <div
        className={
          'grid size-9 shrink-0 place-items-center rounded-full bg-white/5 ' +
          (item.resolved || expired ? 'text-zinc-400' : color)
        }
      >
        <Icon size={18} />
      </div>
      <div className="min-w-0 flex-1 space-y-3 [overflow-wrap:anywhere]">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold text-white">{title}</h2>
            {item.createdAt && (
              <time className="text-xs text-zinc-400" dateTime={item.createdAt}>
                {new Date(item.createdAt).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </time>
            )}
          </div>
          {message && <p className="mt-1 text-sm leading-relaxed text-zinc-400">{message}</p>}
        </div>
        {isLogin && !expired && !item.resolved && item.loginCode && (
          <div className="flex flex-wrap items-center gap-4">
            <code className="select-all text-2xl font-semibold tracking-[.2em] text-white">
              {item.loginCode}
            </code>
            <CopyButton value={item.loginCode} label="Copy code" />
          </div>
        )}
        {isRequest && !item.resolved && <KeyRequest notification={item} onRefresh={onRefresh} />}
        {isTandemInvite && !item.resolved && <TandemInviteActions notification={item} onRefresh={onRefresh} />}
      </div>
    </article>
  );
}

export default function NotificationsPanel({
  notifications = [],
  pendingDeltaKeyQueued = false,
  onRefresh,
  dealAlerts,
  dealError,
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(clear) {
    setBusy(true);
    setError('');
    try {
      if (clear) await request('client-events', { action: 'clearNotifications' });
      await onRefresh();
      setConfirm(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="anim-enter space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="page-title">Notifications</h1>
          {pendingDeltaKeyQueued && (
            <span role="status" className="text-sm text-emerald-300">
              Key queued
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => update(false)}
            disabled={busy}
            className={'cta-secondary ' + control}
          >
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> Refresh
          </button>
          {notifications.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setConfirm(true);
              }}
              disabled={busy}
              className={'cta-secondary ' + control}
            >
              <Trash2 size={15} /> {dealAlerts ? 'Clear account alerts' : 'Clear all'}
            </button>
          )}
        </div>
      </header>

      {error && !confirm && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
      {dealError && (
        <p role="alert" className="notice error">
          {dealError}
        </p>
      )}
      {dealAlerts}
      {notifications.length === 0 ? (
        !dealAlerts &&
        !dealError && (
          <div
            role="status"
            className="relife-card flex flex-col items-center gap-3 rounded-2xl px-5 py-16 text-zinc-400"
          >
            <Bell size={28} />
            <p className="text-sm font-medium">No notifications yet</p>
          </div>
        )
      ) : (
        <div className="relife-card divide-y divide-white/10 rounded-2xl">
          {notifications.map((n) => (
            <Notification key={n.id} item={n} onRefresh={onRefresh} />
          ))}
        </div>
      )}

      {confirm && (
        <Dialog
          title="Clear all notifications?"
          busy={busy}
          close={() => {
            setConfirm(false);
            setError('');
          }}
        >
          <div className="editor">
            <p className="text-sm font-normal text-zinc-400">
              This also removes pending key requests and sign-in codes.
            </p>
            {error && (
              <p role="alert" className="text-sm text-rose-300">
                {error}
              </p>
            )}
            <div className="form-actions">
              <button
                type="button"
                className={'cta-secondary ' + control}
                disabled={busy}
                onClick={() => {
                  setConfirm(false);
                  setError('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className={'cta-primary ' + control}
                disabled={busy}
                onClick={() => update(true)}
              >
                Clear all
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
