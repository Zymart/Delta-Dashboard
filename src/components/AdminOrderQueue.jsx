import { useState } from 'react';
import { Image, MessagesSquare, Plus, Trash2 } from 'lucide-react';
import { currencySymbol } from '../lib/imageUtils.js';
import { formatDurationLabel } from '../lib/timeUtils.js';
import {
  AdminDialog,
  CopyButton,
  Field,
  SearchBox,
  card,
  danger,
  empty,
  field,
  heading,
  muted,
  primary,
  request,
  row,
  secondary,
  toolbar,
} from './AdminControls.jsx';

function OrderReview({ order, review }) {
  const [message, setMessage] = useState('');
  const [highlights, setHighlights] = useState([]);
  const canApprove = order.canApprove !== false;
  const canReject = order.canReject !== false;
  const update = (id, patch) =>
    setHighlights(highlights.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  if (!canApprove && !canReject) {
    return (
      <p className={muted + ' border-t border-white/10 pt-3'}>
        View-only access — approve/reject permissions are not enabled for your role.
      </p>
    );
  }

  function send(action) {
    if (action === 'rejectOrder' && !window.confirm('Reject order ' + order.id + '?')) return;
    review({ action, orderId: order.id, ownerMessage: message, highlights });
  }

  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      <Field label="Message to buyer">
        <textarea
          className={field}
          rows={2}
          maxLength={2000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </Field>
      {canApprove &&
        highlights.map((h) => (
          <div key={h.id} className="admin-highlight flex flex-col gap-2 sm:flex-row">
            <input
              aria-label="Highlight label"
              className={field + ' sm:max-w-44'}
              value={h.label}
              placeholder="Label"
              maxLength="80"
              onChange={(e) => update(h.id, { label: e.target.value })}
            />
            <input
              aria-label="Highlight value"
              className={field}
              value={h.value}
              placeholder="Value or URL"
              maxLength="600"
              onChange={(e) => update(h.id, { value: e.target.value })}
            />
            <button
              className={danger}
              aria-label="Remove highlight"
              onClick={() => setHighlights(highlights.filter((item) => item.id !== h.id))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      <div className={toolbar + ' admin-actions'}>
        {canApprove ? (
          <button
            className={secondary}
            disabled={highlights.length >= 20}
            onClick={() => setHighlights([...highlights, { id: crypto.randomUUID(), label: '', value: '' }])}
          >
            <Plus size={14} />
            Add highlight
          </button>
        ) : (
          <span />
        )}
        <div className={row + ' admin-review'}>
          {canReject && (
            <button className={danger} onClick={() => send('rejectOrder')}>
              Reject
            </button>
          )}
          {canApprove && (
            <button className={primary} onClick={() => send('approveOrder')}>
              {order.includeRelifeSub ? 'Approve and issue keys' : 'Approve and send'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Delivery({ order }) {
  if (!order.ownerMessage && !order.highlights?.length) return null;
  return (
    <details className="space-y-3 border-t border-white/10 pt-3">
      <summary className="cursor-pointer text-[13px] font-medium text-[#cbccd4]">Sent to buyer</summary>
      {order.ownerMessage && <p className="whitespace-pre-wrap">{order.ownerMessage}</p>}
      {order.highlights?.map((h) => (
        <div className={toolbar} key={h.id}>
          <div className="min-w-0">
            <p className={muted}>{h.label}</p>
            <code>{h.value}</code>
          </div>
          <CopyButton text={h.value} />
        </div>
      ))}
    </details>
  );
}

export default function AdminOrderQueue({ orders, review, setError, onOpenChat }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [receipt, setReceipt] = useState('');
  const [viewing, setViewing] = useState('');
  const matches = orders.filter(
    (o) =>
      (filter === 'all' || o.status === filter) &&
      [o.id, o.referenceNo, o.productName, o.optionLabel, o.discordUsername, o.discordGlobalName, o.discordId, o.buyerEmail]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  async function viewReceipt(id) {
    setViewing(id);
    setError('');
    try {
      const result = await request('orders?receipt=' + encodeURIComponent(id));
      setReceipt(result.dataUrl);
    } catch (err) {
      setError(err.message);
    } finally {
      setViewing('');
    }
  }

  return (
    <>
      <div className={toolbar + ' admin-filters'}>
        <SearchBox
          value={query}
          setValue={setQuery}
          label="Search orders, buyers or references"
          placeholder="Order, buyer or reference"
        />
        <select
          aria-label="Order status"
          className={field + ' max-w-40'}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All orders</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>
      {!matches.length && <p className={empty}>No matching orders.</p>}
      {matches.map((o) => (
        <article className={card} key={o.id}>
          <div className={toolbar}>
            <div className="min-w-0 space-y-1">
              <div className={row}>
                <span className={muted}>
                  {o.id} <span className="hidden sm:inline">· </span>
                  <time className="block sm:inline" dateTime={o.createdAt}>
                    {new Date(o.createdAt).toLocaleString()}
                  </time>
                </span>
                <span
                  className={
                    'text-xs font-semibold capitalize ' +
                    (o.status === 'approved'
                      ? 'text-emerald-300'
                      : o.status === 'pending'
                        ? 'text-amber-300'
                        : 'text-[#ff979b]')
                  }
                >
                  {o.status}
                </span>
              </div>
              <h3 className={heading}>
                {o.productName}
                {o.optionLabel ? ` — ${o.optionLabel}` : ''} × {o.quantity}
              </h3>
              {o.includeRelifeSub && <p className={muted}>ReLife · {formatDurationLabel(o.relifeDays)}</p>}
            </div>
            <div>
              <strong>
                {currencySymbol(o.currency)}
                {Number(o.totalPrice).toLocaleString()} {o.currency}
              </strong>
              {o.currency !== 'USD' && (
                <p className={muted}>≈ ${Number(o.totalPriceUsd || 0).toFixed(2)} USD</p>
              )}
            </div>
          </div>
          <div className={toolbar}>
            <div className="space-y-1">
              <p>
                {o.discordGlobalName || o.discordUsername}{' '}
                <span className={muted}>
                  {o.discordId} {o.buyerEmail}
                </span>
              </p>
              <p className={muted}>
                {o.paymentMethodLabel} · {o.referenceNo}
              </p>
            </div>
            <div className={row}>
              {o.chatDealId && onOpenChat && (
                <button className={secondary} onClick={() => onOpenChat(o.chatDealId)}>
                  <MessagesSquare size={15} />
                  Open chat
                </button>
              )}
              {o.hasReceipt && (
                <button className={secondary} disabled={!!viewing} onClick={() => viewReceipt(o.id)}>
                  <Image size={15} />
                  {viewing === o.id ? 'Opening…' : 'View receipt'}
                </button>
              )}
            </div>
          </div>
          {o.status === 'pending' ? (
            o.canReview === false ? (
              <p className={muted}>Waiting for another reviewer</p>
            ) : (
              <OrderReview order={o} review={review} />
            )
          ) : (
            <Delivery order={o} />
          )}
        </article>
      ))}
      {receipt && (
        <AdminDialog title="Payment receipt" close={() => setReceipt('')}>
          <img
            className="mx-auto max-h-[65dvh] rounded-lg object-contain"
            src={receipt}
            alt="Payment receipt"
          />
        </AdminDialog>
      )}
    </>
  );
}
