import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  MessagesSquare,
  Minus,
  Package,
  Plus,
  QrCode,
  ShoppingBag,
  Upload,
} from 'lucide-react';
import Dialog from './Dialog';
import { compressImageFile, currencySymbol } from '../lib/imageUtils';
import { formatDurationLabel } from '../lib/timeUtils';
import { request } from '../lib/api';

function Price({ p, qty = 1, unitPrice, unitPriceUsd, prefix = '' }) {
  const amount = unitPrice ?? p.price;
  const usd = unitPriceUsd ?? p.priceUsd;
  return (
    <div>
      <span className="price">
        {prefix}
        {currencySymbol(p.currency)}
        {(amount * qty).toLocaleString(undefined, { maximumFractionDigits: 2 })}
      </span>
      <span className="ml-1.5 text-xs text-zinc-400">
        {p.currency}
        {p.currency !== 'USD' && usd > 0 && ' · ≈ $' + (usd * qty).toFixed(2)}
      </span>
    </div>
  );
}

function Checkout({ p, initialOptionId, close, done }) {
  const options = p.paymentOptions || [];
  const choices = Array.isArray(p.options) ? p.options : [];
  const limit = Math.min(50, p.stock);
  const [choice, setChoice] = useState(
    () => choices.find((c) => c.id === initialOptionId) || choices[0] || null,
  );
  const [qty, quantity] = useState(1);
  const [method, select] = useState(options[0]);
  const [pay, proceed] = useState(false);
  const [referenceNo, reference] = useState('');
  const [receiptImage, receipt] = useState('');
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const [copied, copy] = useState(false);
  const activePrice = choice ? choice.price : p.price;
  const activeUsd = choice ? (choice.priceUsd ?? 0) : p.priceUsd;
  async function pick(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    wait(true);
    warn('');
    receipt('');
    try {
      receipt(await compressImageFile(file, { maxWidth: 1080, maxHeight: 1400, forceJpeg: true }));
    } catch (err) {
      warn(err.message);
    } finally {
      wait(false);
    }
  }
  async function submit(e) {
    e.preventDefault();
    wait(true);
    warn('');
    try {
      const result = await request('orders', {
        action: 'createOrder',
        productId: p.id,
        ...(choice ? { optionId: choice.id } : {}),
        paymentMethodId: method.id,
        quantity: qty,
        referenceNo: referenceNo.trim(),
        receiptImage,
      });
      done(result.order);
    } catch (err) {
      warn(err.message);
      wait(false);
    }
  }
  return (
    <Dialog title={choice ? `${p.name} · ${choice.label}` : p.name} close={close} busy={busy}>
      <div className="editor">
        <div className="bar">
          <Price p={p} qty={qty} unitPrice={activePrice} unitPriceUsd={activeUsd} />
          <span className="muted">{pay ? method.label + ' × ' + qty : p.stock + ' in stock'}</span>
        </div>
        {!pay ? (
          <>
            {choices.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-2">Choose option</legend>
                {choices.map((opt) => (
                  <label
                    key={opt.id}
                    className="!flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/15 p-3.5 has-checked:border-[#ff686e] has-checked:bg-[#ff686e]/5"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <input
                        type="radio"
                        className="accent-[#ff686e]"
                        name="choice"
                        checked={choice?.id === opt.id}
                        onChange={() => setChoice(opt)}
                      />
                      <span className="truncate font-medium">{opt.label}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-white">
                      {currencySymbol(p.currency)}
                      {Number(opt.price).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="bar">
              <label htmlFor="qty">Quantity</label>
              <div className="flex items-center gap-1">
                <button
                  className="icon-btn"
                  disabled={qty <= 1}
                  aria-label="Decrease quantity"
                  onClick={() => quantity(qty - 1)}
                >
                  <Minus size={17} />
                </button>
                <input
                  id="qty"
                  inputMode="numeric"
                  className="field !w-20 text-center"
                  type="number"
                  min="1"
                  max={limit}
                  value={qty}
                  onChange={(e) => quantity(Math.min(limit, Math.max(1, Math.floor(Number(e.target.value)))))}
                />
                <button
                  className="icon-btn"
                  disabled={qty >= limit}
                  aria-label="Increase quantity"
                  onClick={() => quantity(qty + 1)}
                >
                  <Plus size={17} />
                </button>
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-2">Payment method</legend>
              {options.map((m) => (
                <label
                  key={m.id}
                  className="!flex cursor-pointer items-center gap-3 rounded-xl border border-white/15 p-3.5 has-checked:border-[#ff686e] has-checked:bg-[#ff686e]/5"
                >
                  <input
                    type="radio"
                    className="accent-[#ff686e]"
                    name="method"
                    checked={m.id === method.id}
                    onChange={() => {
                      select(m);
                      copy(false);
                      reference('');
                      receipt('');
                    }}
                  />
                  {m.label}
                  {m.mode !== 'details' && <QrCode className="ml-auto" size={16} />}
                </label>
              ))}
            </fieldset>
            <button
              disabled={!method || (choices.length > 0 && !choice)}
              className="btn primary w-full"
              onClick={() => proceed(true)}
            >
              Continue to payment
              <ArrowRight size={16} />
            </button>
          </>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            {method.mode !== 'details' && method.qrImage && (
              <img
                src={method.qrImage}
                className="mx-auto max-h-56 rounded-lg bg-white p-3"
                alt={method.label + ' QR code'}
              />
            )}
            {method.mode !== 'qr' && method.accountDetails && (
              <div className="bar relife-subcard rounded-xl p-3">
                <span className="select-all break-all">{method.accountDetails}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Copy payment details"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(method.accountDetails);
                      copy(true);
                    } catch {
                      warn('Select the payment details to copy them.');
                    }
                  }}
                >
                  {copied ? <Check size={17} /> : <Copy size={17} />}
                </button>
              </div>
            )}
            <label>
              Transaction reference
              <input
                className="field"
                required
                minLength={4}
                maxLength={80}
                value={referenceNo}
                onChange={(e) => reference(e.target.value)}
              />
            </label>
            <label className="upload relative !grid min-h-24 cursor-pointer gap-2 p-3 focus-within:outline">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={pick}
                disabled={busy}
              />
              {receiptImage ? (
                <img className="max-h-32 rounded-lg" src={receiptImage} alt="Receipt" />
              ) : (
                <Upload size={20} />
              )}
              {receiptImage ? 'Replace receipt' : 'Upload payment receipt'}
            </label>
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <div className="form-actions">
              <button
                className="btn"
                type="button"
                disabled={busy}
                onClick={() => {
                  warn('');
                  proceed(false);
                }}
              >
                <ArrowLeft size={16} />
                Back
              </button>
              <button className="btn primary flex-1" disabled={busy || !receiptImage || !referenceNo.trim()}>
                Place order
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}

export default function ProductsView({
  products,
  loading,
  authenticated,
  storeOpen,
  embedded = false,
  onRequireAuth,
  onOrderPlaced,
}) {
  const [selected, select] = useState(null);
  const [pickedOption, setPickedOption] = useState('');
  return (
    <>
      {embedded ? (
        <h2 className="text-lg font-semibold tracking-tight text-white">Official ReLife Store</h2>
      ) : (
        <h1 className="page-title">Products</h1>
      )}
      {!storeOpen && <p className="notice">New orders are paused.</p>}
      {!products.length ? (
        <div className="empty">
          <Package size={32} />
          {loading ? 'Loading products…' : 'No products available'}
        </div>
      ) : (
        <div className="listings official-products">
          {products.map((p, i) => (
            <article className="listing flex flex-col" key={p.id}>
              {p.bannerImage ? (
                <div className="cover product-art">
                  <img aria-hidden="true" alt="" src={p.bannerImage} />
                  <img
                    alt=""
                    src={p.bannerImage}
                    onLoad={({ currentTarget: image }) =>
                      image.classList.toggle('product-icon', image.naturalWidth === image.naturalHeight)
                    }
                  />
                </div>
              ) : (
                <div
                  className="cover plan-art"
                  style={{ '--tone': ['#fe435e', '#856aff', '#319dec'][i % 3] }}
                >
                  <div className="pass">
                    <b>ReLife</b>
                    <img src="/favicon.png" alt="" />
                    <span>{p.includeRelifeSub ? formatDurationLabel(p.relifeDays) : 'ReLife'}</span>
                  </div>
                </div>
              )}
              <div className="product-details flex flex-1 flex-col gap-4 p-5">
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {p.bannerImage && p.includeRelifeSub && (
                      <span className="text-xs font-medium text-zinc-400">
                        {formatDurationLabel(p.relifeDays)}
                      </span>
                    )}
                    {p.createChatOnOrder && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-cyan-400/15 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                        <MessagesSquare size={11} />
                        Includes order chat
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-semibold tracking-tight">{p.name}</h2>
                  {p.description && (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-400">
                      {p.description}
                    </p>
                  )}
                  {p.options?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {p.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={!storeOpen || !p.stock}
                          onClick={() => {
                            if (!authenticated) return onRequireAuth();
                            setPickedOption(opt.id);
                            select(p);
                          }}
                          className="cursor-pointer rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs text-zinc-200 transition hover:border-[#ff686e]/60 hover:bg-[#ff686e]/10 disabled:cursor-default disabled:opacity-60"
                        >
                          {opt.label} ·{' '}
                          <b className="text-white">
                            {currencySymbol(p.currency)}
                            {Number(opt.price).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                          </b>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="bar">
                  <Price p={p} prefix={p.options?.length > 1 ? 'From ' : ''} />
                  <span className={'stock' + (!p.stock ? ' sold' : '')}>
                    {p.stock > 0 ? p.stock + ' in stock' : 'Sold out'}
                  </span>
                </div>
                <button
                  className="btn primary w-full"
                  disabled={!storeOpen || !p.stock}
                  onClick={() => {
                    if (!authenticated) return onRequireAuth();
                    setPickedOption('');
                    select(p);
                  }}
                >
                  <ShoppingBag size={16} />
                  {!storeOpen
                    ? 'Store paused'
                    : !p.stock
                      ? 'Sold out'
                      : authenticated
                        ? 'Order now'
                        : 'Sign in to order'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {selected && (
        <Checkout
          p={selected}
          initialOptionId={pickedOption}
          close={() => {
            select(null);
            setPickedOption('');
          }}
          done={(order) => {
            select(null);
            setPickedOption('');
            onOrderPlaced(order);
          }}
        />
      )}
    </>
  );
}
