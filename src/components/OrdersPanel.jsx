import { useState } from 'react';
import { ReceiptText, Clock, CheckCircle2, XCircle, Copy, Check, RefreshCw } from 'lucide-react';
import { currencySymbol } from '../lib/imageUtils.js';

export default function OrdersPanel({ orders, loading, onRefresh }) {
  const [copiedId, setCopiedId] = useState('');

  function copyKey(text, id) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-5 w-5 text-[#22C55E]" />
          <h2 className="text-lg font-bold text-white">My Orders ({orders.length})</h2>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2 text-xs font-semibold text-[#94A3B8] transition hover:border-[#22C55E] hover:text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#22C55E]' : ''}`} />
          Refresh
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="relife-card rounded-2xl p-10 text-center space-y-2">
          <ReceiptText className="mx-auto h-9 w-9 text-[#475569]" />
          <div className="text-sm font-semibold text-white">No orders yet</div>
          <p className="text-xs text-[#94A3B8]">Browse the Products tab to place your first order.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => {
            const sym = currencySymbol(o.currency);
            const isPending = o.status === 'pending';
            const isApproved = o.status === 'approved';
            return (
              <div
                key={o.id}
                className={`relife-card rounded-2xl p-5 border ${
                  isApproved
                    ? 'border-[#22C55E]/40'
                    : isPending
                      ? 'border-amber-400/40'
                      : 'border-[#EF4444]/40'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#94A3B8]">{o.id}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          isApproved
                            ? 'bg-[#22C55E]/15 text-[#86EFAC]'
                            : isPending
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-[#EF4444]/15 text-[#FCA5A5]'
                        }`}
                      >
                        {isApproved ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : isPending ? (
                          <Clock className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        {isPending ? 'IN QUEUE' : o.status.toUpperCase()}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-white">
                      {o.productName} × {o.quantity}
                    </h3>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                      <span>
                        Paid: <strong className="font-mono text-white">{sym}{Number(o.totalPrice).toLocaleString()} {o.currency}</strong>
                        {o.currency !== 'USD' ? ` (≈ $${Number(o.totalPriceUsd || 0).toFixed(2)})` : ''}
                      </span>
                      <span>Method: <strong className="text-[#CBD5E1]">{o.paymentMethodLabel}</strong></span>
                      <span>Ref: <strong className="font-mono text-[#CBD5E1]">{o.referenceNo}</strong></span>
                    </div>
                    <div className="mt-1 font-mono text-[10.5px] text-[#64748B]">
                      {new Date(o.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                {(o.deliveredKey || o.ownerMessage) && (
                  <div className="mt-4 relife-subcard rounded-xl p-4 space-y-2">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#86EFAC]">
                      {isApproved ? 'Owner Delivery / Message' : 'Order Update'}
                    </div>
                    {o.deliveredKey && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#22C55E]/40 bg-black/60 px-3 py-2">
                        <code className="min-w-0 truncate font-mono text-sm font-bold text-[#22C55E]">
                          {o.deliveredKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyKey(o.deliveredKey, o.id)}
                          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-[#22C55E] px-2.5 py-1 text-[11px] font-bold text-[#04060A]"
                        >
                          {copiedId === o.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedId === o.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                    {o.ownerMessage && (
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#E2E8F0]">
                        {o.ownerMessage}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
