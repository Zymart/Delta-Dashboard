import { useState } from 'react';
import {
  ReceiptText,
  Clock,
  CheckCircle2,
  XCircle,
  RefreshCw,
  KeyRound,
  Copy,
  Check,
  ExternalLink,
  Download,
  Sparkles,
} from 'lucide-react';
import { currencySymbol } from '../lib/imageUtils.js';

export default function OrdersPanel({ orders, loading, onRefresh, onGoRedeem }) {
  const [copiedId, setCopiedId] = useState('');

  function copyText(text, id) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  return (
    <div className="space-y-5 anim-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#8B5CF6]/35 bg-[#8B5CF6]/15 text-[#A78BFA]">
            <ReceiptText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">My Orders ({orders.length})</h2>
            <p className="text-xs text-[#94A3B8]">Track payment reviews, approved keys, and download links.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="cta-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#38BDF8]' : ''}`} />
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

                {(o.ownerMessage || (Array.isArray(o.highlights) && o.highlights.length > 0)) && (
                  <div className="mt-4 relife-subcard rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#86EFAC]">
                        {isApproved ? 'Seller Delivery Message' : 'Order Update'}
                      </div>
                      {isApproved && onGoRedeem && (o.includeRelifeSub || (o.highlights || []).some((h) => h.kind === 'key')) && (
                        <button
                          type="button"
                          onClick={onGoRedeem}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#22C55E] px-3 py-1 text-[11px] font-bold text-[#04060A] hover:bg-[#16A34A]"
                        >
                          <KeyRound className="h-3 w-3" />
                          Redeem Key in My Keys
                        </button>
                      )}
                    </div>

                    {o.ownerMessage && (
                      <p className="whitespace-pre-wrap select-all text-xs leading-relaxed text-[#E2E8F0]">
                        {o.ownerMessage}
                      </p>
                    )}

                    {Array.isArray(o.highlights) && o.highlights.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {o.highlights.map((h) => {
                          const cid = `${o.id}_${h.id || h.label}`;
                          const isKey = h.kind === 'key';
                          const isLink = h.kind === 'link' || /^https?:\/\//i.test(String(h.value || ''));
                          return (
                            <div
                              key={cid}
                              className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                                isKey
                                  ? 'border-[#22C55E]/45 bg-[#22C55E]/[0.08]'
                                  : isLink
                                    ? 'border-sky-400/40 bg-sky-500/[0.08]'
                                    : 'border-amber-400/35 bg-amber-500/[0.07]'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div
                                  className={`flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider ${
                                    isKey ? 'text-[#86EFAC]' : isLink ? 'text-sky-300' : 'text-amber-300'
                                  }`}
                                >
                                  {isKey ? (
                                    <KeyRound className="h-3.5 w-3.5" />
                                  ) : isLink ? (
                                    <Download className="h-3.5 w-3.5" />
                                  ) : (
                                    <Sparkles className="h-3.5 w-3.5" />
                                  )}
                                  {h.label}
                                </div>
                                <div className="select-all break-all font-mono text-xs font-bold text-white sm:text-sm">
                                  {h.value}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {isLink && (
                                  <a
                                    href={h.value}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-black/40 px-2.5 py-2 text-[11px] font-bold text-sky-200 hover:bg-sky-500/20"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                    Open
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => copyText(h.value, cid)}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                                    isKey
                                      ? 'bg-[#22C55E] text-[#04060A] hover:bg-[#16A34A]'
                                      : 'bg-white text-[#04060A] hover:bg-[#E2E8F0]'
                                  }`}
                                >
                                  {copiedId === cid ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  {copiedId === cid ? 'Copied!' : 'Copy'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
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
