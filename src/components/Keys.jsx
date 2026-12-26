import { useEffect, useState } from 'react';
import { Copy, Check, Eye, EyeOff, KeyRound, Radio, RotateCcw, Smartphone, Timer, Webhook } from 'lucide-react';
import { formatDurationLabel, formatCountdown } from '../lib/timeUtils.js';
import { request } from '../lib/api.js';
import DeviceLivePreview from './DeviceLivePreview.jsx';

function formatResetWait(iso, nowMs) {
  const diff = Date.parse(iso || '') - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return '';
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function License({ license: l, onResetHwid, busyKey, watching, onToggleWatch }) {
  const [visible, show] = useState(false);
  const [copied, copy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!l.expiresAt && !l.nextSelfHwidResetAt) return;
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [l.expiresAt, l.nextSelfHwidResetAt]);
  const cd = l.expiresAt && formatCountdown(l.expiresAt, now);
  const status = cd?.expired ? 'expired' : l.status || 'active';
  const resetWait = l.nextSelfHwidResetAt ? formatResetWait(l.nextSelfHwidResetAt, now) : '';
  const isResetting = busyKey === l.key;
  const canSelfReset = status === 'active' && l.hwidBound && !resetWait;
  return (
    <article className="relife-card space-y-4 rounded-xl p-5">
      <div className="bar">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <code className="break-all text-sm font-bold">
            {visible ? l.key : '••••-••••-••••-' + l.key.slice(-4)}
          </code>
          <button
            className="icon-btn"
            aria-label={visible ? 'Hide key' : 'Show key'}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
          <button
            className="icon-btn"
            aria-label="Copy key"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(l.key);
                copy(true);
                setTimeout(() => copy(false), 1600);
              } catch {
                show(true);
              }
            }}
          >
            {copied ? <Check size={17} /> : <Copy size={17} />}
          </button>
        </div>
        <span className={'stock capitalize' + (status === 'active' ? '' : ' sold')}>
          {l.tier === 'owner' ? 'Owner · ' : ''}
          {status}
        </span>
      </div>
      <div className="bar text-sm text-zinc-300">
        <span className="inline-flex items-center gap-2">
          <Smartphone size={17} />
          {l.hwidBound ? l.boundDeviceLabel || l.hwidPreview || 'Device linked' : 'No linked device'}
        </span>
        <span className="inline-flex items-center gap-2">
          <Timer size={17} />
          {cd
            ? cd.label
            : l.durationDays > 0
              ? formatDurationLabel(l.durationDays) + ' · Starts on first use'
              : 'Lifetime'}
        </span>
      </div>
      {l.hwidBound && (
        <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
          {l.boundDeviceLabel && l.hwidPreview}
          <span>{l.boundAt && 'Linked ' + new Date(l.boundAt).toLocaleString()}</span>
          {l.lastSeenAt && <span>Last active {new Date(l.lastSeenAt).toLocaleString()}</span>}
        </div>
      )}
      {status === 'active' && l.hwidBound && (
        <div className="space-y-3 border-t border-white/10 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-300">
              Live cloud phone preview (private to this dedicated key)
            </span>
            <button
              type="button"
              className={'btn !min-h-9 !px-3.5 text-xs ' + (watching ? '' : 'primary')}
              onClick={() => onToggleWatch(watching ? '' : l.key)}
            >
              <Radio size={14} className={watching ? 'text-emerald-300' : ''} />
              {watching ? 'Hide Live Preview' : 'Watch Live Preview'}
            </button>
          </div>
          {watching && (
            <DeviceLivePreview
              licenseKey={l.key}
              deviceLabel={l.boundDeviceLabel || l.hwidPreview || 'Cloud Phone'}
              onClose={() => onToggleWatch('')}
            />
          )}
        </div>
      )}
      {status === 'active' && (l.hwidBound || resetWait) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <span className="text-xs text-zinc-400">
            {resetWait
              ? `Daily free HWID reset used · Next in ${resetWait}`
              : 'Free HWID reset available (1 per day)'}
          </span>
          {l.hwidBound &&
            (confirmReset && canSelfReset ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn !min-h-8 !px-2.5 text-xs"
                  disabled={isResetting}
                  onClick={() => setConfirmReset(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn primary !min-h-8 !px-3 text-xs"
                  disabled={isResetting}
                  onClick={async () => {
                    await onResetHwid(l.key);
                    setConfirmReset(false);
                  }}
                >
                  <RotateCcw size={13} />
                  {isResetting ? 'Resetting…' : 'Confirm reset'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn !min-h-9 !px-3 text-xs"
                disabled={!canSelfReset || Boolean(busyKey)}
                onClick={() => setConfirmReset(true)}
                title={resetWait ? `Next free reset in ${resetWait}` : 'Unlink current device (1 free reset per day)'}
              >
                <RotateCcw size={14} />
                {resetWait ? `Reset in ${resetWait}` : 'Free HWID Reset'}
              </button>
            ))}
        </div>
      )}
    </article>
  );
}

