import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  Hash,
  ImagePlus,
  LayoutGrid,
  Link2,
  List,
  Minus,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  ShoppingBag,
  Store,
  TriangleAlert,
  Upload,
  UserRoundPlus,
  Users,
  Trash2,
  X,
} from 'lucide-react';
import { request } from '../lib/api';
import { compressImageFile } from '../lib/imageUtils';
import Dialog from './Dialog';
import {
  CheckBackgroundButton,
  ProfileAvatar,
  ProfileTrigger,
  RoleTitleBadge,
} from './UserProfileBadge';
import './marketplace-mobile.css';

const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});
function isTrustedRole(role) {
  return role === 'owner' || role === 'staff' || role === 'support';
}

function Seller({ store, interactive = false, showHandle = true }) {
  const content = (
    <span className="seller flex-wrap">
      <ProfileAvatar src={store.avatar} name={store.owner} size="sm" />
      <span className="truncate font-medium text-white">{store.owner}</span>
      {showHandle && store.username && (
        <span className="muted truncate font-mono text-[11px]">@{store.username}</span>
      )}
      <RoleTitleBadge role={store.role} verified={store.verified} />
      {store.coSellers?.length > 0 && (
        <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
          <Users size={10} />+{store.coSellers.length}
        </span>
      )}
    </span>
  );
  if (!interactive) return content;
  return (
    <ProfileTrigger profileId={store.id} name={store.owner} title="Seller background">
      {content}
    </ProfileTrigger>
  );
}

function Stock({ value }) {
  return (
    <span className={'stock' + (value ? '' : ' sold')}>
      {value ? value.toLocaleString() + ' in stock' : 'Sold out'}
    </span>
  );
}

function StoreForm({ store, save, cancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    try {
      await save({ action: 'saveStore', ...fields });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="editor market-store" onSubmit={submit}>
      <label>
        Store name
        <input
          className="field"
          name="name"
          placeholder="Name your store"
          required
          maxLength={60}
          defaultValue={store?.name}
        />
      </label>
      <label>
        Store description <span className="muted">(optional)</span>
        <textarea
          className="field"
          rows="4"
          name="description"
          placeholder="What do you sell?"
          maxLength={500}
          defaultValue={store?.description}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="btn" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy}>
          {busy ? 'Saving…' : store ? 'Save changes' : 'Create store'}
        </button>
      </div>
    </form>
  );
}

