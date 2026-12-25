import { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Clock, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { formatCountdown, formatDurationLabel } from '../lib/timeUtils.js';
import {
  CopyButton,
  Field,
  SearchBox,
  card,
  danger,
  empty,
  field,
  heading,
  muted,
  panel,
  primary,
  row,
  secondary,
  toolbar,
} from './AdminControls.jsx';

function GenerateKeys({ post }) {
  const [codes, setCodes] = useState([]);
  const [days, setDays] = useState('30');

  async function generate(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    const result = await post({ action: 'createKey', tier: 'standard', ...values }, 'Keys created.');
    if (result) setCodes(result.licenses.map((item) => item.key));
  }

  return (
    <form className={card} onSubmit={generate}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="col-span-2">
          <Field label="Batch label" name="label" maxLength={80} placeholder="Optional" />
        </div>
        <Field
          label="Days"
          type="number"
          min={0}
          max={3650}
          name="daysValid"
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
        <Field label="Quantity" type="number" min={1} max={20} name="quantity" required defaultValue={1} />
      </div>
      <div className={toolbar + ' admin-actions'}>
        <div className={row + ' admin-durations'}>
          {[7, 14, 30, 0].map((d) => (
            <button
              type="button"
              key={d}
              className={days === String(d) ? primary : secondary}
              aria-pressed={days === String(d)}
              onClick={() => setDays(String(d))}
            >
              {d ? d + 'd' : 'Lifetime'}
            </button>
          ))}
        </div>
        <button className={primary}>Generate</button>
      </div>
      {codes.length > 0 && (
        <div className="space-y-2 border-t border-white/10 pt-4">
          <div className={toolbar}>
            <h3 className={heading}>New keys</h3>
            {codes.length > 1 && <CopyButton text={codes.join('\n')} label="Copy all" />}
          </div>
          {codes.map((code) => (
            <div className={toolbar} key={code}>
              <code>{code}</code>
              <CopyButton text={code} />
            </div>
          ))}
        </div>
      )}
    </form>
  );
}

function TimeEditor({ code, post, close }) {
  const [mode, setMode] = useState('extend');
  async function submit(e) {
    e.preventDefault();
    const days = Number(new FormData(e.currentTarget).get('days'));
    if (mode === 'expireNow' && !window.confirm('Expire ' + code + ' now?')) return;
    if (await post({ action: 'extendKeyTime', key: code, mode, days }, 'Key updated.')) close();
  }
  return (
    <form onSubmit={submit} className={row + ' admin-time admin-actions border-t border-white/10 pt-3'}>
      <select
        className={field + ' max-w-60'}
        aria-label="Change time"
        value={mode}
        onChange={(e) => setMode(e.target.value)}
      >
        <option value="extend">Add or subtract days</option>
        <option value="setDays">Set remaining days</option>
        <option value="resetTimer">Restart on next activation</option>
        <option value="lifetime">Lifetime</option>
        <option value="expireNow">Expire now</option>
      </select>
      {!['lifetime', 'expireNow'].includes(mode) && (
        <input
          className={field + ' max-w-24'}
          type="number"
          aria-label="Days"
          name="days"
          required
          defaultValue="7"
          min={mode === 'extend' ? -3650 : 1}
          max="3650"
        />
      )}
      <button className={primary}>Apply</button>
      <button type="button" className={secondary} onClick={close}>
        Cancel
      </button>
    </form>
  );
}

function KeyList({ keys, post, canTime, canResetHwid, canBan, canDelete }) {
  const [now, setNow] = useState(Date.now);
  const [editing, setEditing] = useState('');
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={panel + ' divide-y divide-white/10'}>
      {!keys.length && <p className={empty}>No matching keys.</p>}
      {keys.map((k) => {
        const cd = formatCountdown(k.expiresAt, now);
        const banned = k.status === 'banned';
        const change = (action, fields = {}) => post({ action, key: k.key, ...fields }, 'Key updated.');
        return (
          <article key={k.key} className="space-y-3 p-4">
            <div className={toolbar}>
              <div className="min-w-0 space-y-1">
                <div className={row + ' admin-key-line'}>
                  <code className="font-bold text-white">{k.key}</code>
                  <CopyButton text={k.key} />
                  {k.tier === 'owner' && <span className="text-xs text-amber-300">Owner</span>}
                  <span className={banned ? 'text-xs text-[#ff979b]' : 'text-xs text-emerald-300'}>
                    {banned ? 'Banned' : k.isRedeemed ? 'Redeemed' : 'Unclaimed'}
                  </span>
                </div>
                <div className={muted + ' flex flex-wrap gap-x-3 gap-y-1'}>
                  {k.label && <span>{k.label}</span>}
                  {k.isRedeemed && <span>{k.ownerGlobalName || k.ownerUsername || k.ownerDiscordId}</span>}
                  <span>{k.hwidBound ? k.boundDeviceLabel + ' · ' + k.hwidPreview : 'No device'}</span>
                  <span className={cd.urgent ? 'text-amber-300' : ''}>
                    {k.expiresAt
                      ? cd.label
                      : formatDurationLabel(k.durationDays) + (k.durationDays ? ' on activation' : '')}
                  </span>
                </div>
                {k.lastSpoofReason && <p className="text-xs text-amber-300">{k.lastSpoofReason}</p>}
              </div>
              <div className={row + ' admin-key-actions'}>
                {canTime && (
                  <button className={secondary} onClick={() => setEditing(editing === k.key ? '' : k.key)}>
                    <Clock size={14} />
                    Time
                  </button>
                )}
                {canResetHwid && k.hwidBound && (
                  <button
                    className={secondary}
                    onClick={() =>
                      window.confirm('Reset the device lock for ' + k.key + '?') && change('resetHwid')
                    }
                  >
                    <RotateCcw size={14} />
                    Reset HWID
                  </button>
                )}
                {canBan && (
                  <button
                    className={banned ? secondary : danger}
                    onClick={() => change('updateKey', { status: banned ? 'active' : 'banned' })}
                  >
                    {banned ? (
                      <>
                        <CheckCircle2 size={14} />
                        Unban
                      </>
                    ) : (
                      <>
                        <Ban size={14} />
                        Ban
                      </>
                    )}
                  </button>
                )}
                {canDelete && (
                  <button
                    aria-label={'Delete key ' + k.key}
                    className={danger}
                    onClick={() =>
                      window.confirm('Permanently delete ' + k.key + '?') &&
                      post({ action: 'deleteKey', key: k.key }, 'Key deleted.')
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>
            {canTime && editing === k.key && <TimeEditor code={k.key} post={post} close={() => setEditing('')} />}
          </article>
        );
      })}
    </div>
  );
}

export default function AdminKeys({ keys, post, isOwner = false, permissions = [] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState('');
  const full = isOwner || permissions.includes('keys');
  const canCreate = full || permissions.includes('keys_create');
  const canTime = full || permissions.includes('keys_time');
  const canResetHwid = full || permissions.includes('keys_reset_hwid');
  const canBan = full || permissions.includes('keys_ban');
  const canDelete = full || permissions.includes('keys_delete');
  const matches = keys.filter((k) => {
    if (filter === 'unclaimed' && k.isRedeemed) return false;
    if (filter === 'redeemed' && !k.isRedeemed) return false;
    if (filter === 'bound' && !k.hwidBound) return false;
    if (filter === 'banned' && k.status !== 'banned') return false;
    return [k.key, k.label, k.ownerUsername, k.ownerGlobalName, k.ownerDiscordId, k.boundDeviceLabel]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });

  async function bulkExtend(e) {
    e.preventDefault();
    const days = Number(new FormData(e.currentTarget).get('days'));
    if (!days || !window.confirm('Change all active timed keys by ' + days + ' days?')) return;
    if (await post({ action: 'extendAllKeys', days })) setEditor('');
  }

  return (
    <>
      <div className={toolbar + ' admin-key-tools'}>
        <div className={row + ' admin-filters flex-1'}>
          <SearchBox
            value={query}
            setValue={setQuery}
            label="Search keys, members or devices"
            placeholder="Key, member or device"
          />
          <select
            className={field + ' max-w-40'}
            aria-label="Filter keys"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All keys</option>
            <option value="unclaimed">Unclaimed</option>
            <option value="redeemed">Redeemed</option>
            <option value="bound">HWID bound</option>
            <option value="banned">Banned</option>
          </select>
        </div>
        {(canTime || canCreate) && (
          <div className={row + ' admin-actions'}>
            {canTime && (
              <button className={secondary} onClick={() => setEditor(editor === 'bulk' ? '' : 'bulk')}>
                Bulk edit time
              </button>
            )}
            {canCreate && (
              <button className={primary} onClick={() => setEditor(editor === 'create' ? '' : 'create')}>
                <Plus size={16} />
                Create keys
              </button>
            )}
          </div>
        )}
      </div>
      {canTime && editor === 'bulk' && (
        <form className={panel + ' admin-actions flex flex-wrap items-end gap-3 p-4'} onSubmit={bulkExtend}>
          <Field
            label="Adjust all active timed keys by"
            type="number"
            name="days"
            min="-365"
            max="365"
            defaultValue="1"
            required
          />
          <button className={primary}>Apply days</button>
          <button className={secondary} type="button" onClick={() => setEditor('')}>
            Cancel
          </button>
        </form>
      )}
      {canCreate && editor === 'create' && <GenerateKeys post={post} />}
      <KeyList
        keys={matches}
        post={post}
        canTime={canTime}
        canResetHwid={canResetHwid}
        canBan={canBan}
        canDelete={canDelete}
      />
    </>
  );
}
