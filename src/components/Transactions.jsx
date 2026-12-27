import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowDown,
  AtSign,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  ImagePlus,
  LockKeyhole,
  MessagesSquare,
  Paperclip,
  PlayCircle,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Star,
  Webhook,
  X,
  XCircle,
} from 'lucide-react';
import { request } from '../lib/api';
import { compressImageFile, currencySymbol } from '../lib/imageUtils';
import DealWebhookPanel, { closeDedicatedDealWebhook, createDedicatedDealWebhook } from './DealWebhookPanel';
import Dialog from './Dialog';
import { CheckBackgroundButton, ProfileAvatar, ProfileTrigger } from './UserProfileBadge';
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
  waiting: 'In Queue',
  queued: 'In Queue',
  ongoing: 'Ongoing',
  active: 'In Queue',
  completed: 'Awaiting feedback',
  vouched: 'Vouched',
  closed: 'Closed',
  cancelled: 'Cancelled',
};
const actions = {
  claim: ['Claim transaction', ShieldCheck],
  ongoing: [
    'Ongoing',
    PlayCircle,
    'Mark this transaction as Ongoing so the buyer knows work has started.',
  ],
  complete: [
    'Done Transaction',
    CheckCircle2,
    'Confirm that payment and delivery are done. Both buyer and seller will then be required to leave vouches before closing.',
  ],
  vouch: ['Leave required vouch', Star],
  close: [
    'Close Transaction',
    LockKeyhole,
    'This permanently deletes the chat and attachments for everyone. Published vouches stay visible.',
  ],
  cancel: [
    'Cancel Transaction',
    XCircle,
    'This cancels the transaction and permanently deletes the chat and attachments for everyone.',
  ],
};

function effectiveStatusKey(status, stage) {
  if (status === 'active') return stage === 'ongoing' ? 'ongoing' : 'queued';
  return status;
}

function Status({ status, stage }) {
  const key = effectiveStatusKey(status, stage);
  return (
    <span className="deal-status" data-status={key}>
      {labels[key] || status}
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
                        <Status status={d.status} stage={d.stage} />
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
  // With midman: Seller vouches ONLY midman; Buyer vouches BOTH seller (with optional proof) & midman (no image)
  // Direct (no midman): Buyer vouches seller; Seller vouches buyer (both with optional proof image)
  const recipients =
    deal.role === 'seller'
      ? deal.midman
        ? ['midman']
        : ['buyer']
      : deal.midman
        ? ['seller', 'midman']
        : ['seller'];
  const [proofs, setProofs] = useState({});
  const [imgErr, setImgErr] = useState('');
  const [readingRole, setReadingRole] = useState('');

  async function pickProof(role, e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImgErr('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setImgErr('Choose a PNG, JPG, or WebP screenshot as transaction proof.');
      return;
    }
    setReadingRole(role);
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidth: 1200,
        maxHeight: 1200,
        quality: 0.84,
        forceJpeg: true,
      });
      setProofs((prev) => ({ ...prev, [role]: dataUrl }));
    } catch (err) {
      setImgErr(err.message || 'Could not prepare proof image.');
    } finally {
      setReadingRole('');
    }
  }

  function submit(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const payload = {};
    for (const role of recipients) {
      payload[role] = {
        rating: Number(values.get(role)),
        text: values.get(role + 'Text').trim(),
        ...(role !== 'midman' && proofs[role] ? { image: proofs[role] } : {}),
      };
    }
    send('vouch', payload);
  }
  return (
    <form className="editor" onSubmit={submit}>
      <p className="muted text-xs">
        {recipients.length > 1
          ? 'Required before closing: vouch the seller (with optional proof photo) and the midman.'
          : recipients[0] === 'midman'
            ? 'Required before closing: vouch the midman. Your review will be combined with the buyer’s review in 1 verified midman vouch.'
            : `Required before closing: vouch the ${recipients[0]} (optional proof photo supported).`}
      </p>
      {imgErr && (
        <p role="alert" className="error text-xs">
          {imgErr}
        </p>
      )}
      {recipients.map((role) => (
        <fieldset key={role} className="space-y-2.5" disabled={busy || !!readingRole}>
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
            placeholder={
              role === 'midman'
                ? 'Short feedback for the midman (optional, no proof image needed)'
                : 'Write a public review (optional)'
            }
            aria-label={'Review for ' + role}
          />
          {role !== 'midman' ? (
            <div className="space-y-2">
              {proofs[role] ? (
                <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 p-2">
                  <img
                    src={proofs[role]}
                    alt="Transaction proof preview"
                    className="h-14 w-20 rounded-lg object-cover"
                  />
                  <span className="min-w-0 flex-1 text-xs text-emerald-300">Transaction proof attached</span>
                  <button
                    type="button"
                    className="btn plain error !min-h-8 !px-2 text-xs"
                    onClick={() =>
                      setProofs((prev) => {
                        const next = { ...prev };
                        delete next[role];
                        return next;
                      })
                    }
                  >
                    <X size={14} /> Remove
                  </button>
                </div>
              ) : (
                <label className="!inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]">
                  <ImagePlus size={15} className="text-cyan-300" />
                  <span>{readingRole === role ? 'Preparing proof image…' : 'Attach proof screenshot (optional)'}</span>
                  <input
                    type="file"
                    hidden
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => pickProof(role, e)}
                  />
                </label>
              )}
            </div>
          ) : (
            <p className="muted text-[11px]">
              No proof photo needed for midman — buyer & seller reviews are grouped together on one card.
            </p>
          )}
        </fieldset>
      ))}
      <div className="form-actions">
        <button className="btn primary" disabled={busy || !!readingRole}>
          {busy ? 'Publishing…' : recipients.length > 1 ? 'Publish both vouches' : 'Publish vouch'}
        </button>
      </div>
    </form>
  );
}

