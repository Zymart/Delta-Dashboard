import { useEffect, useState } from 'react';
import { Copy, Check, Eye, EyeOff, KeyRound, Smartphone, Timer, Webhook } from 'lucide-react';
import { formatDurationLabel, formatCountdown } from '../lib/timeUtils.js';
import { request } from '../lib/api.js';

function License({ license: l }) {
  const [visible, show] = useState(false);
  const [copied, copy] = useState(false);
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    if (!l.expiresAt) return;
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [l.expiresAt]);
  const cd = l.expiresAt && formatCountdown(l.expiresAt, now);
  const status = cd?.expired ? 'expired' : l.status || 'active';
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
    </article>
  );
}

export default function Keys({ state, refresh, navigate }) {
  const [code, setCode] = useState('');
  const [webhook, setWebhook] = useState(state.user.webhookUrl || '');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({});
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
      <h1 className="page-title">My keys</h1>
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
          state.keys.map((l) => <License key={l.key} license={l} />)
        ) : (
          <div className="empty col-span-full">
            <KeyRound />
            <p>No keys yet</p>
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
