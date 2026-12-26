import { useCallback, useEffect, useRef, useState } from 'react';
import { MessagesSquare, ShieldCheck } from 'lucide-react';
import { request } from '../lib/api';

// Only store the last seen revision on this device. The server derives every
// notification from current transaction state, so claims can't leave stale invites.
function seenKey(identity, deal) {
  return 'relife:seen:' + identity + ':' + deal.id;
}
function alertLabel(deal) {
  if (deal.actions.includes('claim')) return 'Midman requested by ' + deal.buyer;
  if (deal.actions.includes('vouch'))
    return 'Transaction complete. Leave your vouch' + (deal.midman ? 'es' : '') + '.';
  if (deal.actions.includes('close') && deal.status === 'vouched')
    return 'Feedback published. You can close this transaction.';
  if (deal.role === 'owner') return '';
  switch (deal.status) {
    case 'waiting':
      return deal.role === 'seller' ? 'New buyer waiting for a midman' : '';
    case 'active':
      if (deal.kind === 'store_order') return 'Private order chat';
      return deal.midman
        ? 'Private chat with ' + deal.midman
        : 'Direct transaction with ' + (deal.role === 'buyer' ? deal.seller : deal.buyer);
    case 'completed':
      return 'Transaction completed. Waiting for feedback.';
    case 'vouched':
      return 'Feedback published. Waiting for closure.';
    case 'closed':
      return 'Transaction closed';
    case 'cancelled':
      return 'Transaction cancelled';
    default:
      return '';
  }
}

export function useDeals(identity, path, selectedId) {
  const [result, setResult] = useState(null);
  const [dealError, setError] = useState('');
  const token = useRef(0);
  const activeId = path === '/transactions' ? selectedId : null;
  const refresh = useCallback(async () => {
    if (!identity) return;
    const id = ++token.current;
    try {
      const { deals } = await request('deals');
      if (token.current === id) {
        setResult({ identity, deals });
        setError('');
      }
    } catch (error) {
      if (token.current === id) {
        if ([401, 403].includes(error.status)) setResult(null);
        setError('Could not refresh transactions.');
      }
    }
  }, [identity]);
  const deals = identity && result?.identity === identity ? result.deals : null;
  useEffect(() => {
    if (!identity) {
      setResult(null);
      setError('');
      return;
    }
    refresh();
    const sync = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(sync, path === '/notifications' || path === '/transactions' ? 9000 : 20000);
    window.addEventListener('focus', sync);
    return () => {
      token.current++;
      clearInterval(timer);
      window.removeEventListener('focus', sync);
    };
  }, [identity, path, activeId, refresh]);
  useEffect(() => {
    const current = deals?.find((d) => d.id === activeId);
    if (current)
      try {
        localStorage.setItem(seenKey(identity, current), current.updatedAt);
      } catch {}
  }, [activeId, identity, deals]);
  const alerts = [];
  for (const deal of deals || []) {
    if (deal.id === activeId) continue;
    let seen = '';
    try {
      seen = localStorage.getItem(seenKey(identity, deal)) || '';
    } catch {}
    const needsAction =
      deal.actions.includes('claim') || deal.actions.includes('vouch') ||
      (deal.status === 'vouched' && deal.actions.includes('close'));
    if (!needsAction && seen === deal.updatedAt) continue;
    let personal = '';
    if (deal.attention?.at > seen)
      personal = deal.attention.type === 'mention'
        ? 'You were mentioned in chat.'
        : 'Someone replied to your message.';
    const label = personal && needsAction ? personal + ' ' + alertLabel(deal) : personal || alertLabel(deal);
    if (!label) continue;
    alerts.push({ ...deal, label });
  }
  return { deals, alerts, refresh, dealError };
}

export function DealAlerts({ alerts, openDeal, refresh }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function claim(id) {
    setBusy(id);
    setError('');
    try {
      await request('deals', { action: 'claim', id });
      openDeal(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
      refresh();
    }
  }
  return (
    <section
      className="deal-alerts relife-card divide-y divide-white/10 rounded-2xl"
      aria-label="Transaction alerts"
    >
      {error && (
        <p role="alert" className="error p-4 text-sm">
          {error}
        </p>
      )}
      {alerts.map((d) => {
        const available = d.actions.includes('claim');
        return (
          <article key={d.id} className="bar p-4 sm:p-5">
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
              {available ? (
                <ShieldCheck size={20} color="var(--accent)" />
              ) : (
                <MessagesSquare size={20} color="var(--accent)" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold">{d.name}</p>
                <p className="muted mt-1 text-sm">{d.label}</p>
              </div>
            </div>
            {available ? (
              <button className="btn primary" disabled={!!busy} onClick={() => claim(d.id)}>
                {busy === d.id ? 'Claiming…' : 'Claim'}
              </button>
            ) : (
              <button className="btn" onClick={() => openDeal(d.id)}>
                {d.actions.includes('vouch')
                  ? 'Vouch'
                  : d.status === 'vouched' && d.actions.includes('close')
                    ? 'Review & close'
                    : 'Open'}
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