function Payment({ payment }) {
  const [copied, setCopied] = useState('');
  const [zoomQr, setZoomQr] = useState(false);
  if (!payment?.label && !payment?.details && !payment?.qrImage) return null;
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
    <section className="deal-payment space-y-2.5">
      <div className="bar">
        <h3>{payment.label}</h3>
        {payment.details && (
          <button className="link" onClick={copy}>
            {copied === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
            {copied || 'Copy'}
          </button>
        )}
      </div>
      {payment.mode !== 'qr' && payment.details && <p className="whitespace-pre-wrap">{payment.details}</p>}
      {payment.mode !== 'details' && payment.qrImage && (
        <button
          type="button"
          className="block cursor-zoom-in"
          aria-label="Enlarge QR code"
          onClick={() => setZoomQr(true)}
        >
          <img
            src={payment.qrImage}
            alt={payment.label + ' QR code'}
            className="max-h-44 rounded-lg bg-white p-2"
          />
        </button>
      )}
      {zoomQr && (
        <Dialog title={payment.label + ' QR code'} close={() => setZoomQr(false)}>
          <div className="editor">
            <img
              src={payment.qrImage}
              alt={payment.label + ' QR code'}
              className="mx-auto max-h-[70dvh] rounded-lg bg-white p-3"
            />
          </div>
        </Dialog>
      )}
    </section>
  );
}

