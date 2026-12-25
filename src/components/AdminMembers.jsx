import { useState } from 'react';
import {
  BadgeCheck,
  Ban,
  CheckCircle2,
  Crown,
  Handshake,
  KeyRound,
  Package,
  Plus,
  ReceiptText,
  Shield,
  SlidersHorizontal,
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
  ['midman', 'Midman', 'Receive marketplace requests and mediate transactions.', Handshake],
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
  if (role === 'verified')
    return (
      <span className={row + ' text-xs font-semibold text-sky-300'}>
        <BadgeCheck size={15} />
        Verified Seller
      </span>
    );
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

function eligible(user) {
  return user.emailVerified && user.discordId && !user.banned;
}

export function Members({ users, isOwner, permissions, post, busy, error, filter, setFilter, clearNotice }) {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null);
  const needle = query.trim().toLowerCase();
  const matches = users.filter(
    (u) =>
      (filter === 'all' || u.role === filter || (filter === 'verified' && u.isVerifiedSeller)) &&
      [u.discordUsername, u.discordGlobalName, u.discordId, u.email, u.id]
        .join(' ')
        .toLowerCase()
        .includes(needle),
  );
  const allowed = STAFF_ACCESS.filter(([id]) => permissions.includes(id));

  async function saveRole(isSeller) {
    const remove = isSeller ? target.isVerifiedSeller : target.role === 'staff';
    const body = isSeller
      ? { action: 'setVerifiedSeller', verified: !remove }
      : { action: 'setMemberRole', role: remove ? 'member' : 'staff' };
    const message = (isSeller ? 'Verified Seller' : 'Staff') + (remove ? ' role removed.' : ' role added.');
    if (await post({ ...body, accountId: target.id }, message)) setTarget(null);
  }

  return (
    <>
      <div className={toolbar + ' admin-filters'}>
        <SearchBox value={query} setValue={setQuery} label="Search members" />
        <select
          className={field + ' max-w-40'}
          aria-label="Filter by role"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All roles</option>
          <option value="member">Member</option>
          <option value="verified">Verified Seller</option>
          <option value="staff">Staff</option>
          <option value="owner">Owner</option>
        </select>
      </div>
      <div className={panel + ' divide-y divide-white/10'}>
        {matches.length === 0 && <p className={empty}>No matching members.</p>}
        {matches.map((u) => {
          const isStaff = u.role === 'staff';
          const canModerate = u.role !== 'owner' && (!isStaff || isOwner);
          const hasRole = isStaff || u.isVerifiedSeller;
          const canEdit = hasRole || eligible(u);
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
                    {u.isVerifiedSeller && <RoleBadge role="verified" />}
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
              {(canModerate || isOwner) && (
                <div className={row + ' admin-actions lg:max-w-[50%] lg:justify-end'}>
                  {isOwner && (
                    <button
                      className={secondary}
                      disabled={!canEdit}
                      title={
                        !canEdit
                          ? 'Requires an active account, verified email and linked Discord'
                          : undefined
                      }
                      onClick={() => {
                        clearNotice();
                        setTarget(u);
                      }}
                    >
                      {hasRole ? <SlidersHorizontal size={15} /> : <Plus size={15} />}
                      {hasRole ? 'Edit roles' : 'Add role'}
                    </button>
                  )}
                  {canModerate && u.locked && (
                    <button className={secondary} onClick={() => manage('unlock')}>
                      <Unlock size={15} />
                      Unlock
                    </button>
                  )}
                  {canModerate && (u.banned ? (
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
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {isOwner && target && (
        <AdminDialog title="Manage roles" busy={busy} close={() => setTarget(null)}>
          <div>
            <p className="font-semibold">{target.discordGlobalName || target.discordUsername}</p>
            <p className={muted}>{target.email}</p>
          </div>
          <div className="divide-y divide-white/10 border-y border-white/10">
            <div className={toolbar + ' py-4'}>
              <RoleBadge role="verified" />
              <button
                type="button"
                className={target.isVerifiedSeller ? danger : secondary}
                disabled={busy || (!target.isVerifiedSeller && !eligible(target))}
                aria-label={target.isVerifiedSeller ? 'Remove Verified Seller' : 'Add Verified Seller'}
                onClick={() => saveRole(true)}
              >
                {target.isVerifiedSeller ? 'Remove' : 'Add'}
              </button>
            </div>
            {target.role !== 'owner' && (
              <div className={toolbar + ' py-4'}>
                <div className="min-w-0 flex-1 space-y-1">
                  <RoleBadge role="staff" />
                  <p className={muted}>
                    {allowed.map(([, label]) => label).join(' · ') || 'No permissions enabled'}
                  </p>
                </div>
                <button
                  type="button"
                  className={target.role === 'staff' ? danger : secondary}
                  disabled={busy || (target.role !== 'staff' && !eligible(target))}
                  aria-label={target.role === 'staff' ? 'Remove Staff role' : 'Add Staff role'}
                  onClick={() => saveRole(false)}
                >
                  {target.role === 'staff' ? 'Remove' : 'Add'}
                </button>
              </div>
            )}
          </div>
          <Status error={error} />
          <button type="button" className={secondary} disabled={busy} onClick={() => setTarget(null)}>
            Cancel
          </button>
        </AdminDialog>
      )}
    </>
  );
}
