import { useState } from 'react';
import {
  ShoppingBag,
  Package,
  ShieldCheck,
  X,
  ArrowRight,
  ArrowLeft,
  Copy,
  Check,
  Upload,
  CreditCard,
  QrCode,
  Minus,
  Plus,
  Sparkles,
} from 'lucide-react';
import { compressImageFile, currencySymbol } from '../lib/imageUtils.js';
import { formatDurationLabel } from '../lib/timeUtils.js';

export default function ProductsView({
  products,
  stockFeed = [],
  loading,
  authenticated,
  storeOpen = true,
  onRequireAuth,
  onOrderPlaced,
}) {
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [step, setStep] = useState(1); // 1 = method & qty, 2 = pay & proof
  const [quantity, setQuantity] = useState(1);
  const [methodId, setMethodId] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const [copiedId, setCopiedId] = useState('');

  function openOrderModal(product) {
    if (!authenticated) {
      if (onRequireAuth) onRequireAuth();
      return;
    }
    setSelectedProduct(product);
    setStep(1);
    setQuantity(1);
    setMethodId(product.paymentOptions?.[0]?.id || '');
    setReferenceNo('');
    setReceiptDataUrl('');
    setErr('');
  }

  function closeModal() {
    if (submitting) return;
    setSelectedProduct(null);
    setErr('');
  }

  function copyDetails(text, id) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  async function handleReceiptPick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    try {
      const compressed = await compressImageFile(file, {
        maxWidth: 1080,
        maxHeight: 1400,
        quality: 0.82,
      });
      setReceiptDataUrl(compressed);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function placeOrder(e) {
    e.preventDefault();
    if (!selectedProduct) return;
    if (!referenceNo.trim()) {
      setErr('Please enter your transaction Reference No.');
      return;
    }
    if (!receiptDataUrl) {
      setErr('Please upload your transaction receipt screenshot.');
      return;
    }
    setSubmitting(true);
    setErr('');
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'createOrder',
          productId: selectedProduct.id,
          paymentMethodId: methodId,
          quantity,
          referenceNo: referenceNo.trim(),
          receiptImage: receiptDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || json.message || 'Could not place order.');
      setSelectedProduct(null);
      if (onOrderPlaced) onOrderPlaced(json.order);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSubmitting(false);
    }
  }

  const activeMethod = selectedProduct?.paymentOptions?.find((m) => m.id === methodId) || null;
  const unitSym = selectedProduct ? currencySymbol(selectedProduct.currency) : '$';
  const totalOrig = selectedProduct ? Math.round(Number(selectedProduct.price || 0) * quantity * 100) / 100 : 0;
  const totalUsd = selectedProduct ? Math.round(Number(selectedProduct.priceUsd || 0) * quantity * 100) / 100 : 0;
  const recentStock = Array.isArray(stockFeed) ? stockFeed.slice(0, 4) : [];

  return (
    <div className="space-y-8">
      {/* Editorial Dark Bento Hero */}
      <section className="relife-card relative overflow-hidden rounded-[28px] p-6 sm:p-10">
        <div className="anim-aurora pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#8B5CF6]/25 blur-[90px]" />
        <div className="anim-aurora pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#22D3EE]/20 blur-[90px]" />

        <div className="relative z-10 grid items-center gap-8 lg:grid-cols-12">
          {/* Left Hero Copy + Stats */}
          <div className="space-y-5 lg:col-span-7 anim-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#8B5CF6]/40 bg-[#8B5CF6]/12 px-3.5 py-1 text-[11px] font-semibold tracking-wide text-[#DDD6FE]">
              <span className="h-2 w-2 rounded-full bg-[#22C55E] animate-pulse" />
              ReLife v1.0.134 &bull; Eco Ultra-AFK Live
            </span>

            <h1 className="font-display text-3xl font-bold leading-[1.06] tracking-tight text-white sm:text-5xl">
              Run 9 Roblox Clones.{' '}
              <span className="iridescent-text">Zero Lag.</span>
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-[#94A3B8] sm:text-base">
              Built-in Live Dashboard, automatic Delta key sync, and new{' '}
              <strong className="text-white">Eco 320&times;180 Ultra-AFK Mode</strong> so even
              budget cloud phones stay smooth 24/7.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#catalog"
                className="btn-shimmer inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE] px-5 py-3 text-xs font-bold text-[#05060B] shadow-[0_10px_30px_rgba(139,92,246,0.32)] transition hover:scale-[1.02]"
              >
                <ShoppingBag className="h-4 w-4" />
                Browse Packages
                <ArrowRight className="h-4 w-4" />
              </a>
              {!authenticated && (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-5 py-3 text-xs font-semibold text-white transition hover:border-[#22D3EE]/60 hover:bg-white/[0.08]"
                >
                  Login / Register
                </button>
              )}
            </div>

            <div className="grid max-w-md grid-cols-3 gap-4 border-t border-white/10 pt-5">
              <div>
                <div className="font-display text-2xl font-bold text-white">9+</div>
                <div className="text-[11px] text-[#94A3B8]">Live Clones</div>
              </div>
              <div className="border-l border-white/10 pl-4">
                <div className="font-display text-2xl font-bold text-[#22D3EE]">320p</div>
                <div className="text-[11px] text-[#94A3B8]">Eco AFK Mode</div>
              </div>
              <div className="border-l border-white/10 pl-4">
                <div className="font-display text-2xl font-bold text-[#4ADE80]">24/7</div>
                <div className="text-[11px] text-[#94A3B8]">Auto-Rejoin</div>
              </div>
            </div>
          </div>

          {/* Right Floating Iridescent Bento Showcase */}
          <div className="lg:col-span-5 anim-fade-up delay-2">
            <div className="anim-float grid gap-3">
              <div className="rounded-2xl border border-[#8B5CF6]/35 bg-gradient-to-br from-[#8B5CF6]/20 via-[#131726]/90 to-[#0B0D16]/95 p-5 shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E] animate-pulse" />
                    <span className="font-display text-sm font-bold text-white">Live Dashboard</span>
                  </div>
                  <span className="rounded-full border border-[#22C55E]/40 bg-[#22C55E]/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#86EFAC]">
                    ECO ON
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  {['#1 Roblox', '#2 Roblox', '#3 Roblox', '#4 Roblox'].map((slot) => (
                    <div
                      key={slot}
                      className="rounded-xl border border-white/10 bg-[#06070B]/75 px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold text-white">
                        <span>{slot}</span>
                        <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
                      </div>
                      <div className="mt-1 font-mono text-[9.5px] text-[#22D3EE]">
                        320&times;180 &bull; AFK
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#0D101B]/90 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#A78BFA]">
                    Auto-Delta
                  </div>
                  <div className="mt-1 font-display text-sm font-bold text-white">
                    Shared Key Sync
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-[#0D101B]/90 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#22D3EE]">
                    Root Ready
                  </div>
                  <div className="mt-1 font-display text-sm font-bold text-white">
                    Tap to Expand HD
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div id="catalog" className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/35 bg-[#22C55E]/10 px-3 py-1 text-[11px] font-semibold text-[#86EFAC]">
            <ShoppingBag className="h-3.5 w-3.5" />
            ReLife Store
          </span>
          <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Products
          </h2>
          <p className="mt-1 text-xs text-[#94A3B8] sm:text-sm">
            Choose a package, complete payment, upload your receipt, and track your delivery inside Orders.
          </p>
        </div>
      </div>

      {!storeOpen && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-200">
          The store is currently paused for new orders. Please check back shortly!
        </div>
      )}

      {/* Live New Stock / Restock Feed Banner */}
      {recentStock.length > 0 && (
        <div className="relife-card rounded-2xl border border-[#22C55E]/30 bg-[#22C55E]/[0.05] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#22C55E]/20 px-2.5 py-0.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#86EFAC]">
              <Sparkles className="h-3 w-3" />
              New Stock
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {recentStock.map((ev) => (
                <span
                  key={ev.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 text-xs text-[#E2E8F0]"
                >
                  <span className="font-semibold text-white">{ev.productName}</span>
                  <span className="font-mono font-bold text-[#22C55E]">got stock x{ev.delta}</span>
                  <span className="font-mono text-[10px] text-[#64748B]">
                    ({ev.stock} left)
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {loading && products.length === 0 ? (
        <div className="relife-card rounded-2xl p-10 text-center text-sm text-[#94A3B8]">
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <div className="relife-card rounded-2xl p-12 text-center space-y-2">
          <Package className="mx-auto h-10 w-10 text-[#475569]" />
          <div className="text-sm font-semibold text-white">No products listed yet</div>
          <p className="text-xs text-[#94A3B8]">Check back soon — the owner hasn&apos;t published products yet.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => {
            const sym = currencySymbol(p.currency);
            const outOfStock = Number(p.stock || 0) <= 0;
            return (
              <div
                key={p.id}
                className="relife-card bento-hover flex flex-col overflow-hidden rounded-2xl"
              >
                <div className="relative aspect-[16/9] w-full bg-[#070C14]">
                  {p.bannerImage ? (
                    <img
                      src={p.bannerImage}
                      alt={p.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#334155]">
                      <Package className="h-12 w-12" />
                    </div>
                  )}
                  <div className="absolute right-2.5 top-2.5 flex flex-wrap gap-1.5">
                    {p.includeRelifeSub ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#04060A]/85 px-2.5 py-1 text-[10px] font-bold text-[#86EFAC] border border-[#22C55E]/50">
                        <ShieldCheck className="h-3 w-3" />
                        ReLife Sub • {formatDurationLabel(p.relifeDays)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#04060A]/80 px-2.5 py-1 text-[10px] font-semibold text-[#94A3B8] border border-white/15">
                        No ReLife Sub
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-4 sm:p-5">
                  <h3 className="text-base font-bold text-white line-clamp-1">{p.name}</h3>
                  {p.description && (
                    <p className="mt-1 text-xs text-[#94A3B8] line-clamp-2">{p.description}</p>
                  )}

                  <div className="mt-4 flex items-end justify-between gap-2">
                    <div>
                      <div className="font-mono text-xl font-bold text-[#22C55E]">
                        {sym}
                        {Number(p.price).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                        <span className="ml-1 text-[11px] font-medium text-[#94A3B8]">{p.currency}</span>
                      </div>
                      {p.currency !== 'USD' && (
                        <div className="font-mono text-xs text-sky-300">
                          ≈ ${Number(p.priceUsd || 0).toFixed(2)} USD
                        </div>
                      )}
                    </div>
                    <span
                      className={`whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[10.5px] font-bold ${
                        outOfStock
                          ? 'bg-[#EF4444]/15 text-[#FCA5A5]'
                          : 'bg-white/[0.06] text-[#CBD5E1]'
                      }`}
                    >
                      {outOfStock ? 'OUT OF STOCK' : `STOCK: ${p.stock}`}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={outOfStock || !storeOpen}
                    onClick={() => openOrderModal(p)}
                    className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-4 py-2.5 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-[#64748B]"
                  >
                    <ShoppingBag className="h-4 w-4" />
                    {outOfStock
                      ? 'Out of Stock'
                      : !storeOpen
                        ? 'Store Paused'
                        : authenticated
                          ? 'Order Now'
                          : 'Login & Order'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2-Step Order & Payment Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relife-card relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#22C55E]">
                  Step {step}/2 • {step === 1 ? 'Quantity & Payment' : 'Pay & Upload Proof'}
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">{selectedProduct.name}</h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="cursor-pointer rounded-lg border border-white/10 p-1.5 text-[#94A3B8] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {err && (
              <div className="mt-3 rounded-xl border border-[#EF4444]/50 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
                {err}
              </div>
            )}

            {step === 1 ? (
              <div className="mt-4 space-y-4">
                <div>
                  <label className="text-xs font-semibold text-[#CBD5E1]">Quantity (Max {selectedProduct.stock})</label>
                  <div className="mt-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="cursor-pointer rounded-xl border border-white/15 bg-black/60 p-2.5 text-white hover:border-[#22C55E]"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, Number(selectedProduct.stock || 1))}
                      value={quantity}
                      onChange={(e) => {
                        const max = Math.max(1, Number(selectedProduct.stock || 1));
                        const v = Math.floor(Number(e.target.value || 1));
                        setQuantity(Math.max(1, Math.min(max, v)));
                      }}
                      className="relife-subcard w-24 rounded-xl px-3 py-2 text-center font-mono text-base font-bold text-white focus:border-[#22C55E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.min(Math.max(1, Number(selectedProduct.stock || 1)), q + 1))}
                      className="cursor-pointer rounded-xl border border-white/15 bg-black/60 p-2.5 text-white hover:border-[#22C55E]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <div className="ml-auto text-right">
                      <div className="font-mono text-lg font-bold text-[#22C55E]">
                        {unitSym}
                        {totalOrig.toLocaleString(undefined, { maximumFractionDigits: 2 })} {selectedProduct.currency}
                      </div>
                      {selectedProduct.currency !== 'USD' && (
                        <div className="font-mono text-xs text-sky-300">≈ ${totalUsd.toFixed(2)} USD</div>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#CBD5E1]">Choose Payment Method</label>
                  <div className="mt-2 space-y-2">
                    {(selectedProduct.paymentOptions || []).map((m) => {
                      const active = methodId === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMethodId(m.id)}
                          className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                            active
                              ? 'border-[#22C55E] bg-[#22C55E]/10'
                              : 'border-white/10 bg-black/40 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {m.mode === 'qr' ? (
                              <QrCode className="h-4 w-4 text-[#22C55E]" />
                            ) : (
                              <CreditCard className="h-4 w-4 text-sky-400" />
                            )}
                            <div>
                              <div className="text-sm font-bold text-white">{m.label}</div>
                              <div className="text-[11px] text-[#94A3B8]">
                                {m.mode === 'qr'
                                  ? 'QR Code Payment'
                                  : m.mode === 'details'
                                    ? 'Number / Gmail Transfer'
                                    : 'QR Code + Number / Gmail'}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`h-4 w-4 rounded-full border-2 ${
                              active ? 'border-[#22C55E] bg-[#22C55E]' : 'border-[#475569]'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!activeMethod}
                  onClick={() => {
                    setErr('');
                    setStep(2);
                  }}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
                >
                  Proceed to Payment
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <form onSubmit={placeOrder} className="mt-4 space-y-4">
                <div className="relife-subcard rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#94A3B8]">
                      Pay via <strong className="text-white">{activeMethod?.label}</strong> ({quantity}×)
                    </span>
                    <span className="font-mono font-bold text-[#22C55E]">
                      {unitSym}
                      {totalOrig.toLocaleString(undefined, { maximumFractionDigits: 2 })} {selectedProduct.currency}
                      {selectedProduct.currency !== 'USD' ? ` (≈ $${totalUsd.toFixed(2)})` : ''}
                    </span>
                  </div>

                  {(activeMethod?.mode === 'qr' || activeMethod?.mode === 'both') && activeMethod?.qrImage && (
                    <div className="flex justify-center rounded-xl bg-white p-3">
                      <img
                        src={activeMethod.qrImage}
                        alt={`${activeMethod.label} QR`}
                        className="max-h-56 w-auto rounded-lg object-contain"
                      />
                    </div>
                  )}

                  {(activeMethod?.mode === 'details' || activeMethod?.mode === 'both') && activeMethod?.accountDetails && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/60 px-3 py-2">
                      <span className="min-w-0 truncate font-mono text-xs font-bold text-white">
                        {activeMethod.accountDetails}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyDetails(activeMethod.accountDetails, activeMethod.id)}
                        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#22C55E] hover:text-[#04060A]"
                      >
                        {copiedId === activeMethod.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedId === activeMethod.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#CBD5E1]">Reference No. of Transaction *</label>
                  <input
                    type="text"
                    required
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="e.g. 102938475612"
                    className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#22C55E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#CBD5E1]">Transaction Receipt Screenshot *</label>
                  <label className="mt-1.5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/40 p-4 text-center transition hover:border-[#22C55E]/60">
                    <input type="file" accept="image/*" className="hidden" onChange={handleReceiptPick} />
                    {receiptDataUrl ? (
                      <img src={receiptDataUrl} alt="Receipt preview" className="max-h-40 rounded-lg object-contain" />
                    ) : (
                      <>
                        <Upload className="h-6 w-6 text-[#22C55E]" />
                        <span className="mt-1.5 text-xs font-semibold text-white">Tap to upload receipt from files / album</span>
                        <span className="text-[10.5px] text-[#64748B]">PNG, JPG, or WebP (auto-compressed)</span>
                      </>
                    )}
                  </label>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-4 py-3 text-xs font-bold text-white hover:border-white/30"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-xs font-bold text-[#04060A] transition hover:bg-[#16A34A] disabled:opacity-50"
                  >
                    {submitting ? 'Submitting Order...' : 'Place Order'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