function Participants({ deal }) {
  const idMap = {
    buyer: deal.buyerId,
    seller: deal.kind === 'store_order' ? '' : deal.sellerId,
    midman: deal.midmanId,
  };
  const avatarMap = {
    buyer: deal.buyerAvatar,
    seller: deal.sellerAvatar,
    midman: deal.midmanAvatar,
  };
  return (
    <div className="space-y-3">
      <div className="relife-subcard space-y-1.5 rounded-xl p-3 text-xs">
        <div className="flex items-start justify-between gap-2">
          <span className="muted shrink-0">Item</span>
          <strong className="text-right text-white">{deal.name}</strong>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="muted">Amount</span>
          <strong className="text-emerald-300 tabular-nums">
            {deal.quantity} × {formatMoney(deal.price, deal.currency)} ={' '}
            {formatMoney(deal.price * deal.quantity, deal.currency)}
          </strong>
        </div>
        {(deal.payment?.label || deal.paymentMethodLabel) && (
          <div className="flex items-center justify-between gap-2">
            <span className="muted">Payment method</span>
            <span className="font-medium text-white">{deal.payment?.label || deal.paymentMethodLabel}</span>
          </div>
        )}
        {deal.mediated && (
          <div className="flex items-center justify-between gap-2">
            <span className="muted">Midman status</span>
            <span className={deal.midman ? 'font-medium text-cyan-300' : 'font-medium text-amber-300'}>
              {deal.midman ? `Claimed by ${deal.midman}` : 'Waiting to be claimed'}
            </span>
          </div>
        )}
      </div>

      <dl className="deal-people">
        {['buyer', 'seller', 'midman'].map(
          (role) =>
            (deal[role] || (role === 'midman' && (deal.mediated || deal.status === 'waiting'))) && (
              <div key={role}>
                <dt>{role}</dt>
                <dd className="flex flex-wrap items-center gap-1.5">
                  {idMap[role] ? (
                    <ProfileTrigger
                      profileId={idMap[role]}
                      name={deal[role]}
                      title={`${role[0].toUpperCase() + role.slice(1)} background`}
                    >
                      <ProfileAvatar src={avatarMap[role]} name={deal[role]} size="sm" />
                      <span>{deal[role]}</span>
                    </ProfileTrigger>
                  ) : (
                    <span>{deal[role] || 'Unassigned'}</span>
                  )}
                  {role === deal.role && <span className="rank">You</span>}
                </dd>
              </div>
            ),
        )}
      </dl>
      <div className="flex flex-wrap gap-2">
        {idMap.buyer && (
          <CheckBackgroundButton
            profileId={idMap.buyer}
            label="Check buyer background"
            className="btn !min-h-8 !px-2.5 text-xs"
          />
        )}
        {idMap.seller && (
          <CheckBackgroundButton
            profileId={idMap.seller}
            label="Check seller background"
            className="btn !min-h-8 !px-2.5 text-xs"
          />
        )}
      </div>
    </div>
  );
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function MessageAttachment({ attachment }) {
  const [zoom, setZoom] = useState(false);
  if (!attachment?.url) return null;
  const mime = String(attachment.mime || '');
  if (mime.startsWith('image/')) {
    return (
      <div className="mt-2">
        <button
          type="button"
          className="block cursor-zoom-in"
          aria-label={'View ' + attachment.name}
          onClick={() => setZoom(true)}
        >
          <img
            src={attachment.url}
            alt={attachment.name}
            className="max-h-56 max-w-full rounded-lg border border-white/10 object-contain"
          />
        </button>
        {zoom && (
          <Dialog wide title={attachment.name} close={() => setZoom(false)}>
            <div className="editor space-y-3">
              <img src={attachment.url} alt={attachment.name} className="mx-auto max-h-[75dvh] object-contain" />
              <div className="form-actions">
                <a href={attachment.url} download={attachment.name} className="btn primary">
                  <Download size={15} />
                  Download
                </a>
              </div>
            </div>
          </Dialog>
        )}
      </div>
    );
  }
  if (mime.startsWith('video/')) {
    return (
      <div className="mt-2">
        <video
          controls
          playsInline
          preload="metadata"
          src={attachment.url}
          className="max-h-64 max-w-full rounded-lg border border-white/10 bg-black"
        />
      </div>
    );
  }
  return (
    <a
      href={attachment.url}
      download={attachment.name}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 inline-flex max-w-full items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-zinc-100 hover:border-white/35"
    >
      <FileText size={15} className="shrink-0 text-cyan-300" />
      <span className="truncate font-medium">{attachment.name}</span>
      {attachment.size > 0 && <span className="muted shrink-0">{formatFileSize(attachment.size)}</span>}
      <Download size={14} className="shrink-0 text-zinc-400" />
    </a>
  );
}

function excerpt(message) {
  return message.text?.replace(/\s+/g, ' ').slice(0, 140) || message.attachment?.name || 'Attachment';
}

function MessageText({ message }) {
  if (!message.mentions?.length) return <p>{message.text}</p>;
  const parts = [];
  let offset = 0;
  for (const { start, end, mine } of message.mentions) {
    parts.push(message.text.slice(offset, start));
    parts.push(<mark key={start} className={mine ? 'for-me' : ''}>{message.text.slice(start, end)}</mark>);
    offset = end;
  }
  return <p>{parts}{message.text.slice(offset)}</p>;
}

// Keep the message list and attachment viewers stable while someone types.
const MessageThread = memo(function MessageThread({ messages, canMessage, onReply, jumpTo }) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  return messages.map((m, idx) => {
    const prev = idx > 0 ? messages[idx - 1] : null;
    const curMs = Date.parse(m.createdAt) || 0;
    const prevMs = prev ? Date.parse(prev.createdAt) || 0 : 0;
    // Rolling 3-minute window: any new message within 3 min of the previous extends the window another 3 min.
    const showTimeDivider = !prev || curMs - prevMs > 3 * 60_000;
    const sameSender = Boolean(
      prev &&
        !showTimeDivider &&
        prev.mine === m.mine &&
        (prev.profileId ? prev.profileId === m.profileId : prev.name === m.name && prev.role === m.role),
    );
    const stamp = when.format(new Date(m.createdAt));
    const quoted = byId.get(m.replyTo);
    return (
      <div key={m.id} className={sameSender ? 'deal-msg-wrap grouped' : 'deal-msg-wrap'}>
        {showTimeDivider && (
          <div className="deal-time-divider">
            <time dateTime={m.createdAt}>{stamp}</time>
          </div>
        )}
        <article
          className={'deal-message' + (m.mine ? ' own' : '') + (sameSender ? ' grouped' : '')}
          title={stamp}
          id={'deal-msg-' + m.id}
          tabIndex={-1}
          aria-label={m.mine ? 'Your message' : 'Message from ' + m.name}
        >
          {!m.mine && !sameSender && (
            <div className="deal-author">
              {m.profileId ? (
                <ProfileTrigger profileId={m.profileId} name={m.name} title={`${m.name}'s background`}>
                  <ProfileAvatar src={m.avatar} name={m.name} size="sm" />
                  <strong>{m.name}</strong>
                </ProfileTrigger>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <ProfileAvatar src={m.avatar} name={m.name} size="sm" />
                  <strong>{m.name}</strong>
                </span>
              )}
              <span className="capitalize">{m.role}</span>
            </div>
          )}
          <div className="deal-line">
            <div className="deal-content">
              {quoted && (
                <button
                  type="button"
                  className="deal-quote"
                  onClick={() => jumpTo(quoted.id)}
                  aria-label={'Go to message by ' + quoted.name}
                >
                  <strong>{quoted.mine ? 'You' : quoted.name}</strong>
                  <span>{excerpt(quoted)}</span>
                </button>
              )}
              {m.text && <MessageText message={m} />}
              {m.attachment && <MessageAttachment attachment={m.attachment} />}
            </div>
            {canMessage && (
              <button
                type="button"
                className="icon-btn deal-reply"
                aria-label={'Reply to ' + (m.mine ? 'yourself' : m.name)}
                title="Reply"
                onClick={() => onReply(m.id)}
              >
                <Reply size={16} />
              </button>
            )}
          </div>
        </article>
      </div>
    );
  });
});

