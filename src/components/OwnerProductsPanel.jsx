import { useEffect, useState } from 'react';
import {
  Plus,
  Package,
  Trash2,
  Edit3,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  Image as ImageIcon,
  X,
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  Sparkles,
  Download,
} from 'lucide-react';
import { compressImageFile, currencySymbol } from '../lib/imageUtils.js';
import { formatDurationLabel } from '../lib/timeUtils.js';

const RELIFE_APP_DOWNLOAD_URL =
  'https://drive.google.com/file/d/11cZei-yyIaPi0lXmuBEAVUsurlqmIjJX/view?usp=sharing';

const EMPTY_FORM = {
  id: '',
  name: '',
  description: '',
  price: '',
  currency: 'PHP',
  stock: 10,
  includeRelifeSub: false,
  relifeTier: 'standard',
  relifeDays: 30,
  bannerImage: '',
  paymentOptions: [
    { id: `pm_${Date.now()}`, label: 'GCash', mode: 'both', accountDetails: '', qrImage: '' },
  ],
};

const TIMER_PRESETS = [
  { label: '7d', days: 7 },
  { label: '14d', days: 14 },
  { label: '30d', days: 30 },
  { label: 'Lifetime', days: 0 },
];

export default function OwnerProductsPanel({ onProductsChanged }) {
  const [subTab, setSubTab] = useState('products'); // products | queue
  const [products, setProducts] = useState([]);
  const [currencies, setCurrencies] = useState([
    { code: 'PHP', label: 'PHP (Philippine Peso)' },
    { code: 'USD', label: 'USD (US Dollar)' },
  ]);
  const [rates, setRates] = useState({ USD: 1, PHP: 58 });
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  // Product editor state
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Order review state
  const [receiptPreview, setReceiptPreview] = useState('');
  const [msgDrafts, setMsgDrafts] = useState({});
  const [highlightDrafts, setHighlightDrafts] = useState({});
  const [copiedId, setCopiedId] = useState('');

  function copyValue(text, id) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1800);
  }

  function addHighlight(orderId) {
    setHighlightDrafts((prev) => ({
      ...prev,
      [orderId]: [
        ...(prev[orderId] || []),
        { id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label: '', value: '' },
      ],
    }));
  }

  function updateHighlight(orderId, idx, patch) {
    setHighlightDrafts((prev) => {
      const list = [...(prev[orderId] || [])];
      list[idx] = { ...list[idx], ...patch };
      return { ...prev, [orderId]: list };
    });
  }

  function removeHighlight(orderId, idx) {
    setHighlightDrafts((prev) => ({
      ...prev,
      [orderId]: (prev[orderId] || []).filter((_, i) => i !== idx),
    }));
  }

  async function loadAll(silent = false) {
    if (!silent) setLoading(true);
    setErr('');
    try {
      const [pRes, oRes] = await Promise.all([
        fetch('/api/products', { credentials: 'include' }),
        fetch('/api/orders?all=1', { credentials: 'include' }),
      ]);
      const pJson = await pRes.json();
      const oJson = await oRes.json();
      if (pRes.ok) {
        setProducts(pJson.products || []);
        if (Array.isArray(pJson.currencies)) setCurrencies(pJson.currencies);
        if (pJson.rates) setRates(pJson.rates);
      }
      if (oRes.ok) {
        setOrders(oJson.orders || []);
      }
    } catch (e) {
      if (!silent) setErr(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => loadAll(true), 20_000);
    return () => clearInterval(timer);
  }, []);

  function startNewProduct() {
    setForm({
      ...EMPTY_FORM,
      paymentOptions: [
        { id: `pm_${Date.now()}`, label: 'GCash', mode: 'both', accountDetails: '', qrImage: '' },
      ],
    });
    setEditing(true);
    setErr('');
    setNotice('');
  }

  function startEditProduct(p) {
    setForm({
      id: p.id,
      name: p.name || '',
      description: p.description || '',
      price: String(p.price ?? ''),
      currency: p.currency || 'PHP',
      stock: Number(p.stock || 0),
      includeRelifeSub: Boolean(p.includeRelifeSub),
      relifeTier: 'standard',
      relifeDays: Number(p.relifeDays || 0),
      bannerImage: p.bannerImage || '',
      paymentOptions:
        Array.isArray(p.paymentOptions) && p.paymentOptions.length > 0
          ? p.paymentOptions.map((m) => ({ ...m }))
          : [{ id: `pm_${Date.now()}`, label: 'GCash', mode: 'both', accountDetails: '', qrImage: '' }],
    });
    setEditing(true);
    setErr('');
    setNotice('');
  }

  async function pickBanner(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 960, maxHeight: 560, quality: 0.82 });
      setForm((prev) => ({ ...prev, bannerImage: dataUrl }));
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function pickQr(idx, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, { maxWidth: 720, maxHeight: 720, quality: 0.85 });
      setForm((prev) => {
        const next = [...prev.paymentOptions];
        next[idx] = { ...next[idx], qrImage: dataUrl };
        return { ...prev, paymentOptions: next };
      });
    } catch (ex) {
      setErr(ex.message);
    }
  }

  function updateMethod(idx, patch) {
    setForm((prev) => {
      const next = [...prev.paymentOptions];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, paymentOptions: next };
    });
  }

  function addMethod() {
    setForm((prev) => ({
      ...prev,
      paymentOptions: [
        ...prev.paymentOptions,
        {
          id: `pm_${Date.now()}_${prev.paymentOptions.length}`,
          label: '',
          mode: 'both',
          accountDetails: '',
          qrImage: '',
        },
      ],
    }));
  }

  function removeMethod(idx) {
    setForm((prev) => ({
      ...prev,
      paymentOptions: prev.paymentOptions.filter((_, i) => i !== idx),
    }));
  }

  async function saveProduct(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'saveProduct', product: form }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save product');
      setProducts(json.products || []);
      setEditing(false);
      setNotice('Product saved! Any stock increase is now announced on the Products page.');
      if (onProductsChanged) onProductsChanged(json.products || [], json.stockFeed);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(id) {
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'deleteProduct', id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to delete product');
      setProducts(json.products || []);
      setNotice('Product deleted.');
      if (onProductsChanged) onProductsChanged(json.products || [], json.stockFeed);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function viewReceipt(orderId) {
    setErr('');
    try {
      const res = await fetch(`/api/orders?receipt=${encodeURIComponent(orderId)}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load receipt');
      setReceiptPreview(json.dataUrl);
    } catch (ex) {
      setErr(ex.message);
    }
  }

  async function reviewOrder(order, action) {
    setErr('');
    setNotice('');
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          orderId: order.id,
          ownerMessage: msgDrafts[order.id] || '',
          highlights: highlightDrafts[order.id] || [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Action failed');
      const genCount = Array.isArray(json.generatedKeys) ? json.generatedKeys.length : 0;
      setNotice(
        action === 'approveOrder'
          ? genCount > 0
            ? `Approved ${order.id}! Auto-generated ${genCount} key(s) + attached Download ReLife App link & highlights.`
            : `Approved ${order.id} and sent your delivery message & highlights to the buyer's Orders tab!`
          : `Rejected ${order.id}.`
      );
      setHighlightDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setMsgDrafts((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      await loadAll();
      if (onProductsChanged) {
        const pRes = await fetch('/api/products', { credentials: 'include' });
        const pJson = await pRes.json();
        if (pRes.ok) onProductsChanged(pJson.products || [], pJson.stockFeed);
      }
    } catch (ex) {
      setErr(ex.message);
    }
  }

  const pendingCount = orders.filter((o) => o.status === 'pending').length;
  const previewPriceNum = Number(form.price || 0);
  const previewUsd =
    form.currency === 'USD'
      ? previewPriceNum
      : previewPriceNum / (Number(rates[form.currency] || 1) || 1);

  return (
    <div className="space-y-4">
      {err && (
        <div className="rounded-xl border border-[#EF4444]/60 bg-[#EF4444]/10 px-4 py-2.5 text-sm text-[#FCA5A5]">
          {err}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#22C55E]/60 bg-[#22C55E]/10 px-4 py-2.5 text-sm text-[#86EFAC]">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0E15] p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'products' ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Products ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('queue')}
            className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              subTab === 'queue' ? 'bg-[#22C55E] text-[#04060A]' : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Order Queue
            {pendingCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  subTab === 'queue' ? 'bg-[#04060A] text-[#86EFAC]' : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {pendingCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex gap-2">
          {subTab === 'products' && !editing && (
            <button
              type="button"
              onClick={startNewProduct}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#22C55E] px-3.5 py-1.5 text-xs font-bold text-[#04060A] hover:bg-[#16A34A]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Product
            </button>
          )}
          <button
            type="button"
            onClick={() => loadAll(false)}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#04070C] px-3 py-1.5 text-xs font-medium text-[#94A3B8] hover:border-[#22C55E] hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#22C55E]' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {subTab === 'products' && editing && (
        <form onSubmit={saveProduct} className="relife-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-bold text-white">{form.id ? 'Edit Product' : 'Add New Product'}</h3>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="cursor-pointer rounded-lg border border-white/10 p-1 text-[#94A3B8] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-[#CBD5E1]">Banner Image (from local files)</label>
              <label className="mt-1.5 flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-white/20 bg-black/40 p-4 hover:border-[#22C55E]/60">
                <input type="file" accept="image/*" className="hidden" onChange={pickBanner} />
                {form.bannerImage ? (
                  <img src={form.bannerImage} alt="Banner preview" className="max-h-40 rounded-lg object-cover" />
                ) : (
                  <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                    <Upload className="h-4 w-4 text-[#22C55E]" />
                    Upload Banner Image (PNG / JPG / WebP)
                  </div>
                )}
              </label>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Product Name *</label>
              <input
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. ReLife Monthly"
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-[#CBD5E1]">Current Stock *</label>
              <input
                required
                type="number"
                min={0}
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: Number(e.target.value) })}
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              <div className="col-span-2">
                <label className="text-xs font-semibold text-[#CBD5E1]">
                  Price *{' '}
                  {previewPriceNum > 0 && form.currency !== 'USD' && (
                    <span className="ml-2 font-mono text-sky-300">≈ ${previewUsd.toFixed(2)} USD</span>
                  )}
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min={0.01}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder="e.g. 250"
                  className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#CBD5E1]">Currency</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="relife-subcard mt-1.5 w-full rounded-xl px-3 py-2.5 text-sm text-white focus:border-[#22C55E] focus:outline-none"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code} className="bg-[#0A0E15]">
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-semibold text-[#CBD5E1]">Description (Optional)</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="What's included in this product..."
                className="relife-subcard mt-1.5 w-full rounded-xl px-3.5 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            {/* Clearly Labeled ReLife Subscription & Activation-Start Timer */}
            <div className="sm:col-span-2 relife-subcard rounded-xl p-4 space-y-3 border border-white/10">
              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-bold text-white">
                <input
                  type="checkbox"
                  checked={form.includeRelifeSub}
                  onChange={(e) => setForm({ ...form, includeRelifeSub: e.target.checked })}
                  className="h-4 w-4 accent-[#22C55E]"
                />
                Include ReLife Subscription (1-HWID License Key)
              </label>

              {form.includeRelifeSub && (
                <div className="space-y-3 pt-1">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[11px] font-semibold text-[#94A3B8]">
                        Subscription Timer (Days, 0 = Lifetime)
                      </label>
                      <span className="font-mono text-[10.5px] font-bold text-[#86EFAC]">
                        {formatDurationLabel(form.relifeDays)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={form.relifeDays}
                      onChange={(e) => setForm({ ...form, relifeDays: Math.max(0, Number(e.target.value)) })}
                      placeholder="e.g. 7, 14, 30, or 0 for Lifetime"
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-black/60 px-3 py-2 font-mono text-xs text-white focus:border-[#22C55E] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] text-[#64748B]">Quick Timer:</span>
                      {TIMER_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setForm({ ...form, relifeDays: p.days })}
                          className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition ${
                            Number(form.relifeDays) === p.days
                              ? 'border-[#22C55E] bg-[#22C55E]/20 text-[#86EFAC]'
                              : 'border-white/12 bg-black/40 text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10.5px] text-sky-300">
                      Auto-generates key + Download ReLife App link on approve. Timer starts on first app login.
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="sm:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white">Payment Options</label>
                <button
                  type="button"
                  onClick={addMethod}
                  className="flex cursor-pointer items-center gap-1 rounded-lg border border-[#22C55E]/50 px-2.5 py-1 text-[11px] font-bold text-[#86EFAC] hover:bg-[#22C55E]/10"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Payment Method
                </button>
              </div>
              {form.paymentOptions.map((m, idx) => (
                <div key={m.id} className="relife-subcard rounded-xl p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={m.label}
                      onChange={(e) => updateMethod(idx, { label: e.target.value })}
                      placeholder="Method (e.g. GCash, PayPal)"
                      className="min-w-[140px] flex-1 rounded-lg border border-white/15 bg-black/60 px-3 py-2 text-xs text-white"
                    />
                    <select
                      value={m.mode}
                      onChange={(e) => updateMethod(idx, { mode: e.target.value })}
                      className="rounded-lg border border-white/15 bg-black/60 px-3 py-2 text-xs text-white"
                    >
                      <option value="qr">QR Only</option>
                      <option value="details">Number / Gmail Only</option>
                      <option value="both">Both (QR + Number/Gmail)</option>
                    </select>
                    {form.paymentOptions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeMethod(idx)}
                        className="cursor-pointer rounded-lg border border-[#EF4444]/40 p-2 text-[#FCA5A5] hover:bg-[#EF4444]/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {(m.mode === 'details' || m.mode === 'both') && (
                    <input
                      type="text"
                      value={m.accountDetails}
                      onChange={(e) => updateMethod(idx, { accountDetails: e.target.value })}
                      placeholder="GCash Number / PayPal Gmail / Account Name"
                      className="w-full rounded-lg border border-white/15 bg-black/60 px-3 py-2 font-mono text-xs text-white"
                    />
                  )}
                  {(m.mode === 'qr' || m.mode === 'both') && (
                    <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-white/20 bg-black/40 p-3 hover:border-[#22C55E]/60">
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => pickQr(idx, e)} />
                      {m.qrImage ? (
                        <img src={m.qrImage} alt="QR preview" className="max-h-28 rounded bg-white p-1 object-contain" />
                      ) : (
                        <span className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
                          <Upload className="h-3.5 w-3.5 text-[#22C55E]" />
                          Upload QR Code Image
                        </span>
                      )}
                    </label>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex gap-2.5 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="cursor-pointer rounded-xl bg-[#22C55E] px-6 py-2.5 text-xs font-bold text-[#04060A] hover:bg-[#16A34A] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Product'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="cursor-pointer rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-[#94A3B8] hover:text-white"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {subTab === 'products' && !editing && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {products.length === 0 && (
            <div className="relife-card sm:col-span-2 lg:col-span-3 rounded-2xl p-10 text-center text-xs text-[#94A3B8]">
              No products yet. Click <strong>Add Product</strong> to create your first listing!
            </div>
          )}
          {products.map((p) => (
            <div key={p.id} className="relife-card overflow-hidden rounded-2xl">
              <div className="aspect-[16/9] bg-[#070C14]">
                {p.bannerImage ? (
                  <img src={p.bannerImage} alt={p.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-[#334155]">
                    <Package className="h-10 w-10" />
                  </div>
                )}
              </div>
              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-white text-sm truncate">{p.name}</div>
                  {p.includeRelifeSub && (
                    <span className="shrink-0 rounded bg-[#22C55E]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#86EFAC]">
                      {formatDurationLabel(p.relifeDays)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-[#22C55E]">
                    {currencySymbol(p.currency)}
                    {Number(p.price).toLocaleString()} {p.currency}
                    {p.currency !== 'USD' ? ` ($${Number(p.priceUsd || 0).toFixed(2)})` : ''}
                  </span>
                  <span className="font-mono text-[#CBD5E1]">Stock: {p.stock}</span>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startEditProduct(p)}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-white/15 py-1.5 text-xs font-semibold text-white hover:border-[#22C55E]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteProduct(p.id)}
                    className="cursor-pointer rounded-lg border border-[#EF4444]/40 px-3 py-1.5 text-[#FCA5A5] hover:bg-[#EF4444]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'queue' && (
        <div className="space-y-3">
          {orders.length === 0 && (
            <div className="relife-card rounded-2xl p-10 text-center text-xs text-[#94A3B8]">
              No customer orders yet.
            </div>
          )}
          {orders.map((o) => {
            const sym = currencySymbol(o.currency);
            const isPending = o.status === 'pending';
            return (
              <div
                key={o.id}
                className={`relife-card rounded-2xl p-5 space-y-3 border ${
                  isPending
                    ? 'border-amber-400/50'
                    : o.status === 'approved'
                      ? 'border-[#22C55E]/40'
                      : 'border-[#EF4444]/40'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#94A3B8]">{o.id}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          isPending
                            ? 'bg-amber-500/15 text-amber-300'
                            : o.status === 'approved'
                              ? 'bg-[#22C55E]/15 text-[#86EFAC]'
                              : 'bg-[#EF4444]/15 text-[#FCA5A5]'
                        }`}
                      >
                        {isPending ? (
                          <Clock className="h-3 w-3" />
                        ) : o.status === 'approved' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        {o.status}
                      </span>
                      {o.includeRelifeSub && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#22C55E]/40 bg-[#22C55E]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#86EFAC]">
                          <KeyRound className="h-3 w-3" />
                          ReLife Sub • {formatDurationLabel(o.relifeDays)}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-white">
                      {o.productName} × {o.quantity}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                      <span>
                        Buyer: <strong className="text-white">{o.discordGlobalName || o.discordUsername}</strong> ({o.discordId})
                        {o.buyerEmail ? ` • ${o.buyerEmail}` : ''}
                      </span>
                      <span>
                        Total:{' '}
                        <strong className="font-mono text-[#22C55E]">
                          {sym}
                          {Number(o.totalPrice).toLocaleString()} {o.currency}
                        </strong>{' '}
                        (≈ ${Number(o.totalPriceUsd || 0).toFixed(2)})
                      </span>
                      <span>
                        Via: <strong className="text-[#CBD5E1]">{o.paymentMethodLabel}</strong>
                      </span>
                      <span>
                        Ref: <strong className="font-mono text-sky-300">{o.referenceNo}</strong>
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-[#64748B]">
                      {new Date(o.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {o.hasReceipt && (
                    <button
                      type="button"
                      onClick={() => viewReceipt(o.id)}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      View Receipt
                    </button>
                  )}
                </div>

                {isPending ? (
                  <div className="relife-subcard rounded-xl p-3.5 space-y-3">
                    {o.includeRelifeSub && (
                      <div className="flex flex-wrap items-start gap-2 rounded-lg border border-[#22C55E]/35 bg-[#22C55E]/[0.08] px-3 py-2 text-[11.5px] text-[#86EFAC]">
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <div className="space-y-0.5">
                          <div>
                            <strong>Auto on Approve:</strong> Generates{' '}
                            <strong>{o.quantity} ReLife key{o.quantity > 1 ? 's' : ''}</strong> (
                            {formatDurationLabel(o.relifeDays)}) and adds a{' '}
                            <strong>Download ReLife App</strong> highlight card with Copy button.
                          </div>
                          <div className="truncate font-mono text-[10.5px] text-[#CBD5E1]">
                            {RELIFE_APP_DOWNLOAD_URL}
                          </div>
                        </div>
                      </div>
                    )}

                    <textarea
                      rows={3}
                      value={msgDrafts[o.id] || ''}
                      onChange={(e) => setMsgDrafts({ ...msgDrafts, [o.id]: e.target.value })}
                      placeholder="Write your delivery message for the buyer's Orders tab (optional notes/instructions)..."
                      className="w-full rounded-lg border border-white/15 bg-black/60 px-3 py-2 text-xs text-white focus:border-[#22C55E] focus:outline-none"
                    />

                    {/* Custom Highlights Builder */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                          Highlights ({(highlightDrafts[o.id] || []).length})
                        </span>
                        <button
                          type="button"
                          onClick={() => addHighlight(o.id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Highlight
                        </button>
                      </div>

                      {(highlightDrafts[o.id] || []).map((hl, idx) => (
                        <div
                          key={hl.id}
                          className="flex flex-col gap-2 rounded-lg border border-sky-400/25 bg-black/45 p-2.5 sm:flex-row sm:items-center"
                        >
                          <input
                            type="text"
                            value={hl.label}
                            onChange={(e) => updateHighlight(o.id, idx, { label: e.target.value })}
                            placeholder="Highlight Name (e.g. UG Redeem Code)"
                            className="sm:w-52 rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 text-xs font-semibold text-white focus:border-sky-400 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={hl.value}
                            onChange={(e) => updateHighlight(o.id, idx, { value: e.target.value })}
                            placeholder="Value inside (code, credentials, link...)"
                            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#04070C] px-3 py-2 font-mono text-xs text-[#86EFAC] focus:border-sky-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => removeHighlight(o.id, idx)}
                            aria-label="Remove highlight"
                            className="cursor-pointer self-end rounded-lg border border-[#EF4444]/40 p-2 text-[#FCA5A5] hover:bg-[#EF4444]/10 sm:self-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => reviewOrder(o, 'approveOrder')}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#04060A] hover:bg-[#16A34A]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {o.includeRelifeSub
                          ? `Approve, Generate Key & Send`
                          : 'Approve & Send Delivery'}
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewOrder(o, 'rejectOrder')}
                        className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#EF4444]/50 bg-[#EF4444]/10 px-4 py-2 text-xs font-bold text-[#FCA5A5] hover:bg-[#EF4444]/20"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ) : (
                  (o.ownerMessage || (Array.isArray(o.highlights) && o.highlights.length > 0)) && (
                    <div className="relife-subcard rounded-xl p-3 text-xs space-y-2.5">
                      {o.ownerMessage && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#86EFAC]">
                            Sent Message
                          </div>
                          <div className="whitespace-pre-wrap text-[#CBD5E1]">{o.ownerMessage}</div>
                        </div>
                      )}
                      {Array.isArray(o.highlights) && o.highlights.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                            Sent Highlights ({o.highlights.length})
                          </div>
                          {o.highlights.map((h) => {
                            const cid = `${o.id}_${h.id}`;
                            return (
                              <div
                                key={cid}
                                className="flex items-center justify-between gap-2 rounded-lg border border-white/12 bg-black/50 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-sky-300">
                                    {h.kind === 'key' ? (
                                      <KeyRound className="h-3 w-3 text-[#22C55E]" />
                                    ) : h.kind === 'link' ? (
                                      <Download className="h-3 w-3 text-sky-400" />
                                    ) : null}
                                    {h.label}
                                  </div>
                                  <div className="truncate font-mono text-xs text-white">{h.value}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => copyValue(h.value, cid)}
                                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#22C55E] hover:text-[#04060A]"
                                >
                                  {copiedId === cid ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  {copiedId === cid ? 'Copied' : 'Copy'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {receiptPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setReceiptPreview('')}
        >
          <div className="relative max-h-[90vh] max-w-xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setReceiptPreview('')}
              className="absolute -right-2 -top-2 cursor-pointer rounded-full bg-[#EF4444] p-1.5 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={receiptPreview}
              alt="Payment receipt"
              className="max-h-[85vh] rounded-xl border border-white/20 object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