export default function Keys({ state, refresh, navigate }) {
  const [code, setCode] = useState('');
  const [webhook, setWebhook] = useState(state.user.webhookUrl || '');
  const [busy, setBusy] = useState(false);
  const [busyKey, setBusyKey] = useState('');
  const [watchingKey, setWatchingKey] = useState('');
  const [status, setStatus] = useState({});

  async function resetHwid(keyCode) {
    if (busyKey) return;
    setBusyKey(keyCode);
    setStatus({});
    try {
      const data = await request('me', { action: 'resetOwnHwid', key: keyCode });
      if (!data.authenticated) throw Error('Sign in again to continue.');
      setStatus({ msg: 'HWID reset! You can now log in on a new device (next free reset available in 24h).' });
      await refresh();
    } catch (error) {
      setStatus({ msg: error.message, error: true });
    } finally {
      setBusyKey('');
    }
  }
  async function submit(e, redeem) {
    e.preventDefault();
    setBusy(true);
    setStatus({});
    try {
      const data = await request(
        'me',
        redeem ? { action: 'redeemKey', key: code.trim().toUpperCase() } : { webhookUrl: webhook.trim() },
      );
      if (!data.authenticated) throw Error('Sign in again to continue.');
      if (redeem) setCode('');
      setStatus({ msg: redeem ? 'Key redeemed.' : 'Webhook saved.' });
      await refresh();
    } catch (error) {
      setStatus({ msg: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1 className="page-title">My Device</h1>
      {status.msg && (
        <div role="status" className={'notice' + (status.error ? ' error' : '')}>
          {status.msg}
        </div>
      )}
      <form onSubmit={(e) => submit(e, true)} className="key-entry flex flex-wrap gap-3">
        <input
          className="field min-w-0 flex-1 basis-52 uppercase"
          aria-label="License key"
          placeholder="RL-XXXX-XXXX-XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
        />
        <button className="btn primary" disabled={!code.trim() || busy}>
          <KeyRound size={17} />
          Redeem key
        </button>
      </form>
      <div className="grid gap-4 xl:grid-cols-2">
        {state.keys?.length ? (
          state.keys.map((l) => (
            <License
              key={l.key}
              license={l}
              onResetHwid={resetHwid}
              busyKey={busyKey}
              watching={watchingKey === l.key}
              onToggleWatch={setWatchingKey}
            />
          ))
        ) : (
          <div className="empty col-span-full">
            <Smartphone />
            <p>No linked devices or keys yet</p>
            <button className="btn" onClick={() => navigate('/products')}>
              Browse products
            </button>
          </div>
        )}
      </div>
      <form onSubmit={(e) => submit(e, false)} className="relife-card space-y-3 rounded-xl p-5">
        <label className="flex items-center gap-2 text-sm font-semibold" htmlFor="hook">
          <Webhook size={17} />
          Discord webhook
        </label>
        <div className="key-entry flex flex-wrap gap-3">
          <input
            id="hook"
            type="url"
            className="field min-w-0 flex-1 basis-52"
            placeholder="https://discord.com/api/webhooks/…"
            value={webhook}
            onChange={(e) => setWebhook(e.target.value)}
          />
          <button className="btn" disabled={busy}>
            Save webhook
          </button>
        </div>
      </form>
    </>
  );
}