function Conversation({
  deal,
  busy,
  submit,
  activeTab,
  onTabChange,
  showWebhookTab,
  webhookUnread,
  onDealUpdated,
  onWebhookMessage,
  initialWebhookUrl,
}) {
  const [draft, setDraft] = useState('');
  const [replyId, setReplyId] = useState('');
  const [mention, setMention] = useState(null);
  const [selected, setSelected] = useState(0);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [attachError, setAttachError] = useState('');
  const [readingFile, setReadingFile] = useState(false);
  const log = useRef(null);
  const atBottom = useRef(true);
  const input = useRef(null);
  const filePicker = useRef(null);
  const messages = deal.messages || [];
  const last = messages.at(-1);
  const canMessage = deal.actions.includes('message');
  const reply = replyId ? messages.find((message) => message.id === replyId) : null;
  const targets = deal.mentionTargets || [];
  const suggestions = mention
    ? targets.filter((person) =>
        [person.name, person.handle, person.role].some((label) => label.toLowerCase().includes(mention.query)),
      )
    : [];
  const index = selected % (suggestions.length || 1);

  const startReply = useCallback((id) => {
    setReplyId(id);
    setMention(null);
    input.current?.focus();
  }, []);

  const jumpTo = useCallback((id) => {
    const box = log.current;
    const target = document.getElementById('deal-msg-' + id);
    if (!target || !box.contains(target)) return;
    box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top
      - (box.clientHeight - target.offsetHeight) / 2;
    target.focus({ preventScroll: true });
  }, []);

  function updateMention(editor) {
    const { value, selectionStart: caret, selectionEnd } = editor;
    const match = value.slice(0, caret).match(/(?:^|[\s(,;:!?])@([\p{L}\p{N}_.-]*)$/u);
    if (!match || caret !== selectionEnd) {
      setMention(null);
      return;
    }
    const start = caret - match[1].length - 1;
    const suffix = value.slice(caret).match(/^[\p{L}\p{N}_.-]*/u)[0];
    const end = caret + suffix.length;
    const query = match[1].toLowerCase();
    if (mention?.start === start && mention.end === end && mention.query === query) return;
    setMention({ start, end, query });
    setSelected(0);
  }

  function openMentions() {
    const editor = input.current;
    editor.focus();
    if (suggestions.length) {
      setMention(null);
      return;
    }
    setMention({ start: editor.selectionStart, end: editor.selectionEnd, query: '' });
    setSelected(0);
  }

  function selectMention(person) {
    const { start, end } = mention;
    const leading = start && !/[\s(,;:!?]/.test(draft[start - 1]) ? ' ' : '';
    const trailing = /^\s/.test(draft.slice(end)) ? '' : ' ';
    const text = leading + '@' + person.handle + trailing;
    const next = draft.slice(0, start) + text + draft.slice(end);
    if (next.length > 1000) {
      setAttachError('Shorten the message to add a mention.');
      setMention(null);
      return;
    }
    setDraft(next);
    setSelected(0);
    setMention(null);
    const editor = input.current;
    editor.focus();
    requestAnimationFrame(() => {
      if (editor === input.current && editor.value === next) {
        editor.setSelectionRange(start + text.length, start + text.length);
      }
    });
  }

  function handleKeyDown(e) {
    if (e.nativeEvent.isComposing) return;
    if (suggestions.length && !e.shiftKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
        setSelected(next);
        document.getElementById('chat-target-' + next)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        selectMention(suggestions[index]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.currentTarget.form.requestSubmit();
    }
  }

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

  async function pickAttachment(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachError('');
    setReadingFile(true);
    try {
      let dataUrl = '';
      if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        dataUrl = await compressImageFile(file, {
          maxWidth: 1440,
          maxHeight: 1440,
          quality: 0.84,
          forceJpeg: true,
        });
      } else {
        if (file.size > 3_100_000) {
          throw new Error('File or video must be 3 MB or smaller.');
        }
        dataUrl = await readAsDataUrl(file);
      }
      setAttachment({ name: file.name, mime: file.type || 'application/octet-stream', size: file.size, dataUrl });
    } catch (err) {
      setAttachError(err.message);
    } finally {
      setReadingFile(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const text = draft.trim();
    if ((!text && !attachment) || busy || readingFile) return;
    const command = text.toLowerCase().slice(1);
    if (!reply && !attachment && text.startsWith('/') && actions[command] && deal.actions.includes(command)) {
      submit(command);
      setDraft('');
    } else if (
      await submit('message', {
        text,
        ...(reply ? { replyTo: reply.id } : {}),
        ...(attachment ? { attachment: { name: attachment.name, dataUrl: attachment.dataUrl } } : {}),
      })
    ) {
      setDraft((prev) => (prev === draft ? '' : prev));
      setReplyId((prev) => (prev === replyId ? '' : prev));
      setMention(null);
      setAttachment(null);
      setAttachError('');
      input.current?.focus();
    }
  }

  return (
    <section className="deal-conversation relife-card">
      <div className="deal-conv-header">
        <div className="deal-conv-tabs" role="tablist" aria-label="Transaction communication tabs">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'chat'}
            className={'deal-conv-tab' + (activeTab === 'chat' ? ' active' : '')}
            onClick={() => onTabChange('chat')}
          >
            <LockKeyhole size={14} />
            <span>Private chat</span>
          </button>
          {showWebhookTab && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'webhook'}
              className={'deal-conv-tab' + (activeTab === 'webhook' ? ' active' : '')}
              onClick={() => onTabChange('webhook')}
            >
              <Webhook size={14} />
              <span>Webhook</span>
              {deal.hasWebhook && <span className="deal-webhook-dot" aria-hidden="true" />}
              {webhookUnread > 0 && activeTab !== 'webhook' && (
                <span className="deal-webhook-badge">{webhookUnread}</span>
              )}
            </button>
          )}
        </div>
        {activeTab === 'chat' && canMessage && targets.length > 0 && (
          <button
            type="button"
            className="deal-mention-trigger"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openMentions}
            aria-expanded={!!suggestions.length}
            aria-haspopup="listbox"
          >
            <AtSign size={15} /> Mention
          </button>
        )}
      </div>
      {activeTab === 'webhook' && showWebhookTab ? (
        <DealWebhookPanel
          deal={deal}
          onDealUpdated={onDealUpdated}
          onNewMessage={onWebhookMessage}
          initialWebhookUrl={initialWebhookUrl}
        />
      ) : (
        <>
      <div
        className="deal-log"
        ref={log}
        role="log"
        aria-label="Transaction messages"
        onScroll={(e) => {
          const box = e.currentTarget;
          atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 50;
          setScrolledUp(!atBottom.current);
        }}
      >
        {messages.length ? (
          <MessageThread messages={messages} canMessage={canMessage} onReply={startReply} jumpTo={jumpTo} />
        ) : (
          <div className="deal-no-messages">
            <MessagesSquare size={24} />
            {deal.status === 'waiting' ? 'Waiting for a midman' : 'No messages yet'}
          </div>
        )}
      </div>
      {scrolledUp && (
        <div className="deal-jump">
          <button type="button" onClick={() => { log.current.scrollTop = log.current.scrollHeight; }}>
            <ArrowDown size={14} /> Latest
          </button>
        </div>
      )}
      {attachError && (
        <p role="alert" className="error px-4 pt-2 text-xs">
          {attachError}
        </p>
      )}
      {attachment && (
        <div className="mx-3 mt-2 flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs">
          {attachment.mime.startsWith('image/') ? (
            <img src={attachment.dataUrl} alt="" className="size-9 rounded object-cover" />
          ) : (
            <FileText size={16} className="shrink-0 text-cyan-300" />
          )}
          <span className="min-w-0 flex-1 truncate text-white">{attachment.name}</span>
          <span className="muted shrink-0">{formatFileSize(attachment.size)}</span>
          <button
            type="button"
            aria-label="Remove attachment"
            className="icon-btn !size-7"
            onClick={() => setAttachment(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {canMessage && reply && (
        <div className="deal-reply-preview">
          <Reply size={16} />
          <div>
            <strong>Replying to {reply.mine ? 'yourself' : reply.name}</strong>
            <span>{excerpt(reply)}</span>
          </div>
          <button type="button" className="icon-btn" aria-label="Cancel reply" onClick={() => setReplyId('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {canMessage && (
        <form className="deal-composer" onSubmit={handleSubmit}>
          {!!suggestions.length && (
            <div className="deal-targets" id="chat-targets" role="listbox" aria-label="Mention in this chat">
              {suggestions.map((person, i) => (
                <button
                  type="button"
                  key={person.handle}
                  role="option"
                  id={'chat-target-' + i}
                  aria-selected={index === i}
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectMention(person)}
                >
                  <ProfileAvatar src={person.avatar} name={person.name} />
                  <strong>{person.name}</strong>
                  <span>@{person.handle}</span>
                  {person.role !== person.handle && <small>{person.role}</small>}
                </button>
              ))}
            </div>
          )}
          <input
            ref={filePicker}
            type="file"
            hidden
            accept="image/*,video/*,.pdf,.txt,.zip,.doc,.docx"
            onChange={pickAttachment}
          />
          <button
            type="button"
            className="icon-btn shrink-0"
            aria-label="Attach photo, video, or file"
            title="Attach photo, video, or file (up to 3 MB)"
            disabled={busy || readingFile}
            onClick={() => filePicker.current?.click()}
          >
            <Paperclip size={17} />
          </button>
          <textarea
            ref={input}
            className="field"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              updateMention(e.target);
            }}
            onSelect={(e) => updateMention(e.target)}
            onBlur={(e) => {
              if (!e.relatedTarget?.closest('.deal-targets')) setMention(null);
            }}
            aria-label="Message"
            aria-autocomplete="list"
            aria-controls={suggestions.length ? 'chat-targets' : undefined}
            aria-activedescendant={suggestions.length ? 'chat-target-' + index : undefined}
            enterKeyHint="send"
            rows={1}
            placeholder={readingFile ? 'Preparing attachment…' : 'Message or @mention'}
            maxLength={1000}
            onKeyDown={handleKeyDown}
          />
          <button
            className="btn primary"
            aria-label="Send message"
            disabled={(!draft.trim() && !attachment) || busy || readingFile}
            onMouseDown={(e) => {
              if (document.activeElement === input.current) e.preventDefault();
            }}
          >
            <Send size={17} />
          </button>
        </form>
      )}
        </>
      )}
    </section>
  );
}

function TranscriptBox({ deal }) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const downloadUrl = `/api/deals?transcript=${encodeURIComponent(deal.id)}`;

  async function togglePreview() {
    if (preview) {
      setPreview(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { transcript } = await request(`deals?transcript=${encodeURIComponent(deal.id)}&preview=1`);
      setPreview(transcript?.text || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="relife-card flex flex-col items-center justify-center gap-4 rounded-2xl p-6 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-white/5 text-cyan-300">
        {deal.hasTranscript ? <FileText size={24} /> : <LockKeyhole size={24} />}
      </div>
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-white">
          {deal.status === 'vouched'
            ? 'Live chat removed — Auto-Transcript saved'
            : deal.status === 'closed'
              ? 'Transaction closed — Transcript archived'
              : 'Transaction cancelled'}
        </h2>
        <p className="muted max-w-md text-xs leading-relaxed">
          {deal.hasTranscript
            ? 'The live chat has been removed and saved as a downloadable transcript visible only to the Buyer, Seller, and Support+.'
            : 'Chat history is no longer active.'}
        </p>
      </div>
      {deal.hasTranscript && deal.canDownloadTranscript && (
        <div className="flex flex-wrap justify-center gap-2">
          <a
            href={downloadUrl}
            download={`relife-transcript-${deal.id.slice(0, 8)}.txt`}
            className="btn primary"
          >
            <Download size={16} />
            Download transcript (.txt)
          </a>
          <button type="button" className="btn" disabled={loading} onClick={togglePreview}>
            <FileText size={16} />
            {loading ? 'Loading…' : preview ? 'Hide preview' : 'View transcript'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="error text-xs">
          {error}
        </p>
      )}
      {preview != null && (
        <pre className="max-h-80 w-full overflow-auto rounded-xl border border-white/10 bg-black/40 p-4 text-left font-mono text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
          {preview}
        </pre>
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
  const [chatTab, setChatTab] = useState('chat');
  const [webhookUnread, setWebhookUnread] = useState(0);
  const [createdWebhookUrl, setCreatedWebhookUrl] = useState('');
  const reading = useRef(null);
  const ended = !!deal && ['closed', 'cancelled'].includes(deal.status);
  const chatArchived = !!deal && ['vouched', 'closed', 'cancelled'].includes(deal.status);
  const showWebhookTab = !!deal && (deal.hasWebhook || deal.canManageWebhook);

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
      if (['complete', 'cancel', 'close'].includes(action) && deal?.hasWebhook) {
        closeDedicatedDealWebhook(id);
      }
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setPending('');
    }
  }

  async function handleCreateWebhook() {
    if (pending) return;
    setPending('webhook');
    setError('');
    try {
      const res = await createDedicatedDealWebhook(id);
      if (res.deal) setDeal(res.deal);
      if (res.webhook?.webhookUrl) setCreatedWebhookUrl(res.webhook.webhookUrl);
      setChatTab('webhook');
      refresh();
    } catch (err) {
      setError(err.message || 'Could not create webhook.');
    } finally {
      setPending('');
    }
  }

  function submit(action, payload) {
    setError('');
    if (action === 'message' || action === 'claim' || action === 'ongoing') return send(action, payload);
    open(action);
  }

  const buttons = (deal?.actions || []).filter((a) => {
    if (!actions[a]) return false;
    // Never show Leave vouch before Done Transaction is confirmed by the assigned midman (or seller on direct deals)!
    if (a === 'vouch' && (deal.status !== 'completed' || !deal.doneConfirmed)) return false;
    return true;
  });
  return (
    <>
      <div className="bar deal-back">
        <button className="link" onClick={() => onSelect('')} disabled={!!pending}>
          <ArrowLeft size={16} />
          Transactions
        </button>
        {deal && <Status status={deal.status} stage={deal.stage} />}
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
                {deal.status === 'active' && deal.kind !== 'store_order' && (deal.role === 'buyer' || (deal.role === 'seller' && deal.mediated)) && (
                  <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-zinc-300">
                    {deal.mediated
                      ? `Vouches unlock after ${deal.midman} confirms the transaction is complete.`
                      : 'Vouches unlock after the seller confirms the transaction is complete.'}
                  </p>
                )}
              </div>
              {deal.status === 'completed' && deal.doneConfirmed && (
                <div className="mt-4 space-y-2 rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">
                  <p className="flex items-center gap-1.5 font-semibold text-emerald-300">
                    <CheckCircle2 size={14} /> Done Transaction confirmed
                    {deal.doneClickedBy ? ` by ${deal.doneClickedBy}` : ''}
                  </p>
                  <p className="font-semibold">Required vouches before closing:</p>
                  <p>
                    Buyer vouch: <b>{deal.buyerVouched ? 'Done' : 'Pending'}</b> · Seller vouch:{' '}
                    <b>{deal.sellerVouched ? 'Done' : 'Pending'}</b>
                  </p>
                  {(deal.role === 'midman' || deal.role === 'owner' || (!deal.mediated && deal.role === 'seller')) && (
                    <>
                      <p className="text-amber-200/80">
                        Waiting for the buyer and seller to click <b>Leave two vouches</b> on their screen. Close
                        Transaction unlocks automatically once both vouch.
                      </p>
                      <button
                        type="button"
                        disabled
                        className="btn mt-1 w-full cursor-not-allowed opacity-55"
                        title="Waiting for both buyer and seller to submit their vouches"
                      >
                        <LockKeyhole size={15} />
                        Close Transaction (waiting for vouches)
                      </button>
                    </>
                  )}
                </div>
              )}
              {deal.status === 'vouched' && (
                <p className="mt-4 text-sm text-emerald-300" role="status">
                  All required vouches published.{' '}
                  {deal.actions.includes('close')
                    ? 'You can now close this transaction.'
                    : 'Waiting for the ' + (deal.midman ? 'midman' : 'seller') + ' to close this transaction.'}
                </p>
              )}
              {(buttons.length > 0 || (deal.canManageWebhook && !deal.hasWebhook && !ended)) && (
                <div className="deal-actions">
                  {buttons.map((action) => {
                    const [label, Icon] = actions[action];
                    return (
                      <button
                        key={action}
                        type="button"
                        aria-label={action === 'vouch' ? undefined : label}
                        disabled={!!pending}
                        className={
                          action === 'cancel'
                            ? 'btn error'
                            : action === 'ongoing'
                              ? 'btn !border-cyan-400/40 !bg-cyan-500/20 !text-cyan-100 hover:!bg-cyan-500/30'
                              : 'btn primary'
                        }
                        onClick={() => submit(action)}
                      >
                        <Icon size={16} />
                        {action === 'vouch' ? (
                          deal.midman ? (
                            deal.role === 'seller' ? 'Vouch midman' : 'Leave two vouches'
                          ) : (
                            'Leave a vouch'
                          )
                        ) : action === 'ongoing' ? (
                          pending === 'ongoing' ? 'Updating…' : 'Ongoing'
                        ) : buttons.length > 1 ? (
                          <span>
                            {label.split(' ')[0]}
                            <span className="deal-command-tail"> Transaction</span>
                          </span>
                        ) : (
                          label
                        )}
                      </button>
                    );
                  })}
                  {deal.canManageWebhook && !deal.hasWebhook && !ended && (
                    <button
                      type="button"
                      disabled={!!pending}
                      className="btn !border-indigo-400/40 !bg-indigo-500/20 !text-indigo-100 hover:!bg-indigo-500/30"
                      onClick={handleCreateWebhook}
                    >
                      <Webhook size={16} />
                      {pending === 'webhook' ? 'Creating…' : 'Create Webhook'}
                    </button>
                  )}
                </div>
              )}
            </aside>
            {chatArchived ? (
              <TranscriptBox deal={deal} />
            ) : (
              <Conversation
                deal={deal}
                busy={!!pending}
                submit={submit}
                activeTab={chatTab}
                onTabChange={(nextTab) => {
                  setChatTab(nextTab);
                  if (nextTab === 'webhook') setWebhookUnread(0);
                }}
                showWebhookTab={showWebhookTab}
                webhookUnread={webhookUnread}
                onDealUpdated={(updated) => updated && setDeal(updated)}
                onWebhookMessage={() => {
                  setWebhookUnread((c) => (chatTab === 'webhook' ? 0 : c + 1));
                }}
                initialWebhookUrl={createdWebhookUrl}
              />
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
              title={
                modal === 'vouch' && deal.midman
                  ? deal.role === 'seller'
                    ? 'Vouch midman'
                    : 'Leave two vouches'
                  : actions[modal][0]
              }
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
