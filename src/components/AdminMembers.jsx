import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  KeyRound,
  Package,
  Plus,
  ReceiptText,
  Shield,
  ShieldMinus,
  Unlock,
  Users,
} from 'lucide-react';
import {
  AdminDialog,
  SearchBox,
  Status,
  Toggle,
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

const STAFF_ACCESS = [
  ['members', 'Members', 'View, ban, unban and unlock member accounts.', Users],
  ['keys', 'License keys', 'Create, extend, ban and delete standard keys. Reset device locks.', KeyRound],
  ['products', 'Products', 'Edit official products, stock, prices and payment methods.', Package],
  ['orders', 'Orders', 'View receipts, approve or reject orders and send deliveries.', ReceiptText],
];

export function StaffPermissions({ permissions, users, post, showStaff }) {
  const [draft, setDraft] = useState(permissions);
  const dirty = draft.length !== permissions.length || draft.some((id) => !permissions.includes(id));
  const count = users.filter((u) => u.role === 'staff').length;

  return (
    <section className={card}>
      <div className={toolbar}>
        <h3 className={heading}>Staff permissions</h3>
        <button type="button" onClick={showStaff} className={secondary}>
          <Users size={16} />
          View staff ({count})
        </button>
      </div>
      <div className="divide-y divide-white/10 border-y border-white/10">
        {STAFF_ACCESS.map(([id, label, detail, Icon]) => (
          <div className="flex items-center gap-4 py-2" key={id}>
            <Icon size={18} className="hidden shrink-0 text-[#acadb7] sm:block" />
            <div className="flex-1">
              <Toggle
                label={label}
                detail={detail}
                checked={draft.includes(id)}
                onChange={(e) => setDraft(e.target.checked ? [...draft, id] : draft.filter((p) => p !== id))}
              />
            </div>
          </div>
        ))}
      </div>
      <div className={row}>
        <button
          type="button"
          className={primary}
          disabled={!dirty}
          onClick={() =>
            post({ action: 'setStaffPermissions', permissions: draft }, 'Staff permissions saved.')
          }
        >
          Save permissions
        </button>
        {dirty && (
          <button className={secondary} onClick={() => setDraft(permissions)}>
            Discard
          </button>
        )}
      </div>
    </section>
  );
}

function RoleBadge({ role }) {
  if (role === 'owner')
    return (
      <span className={row + ' text-xs font-semibold text-amber-300'}>
        <Crown size={14} />
        Owner
      </span>
    );
  if (role === 'staff')
    return (
      <span className={row + ' text-xs font-semibold text-[#ff898f]'}>
        <Shield size={14} />
        Staff
      </span>
    );
  return <span className={muted}>Member</span>;
}

export function Members({ users, isOwner, permissions, post, busy, error, filter, setFilter, clearNotice }) {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null);
  const needle = query.trim().toLowerCase();
  const matches = users.filter(
    (u) =>
      (filter === 'all' || u.role === filter) &&
      [u.discordUsername, u.discordGlobalName, u.discordId, u.email, u.id]
        .join(' ')
        .toLowerCase()
        .includes(needle),
  );
  const remove = target?.role === 'staff';
  const allowed = STAFF_ACCESS.filter(([id]) => permissions.includes(id));

  async function saveRole() {
    const role = remove ? 'member' : 'staff';
    if (
      await post(
        { action: 'setMemberRole', accountId: target.id, role },
        remove ? 'Staff role removed.' : 'Staff role added.',
      )
    ) {
      setTarget(null);
    }
  }

  return (
    <>
      <div className={toolbar}>
        <SearchBox value={query} setValue={setQuery} label="Search members" />
        <select
          className={field + ' max-w-28 sm:max-w-40'}
          aria-label="Filter by role"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All roles</option>
          <option value="member">Member</option>
          <option value="staff">Staff</option>
          <option value="owner">Owner</option>
        </select>
      </div>
      <div className={panel + ' divide-y divide-white/10'}>
        {matches.length === 0 && <p className={empty}>No matching members.</p>}
        {matches.map((u) => {
          const isStaff = u.role === 'staff';
          const canModerate = u.role !== 'owner' && (!isStaff || isOwner);
          const canAdd = u.emailVerified && u.discordId && !u.banned;
          const name = u.discordGlobalName || u.discordUsername || u.email;
          const manage = (subAction) =>
            post({ action: 'manageUser', accountId: u.id, subAction }, 'Account updated.');
          return (
            <article
              key={u.id}
              className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:p-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="hidden size-10 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold uppercase sm:grid"
                >
                  {name?.slice(0, 1)}
                </span>
                <div className="min-w-0 space-y-1">
                  <div className={row}>
                    <strong className="text-sm text-white">{name}</strong>
                    <RoleBadge role={u.role} />
                    {u.banned && <span className="text-xs text-[#ff979b]">Banned</span>}
                    {u.locked && <span className="text-xs text-amber-300">Login locked</span>}
                  </div>
                  <div className={muted + ' flex flex-wrap gap-x-3 gap-y-1'}>
                    {u.email !== name && <span>{u.email}</span>}
                    {!u.emailVerified && <span className="text-amber-300">Email unverified</span>}
                    <span>
                      {u.discordId
                        ? (u.discordUsername ? '@' + u.discordUsername + ' · ' : '') + u.discordId
                        : 'Discord unlinked'}
                    </span>
                  </div>
                  <div className={muted}>
                    {u.keyCount} {u.keyCount === 1 ? 'key' : 'keys'}
                    {u.lastLoginAt && ' · Last login ' + new Date(u.lastLoginAt).toLocaleDateString()}
                  </div>
                </div>
              </div>
              {canModerate && (
                <div className={row + ' lg:max-w-[50%] lg:justify-end'}>
                  {isOwner && (
                    <button
                      className={secondary}
                      disabled={!isStaff && !canAdd}
                      title={
                        !isStaff && !canAdd
                          ? 'Requires an active account, verified email and linked Discord'
                          : undefined
                      }
                      onClick={() => {
                        clearNotice();
                        setTarget(u);
                      }}
                    >
                      {isStaff ? <ShieldMinus size={15} /> : <Plus size={15} />}
                      {isStaff ? 'Remove role' : 'Add role'}
                    </button>
                  )}
                  {u.locked && (
                    <button className={secondary} onClick={() => manage('unlock')}>
                      <Unlock size={15} />
                      Unlock
                    </button>
                  )}
                  {u.banned ? (
                    <button className={secondary} onClick={() => manage('unban')}>
                      <CheckCircle2 size={15} />
                      Unban
                    </button>
                  ) : (
                    <button
                      className={danger}
                      onClick={() => window.confirm('Ban ' + name + ' and sign them out?') && manage('ban')}
                    >
                      <Ban size={15} />
                      Ban
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {isOwner && target && (
        <AdminDialog title={remove ? 'Remove role' : 'Add role'} busy={busy} close={() => setTarget(null)}>
          <div>
            <p className="font-semibold">{target.discordGlobalName || target.discordUsername}</p>
            <p className={muted}>{target.email}</p>
          </div>
          <div className="space-y-2 rounded-lg border border-white/15 bg-[#0c0d10] p-4">
            <RoleBadge role="staff" />
            <p className={muted}>
              {allowed.map(([, label]) => label).join(' · ') || 'No permissions enabled'}
            </p>
          </div>
          <Status error={error} />
          <div className={row}>
            <button type="button" className={primary} disabled={busy} onClick={saveRole}>
              {remove ? 'Remove Staff role' : 'Add Staff role'}
            </button>
            <button type="button" className={secondary} disabled={busy} onClick={() => setTarget(null)}>
              Cancel
            </button>
          </div>
        </AdminDialog>
      )}
    </>
  );
}
