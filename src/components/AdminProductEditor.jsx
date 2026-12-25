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

export default function AdminProductEditor({ product, save, cancel, currencies, rates, busy, error }) {
  const [form, setForm] = useState(() => ({
    id: product.id || '',
    name: product.name || '',
    description: product.description || '',
    price: product.price ?? '',
    stock: product.stock ?? 10,
    currency: product.currency || 'PHP',
    bannerImage: product.bannerImage || '',
    includeRelifeSub: !!product.includeRelifeSub,
    relifeDays: product.relifeDays ?? 30,
    paymentOptions: product.paymentOptions?.length ? product.paymentOptions : [newMethod('GCash')],
  }));
  const [reading, setReading] = useState(false);
  const [imageError, setImageError] = useState('');
  const update = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const methods = form.paymentOptions;
  const updateMethod = (id, patch) =>
    update({
      paymentOptions: methods.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    });

  async function pick(event, methodId) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setImageError('');
    setReading(true);
    try {
      const data = await compressImageFile(
        file,
        methodId ? { maxWidth: 720, maxHeight: 720, quality: 0.85 } : { maxWidth: 960, maxHeight: 560 },
      );
      if (methodId) updateMethod(methodId, { qrImage: data });
      else update({ bannerImage: data });
    } catch (err) {
      setImageError(err.message);
    } finally {
      setReading(false);
    }
  }

  function upload(label, image, id) {
    return (
      <label className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-white/20 bg-black/15 p-3 hover:border-white/40 focus-within:border-[#ff646a]">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => pick(e, id)}
        />
        {image && <img alt="" src={image} className="max-h-36 max-w-full rounded-lg object-contain" />}
        <span className={row + ' text-[13px]'}>
          <Upload size={15} />
          {image ? 'Replace ' : 'Upload '}
          {label}
        </span>
      </label>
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
              label="Price"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={form.price}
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
          {form.price > 0 && form.currency !== 'USD' && rates?.[form.currency] && (
            <p className={muted}>≈ ${(form.price / rates[form.currency]).toFixed(2)} USD</p>
          )}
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
                onClick={() => update({ paymentOptions: [...methods, newMethod()] })}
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
                    onClick={() => update({ paymentOptions: methods.filter((item) => item.id !== m.id) })}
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
