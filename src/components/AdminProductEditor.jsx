import { useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { compressImageFile } from '../lib/imageUtils.js';
import {
  Field,
  Status,
  Toggle,
  card,
  danger,
  field,
  heading,
  muted,
  primary,
  row,
  secondary,
  toolbar,
} from './AdminControls.jsx';

function newMethod(label = '') {
  return { id: 'pm_' + crypto.randomUUID(), label, mode: 'both', accountDetails: '', qrImage: '' };
}

function newOption() {
  return { id: 'opt_' + crypto.randomUUID(), label: '', price: '', relifeDays: '' };
}

function ensureUniqueIds(list, prefix, fallback) {
  const seen = new Set();
  const base = Array.isArray(list) && list.length ? list : fallback;
  return base.map((item) => {
    let id = typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : '';
    if (!id || seen.has(id)) {
      id = prefix + crypto.randomUUID();
    }
    seen.add(id);
    return { ...item, id };
  });
}

export default function AdminProductEditor({ product, save, cancel, currencies, rates, busy, error }) {
  const [form, setForm] = useState(() => ({
    id: product.id || '',
    name: product.name || '',
    description: product.description || '',
    price: product.price ?? '',
    stock: product.stock ?? 10,
    currency: product.currency || 'PHP',
    bannerImage: product.bannerImage || '',
    options: ensureUniqueIds(product.options, 'opt_', []),
    createChatOnOrder: !!product.createChatOnOrder,
    includeRelifeSub: !!product.includeRelifeSub,
    relifeDays: product.relifeDays ?? 30,
    paymentOptions: ensureUniqueIds(product.paymentOptions, 'pm_', [newMethod('GCash')]).map((m) => ({
      ...m,
      mode: m.mode === 'qr' || m.mode === 'details' || m.mode === 'both' ? m.mode : 'both',
      accountDetails: m.accountDetails || '',
      qrImage: m.qrImage || '',
    })),
  }));
  const [readingCount, setReadingCount] = useState(0);
  const reading = readingCount > 0;
  const [imageError, setImageError] = useState('');
  const update = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const methods = form.paymentOptions;
  const choices = form.options;
  const hasChoices = choices.some((o) => String(o.label || '').trim() || String(o.price || '').trim());
  const minChoicePrice = choices
    .map((o) => Number(o.price))
    .filter((n) => Number.isFinite(n) && n > 0)
    .reduce((min, n) => (min == null || n < min ? n : min), null);
  const effectivePrice = hasChoices && minChoicePrice != null ? minChoicePrice : form.price;
  // Functional state updaters ensure adding/editing/uploading one payment method can never affect another.
  const updateMethod = (id, patch) =>
    setForm((prev) => ({
      ...prev,
      paymentOptions: prev.paymentOptions.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  const addMethod = () =>
    setForm((prev) => ({
      ...prev,
      paymentOptions: prev.paymentOptions.length < 8 ? [...prev.paymentOptions, newMethod()] : prev.paymentOptions,
    }));
  const removeMethod = (id) =>
    setForm((prev) => ({
      ...prev,
      paymentOptions:
        prev.paymentOptions.length > 1 ? prev.paymentOptions.filter((item) => item.id !== id) : prev.paymentOptions,
    }));
  const updateOption = (id, patch) =>
    setForm((prev) => ({
      ...prev,
      options: prev.options.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    }));
  const addOption = () =>
    setForm((prev) => ({
      ...prev,
      options: prev.options.length < 20 ? [...prev.options, newOption()] : prev.options,
    }));
  const removeOption = (id) =>
    setForm((prev) => ({
      ...prev,
      options: prev.options.filter((item) => item.id !== id),
    }));

  async function pick(event, methodId) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImageError('');
    setReadingCount((c) => c + 1);
    try {
      const data = await compressImageFile(
        file,
        methodId
          ? { maxWidth: 720, maxHeight: 720, quality: 0.85, forceJpeg: true, backgroundColor: '#FFFFFF' }
          : { maxWidth: 960, maxHeight: 560 },
      );
      if (methodId) updateMethod(methodId, { qrImage: data });
      else update({ bannerImage: data });
    } catch (err) {
      setImageError(err.message);
    } finally {
      setReadingCount((c) => Math.max(0, c - 1));
    }
  }

  function upload(label, image, id) {
    const inputId = id ? 'admin-qr-upload-' + id : 'admin-banner-upload';
    return (
      <div className="space-y-2">
        <label
          htmlFor={inputId}
          className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-white/20 bg-black/15 p-3 hover:border-white/40 focus-within:border-[#ff646a]"
        >
          <input
            id={inputId}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => pick(e, id)}
          />
          {image && <img alt="" src={image} className="max-h-36 max-w-full rounded-lg bg-white p-1 object-contain" />}
          <span className={row + ' text-[13px]'}>
            <Upload size={15} />
            {image ? 'Replace ' : 'Upload '}
            {label}
          </span>
        </label>
        {id && image && (
          <button
            type="button"
            className="text-xs text-rose-300 hover:underline"
            onClick={() => updateMethod(id, { qrImage: '' })}
          >
            Remove QR image
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save(form);
      }}
    >
      <fieldset disabled={busy || reading} className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
        <section className={card}>
          <h3 className={heading}>{form.id ? 'Edit product' : 'Add product'}</h3>
          {upload('banner', form.bannerImage)}
          <Field
            label="Product name"
            required
            maxLength="100"
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
          />
          <div className="admin-price grid grid-cols-3 gap-2">
            <Field
              label={hasChoices ? 'Base price (auto)' : 'Price'}
              type="number"
              min="0.01"
              step="0.01"
              required={!hasChoices}
              disabled={hasChoices}
              value={effectivePrice ?? ''}
              onChange={(e) => update({ price: e.target.value })}
            />
            <Field label="Currency">
              <select
                className={field}
                value={form.currency}
                onChange={(e) => update({ currency: e.target.value })}
              >
                {currencies.map((c) => (
                  <option key={c.code}>{c.code}</option>
                ))}
              </select>
            </Field>
            <Field
              label="Stock"
              type="number"
              required
              min="0"
              max="999999"
              value={form.stock}
              onChange={(e) => update({ stock: e.target.value })}
            />
          </div>
          {effectivePrice > 0 && form.currency !== 'USD' && rates?.[form.currency] && (
            <p className={muted}>
              {hasChoices ? 'Starting at ' : ''}≈ ${(effectivePrice / rates[form.currency]).toFixed(2)} USD
            </p>
          )}
          <div className="space-y-3 border-t border-white/10 pt-3">
            <div className={toolbar}>
              <div>
                <h4 className="text-sm font-semibold text-white">Choices / Packages</h4>
                <p className={muted}>
                  Optional. Example: 7 days pilot — 100, 14 days pilot — 180.
                </p>
              </div>
              {choices.length < 20 && (
                <button
                  type="button"
                  className={secondary}
                  onClick={addOption}
                >
                  <Plus size={15} />
                  Add choice
                </button>
              )}
            </div>
            {choices.map((opt, index) => (
              <div key={opt.id} className="flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-black/15 p-3">
                <div className="min-w-0 flex-1 basis-40">
                  <Field
                    label={'Choice ' + (index + 1)}
                    required
                    maxLength="80"
                    placeholder="e.g. 7 days pilot"
                    value={opt.label}
                    onChange={(e) => updateOption(opt.id, { label: e.target.value })}
                  />
                </div>
                <div className="w-28">
                  <Field
                    label={'Price (' + form.currency + ')'}
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    placeholder="100"
                    value={opt.price}
                    onChange={(e) => updateOption(opt.id, { price: e.target.value })}
                  />
                </div>
                {form.includeRelifeSub && (
                  <div className="w-24">
                    <Field
                      label="Days"
                      type="number"
                      min="0"
                      max="3650"
                      placeholder={String(form.relifeDays)}
                      value={opt.relifeDays ?? ''}
                      onChange={(e) => updateOption(opt.id, { relifeDays: e.target.value })}
                    />
                  </div>
                )}
                <button
                  type="button"
                  className={danger}
                  aria-label={'Remove choice ' + (index + 1)}
                  onClick={() => removeOption(opt.id)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <Field label="Description">
            <textarea
              className={field}
              rows="3"
              maxLength="400"
              value={form.description}
              onChange={(e) => update({ description: e.target.value })}
            />
          </Field>
          <Toggle
            label="Make chat after user places order"
            detail="Automatically opens a private order chat in Transactions so you can message the buyer."
            checked={form.createChatOnOrder}
            onChange={(e) => update({ createChatOnOrder: e.target.checked })}
          />
          <Toggle
            label="Include ReLife subscription"
            checked={form.includeRelifeSub}
            onChange={(e) => update({ includeRelifeSub: e.target.checked })}
          />
          {form.includeRelifeSub && (
            <div className="space-y-2">
              <Field
                label="Days from first activation"
                type="number"
                min="0"
                max="3650"
                required
                value={form.relifeDays}
                onChange={(e) => update({ relifeDays: e.target.value })}
              />
              <div className={row + ' admin-durations'}>
                {[7, 14, 30, 0].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => update({ relifeDays: d })}
                    className={String(form.relifeDays) === String(d) ? primary : secondary}
                  >
                    {d ? d + 'd' : 'Lifetime'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
        <section className={card}>
          <div className={toolbar}>
            <h3 className={heading}>Payment methods</h3>
            {methods.length < 8 && (
              <button
                type="button"
                className={secondary}
                onClick={addMethod}
              >
                <Plus size={15} />
                Add method
              </button>
            )}
          </div>
          {methods.map((m, index) => (
            <div key={m.id} className="space-y-3 border-t border-white/10 pt-4">
              <div className="admin-method flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1 basis-32">
                  <Field
                    label="Method"
                    required
                    maxLength="60"
                    placeholder="GCash"
                    value={m.label}
                    onChange={(e) => updateMethod(m.id, { label: e.target.value })}
                  />
                </div>
                <Field label="Display">
                  <select
                    className={field}
                    value={m.mode}
                    onChange={(e) => updateMethod(m.id, { mode: e.target.value })}
                  >
                    <option value="both">QR + details</option>
                    <option value="qr">QR only</option>
                    <option value="details">Details only</option>
                  </select>
                </Field>
                {methods.length > 1 && (
                  <button
                    type="button"
                    className={danger}
                    aria-label={'Remove method ' + (index + 1)}
                    onClick={() => removeMethod(m.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              {m.mode !== 'qr' && (
                <Field
                  label="Account details"
                  maxLength="200"
                  placeholder="Account number or email"
                  value={m.accountDetails || ''}
                  onChange={(e) => updateMethod(m.id, { accountDetails: e.target.value })}
                />
              )}
              {m.mode !== 'details' && upload('QR code', m.qrImage, m.id)}
            </div>
          ))}
        </section>
      </fieldset>
      <Status error={imageError || error} />
      <div className={row + ' admin-actions'}>
        <button disabled={busy || reading} className={primary}>
          {busy ? 'Saving…' : reading ? 'Reading image…' : 'Save product'}
        </button>
        <button type="button" disabled={busy} className={secondary} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