async function prepare(file) {
  if (file.type && !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a JPG, PNG or WebP file.');
  for (const width of [1440, 1080, 800]) {
    const result = await compressImageFile(file, {
      maxWidth: width,
      maxHeight: width,
      quality: 0.84,
      forceJpeg: true,
    });
    if (result.length <= 900000) return result;
  }
  throw Error('Choose a smaller image.');
}

async function prepareQr(file) {
  if (file.type && !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a JPG, PNG or WebP file.');
  for (const width of [760, 600, 480]) {
    const result = await compressImageFile(file, {
      maxWidth: width,
      maxHeight: width,
      quality: 0.86,
      forceJpeg: true,
      backgroundColor: '#FFFFFF',
    });
    if (result.length <= 500000) return result;
  }
  throw Error('Choose a smaller QR image.');
}

function makeMethodUid() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'pm_' + Math.random().toString(36).slice(2) + '_' + Date.now();
}

function normalizePaymentMethod(method = {}) {
  return {
    _uid: method._uid || makeMethodUid(),
    label: typeof method.label === 'string' ? method.label : '',
    mode: method.mode === 'qr' || method.mode === 'details' || method.mode === 'both' ? method.mode : 'both',
    details: typeof method.details === 'string' ? method.details : '',
    qrImage: typeof method.qrImage === 'string' ? method.qrImage : '',
  };
}

const CO_SELLER_PERM_OPTIONS = [
  ['create_post', 'Create posts'],
  ['edit_post', 'Edit posts'],
  ['delete_post', 'Delete posts'],
  ['chat', 'Chat & deals'],
];

function TandemManager({ store, save, close }) {
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const coSellers = store?.coSellers || [];
  const pendingInvites = store?.pendingInvites || [];
  const totalSellers = 1 + coSellers.length;
  const slotsLeft = 4 - coSellers.length - pendingInvites.length;

  async function add(e) {
    e.preventDefault();
    if (!username.trim() || busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await save({ action: 'addCoSeller', username: username.trim() }, { keepOpen: true });
      setInfo(`Invite sent to ${username.trim()}! They can accept or reject it in their Notifications.`);
      setUsername('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(memberId) {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await save({ action: 'removeCoSeller', memberId }, { keepOpen: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function togglePerm(member, permId) {
    if (busy) return;
    const current = Array.isArray(member.permissions)
      ? member.permissions
      : ['create_post', 'edit_post', 'chat'];
    const next = current.includes(permId) ? current.filter((p) => p !== permId) : [...current, permId];
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await save({ action: 'setCoSellerPermissions', memberId: member.id, permissions: next }, { keepOpen: true });
      setInfo(`Updated permissions for ${member.name}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelInvite(inviteId) {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await save({ action: 'cancelCoSellerInvite', inviteId }, { keepOpen: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Tandem Sellers (${totalSellers} / 5)`} close={close} busy={busy} wide>
      <div className="editor space-y-4">
        <p className="muted text-xs leading-5">
          Invite up to 4 co-sellers (5 sellers total) and customize what each co-seller is allowed to do in your store.
        </p>
        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/15">
          <div className="bar p-3">
            <span className="flex min-w-0 items-center gap-2">
              <ProfileAvatar src={store.avatar} name={store.owner} size="sm" />
              <span className="truncate font-semibold text-white">{store.owner}</span>
              {store.username && <span className="muted font-mono text-xs">@{store.username}</span>}
            </span>
            <span className="rounded-md bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
              Main Owner · Full access
            </span>
          </div>
          {coSellers.map((c) => {
            const perms = Array.isArray(c.permissions) ? c.permissions : ['create_post', 'edit_post', 'chat'];
            return (
              <div className="space-y-2.5 p-3" key={c.id}>
                <div className="bar">
                  <span className="flex min-w-0 items-center gap-2">
                    <ProfileAvatar src={c.avatar} name={c.name} size="sm" />
                    <span className="truncate font-medium text-white">{c.name}</span>
                    {c.username && <span className="muted font-mono text-xs">@{c.username}</span>}
                    <RoleTitleBadge role={c.role} verified={c.verified} />
                  </span>
                  <button
                    type="button"
                    className="btn plain error !min-h-8 !px-2 text-xs"
                    disabled={busy}
                    onClick={() => remove(c.id)}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CO_SELLER_PERM_OPTIONS.map(([permId, label]) => {
                    const active = perms.includes(permId);
                    return (
                      <button
                        key={permId}
                        type="button"
                        disabled={busy}
                        aria-pressed={active}
                        onClick={() => togglePerm(c, permId)}
                        className={
                          'inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition ' +
                          (active
                            ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-200'
                            : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:border-white/25 hover:text-zinc-200')
                        }
                      >
                        {active && <Check size={12} />}
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {pendingInvites.map((inv) => (
            <div className="bar p-3" key={inv.inviteId}>
              <span className="flex min-w-0 items-center gap-2">
                <ProfileAvatar name={inv.name} size="sm" />
                <span className="truncate font-medium text-zinc-300">{inv.name}</span>
                {inv.username && <span className="muted font-mono text-xs">@{inv.username}</span>}
                <span className="rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  Invited
                </span>
              </span>
              <button
                type="button"
                className="btn plain !min-h-8 !px-2 text-xs text-zinc-300"
                disabled={busy}
                onClick={() => cancelInvite(inv.inviteId)}
              >
                <X size={14} />
                Cancel
              </button>
            </div>
          ))}
        </div>

        {slotsLeft > 0 && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
            <label className="min-w-0 flex-1">
              Invite co-seller by username
              <input
                className="field"
                placeholder="@username"
                maxLength={60}
                required
                disabled={busy}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </label>
            <button type="submit" className="btn primary" disabled={busy || !username.trim()}>
              <Plus size={15} />
              {busy ? 'Sending…' : 'Send invite'}
            </button>
          </form>
        )}

        {info && (
          <p role="status" className="text-xs text-emerald-300">
            {info}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function PaymentMethods({ methods, onChange, onBusyChange }) {
  const addInput = useRef(null);
  const previousCount = useRef(methods.length);
  const [busyUids, setBusyUids] = useState(() => new Set());
  const [qrError, setQrError] = useState('');
  useEffect(() => {
    onBusyChange?.(busyUids.size > 0);
  }, [busyUids, onBusyChange]);
  useEffect(() => {
    if (methods.length > previousCount.current) {
      addInput.current?.focus();
      addInput.current?.scrollIntoView({ block: 'center' });
    }
    previousCount.current = methods.length;
  }, [methods.length]);

  // Always use functional state updates keyed by unique _uid so async QR uploads
  // or adding/removing a method can NEVER overwrite or erase another method's QR.
  const updateByUid = (uid, patch) =>
    onChange((prev) => prev.map((method) => (method._uid === uid ? { ...method, ...patch } : method)));

  const addMethod = () =>
    onChange((prev) => (prev.length < 8 ? [...prev, normalizePaymentMethod()] : prev));

  const removeByUid = (uid) =>
    onChange((prev) => (prev.length > 1 ? prev.filter((method) => method._uid !== uid) : prev));

  async function pickQr(uid, event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setQrError('');
    setBusyUids((prev) => {
      const next = new Set(prev);
      next.add(uid);
      return next;
    });
    try {
      const dataUrl = await prepareQr(file);
      updateByUid(uid, { qrImage: dataUrl });
    } catch (err) {
      setQrError(err.message);
    } finally {
      setBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(uid);
        return next;
      });
    }
  }

  return (
    <fieldset className="market-methods min-w-0 border-t border-white/10 pt-4">
      <div className="bar">
        <h3 className="text-sm font-semibold">Payment methods</h3>
        {methods.length < 8 && (
          <button
            type="button"
            className="link min-h-9"
            onClick={addMethod}
          >
            <Plus size={16} /> Add method
          </button>
        )}
      </div>
      <p className="muted text-xs leading-5">
        Only method names are public. QR codes and transfer details appear only in the private deal chat.
      </p>
      <datalist id="payment-options">
        {['GCash', 'Maya', 'MariBank', 'PayPal', 'Bank transfer'].map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>
      {qrError && (
        <p role="alert" className="error mt-2 text-xs">
          {qrError}
        </p>
      )}
      {methods.map((method, index) => {
        const uid = method._uid;
        const mode = method.mode || 'both';
        const isQrBusy = busyUids.has(uid);
        const inputId = 'market-qr-upload-' + uid;
        return (
          <div key={uid} className="market-method mt-3 space-y-2.5 rounded-xl border border-white/10 bg-black/15 p-3">
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1.4fr_1fr] sm:gap-3">
                <label>
                  Method {index + 1}
                  <input
                    ref={index === methods.length - 1 ? addInput : null}
                    className="field"
                    list="payment-options"
                    placeholder="e.g. GCash, MariBank"
                    autoComplete="off"
                    maxLength={60}
                    required
                    value={method.label}
                    onChange={(e) => updateByUid(uid, { label: e.target.value })}
                  />
                </label>
                <label>
                  Display
                  <select
                    className="field"
                    value={mode}
                    onChange={(e) => updateByUid(uid, { mode: e.target.value })}
                  >
                    <option value="both">QR + details</option>
                    <option value="qr">QR only</option>
                    <option value="details">Details only</option>
                  </select>
                </label>
              </div>
              {methods.length > 1 && (
                <button
                  type="button"
                  aria-label={'Remove payment method ' + (index + 1)}
                  className="icon-btn mt-7"
                  onClick={() => removeByUid(uid)}
                >
                  <X size={17} />
                </button>
              )}
            </div>
            {mode !== 'qr' && (
              <label>
                Transfer details / Number <span className="muted">(optional)</span>
                <textarea
                  className="field"
                  rows={1}
                  autoComplete="off"
                  placeholder="Account number, name, or instructions"
                  maxLength={500}
                  value={method.details || ''}
                  onChange={(e) => updateByUid(uid, { details: e.target.value })}
                />
              </label>
            )}
            {mode !== 'details' && (
              <div className="space-y-2">
                <label
                  htmlFor={inputId}
                  className="flex min-h-16 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 bg-black/20 p-2.5 text-xs hover:border-white/40"
                >
                  <input
                    id={inputId}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={isQrBusy}
                    onChange={(e) => pickQr(uid, e)}
                  />
                  {method.qrImage && (
                    <img
                      src={method.qrImage}
                      alt={(method.label || 'Method ' + (index + 1)) + ' QR preview'}
                      className="max-h-32 rounded-lg bg-white p-1.5"
                    />
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Upload size={14} />
                    {isQrBusy ? 'Processing QR…' : method.qrImage ? 'Replace QR code' : 'Upload QR code'}
                  </span>
                </label>
                {method.qrImage && (
                  <button
                    type="button"
                    className="link text-xs text-rose-300"
                    onClick={() => updateByUid(uid, { qrImage: '' })}
                  >
                    Remove QR image
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

// A seller can also open the editor from the public storefront. Always load
// their private copy before editing so an update cannot erase hidden details.
function PrivateEditor({ id, canDelete = true, save, cancel }) {
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    request('marketplace?mine=1', null, controller.signal)
      .then(({ posts }) => {
        const entry = posts.find((p) => p.id === id);
        if (!entry) throw Error('This post is unavailable.');
        setPost(entry);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [id]);
  if (post) return <PostForm post={post} canDelete={canDelete} save={save} cancel={cancel} />;
  return (
    <Dialog title="Edit post" close={cancel}>
      <p role="status" className="editor">
        {error || 'Loading post…'}
      </p>
    </Dialog>
  );
}

function PostChoices({ options, onChange }) {
  const update = (index, field, value) =>
    onChange(options.map((opt, i) => (index === i ? { ...opt, [field]: value } : opt)));

  return (
    <fieldset className="min-w-0 border-t border-white/10 pt-4">
      <div className="bar">
        <h3 className="text-sm font-semibold">Choices / Packages (optional)</h3>
        {options.length < 20 && (
          <button
            type="button"
            className="link min-h-9"
            onClick={() => onChange([...options, { label: '', price: '' }])}
          >
            <Plus size={16} /> Add choice
          </button>
        )}
      </div>
      <p className="muted text-xs leading-5">
        Let buyers pick a package or tier (e.g. 7 days pilot — ₱100, 14 days pilot — ₱180).
      </p>
      {options.map((opt, index) => (
        <div key={index} className="mt-3 flex items-start gap-2">
          <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[2fr_1fr] sm:gap-3">
            <label>
              Choice {index + 1}
              <input
                className="field"
                placeholder="e.g. 7 days pilot"
                maxLength={80}
                required
                value={opt.label}
                onChange={(e) => update(index, 'label', e.target.value)}
              />
            </label>
            <label>
              Price (₱)
              <input
                className="field"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                max="99999999.99"
                placeholder="100"
                required
                value={opt.price}
                onChange={(e) => update(index, 'price', e.target.value)}
              />
            </label>
          </div>
          <button
            type="button"
            aria-label={'Remove choice ' + (index + 1)}
            className="icon-btn mt-7"
            onClick={() => onChange(options.filter((_, i) => i !== index))}
          >
            <X size={17} />
          </button>
        </div>
      ))}
    </fieldset>
  );
}

const SUGGESTED_TAGS = ['RobloxSell', 'AnimeAdventure', 'PilotService', 'BloxFruits', 'PetSim'];

function cleanTagValue(raw) {
  return String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '')
    .slice(0, 30);
}

function tagMatchScore(post, rawQuery) {
  const needle = cleanTagValue(rawQuery).toLowerCase();
  if (!needle || !Array.isArray(post.tags) || !post.tags.length) return 0;
  let best = 0;
  for (const tag of post.tags) {
    const t = String(tag || '').toLowerCase();
    if (!t) continue;
    if (t === needle) return 3;
    if (t.startsWith(needle)) best = Math.max(best, 2);
    else if (t.includes(needle)) best = Math.max(best, 1);
  }
  return best;
}

function PostTags({ tags, draft, onDraftChange, onChange }) {
  function addFromText(raw) {
    const parts = String(raw || '')
      .split(/[\s,]+/)
      .map(cleanTagValue)
      .filter(Boolean);
    if (!parts.length) return;
    onChange((prev) => {
      const seen = new Set(prev.map((t) => t.toLowerCase()));
      const next = [...prev];
      for (const p of parts) {
        if (next.length >= 5) break;
        const key = p.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          next.push(p);
        }
      }
      return next;
    });
    onDraftChange('');
  }

  function removeTag(tag) {
    onChange((prev) => prev.filter((t) => t.toLowerCase() !== tag.toLowerCase()));
  }

  const lowerSet = new Set(tags.map((t) => t.toLowerCase()));

  return (
    <fieldset className="min-w-0 border-t border-white/10 pt-4">
      <div className="bar">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Hash size={15} className="text-cyan-300" />
          Tags (optional)
        </h3>
        <span className="muted text-xs font-medium">{tags.length} / 5</span>
      </div>
      <p className="muted mt-1 text-xs leading-5">
        Add up to 5 hashtags (e.g. <code>#RobloxSell</code>, <code>#AnimeAdventure</code>). Posts with matching tags
        appear first when buyers search!
      </p>
      {tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-400/15 px-2.5 py-1 text-xs font-semibold text-cyan-100"
            >
              #{tag}
              <button
                type="button"
                aria-label={'Remove tag ' + tag}
                className="ml-0.5 rounded-full p-0.5 text-cyan-200/80 hover:bg-white/10 hover:text-white"
                onClick={() => removeTag(tag)}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {tags.length < 5 && (
        <div className="mt-2.5 flex gap-2">
          <input
            type="text"
            className="field min-w-0 flex-1"
            placeholder="#RobloxSell or #AnimeAdventure (press Enter)"
            maxLength={35}
            value={draft}
            onChange={(e) => {
              const val = e.target.value;
              if (/[,\s]$/.test(val) && cleanTagValue(val)) {
                addFromText(val);
              } else {
                onDraftChange(val);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addFromText(draft);
              }
            }}
          />
          <button
            type="button"
            className="btn shrink-0"
            disabled={!cleanTagValue(draft)}
            onClick={() => addFromText(draft)}
          >
            <Plus size={15} /> Add
          </button>
        </div>
      )}
      {tags.length < 5 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="muted text-[11px]">Quick add:</span>
          {SUGGESTED_TAGS.filter((t) => !lowerSet.has(t.toLowerCase())).map((tag) => (
            <button
              key={tag}
              type="button"
              className="cursor-pointer rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-300 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-100"
              onClick={() => addFromText(tag)}
            >
              +#{tag}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function PostForm({ post, storeId, canDelete = true, save, cancel }) {
  const [banner, setBanner] = useState(post?.banner || '');
  const [images, setImages] = useState(post?.images || []);
  const [price, setPrice] = useState(post?.price ?? '');
  const [options, setOptions] = useState(post?.options?.length ? post.options : []);
  const [tags, setTags] = useState(() => (Array.isArray(post?.tags) ? post.tags : []));
  const [tagDraft, setTagDraft] = useState('');
  const [methods, setMethods] = useState(() =>
    post?.paymentMethods?.length
      ? post.paymentMethods.map((m) => normalizePaymentMethod(m))
      : [normalizePaymentMethod()],
  );
  const [qrBusy, setQrBusy] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [deleting, confirmDelete] = useState(false);
  const warning = useRef(null);
  const bannerPicker = useRef(null);
  const galleryPicker = useRef(null);
  const hasChoices = options.some((o) => String(o.label || '').trim() || String(o.price ?? '').trim());
  const minChoicePrice = options
    .map((o) => Number(o.price))
    .filter((n) => Number.isFinite(n) && n >= 0)
    .reduce((min, n) => (min == null || n < min ? n : min), null);
  useEffect(() => {
    if (error) warning.current?.scrollIntoView({ block: 'center' });
  }, [error]);
  async function pick(e, cover) {
    const files = Array.from(e.target.files);
    e.target.value = '';
    if (!files.length) return;
    if (!cover && files.length + images.length > 3) {
      setError('Use up to 3 product images.');
      return;
    }
    setBusy('Processing…');
    setError('');
    try {
      if (cover) setBanner(await prepare(files[0]));
      else {
        const added = [];
        for (const file of files) added.push(await prepare(file));
        setImages((prev) => prev.concat(added));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || qrBusy) return;
    if (!banner) {
      setError('Add a product banner.');
      return;
    }
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const finalTags = [...tags];
    for (const part of String(tagDraft || '')
      .split(/[\s,]+/)
      .map(cleanTagValue)
      .filter(Boolean)) {
      if (finalTags.length >= 5) break;
      if (!finalTags.some((t) => t.toLowerCase() === part.toLowerCase())) {
        finalTags.push(part);
      }
    }
    setError('');
    setBusy('Saving…');
    try {
      await save(
        deleting
          ? { action: 'deletePost', id: post.id, updatedAt: post.updatedAt }
          : {
              action: 'savePost',
              id: post?.id,
              storeId: post?.storeId || storeId,
              updatedAt: post?.updatedAt,
              ...fields,
              price: hasChoices && minChoicePrice != null ? minChoicePrice : Number(price),
              stock: Number(fields.stock),
              banner,
              images,
              tags: finalTags,
              options: options.map((o) => ({ label: o.label, price: Number(o.price) })),
              paymentMethods: methods.map((m) => ({
                label: m.label,
                mode: m.mode || 'both',
                details: m.mode === 'qr' ? '' : m.details || '',
                ...(m.mode !== 'details' && m.qrImage ? { qrImage: m.qrImage } : {}),
              })),
            },
      );
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  }
  return (
    <Dialog title={post ? 'Edit post' : 'New post'} close={cancel} wide busy={!!busy}>
      <form className="editor market-editor pb-0! [&_.field]:scroll-mb-28" onSubmit={submit}>
        <div className="post-columns">
          <div className="space-y-4">
            <div>
              Product banner
              <input
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                ref={bannerPicker}
                onChange={(e) => pick(e, true)}
              />
              <button
                type="button"
                disabled={!!busy}
                className="upload banner"
                onClick={() => bannerPicker.current.click()}
              >
                {banner && <img src={banner} alt="Banner preview" />}
                <span>
                  <ImagePlus size={20} />
                  {banner ? 'Replace banner' : 'Upload banner'}
                </span>
              </button>
            </div>
            <div>
              Product images <span className="muted">{images.length} / 3</span>
              <input
                hidden
                type="file"
                multiple
                ref={galleryPicker}
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => pick(e, false)}
              />
              <div className="thumbs">
                {images.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={'Product image ' + (i + 1)} />
                    <button
                      type="button"
                      aria-label={'Remove image ' + (i + 1)}
                      className="remove"
                      disabled={!!busy}
                      onClick={() => setImages(images.filter((_, j) => j !== i))}
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                {images.length < 3 && (
                  <button
                    type="button"
                    className="upload"
                    aria-label="Add product images"
                    onClick={() => galleryPicker.current.click()}
                    disabled={!!busy}
                  >
                    <Plus size={21} />
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <label>
              Product name
              <input
                name="name"
                className="field"
                defaultValue={post?.name}
                placeholder="Product name"
                maxLength={100}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                {hasChoices ? 'Base price (auto)' : 'Price (₱)'}
                <input
                  className="field"
                  name="price"
                  type="number"
                  inputMode="decimal"
                  value={hasChoices ? (minChoicePrice ?? '') : price}
                  onChange={(e) => setPrice(e.target.value)}
                  disabled={hasChoices}
                  min="0"
                  step="0.01"
                  max="99999999.99"
                  placeholder="0.00"
                  required={!hasChoices}
                />
              </label>
              <label>
                Stock
                <input
                  className="field"
                  name="stock"
                  type="number"
                  inputMode="numeric"
                  defaultValue={post?.stock}
                  min="0"
                  max="999999"
                  step="1"
                  placeholder="0"
                  required
                />
              </label>
            </div>
            <label>
              Description
              <textarea
                name="description"
                className="field"
                rows="5"
                maxLength={3000}
                required
                placeholder="Describe your product"
                defaultValue={post?.description}
              />
            </label>
          </div>
        </div>
        <PostTags tags={tags} draft={tagDraft} onDraftChange={setTagDraft} onChange={setTags} />
        <PostChoices options={options} onChange={setOptions} />
        <PaymentMethods methods={methods} onChange={setMethods} onBusyChange={setQrBusy} />
        {error && (
          <p role="alert" ref={warning} className="error">
            {error}
          </p>
        )}
        {deleting ? (
          <div className="form-actions sticky bottom-0 bg-[var(--panel)] pb-4">
            <span className="mr-auto">Delete this post permanently?</span>
            <button className="btn" type="button" onClick={() => confirmDelete(false)} disabled={!!busy}>
              Keep post
            </button>
            <button className="btn primary" type="submit" formNoValidate disabled={!!busy}>
              Delete post
            </button>
          </div>
        ) : (
          <div className="form-actions sticky bottom-0 bg-[var(--panel)] pb-4">
            {post && canDelete && (
              <button
                type="button"
                aria-label="Delete"
                className="btn plain error mr-auto"
                onClick={() => confirmDelete(true)}
                disabled={!!busy}
              >
                <Trash2 size={16} />
                <span>Delete</span>
              </button>
            )}
            <button type="button" className="btn" onClick={cancel} disabled={!!busy}>
              Cancel
            </button>
            <button type="submit" className="btn primary" disabled={!!busy || qrBusy}>
              {busy || (qrBusy ? 'Processing QR…' : post ? 'Save changes' : 'Publish post')}
            </button>
          </div>
        )}
      </form>
    </Dialog>
  );
}

function Buy({ post, store, initialOptionIndex = 0, cancel, onDeal }) {
  const choices = Array.isArray(post.options) ? post.options : [];
  const [optionIndex, setOptionIndex] = useState(
    choices.length ? Math.min(initialOptionIndex, choices.length - 1) : 0,
  );
  const [quantity, setQuantity] = useState('1');
  const [methodIndex, setMethodIndex] = useState(0);
  const [acceptRisk, setAcceptRisk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const count = Number(quantity);
  const valid = Number.isInteger(count) && count > 0 && count <= post.stock;
  const activeOption = choices.length ? choices[optionIndex] : null;
  const unitPrice = activeOption ? activeOption.price : post.price;
  const trustedRole = isTrustedRole(store.role);
  const isVerifiedOrTrusted = Boolean(store.verified || trustedRole);

  async function submit(event) {
    event.preventDefault();
    if (!valid || busy) return;
    const pickedDirect = event.nativeEvent.submitter?.value === 'direct';
    const midman = trustedRole ? false : !pickedDirect;
    if (!midman && !isVerifiedOrTrusted && !acceptRisk) {
      setError('Please check the warning box to confirm buying without a midman.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { deal } = await request('deals', {
        action: 'buy',
        postId: post.id,
        ...(choices.length ? { optionIndex } : {}),
        quantity: count,
        methodIndex,
        midman,
        ...(!midman && !isVerifiedOrTrusted ? { acknowledgeUnverifiedRisk: true } : {}),
        updatedAt: post.updatedAt,
      });
      onDeal(deal.id);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Buy product" close={cancel} busy={busy}>
      <form className="editor market-buy" onSubmit={submit}>
        <div className="flex items-center gap-3">
          <img className="h-16 w-20 rounded-lg object-cover" src={post.banner} alt="" />
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold">{post.name}</h3>
            <Seller store={store} />
          </div>
        </div>
        {!isVerifiedOrTrusted && (
          <div
            role="alert"
            className="space-y-2.5 rounded-xl border border-amber-300/30 bg-amber-400/10 p-3.5 text-amber-100"
          >
            <div className="flex gap-2.5">
              <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber-300" />
              <div className="space-y-1 text-xs leading-5">
                <p className="text-sm font-semibold text-amber-200">Warning: Unverified Seller</p>
                <p>
                  This seller does not have a <b>Verified</b> badge. Using a Midman is strongly recommended to protect
                  your payment. You may still buy without a midman at your own risk.
                </p>
              </div>
            </div>
            <label className="!flex cursor-pointer items-start gap-2 rounded-lg border border-amber-300/20 bg-black/20 px-2.5 py-2 text-xs text-amber-100">
              <input
                type="checkbox"
                className="mt-0.5 accent-amber-400"
                checked={acceptRisk}
                disabled={busy}
                onChange={(e) => {
                  setAcceptRisk(e.target.checked);
                  setError('');
                }}
              />
              <span>I understand this seller is not verified and accept the risk of buying without a midman.</span>
            </label>
          </div>
        )}
        {choices.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Choose option</legend>
            {choices.map((opt, idx) => (
              <label
                key={idx}
                className="!flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/15 p-3 has-checked:border-[#ff686e] has-checked:bg-[#ff686e]/5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <input
                    type="radio"
                    name="marketOption"
                    className="accent-[#ff686e]"
                    checked={optionIndex === idx}
                    disabled={busy}
                    onChange={() => setOptionIndex(idx)}
                  />
                  <span className="truncate font-medium">{opt.label}</span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-white">{pesos.format(opt.price)}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="bar market-quantity">
          <div>
            <label htmlFor="quantity">Quantity</label>
            <span className="muted">{pesos.format(unitPrice)} each</span>
          </div>
          <div className="flex items-center gap-1 rounded-xl border border-white/10">
            <button
              type="button"
              aria-label="Decrease quantity"
              className="icon-btn"
              disabled={busy || count <= 1}
              onClick={() => setQuantity(String(count - 1))}
            >
              <Minus size={16} />
            </button>
            <input
              id="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              max={post.stock}
              step={1}
              className="w-20 text-center text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              required
              value={quantity}
              disabled={busy}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <button
              type="button"
              aria-label="Increase quantity"
              className="icon-btn"
              disabled={busy || count >= post.stock}
              onClick={() => setQuantity(String(count + 1))}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
        <label>
          Payment method
          <select
            className="field"
            value={methodIndex}
            disabled={busy}
            onChange={(e) => setMethodIndex(Number(e.target.value))}
          >
            {post.paymentMethods.map(({ label }, i) => (
              <option key={i} value={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="bar">
          <span>Total</span>
          <b className="price">{valid ? pesos.format((Math.round(unitPrice * 100) * count) / 100) : '—'}</b>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="form-actions flex-wrap">
          <button className="link mr-auto min-h-10" type="button" disabled={busy} onClick={cancel}>
            Cancel
          </button>
          {!trustedRole && (
            <button className={isVerifiedOrTrusted ? 'btn' : 'btn primary'} value="midman" disabled={!valid || busy}>
              <UserRoundPlus size={16} /> Call midman
            </button>
          )}
          {isVerifiedOrTrusted ? (
            <button className="btn primary" value="direct" disabled={!valid || busy}>
              Buy now
            </button>
          ) : (
            <button
              className="btn"
              value="direct"
              disabled={!valid || busy || !acceptRisk}
              title={!acceptRisk ? 'Check the unverified seller warning box first' : undefined}
            >
              Buy without midman
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function postShareUrl(postId) {
  return `${location.origin}/products?post=${encodeURIComponent(postId)}`;
}

async function copyShareLink(url) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

function Details({ post, store, close, visit, edit, buy, authenticated, canPin, onTogglePin, pinning, onPickTag }) {
  const [current, select] = useState(0);
  const [pickedOption, setPickedOption] = useState(0);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(false);
  const pictures = [post.banner, ...post.images];
  const choices = Array.isArray(post.options) ? post.options : [];
  const activeOption = choices.length ? choices[pickedOption] || choices[0] : null;
  const shareUrl = postShareUrl(post.id);
  async function handleCopyLink() {
    const ok = await copyShareLink(shareUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }
  return (
    <Dialog title="Product details" close={close} wide>
      <div className="post-columns detail market-details">
        <div>
          <button
            className="block w-full cursor-zoom-in"
            aria-label="Enlarge image"
            onClick={() => setZoom(true)}
          >
            <img className="main-image" src={pictures[current]} alt={post.name} />
          </button>
          {zoom && (
            <Dialog wide title={post.name} close={() => setZoom(false)}>
              <img className="mx-auto max-h-[78dvh] object-contain" src={pictures[current]} alt={post.name} />
            </Dialog>
          )}
          {pictures.length > 1 && (
            <div className="thumbs">
              {pictures.map((url, i) => (
                <button key={i} aria-pressed={current === i} onClick={() => select(i)}>
                  <img src={url} alt={i === 0 ? 'Banner' : 'Product photo ' + i} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="page-title">{post.name}</h2>
              {post.pinned && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                  <Pin size={12} /> Pinned
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn !min-h-8 !px-2.5 text-xs"
              onClick={handleCopyLink}
              title="Copy direct link to advertise this post"
            >
              {copied ? <Check size={14} className="text-emerald-300" /> : <Link2 size={14} />}
              {copied ? 'Link copied!' : 'Copy post link'}
            </button>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-1.5 text-[11.5px]">
            <Link2 size={13} className="shrink-0 text-cyan-300" />
            <span className="min-w-0 flex-1 select-all truncate font-mono text-zinc-300">{shareUrl}</span>
          </div>
          <div className="bar">
            <b className="price">{pesos.format(activeOption ? activeOption.price : post.price)}</b>
            <Stock value={post.stock} />
          </div>
          {choices.length > 0 && (
            <div className="space-y-2">
              <p className="muted text-xs font-medium">Available choices</p>
              <div className="flex flex-wrap gap-2">
                {choices.map((opt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPickedOption(idx)}
                    className={
                      'cursor-pointer rounded-xl border px-3 py-1.5 text-xs transition ' +
                      (pickedOption === idx
                        ? 'border-[#ff686e] bg-[#ff686e]/15 text-white'
                        : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:border-white/30')
                    }
                  >
                    {opt.label} · <b>{pesos.format(opt.price)}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">{post.description}</p>
          {Array.isArray(post.tags) && post.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {post.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onPickTag?.(tag)}
                  className="cursor-pointer rounded-full border border-cyan-400/30 bg-cyan-400/12 px-2.5 py-0.5 text-xs font-semibold text-cyan-200 transition hover:border-cyan-300/60 hover:bg-cyan-400/20"
                  title={'Search #' + tag}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
          {post.paymentMethods.length ? (
            <p className="text-sm">
              <span className="muted">Accepts </span>
              {post.paymentMethods.map(({ label }) => label).join(', ')}
            </p>
          ) : (
            <p className="muted text-sm">
              {edit ? 'Add a payment method to enable purchases.' : 'No payment methods yet.'}
            </p>
          )}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="bar">
              <Seller store={store} interactive />
              <div className="flex flex-wrap gap-2">
                <CheckBackgroundButton
                  profileId={store.id}
                  label="Check seller background"
                  className="btn !py-1.5 text-xs"
                />
                {store.username && (
                  <button
                    className="btn min-w-0 !py-1.5 text-xs"
                    title="Copy Discord username"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(store.username);
                        setCopied(true);
                      } catch {
                        setCopied(false);
                      }
                    }}
                  >
                    <span className="truncate">@{store.username}</span>
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                )}
              </div>
            </div>
            {store.coSellers?.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="muted">Tandem sellers:</span>
                {store.coSellers.map((c) => (
                  <ProfileTrigger
                    key={c.id}
                    profileId={c.id}
                    name={c.name}
                    title="Co-seller background"
                    className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1"
                  >
                    <ProfileAvatar src={c.avatar} name={c.name} size="sm" />
                    <span className="text-white">{c.name}</span>
                    {c.username && <span className="muted font-mono">@{c.username}</span>}
                    <RoleTitleBadge role={c.role} verified={c.verified} />
                  </ProfileTrigger>
                ))}
              </div>
            )}
          </div>
          <div className="bar market-detail-actions">
            <button className="btn min-w-0" onClick={visit}>
              <Store size={17} />
              <span className="truncate">{store.name}</span>
            </button>
            {canPin && onTogglePin && (
              <button type="button" className="btn" disabled={pinning} onClick={onTogglePin}>
                {post.pinned ? <PinOff size={16} /> : <Pin size={16} />}
                {pinning ? 'Saving…' : post.pinned ? 'Unpin' : 'Pin post'}
              </button>
            )}
            {edit ? (
              <button className="btn primary" onClick={edit}>
                <Pencil size={16} />
                Edit post
              </button>
            ) : (
              <button
                className="btn primary"
                onClick={() => buy(pickedOption)}
                disabled={!post.stock || !post.paymentMethods.length}
              >
                <ShoppingBag size={16} />
                {!post.stock
                  ? 'Sold out'
                  : !post.paymentMethods.length
                    ? 'Unavailable'
                    : authenticated
                      ? 'Buy'
                      : 'Sign in to buy'}
              </button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export default function Marketplace(props) {
  // Reset the editor's private records and in-flight state when leaving My store.
  return <Catalog key={props.mine ? 'mine' : 'public'} {...props} />;
}

function Catalog({ mine, embedded = false, authenticated, currentProfileId = '', navigate, onDeal }) {
  const endpoint = mine ? 'marketplace?mine=1' : 'marketplace';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [modal, open] = useState(null);
  const [storeId, visit] = useState('');
  const [activeManagedId, setActiveManagedId] = useState('');
  const [query, search] = useState('');
  const [available, filter] = useState(false);
  const [sort, order] = useState('Newest');
  const [list, toggle] = useState(false);
  const [pinningId, setPinningId] = useState('');
  const [copiedPostId, setCopiedPostId] = useState('');
  const handledUrlPost = useRef('');
  const version = useRef(0);

  function syncPostUrl(postId) {
    if (mine) return;
    const params = new URLSearchParams(location.search);
    if (postId) params.set('post', postId);
    else params.delete('post');
    const qs = params.toString();
    const target = location.pathname + (qs ? '?' + qs : '');
    if (location.pathname + location.search !== target) {
      history.replaceState({}, '', target);
    }
  }

  function openPostDetail(post) {
    if (!post) return;
    open({ type: 'detail', post });
    syncPostUrl(post.id);
  }

  async function copyCardLink(postId) {
    const ok = await copyShareLink(postShareUrl(postId));
    if (ok) {
      setCopiedPostId(postId);
      setTimeout(() => setCopiedPostId((cur) => (cur === postId ? '' : cur)), 1800);
    }
  }
  async function load() {
    const id = ++version.current;
    try {
      const next = await request(endpoint);
      if (id === version.current) {
        setData(next);
        setError('');
      }
    } catch (err) {
      if (id === version.current) setError(err.message);
    }
  }
  useEffect(() => {
    load();
    const refresh = () => {
      if (!document.hidden) load();
    };
    window.addEventListener('focus', refresh);
    return () => {
      version.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [endpoint]);
  function reset() {
    search('');
    filter(false);
    order('Newest');
  }
  async function save(payload, opts = {}) {
    const { store, post } = await request(endpoint, payload);
    version.current++;
    setData((prev) => {
      if (store) {
        const nextStores = [store, ...prev.stores.filter((s) => s.id !== store.id)];
        return {
          ...prev,
          myStore: prev.myStore?.id === store.id || !prev.myStore ? store : prev.myStore,
          stores: nextStores,
          ...(prev.myStores ? { myStores: nextStores } : {}),
        };
      }
      const posts = prev.posts.filter((p) => p.id !== payload.id);
      return { ...prev, posts: post ? [post, ...posts] : posts };
    });
    if (!opts.keepOpen) {
      open(null);
      reset();
    }
    setError('');
    if (!mine && !opts.keepOpen) navigate('/my-store');
    load();
  }
  async function togglePin(post) {
    if (!post || pinningId) return;
    setPinningId(post.id);
    setError('');
    try {
      const { post: updated } = await request('marketplace', {
        action: 'pinPost',
        id: post.id,
        pinned: !post.pinned,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) => (p.id === updated.id ? { ...p, pinned: updated.pinned, pinnedAt: updated.pinnedAt, updatedAt: updated.updatedAt } : p)),
            }
          : prev,
      );
      open((cur) =>
        cur?.post?.id === updated.id
          ? { ...cur, post: { ...cur.post, pinned: updated.pinned, pinnedAt: updated.pinnedAt, updatedAt: updated.updatedAt } }
          : cur,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setPinningId('');
    }
  }
  useEffect(() => {
    if (mine || !data?.posts?.length) return;
    const requestedPostId = new URLSearchParams(location.search).get('post') || '';
    if (!requestedPostId || handledUrlPost.current === requestedPostId) return;
    const match = data.posts.find((p) => p.id === requestedPostId);
    if (match) {
      handledUrlPost.current = requestedPostId;
      open({ type: 'detail', post: match });
    }
  }, [mine, data]);

  const close = () => {
    open(null);
    syncPostUrl('');
  };
  if (!data)
    return (
      <div className="empty">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="btn" onClick={load}>
              Try again
            </button>
          </>
        ) : (
          'Loading marketplace…'
        )}
      </div>
    );
  const { myStore, stores, posts, canPin = false } = data;
  const managedStores = mine ? data.myStores || stores : myStore ? [myStore] : [];
  const byId = new Map(stores.map((s) => [s.id, s]));
  const activeMineStore =
    mine && managedStores.length
      ? managedStores.find((s) => s.id === activeManagedId) || myStore || managedStores[0]
      : myStore;
  const store = mine ? activeMineStore : byId.get(storeId);
  const newPost = () => open({ type: 'post' });
  if (mine && !activeMineStore)
    return (
      <>
        <h1 className="page-title">Create store</h1>
        <div className="relife-card max-w-lg rounded-2xl">
          <StoreForm save={save} cancel={() => navigate('/products')} />
        </div>
      </>
    );
  const term = query.toLowerCase().trim();
  const tagNeedle = cleanTagValue(term).toLowerCase();
  const visible = posts.filter((p) => {
    const seller = byId.get(p.storeId);
    if (!seller) return false;
    if (store && p.storeId !== store.id) return false;
    if (available && p.stock <= 0) return false;
    if (!term) return true;
    if (tagMatchScore(p, term) > 0) return true;
    return [
      p.name,
      p.description,
      seller.name,
      seller.owner,
      seller.username,
      ...(seller.coSellers || []).flatMap((c) => [c.name, c.username]),
    ].some((v) => String(v || '').toLowerCase().includes(term));
  });
  visible.sort((a, b) => {
    // When searching, prioritize posts whose #tags match the search query first!
    if (term) {
      const scoreDiff = tagMatchScore(b, term) - tagMatchScore(a, term);
      if (scoreDiff !== 0) return scoreDiff;
    }
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned && sort === 'Newest') {
      const pinCmp = String(b.pinnedAt || '').localeCompare(String(a.pinnedAt || ''));
      if (pinCmp !== 0) return pinCmp;
    }
    if (sort === 'Price ↑') return a.price - b.price;
    if (sort === 'Price ↓') return b.price - a.price;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  const selected = modal?.post;
  const canManageStore = (s) =>
    Boolean(
      s &&
        ((mine && managedStores.some((m) => m.id === s.id)) ||
          s.id === myStore?.id ||
          (currentProfileId && (s.id === currentProfileId || s.coSellers?.some((c) => c.id === currentProfileId)))),
    );
  const storePermOf = (s, perm) => {
    if (!s) return false;
    if (currentProfileId && s.id === currentProfileId) return true;
    if (!currentProfileId && s.id === myStore?.id) return true;
    const co = s.coSellers?.find((c) => c.id === currentProfileId);
    if (!co) return false;
    const perms = Array.isArray(co.permissions) ? co.permissions : ['create_post', 'edit_post', 'chat'];
    return perms.includes(perm);
  };
  const manage = canManageStore(store);
  const canCreateInActive = store ? storePermOf(store, 'create_post') : Boolean(myStore);
  const isMainStoreOwner = Boolean(
    store && ((mine && store.id === myStore?.id && (!currentProfileId || store.id === currentProfileId)) || (currentProfileId && store.id === currentProfileId)),
  );
  return (
    <>
      {store && !mine && (
        <button
          className="link"
          onClick={() => {
            visit('');
            reset();
          }}
        >
          <ArrowLeft size={16} />
          Marketplace
        </button>
      )}
      {mine && managedStores.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {managedStores.map((ms) => (
            <button
              key={ms.id}
              type="button"
              className={store?.id === ms.id ? 'btn primary' : 'btn'}
              onClick={() => setActiveManagedId(ms.id)}
            >
              <Store size={15} />
              {ms.name}
            </button>
          ))}
        </div>
      )}
      <div className={'bar market-heading' + (manage ? ' managing' : '')}>
        {embedded && !store ? (
          <h2 className="text-lg font-semibold tracking-tight text-white">Community Marketplace</h2>
        ) : (
          <h1 className="page-title">{store?.name || 'Marketplace'}</h1>
        )}
        <div className="flex flex-wrap gap-2">
          {isMainStoreOwner && (
            <button className="btn" onClick={() => open({ type: 'tandem' })}>
              <Users size={16} />
              Tandem ({1 + (store.coSellers?.length || 0)}/5)
            </button>
          )}
          {isMainStoreOwner && (
            <button className="btn" onClick={() => open({ type: 'store' })}>
              <Pencil size={16} />
              Edit store
            </button>
          )}
          {(!store || manage) &&
            (myStore || (mine && activeMineStore) ? (
              canCreateInActive && (
                <button className="btn primary" onClick={newPost}>
                  <Plus size={18} />
                  New post
                </button>
              )
            ) : (
              <button
                className="btn primary"
                onClick={
                  authenticated ? () => navigate('/my-store') : () => navigate('/login?next=/my-store')
                }
              >
                <Plus size={18} />
                Create store
              </button>
            ))}
        </div>
      </div>
      {store && (
        <div className="space-y-3">
          <div className="bar">
            <Seller store={store} interactive />
            <CheckBackgroundButton
              profileId={store.id}
              label="Check seller background"
              className="btn !py-1.5 text-xs"
            />
          </div>
          {store.coSellers?.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="muted">Co-sellers:</span>
              {store.coSellers.map((c) => (
                <ProfileTrigger
                  key={c.id}
                  profileId={c.id}
                  name={c.name}
                  title="Co-seller background"
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1"
                >
                  <ProfileAvatar src={c.avatar} name={c.name} size="sm" />
                  <span className="text-white">{c.name}</span>
                  {c.username && <span className="muted font-mono">@{c.username}</span>}
                  <RoleTitleBadge role={c.role} verified={c.verified} />
                </ProfileTrigger>
              ))}
            </div>
          )}
          {store.description && (
            <p className="whitespace-pre-wrap text-sm text-zinc-300">{store.description}</p>
          )}
        </div>
      )}
      {error && (
        <div className="notice error">
          {error}
          <button onClick={load}>Refresh</button>
        </div>
      )}
      {posts.length > 0 && (!store || posts.some((p) => p.storeId === store.id)) && (
        <div className="tools market-tools">
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={store ? 'Search this store or #tags' : 'Search products, #tags, or sellers'}
              aria-label="Search products, tags, or sellers"
            />
          </label>
          <button className="filter" onClick={() => filter(!available)} aria-pressed={available}>
            <i />
            In stock
          </button>
          <label className="sort">
            <ArrowUpDown size={16} />
            <span className="market-sort-label" aria-hidden="true">
              {sort}
            </span>
            <select value={sort} onChange={(e) => order(e.target.value)} aria-label="Sort posts">
              <option>Newest</option>
              <option value="Price ↑">Price low to high</option>
              <option value="Price ↓">Price high to low</option>
            </select>
            <ChevronDown size={15} />
          </label>
          <div className="switch">
            <button aria-label="Grid view" aria-pressed={!list} onClick={() => toggle(false)}>
              <LayoutGrid size={17} />
            </button>
            <button aria-label="List view" aria-pressed={list} onClick={() => toggle(true)}>
              <List size={19} />
            </button>
          </div>
        </div>
      )}
      {visible.length ? (
        <div className={'listings market-listings' + (list ? ' list-layout' : '')}>
          {visible.map((p) => (
            <article className={'listing relative' + (p.pinned ? ' ring-1 ring-amber-300/40' : '')} key={p.id}>
              {p.pinned && (
                <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-black/75 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 backdrop-blur-sm">
                  <Pin size={11} /> Pinned
                </span>
              )}
              {canPin && !mine && (
                <button
                  type="button"
                  disabled={pinningId === p.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePin(p);
                  }}
                  title={p.pinned ? 'Unpin post' : 'Pin post to top'}
                  aria-label={p.pinned ? 'Unpin ' + p.name : 'Pin ' + p.name}
                  className={
                    'absolute top-2.5 right-2.5 z-10 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm transition ' +
                    (p.pinned
                      ? 'border-amber-300/50 bg-amber-400/25 text-amber-100 hover:bg-amber-400/35'
                      : 'border-white/20 bg-black/65 text-zinc-200 hover:border-amber-300/50 hover:text-amber-200')
                  }
                >
                  {p.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                  {p.pinned ? 'Unpin' : 'Pin'}
                </button>
              )}
              <button className="listing-body" onClick={() => openPostDetail(p)}>
                <img className="cover" src={p.banner} alt="" loading="lazy" />
                <span className="listing-info">
                  <strong className="listing-title" title={p.name}>
                    {p.name}
                  </strong>
                  <Seller store={byId.get(p.storeId)} />
                  <span className="bar">
                    <b className="price">
                      {p.options?.length > 1 ? 'From ' : ''}
                      {pesos.format(p.price)}
                    </b>
                    <Stock value={p.stock} />
                  </span>
                  {p.options?.length > 0 && (
                    <span className="muted text-xs">
                      {p.options.length} {p.options.length === 1 ? 'choice' : 'choices'}
                    </span>
                  )}
                  {Array.isArray(p.tags) && p.tags.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {p.tags.slice(0, 5).map((tag) => {
                        const matched = Boolean(tagNeedle && tag.toLowerCase().includes(tagNeedle));
                        return (
                          <span
                            key={tag}
                            className={
                              'rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-tight ' +
                              (matched
                                ? 'border-cyan-300/60 bg-cyan-400/25 text-cyan-100'
                                : 'border-white/12 bg-white/[0.05] text-zinc-300')
                            }
                          >
                            #{tag}
                          </span>
                        );
                      })}
                    </span>
                  )}
                </span>
              </button>
              <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-white/10 px-3 py-2">
                <button
                  type="button"
                  className="btn plain !min-h-8 !px-2.5 text-xs text-cyan-200 hover:text-white"
                  aria-label={'Copy direct link for ' + p.name}
                  onClick={(e) => {
                    e.stopPropagation();
                    copyCardLink(p.id);
                  }}
                >
                  {copiedPostId === p.id ? <Check size={14} className="text-emerald-300" /> : <Link2 size={14} />}
                  {copiedPostId === p.id ? 'Copied!' : 'Copy link'}
                </button>
                {manage && storePermOf(byId.get(p.storeId), 'edit_post') && (
                  <button
                    type="button"
                    className="btn plain !min-h-8 !px-2.5 text-xs"
                    aria-label={'Edit ' + p.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      open({ type: 'post', post: p });
                    }}
                  >
                    <Pencil size={14} />
                    Edit
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty">
          <ShoppingBag size={30} />
          {term || available ? (
            <>
              <p>No matching posts</p>
              <button className="btn" onClick={reset}>
                Clear filters
              </button>
            </>
          ) : (
            <>
              <p>No posts yet</p>
              {manage && (
                <button className="btn" onClick={newPost}>
                  Add your first product
                </button>
              )}
            </>
          )}
        </div>
      )}
      {modal?.type === 'store' && (
        <Dialog title="Edit store" close={close}>
          <StoreForm store={store || myStore} cancel={close} save={save} />
        </Dialog>
      )}
      {modal?.type === 'tandem' && store && (
        <TandemManager store={store} save={save} close={close} />
      )}
      {modal?.type === 'post' &&
        (selected && !mine ? (
          <PrivateEditor
            id={selected.id}
            canDelete={storePermOf(byId.get(selected.storeId), 'delete_post')}
            cancel={close}
            save={save}
          />
        ) : (
          <PostForm
            post={selected}
            storeId={store?.id || myStore?.id}
            canDelete={selected ? storePermOf(byId.get(selected.storeId), 'delete_post') : true}
            cancel={close}
            save={save}
          />
        ))}
      {modal?.type === 'buy' && authenticated && !canManageStore(byId.get(selected.storeId)) && (
        <Buy
          post={selected}
          store={byId.get(selected.storeId)}
          initialOptionIndex={modal.optionIndex ?? 0}
          cancel={() => open({ type: 'detail', post: selected })}
          onDeal={onDeal}
        />
      )}
      {modal?.type === 'detail' && (
        <Details
          post={selected}
          store={byId.get(selected.storeId)}
          close={close}
          authenticated={authenticated}
          buy={(optionIndex = 0) =>
            authenticated
              ? open({ type: 'buy', post: selected, optionIndex })
              : navigate('/login?next=' + encodeURIComponent('/products?post=' + selected.id))
          }
          visit={() => {
            close();
            reset();
            visit(selected.storeId);
            window.scrollTo(0, 0);
          }}
          edit={storePermOf(byId.get(selected.storeId), 'edit_post') ? () => open({ type: 'post', post: selected }) : null}
          canPin={canPin}
          pinning={pinningId === selected.id}
          onTogglePin={() => togglePin(selected)}
          onPickTag={(tag) => {
            close();
            search('#' + tag);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}
    </>
  );
}
