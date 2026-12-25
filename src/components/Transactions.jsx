import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  LockKeyhole,
  MessagesSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Star,
  XCircle,
} from 'lucide-react';
import { request } from '../lib/api';
import { currencySymbol } from '../lib/imageUtils';
import Dialog from './Dialog';
import { Review } from './Vouches';
import './transactions.css';

const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  trailingZeroDisplay: 'stripIfInteger',
});
const when = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const labels = {
  waiting: 'Waiting for midman',
  active: 'In progress',
  completed: 'Awaiting feedback',
  vouched: 'Vouched',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
const actions = {
  claim: ['Claim transaction', ShieldCheck],
  complete: [
    'Complete transaction',
    CheckCircle2,
    'Confirm that payment and delivery are complete. The buyer can then leave feedback.',
  ],
  vouch: ['Leave a vouch', Star],
  close: [
    'Close transaction',
    LockKeyhole,
    'This permanently deletes the chat for everyone. Published vouches will stay visible.',
  ],
  cancel: [
    'Cancel transaction',
    XCircle,
    'This ends the transaction and permanently deletes the chat for everyone.',
  ],
};

function Status({ status }) {
  return (
    <span className="deal-status" data-status={status}>
      {labels[status] || status}
    </span>
  );
}

function formatMoney(amount, currency) {
  if (!currency || currency === 'PHP') return pesos.format(amount);
  return (
    currencySymbol(currency) +
    Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    ' ' +
    currency
  );
}

function summary(deal) {
  return deal.quantity + ' × ' + formatMoney(deal.price, deal.currency);
}

function TransactionList({ deals, onSelect, refresh }) {
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  async function claim(id) {
    setError('');
    setPending(id);
    try {
      await request('deals', { action: 'claim', id });
      onSelect(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending('');
      refresh();
    }
  }

  const term = query.trim().toLowerCase();
  const visible = (deals || [])
    .filter((d) => [d.id, d.name, d.seller, d.buyer, d.midman].join(' ').toLowerCase().includes(term))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const groups = new Map([
    ['Midman queue', []],
    ['Open transactions', []],
    ['History', []],
  ]);
  visible.forEach((d) => {
    const group = d.actions.includes('claim')
      ? 'Midman queue'
      : ['closed', 'cancelled'].includes(d.status)
        ? 'History'
        : 'Open transactions';
    groups.get(group).push(d);
  });

  return (
    <>
      <div className="bar">
        <h1 className="page-title">Transactions</h1>
        <button
          type="button"
          className="icon-btn"
          aria-label="Refresh transactions"
          onClick={() => refresh()}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {!!deals?.length && (
        <label className="search">
          <Search size={17} />
          <input
            type="search"
            placeholder="Search transactions"
            aria-label="Search transactions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!deals ? (
        <div className="empty" role="status">
          Loading transactions…
        </div>
      ) : (
        !visible.length && (
          <div className="empty">
            <MessagesSquare size={30} />
            <p>{term ? 'No matches' : 'No transactions yet'}</p>
            {term && (
              <button className="btn" onClick={() => setQuery('')}>
                Clear search
              </button>
            )}
          </div>
        )
      )}
      {Array.from(groups).map(
        ([title, items]) =>
          items.length > 0 && (
            <section className="space-y-3" key={title}>
              <h2 className="text-sm font-semibold">
                {title} <span className="muted">{items.length}</span>
              </h2>
              <div className="deal-list relife-card">
                {items.map((d) => {
                  const claimable = d.actions.includes('claim');
                  return (
                    <article key={d.id}>
                      <button className="deal-open" onClick={() => onSelect(d.id)} disabled={!!pending}>
                        <span className="min-w-0">
                          <strong>
                            {d.name}
                            {d.kind === 'store_order' && (
                              <span className="ml-2 rounded-md bg-cyan-400/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-cyan-300">
                                Store Order
                              </span>
                            )}
                          </strong>
                          <span className="muted block text-xs">
                            {d.orderId ? d.orderId + ' · ' : ''}
                            {d.role === 'buyer'
                              ? 'Seller ' + d.seller
                              : d.role === 'seller'
                                ? 'Buyer ' + d.buyer
                                : d.buyer + ' · ' + d.seller}
                            {d.midman ? ' · Midman ' + d.midman : ''}
                          </span>
                        </span>
                        <span className="deal-amount">
                          <span>{formatMoney(d.price * d.quantity, d.currency)}</span>
                          <time className="muted block text-xs" dateTime={d.updatedAt}>
                            {when.format(new Date(d.updatedAt))}
                          </time>
                        </span>
                        <Status status={d.status} />
                        {!claimable && <ChevronRight className="muted" size={16} />}
                      </button>
                      {claimable && (
                        <button className="btn primary" disabled={!!pending} onClick={() => claim(d.id)}>
                          <ShieldCheck size={16} />
                          {pending === d.id ? 'Claiming…' : 'Claim'}
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ),
      )}
    </>
  );
}

function Feedback({ deal, send, busy }) {
  const recipients = deal.midman ? ['midman', 'seller'] : ['seller'];
  function submit(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const payload = {};
    for (const role of recipients) {
      payload[role] = { rating: Number(values.get(role)), text: values.get(role + 'Text').trim() };
    }
    send('vouch', payload);
  }
  return (
    <form className="editor" onSubmit={submit}>
      {recipients.map((role) => (
        <fieldset key={role} className="space-y-2" disabled={busy}>
          <legend className="text-sm font-semibold [overflow-wrap:anywhere]">
            <span className="muted capitalize">{role} · </span>
            {deal[role]}
          </legend>
          <div className="deal-rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n}>
                <input
                  className="sr-only"
                  name={role}
                  type="radio"
                  required
                  value={n}
                  aria-label={n + (n === 1 ? ' star' : ' stars') + ' for ' + role}
                />
                <Star aria-hidden="true" size={24} />
              </label>
            ))}
          </div>
          <textarea
            rows="2"
            className="field"
            name={role + 'Text'}
            maxLength={500}
            placeholder="Write a public review (optional)"
            aria-label={'Review for ' + role}
          />
        </fieldset>
      ))}
      <div className="form-actions">
        <button className="btn primary" disabled={busy}>
          {busy ? 'Publishing…' : deal.midman ? 'Publish both vouches' : 'Publish vouch'}
        </button>
      </div>
    </form>
  );
}

function Payment({ payment }) {
  const [copied, setCopied] = useState('');
  if (!payment?.label && !payment?.details) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(payment.details);
      setCopied('Copied');
    } catch {
      setCopied('Copy failed');
    }
    setTimeout(() => setCopied(''), 2000);
  }
  return (
    <section className="deal-payment">
      <div className="bar">
        <h3>{payment.label}</h3>
        {payment.details && (
          <button className="link" onClick={copy}>
            {copied === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
            {copied || 'Copy'}
          </button>
        )}
      </div>
      {payment.details && <p className="whitespace-pre-wrap">{payment.details}</p>}
    </section>
  );
}

function Participants({ deal }) {
  return (
    <dl className="deal-people">
      {['buyer', 'seller', 'midman'].map(
        (role) =>
          (deal[role] || (role === 'midman' && deal.status === 'waiting')) && (
            <div key={role}>
              <dt>{role}</dt>
              <dd>
                {deal[role] || 'Unassigned'} {role === deal.role && <span className="rank">You</span>}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Conversation({ deal, busy, submit }) {
  const [draft, setDraft] = useState('');
  const log = useRef(null);
  const atBottom = useRef(true);
  const input = useRef(null);
  const messages = deal.messages || [];
  const last = messages.at(-1);
  const canMessage = deal.actions.includes('message');

  useEffect(() => {
    if (log.current && (atBottom.current || last?.mine)) {
      log.current.scrollTop = log.current.scrollHeight;
    }
  }, [last?.id, last?.mine]);

  useEffect(() => {
    if (!canMessage) return;
    const box = log.current;
    const editor = input.current;
    const viewport = window.visualViewport;
    const panel = box.closest('.deal-view');
    const reset = () => panel.style.removeProperty('--deal-keyboard');
    const resize = () => {
      if (window.innerWidth > 760 || document.activeElement !== editor) return reset();
      const keyboard = Math.max(0, window.innerHeight - (viewport?.height ?? window.innerHeight));
      panel.style.setProperty('--deal-keyboard', keyboard + 'px');
      const bottom = (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0);
      const overlap = editor.getBoundingClientRect().bottom + 14 - bottom;
      if (overlap > 0) window.scrollBy(0, overlap);
    };
    // Keep the latest line and composer visible as the keyboard or draft grows.
    const observer = new ResizeObserver(() => {
      if (atBottom.current) box.scrollTop = box.scrollHeight;
      resize();
    });
    observer.observe(box);
    editor.addEventListener('focus', resize);
    editor.addEventListener('blur', reset);
    viewport?.addEventListener('resize', resize);
    return () => {
      reset();
      editor.removeEventListener('focus', resize);
      editor.removeEventListener('blur', reset);
      viewport?.removeEventListener('resize', resize);
      observer.disconnect();
    };
  }, [canMessage]);

  async function handleSubmit(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const command = text.toLowerCase().slice(1);
    if (text.startsWith('/') && actions[command] && deal.actions.includes(command)) {
      submit(command);
      setDraft('');
    } else if (await submit('message', { text })) {
      setDraft((prev) => (prev === draft ? '' : prev));
      input.current?.focus();
    }
  }

  return (
    <section className="deal-conversation relife-card">
      <h2>
        <LockKeyhole size={15} />
        Private chat
        <span className="muted ml-auto text-xs font-normal">Owners can join</span>
      </h2>
      <div
        className="deal-log"
        ref={log}
        role="log"
        aria-label="Transaction messages"
        onScroll={(e) => {
          const box = e.currentTarget;
          atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 50;
        }}
      >
        {messages.length ? (
          messages.map((m) => (
            <article className={'deal-message' + (m.mine ? ' own' : '')} key={m.id}>
              <div>
                <strong>{m.name}</strong>
                <span className="capitalize">{m.role}</span>
                <time dateTime={m.createdAt}>{when.format(new Date(m.createdAt))}</time>
              </div>
              <p>{m.text}</p>
            </article>
          ))
        ) : (
          <div className="deal-no-messages">
            <MessagesSquare size={24} />
            {deal.status === 'waiting' ? 'Waiting for a midman' : 'No messages yet'}
          </div>
        )}
      </div>
      {canMessage && (
        <form className="deal-composer" onSubmit={handleSubmit}>
          <textarea
            ref={input}
            className="field"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Message"
            enterKeyHint="send"
            rows={1}
            placeholder="Write a message"
            maxLength={1000}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form.requestSubmit();
              }
            }}
          />
          <button
            className="btn primary"
            aria-label="Send message"
            disabled={!draft.trim() || busy}
            onMouseDown={(e) => {
              if (document.activeElement === input.current) e.preventDefault();
            }}
          >
            <Send size={17} />
          </button>
        </form>
      )}
    </section>
  );
}

function Transaction({ id, onSelect, refresh }) {
  const [deal, setDeal] = useState(null);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [modal, open] = useState('');
  const [expanded, setExpanded] = useState(false);
  const reading = useRef(null);
  const ended = !!deal && ['closed', 'cancelled'].includes(deal.status);

  const load = useCallback(async () => {
    if (reading.current) return;
    const controller = new AbortController();
    reading.current = controller;
    try {
      const result = await request('deals?id=' + encodeURIComponent(id), null, controller.signal);
      if (!controller.signal.aborted) {
        setDeal((current) => (current && current.updatedAt > result.deal.updatedAt ? current : result.deal));
        setLoadError('');
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        if ([401, 403, 404].includes(err.status)) {
          setDeal(null);
          open('');
        }
        setLoadError(err.message);
      }
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [id]);

  useEffect(() => {
    if (ended || pending) return;
    load();
    const sync = () => {
      if (!document.hidden) load();
    };
    const timer = setInterval(sync, 4000);
    window.addEventListener('focus', sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', sync);
      reading.current?.abort();
      reading.current = null;
    };
  }, [ended, pending, load]);

  function dismiss() {
    open('');
    setError('');
  }

  async function send(action, fields = {}) {
    if (pending) return false;
    reading.current?.abort();
    setPending(action);
    setError('');
    try {
      const next = await request('deals', { action, id, ...fields });
      setDeal(next.deal);
      setLoadError('');
      dismiss();
      if (action !== 'message') refresh();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setPending('');
    }
  }

  function submit(action, payload) {
    setError('');
    if (action === 'message' || action === 'claim') return send(action, payload);
    open(action);
  }

  const buttons = deal?.actions.filter((a) => actions[a]) || [];
  return (
    <>
      <div className="bar deal-back">
        <button className="link" onClick={() => onSelect('')} disabled={!!pending}>
          <ArrowLeft size={16} />
          Transactions
        </button>
        {deal && <Status status={deal.status} />}
      </div>
      {loadError && (
        <p role="alert" className="notice error">
          {loadError}
          <button onClick={load}>Retry</button>
        </p>
      )}
      {!deal && !loadError && (
        <div className="empty" role="status">
          Loading transaction…
        </div>
      )}
      {deal && (
        <>
          <div className="bar deal-title">
            <h1 className="page-title">{deal.name}</h1>
            <div className="flex items-center gap-3">
              <span className="muted text-xs">{summary(deal)}</span>
              <b className="price">{formatMoney(deal.price * deal.quantity, deal.currency)}</b>
            </div>
          </div>
          {error && !modal && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          <div className="deal-view" data-actions={buttons.length > 0}>
            <aside className="deal-details relife-card">
              <button
                className="deal-toggle"
                aria-expanded={expanded}
                aria-controls="deal-info"
                onClick={() => setExpanded(!expanded)}
              >
                {deal.payment && deal.status !== 'vouched' ? 'Details and payment' : 'Transaction details'}
                <ChevronDown size={17} />
              </button>
              <div id="deal-info">
                <div className="deal-meta">
                  <h2>Transaction details</h2>
                  <time className="muted" dateTime={deal.createdAt}>
                    {when.format(new Date(deal.createdAt))}
                  </time>
                </div>
                <Participants deal={deal} />
                {!ended && deal.status !== 'vouched' && <Payment payment={deal.payment} />}
              </div>
              {deal.status === 'vouched' && (
                <p className="mt-4 text-sm text-emerald-300" role="status">
                  {deal.midman ? 'Vouches published. ' : 'Vouch published. '}
                  {deal.actions.includes('close')
                    ? 'You can close this transaction.'
                    : 'The ' + (deal.midman ? 'midman' : 'seller') + ' can close this transaction.'}
                </p>
              )}
              {buttons.length > 0 && (
                <div className="deal-actions">
                  {buttons.map((action) => {
                    const [label, Icon] = actions[action];
                    return (
                      <button
                        key={action}
                        type="button"
                        aria-label={action === 'vouch' ? undefined : label}
                        disabled={!!pending}
                        className={action === 'cancel' ? 'btn error' : 'btn primary'}
                        onClick={() => submit(action)}
                      >
                        <Icon size={16} />
                        {action === 'vouch' ? (
                          deal.midman ? (
                            'Leave two vouches'
                          ) : (
                            'Leave a vouch'
                          )
                        ) : buttons.length > 1 ? (
                          <span>
                            {label.split(' ')[0]}
                            <span className="deal-command-tail"> transaction</span>
                          </span>
                        ) : (
                          label
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>
            {ended ? (
              <div className="empty">
                <LockKeyhole size={24} />
                <p>
                  {deal.status === 'closed'
                    ? 'Transaction closed. Chat history deleted.'
                    : 'Transaction cancelled.'}
                </p>
              </div>
            ) : (
              <Conversation deal={deal} busy={!!pending} submit={submit} />
            )}
          </div>
          {!!deal.vouches?.length && (
            <div className="vouch-grid">
              {deal.vouches.map((vouch) => (
                <Review key={vouch.id} vouch={vouch} showType />
              ))}
            </div>
          )}
          {modal && deal.actions.includes(modal) && (
            <Dialog
              title={modal === 'vouch' && deal.midman ? 'Leave two vouches' : actions[modal][0]}
              close={dismiss}
              busy={!!pending}
            >
              {error && (
                <p role="alert" className="error px-5 pt-4 text-sm">
                  {error}
                </p>
              )}
              {modal === 'vouch' ? (
                <Feedback deal={deal} send={send} busy={!!pending} />
              ) : (
                <div className="editor">
                  <p>{actions[modal][2]}</p>
                  <div className="form-actions">
                    <button className="btn" disabled={!!pending} onClick={dismiss}>
                      Go back
                    </button>
                    <button className="btn primary" disabled={!!pending} onClick={() => send(modal)}>
                      {pending ? 'Saving…' : actions[modal][0]}
                    </button>
                  </div>
                </div>
              )}
            </Dialog>
          )}
        </>
      )}
    </>
  );
}

export default function Transactions({ deals, selectedId, onSelect, refresh }) {
  if (selectedId)
    return <Transaction key={selectedId} id={selectedId} onSelect={onSelect} refresh={refresh} />;
  return <TransactionList deals={deals} onSelect={onSelect} refresh={refresh} />;
}
