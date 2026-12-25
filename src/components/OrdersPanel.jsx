import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  MessagesSquare,
  ReceiptText,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { currencySymbol } from '../lib/imageUtils.js';

const control =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-sm disabled:opacity-50';
const statuses = {
  pending: { Icon: Clock, label: 'In review', color: 'text-amber-300' },
  approved: { Icon: CheckCircle2, label: 'Approved', color: 'text-emerald-300' },
  rejected: { Icon: XCircle, label: 'Rejected', color: 'text-rose-300' },
};

function DeliveryItem({ item }) {
  const [feedback, setFeedback] = useState('');
  const link = /^https?:\/\//i.test(item.value);

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.value);
      setFeedback('Copied');
    } catch {
      setFeedback('Select the text to copy it manually.');
    }
    setTimeout(() => setFeedback(''), 2400);
  }

  return (
    <div className="relife-subcard flex flex-col gap-3 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="text-xs font-medium text-zinc-400">{item.label}</div>
        <p className="select-all font-mono text-sm text-white">{item.value}</p>
        {feedback && feedback !== 'Copied' && (
          <p role="status" className="text-xs text-rose-300">
            {feedback}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {link && (
          <a
            href={item.value}
            target="_blank"
            rel="noopener noreferrer"
            className={'cta-secondary ' + control}
          >
            <ExternalLink size={15} /> Open
          </a>
        )}
        {item.value && (
          <button type="button" aria-live="polite" onClick={copy} className={'cta-secondary ' + control}>
            {feedback === 'Copied' ? (
              <>
                <Check size={15} /> Copied
              </>
            ) : (
              <>
                <Copy size={15} /> Copy
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function Order({ order, onGoRedeem, onOpenChat }) {
  const { Icon, label, color } = statuses[order.status] || statuses.pending;
  const approved = order.status === 'approved';
  const highlights = order.highlights || [];
  const showDelivery = Boolean(order.ownerMessage || highlights.length);
  const canRedeem =
    approved && onGoRedeem && (order.includeRelifeSub || highlights.some((item) => item.kind === 'key'));
  const date = new Date(order.createdAt);
  const total = Number(order.totalPrice).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const [expanded, setExpanded] = useState(showDelivery);

  return (
    <article className="relife-card rounded-2xl text-white [overflow-wrap:anywhere]">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex w-full cursor-pointer items-center gap-3 rounded-2xl p-4 text-left transition hover:bg-white/[0.025] sm:gap-5 sm:p-5"
      >
        <div className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-white/5 text-zinc-400 sm:flex">
          <ReceiptText size={20} />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="font-semibold">
            {order.productName}
            {order.optionLabel && (
              <span className="ml-1.5 rounded-md bg-white/10 px-2 py-0.5 text-xs font-medium text-zinc-200">
                {order.optionLabel}
              </span>
            )}{' '}
            <span className="text-sm font-normal text-zinc-400">× {order.quantity}</span>
          </div>
          <div className="text-xs text-zinc-400">
            <time dateTime={order.createdAt}>
              {date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            </time>
            <span className="mx-2">·</span>
            <span className="font-mono">{order.id}</span>
          </div>
        </div>
        <div className="flex max-w-[43%] flex-col items-end gap-1.5 text-right tabular-nums">
          <span className="font-semibold">
            {currencySymbol(order.currency)}
            {total} <span className="text-xs font-normal text-zinc-400">{order.currency}</span>
          </span>
          <span className={'inline-flex items-center gap-1.5 text-xs font-medium ' + color}>
            <Icon size={14} />
            {label}
          </span>
        </div>
        <ChevronDown
          size={16}
          className={'shrink-0 text-zinc-400 transition ' + (expanded ? 'rotate-180' : '')}
        />
      </button>

      {expanded && (
        <div className="space-y-4 border-t border-white/10 p-4 sm:p-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-zinc-400">Placed</dt>
              <dd className="mt-1">{date.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-400">Payment method</dt>
              <dd className="mt-1">{order.paymentMethodLabel || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-400">Reference</dt>
              <dd className="mt-1 select-all font-mono">{order.referenceNo || '—'}</dd>
            </div>
            {order.currency !== 'USD' && order.totalPriceUsd > 0 && (
              <div>
                <dt className="text-xs text-zinc-400">Estimated USD total</dt>
                <dd className="mt-1">${Number(order.totalPriceUsd).toFixed(2)}</dd>
              </div>
            )}
          </dl>
          {order.chatDealId && onOpenChat && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenChat(order.chatDealId)}
                className={'cta-primary ' + control}
              >
                <MessagesSquare size={16} /> Open order chat
              </button>
            </div>
          )}
          {(showDelivery || canRedeem) && (
            <section className="space-y-3 border-t border-white/10 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">{approved ? 'Delivery' : 'Order update'}</h2>
                {canRedeem && (
                  <button type="button" onClick={onGoRedeem} className={'cta-primary ' + control}>
                    <KeyRound size={16} /> Redeem key
                  </button>
                )}
              </div>
              {order.ownerMessage && (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
                  {order.ownerMessage}
                </p>
              )}
              {highlights.map((item, i) => (
                <DeliveryItem key={item.id || i} item={item} />
              ))}
            </section>
          )}
        </div>
      )}
    </article>
  );
}

export default function OrdersPanel({ orders = [], loading, onRefresh, onGoRedeem, onOpenChat }) {
  return (
    <section className="anim-enter space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">My orders</h1>
        <button type="button" disabled={loading} onClick={onRefresh} className={'cta-secondary ' + control}>
          <RefreshCw className={loading ? 'animate-spin' : ''} size={15} /> Refresh
        </button>
      </header>
      {orders.length === 0 ? (
        <div
          role="status"
          className="relife-card flex flex-col items-center gap-3 rounded-2xl px-5 py-16 text-zinc-400"
        >
          <ReceiptText size={28} />
          <p className="text-sm font-medium">{loading ? 'Loading orders…' : 'No orders yet'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <Order key={order.id} order={order} onGoRedeem={onGoRedeem} onOpenChat={onOpenChat} />
          ))}
        </div>
      )}
    </section>
  );
}
