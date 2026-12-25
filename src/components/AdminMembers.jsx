import { useState } from 'react';
import {
  BadgeCheck,
  Ban,
  CheckCircle2,
  Crown,
  Handshake,
  Headphones,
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

const PRODUCT_SUB_PERMS = ['products_add', 'products_edit', 'products_delete'];
const ORDER_SUB_PERMS = ['orders_view', 'orders_approve', 'orders_reject'];
const MEMBER_SUB_PERMS = ['members_view', 'members_ban', 'members_unlock'];
const KEY_SUB_PERMS = ['keys_reset_hwid', 'keys_ban', 'keys_create', 'keys_time', 'keys_delete'];

const PERMISSION_SECTIONS = [
  {
    title: 'Official ReLife Store — Products',
    subtitle: 'Official ReLife Store only (does not affect user marketplace stores).',
    items: [
      ['products_add', 'Add products', 'Create new official ReLife products and packages.', Package],
      ['products_edit', 'Edit products', 'Edit official product prices, choices, stock, and payment methods.', Package],
      ['products_delete', 'Delete products', 'Permanently delete official ReLife products.', Package],
    ],
  },
  {
    title: 'Official ReLife Store — Orders',
    subtitle: 'Official ReLife Store order queue only (excludes user marketplace stores).',
    items: [
      ['orders_view', 'View orders & receipts', 'View official store order queue, payment receipts, and order chats.', ReceiptText],
      ['orders_approve', 'Approve orders', 'Approve pending official store orders and issue keys/deliveries.', ReceiptText],
      ['orders_reject', 'Reject orders', 'Reject pending official store orders.', ReceiptText],
    ],
  },
  {
    title: 'Member Moderation',
    items: [
      ['members_view', 'View members', 'View member accounts, Discord links, and key counts.', Users],
      ['members_ban', 'Ban / Unban members', 'Ban or unban lower-role member accounts.', Users],
      ['members_unlock', 'Unlock login locks', 'Clear temporary failed-login lockouts on member accounts.', Users],
    ],
  },
  {
    title: 'License Keys',
    items: [
      ['keys_reset_hwid', 'Reset HWID', 'View standard keys and reset device locks (HWID).', KeyRound],
      ['keys_ban', 'Ban / Unban keys', 'Ban or unban standard license keys.', KeyRound],
      ['keys_create', 'Create keys', 'Generate new standard license keys.', KeyRound],
      ['keys_time', 'Change / Add time', 'Add, subtract, set days, or bulk edit key duration.', KeyRound],
      ['keys_delete', 'Delete keys', 'Permanently delete standard license keys.', KeyRound],
    ],
  },
  {
    title: 'Marketplace & Midman',
    items: [
      ['midman', 'Claim & mediate Midman deals', 'Receive waiting midman requests, join claimed chats, and mark Done/Close.', Handshake],
    ],
  },
];

const ALL_PERMISSION_ITEMS = PERMISSION_SECTIONS.flatMap((section) => section.items);

function expandLegacyPermissions(list = []) {
  const set = new Set(list);
  if (set.has('products')) {
    set.delete('products');
    for (const sub of PRODUCT_SUB_PERMS) set.add(sub);
  }
  if (set.has('orders')) {
    set.delete('orders');
    for (const sub of ORDER_SUB_PERMS) set.add(sub);
  }
  if (set.has('members')) {
    set.delete('members');
    for (const sub of MEMBER_SUB_PERMS) set.add(sub);
  }
  if (set.has('keys')) {
    set.delete('keys');
    for (const sub of KEY_SUB_PERMS) set.add(sub);
  }
  return Array.from(set);
}

function summarizePermissions(list = []) {
  const expanded = expandLegacyPermissions(list);
  const labels = ALL_PERMISSION_ITEMS.filter(([id]) => expanded.includes(id)).map(([, label]) => label);
  return labels.join(' · ') || 'No permissions enabled';
}

function PermissionEditor({ title, roleCount, roleLabel, action, permissions, post, showRole }) {
  const normalized = expandLegacyPermissions(permissions);
  const [draft, setDraft] = useState(normalized);
  const dirty = draft.length !== normalized.length || draft.some((id) => !normalized.includes(id));

  function togglePerm(id, checked) {
    setDraft((prev) => (checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((p) => p !== id)));
  }

  return (
    <section className={card}>
      <div className={toolbar}>
        <h3 className={heading}>{title}</h3>
        <button type="button" onClick={showRole} className={secondary}>
          <Users size={16} />
          View {roleLabel} ({roleCount})
        </button>
      </div>
      <div className="space-y-4">
        {PERMISSION_SECTIONS.map((section) => (
          <div key={section.title} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#9c9da8]">{section.title}</p>
            {section.subtitle && <p className={muted}>{section.subtitle}</p>}
            <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/15 px-3">
              {section.items.map(([id, label, detail, Icon]) => (
                <div className="flex items-center gap-4 py-2" key={id}>
                  <Icon size={18} className="hidden shrink-0 text-[#acadb7] sm:block" />
                  <div className="flex-1">
                    <Toggle
                      label={label}
                      detail={detail}
                      checked={draft.includes(id)}
                      onChange={(e) => togglePerm(id, e.target.checked)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={row}>
        <button
          type="button"
          className={primary}
          disabled={!dirty}
          onClick={() => post({ action, permissions: draft }, title + ' saved.')}
        >
          Save permissions
        </button>
        {dirty && (
          <button type="button" className={secondary} onClick={() => setDraft(normalized)}>
            Discard
          </button>
        )}
      </div>
    </section>
  );
}

export function StaffPermissions({
  permissions,
  supportPermissions = [],
  users,
  post,
  showStaff,
  showSupport,
}) {
  const [roleTab, setRoleTab] = useState('staff');
  const staffCount = users.filter((u) => u.role === 'staff').length;
  const supportCount = users.filter((u) => u.role === 'support').length;

  return (
    <div className="space-y-4">
      <div className={row}>
        <button
          type="button"
          className={roleTab === 'staff' ? primary : secondary}
          onClick={() => setRoleTab('staff')}
        >
          <Shield size={15} />
          Staff ({staffCount})
        </button>
        <button
          type="button"
          className={roleTab === 'support' ? primary : secondary}
          onClick={() => setRoleTab('support')}
        >
          <Headphones size={15} />
          Support ({supportCount})
        </button>
      </div>
      {roleTab === 'staff' ? (
        <PermissionEditor
          key={'staff:' + permissions.join(',')}
          title="Staff permissions"
          roleLabel="staff"
          roleCount={staffCount}
          action="setStaffPermissions"
          permissions={permissions}
          post={post}
          showRole={showStaff}
        />
      ) : (
        <PermissionEditor
          key={'support:' + supportPermissions.join(',')}
          title="Support permissions"
          roleLabel="support"
          roleCount={supportCount}
          action="setSupportPermissions"
          permissions={supportPermissions}
          post={post}
          showRole={showSupport}
        />
      )}
    </div>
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
  if (role === 'support')
    return (
      <span className={row + ' text-xs font-semibold text-cyan-300'}>
        <Headphones size={14} />
        Support
      </span>
    );
  return <span className={muted}>Member</span>;
}

function eligible(user) {
  return user.emailVerified && user.discordId && !user.banned;
}

export function Members({
  users,
  isOwner,
  isStaff,
  viewerPermissions = [],
  permissions,
  supportPermissions = [],
  post,
  busy,
  error,
  filter,
  setFilter,
  clearNotice,
}) {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null);
  const canBan = isOwner || viewerPermissions.includes('members') || viewerPermissions.includes('members_ban');
  const canUnlock = isOwner || viewerPermissions.includes('members') || viewerPermissions.includes('members_unlock');
  const needle = query.trim().toLowerCase();
  const matches = users.filter(
    (u) =>
      (filter === 'all' || u.role === filter || (filter === 'verified' && u.isVerifiedSeller)) &&
      [u.discordUsername, u.discordGlobalName, u.discordId, u.email, u.id]
        .join(' ')
        .toLowerCase()
        .includes(needle),
  );

  async function saveVerified() {
    const remove = target.isVerifiedSeller;
    const message = 'Verified Seller' + (remove ? ' role removed.' : ' role added.');
    if (await post({ action: 'setVerifiedSeller', verified: !remove, accountId: target.id }, message)) {
      setTarget(null);
    }
  }

  async function saveMemberRole(nextRole) {
    const label = nextRole === 'staff' ? 'Staff' : nextRole === 'support' ? 'Support' : 'Member';
    const message = nextRole === 'member' ? 'Role removed.' : label + ' role assigned.';
    if (await post({ action: 'setMemberRole', role: nextRole, accountId: target.id }, message)) {
      setTarget(null);
    }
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
          <option value="support">Support</option>
          <option value="staff">Staff</option>
          <option value="owner">Owner</option>
        </select>
      </div>
      <div className={panel + ' divide-y divide-white/10'}>
        {matches.length === 0 && <p className={empty}>No matching members.</p>}
        {matches.map((u) => {
          const canModerate =
            isOwner
              ? u.role !== 'owner'
              : isStaff
                ? u.role === 'member' || u.role === 'support'
                : u.role === 'member';
          const hasRole = u.role === 'staff' || u.role === 'support' || u.isVerifiedSeller;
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
                  {canModerate && canUnlock && u.locked && (
                    <button className={secondary} onClick={() => manage('unlock')}>
                      <Unlock size={15} />
                      Unlock
                    </button>
                  )}
                  {canModerate && canBan &&
                    (u.banned ? (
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
                onClick={saveVerified}
              >
                {target.isVerifiedSeller ? 'Remove' : 'Add'}
              </button>
            </div>
            {target.role !== 'owner' && (
              <>
                <div className={toolbar + ' py-4'}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <RoleBadge role="staff" />
                    <p className={muted}>{summarizePermissions(permissions)}</p>
                  </div>
                  <button
                    type="button"
                    className={target.role === 'staff' ? danger : secondary}
                    disabled={busy || (target.role !== 'staff' && !eligible(target))}
                    aria-label={target.role === 'staff' ? 'Remove Staff role' : 'Add Staff role'}
                    onClick={() => saveMemberRole(target.role === 'staff' ? 'member' : 'staff')}
                  >
                    {target.role === 'staff' ? 'Remove' : 'Add'}
                  </button>
                </div>
                <div className={toolbar + ' py-4'}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <RoleBadge role="support" />
                    <p className={muted}>{summarizePermissions(supportPermissions)}</p>
                  </div>
                  <button
                    type="button"
                    className={target.role === 'support' ? danger : secondary}
                    disabled={busy || (target.role !== 'support' && !eligible(target))}
                    aria-label={target.role === 'support' ? 'Remove Support role' : 'Add Support role'}
                    onClick={() => saveMemberRole(target.role === 'support' ? 'member' : 'support')}
                  >
                    {target.role === 'support' ? 'Remove' : 'Add'}
                  </button>
                </div>
              </>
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
