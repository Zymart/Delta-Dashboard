import { getAllAccounts, getGlobalConfig, getOwnerDiscordIds } from './store.mjs';
import { storeIdFor } from './identity.mjs';

export const PRODUCT_SUB_PERMISSIONS = Object.freeze([
  'products_add',
  'products_edit',
  'products_delete',
]);

export const ORDER_SUB_PERMISSIONS = Object.freeze([
  'orders_view',
  'orders_approve',
  'orders_reject',
]);

export const MEMBER_SUB_PERMISSIONS = Object.freeze([
  'members_view',
  'members_ban',
  'members_unlock',
]);

export const KEY_SUB_PERMISSIONS = Object.freeze([
  'keys_reset_hwid',
  'keys_ban',
  'keys_create',
  'keys_time',
  'keys_delete',
]);

export const STAFF_PERMISSIONS = Object.freeze([
  'products',
  ...PRODUCT_SUB_PERMISSIONS,
  'orders',
  ...ORDER_SUB_PERMISSIONS,
  'members',
  ...MEMBER_SUB_PERMISSIONS,
  'keys',
  ...KEY_SUB_PERMISSIONS,
  'midman',
]);

export const SUPPORT_DEFAULT_PERMISSIONS = Object.freeze(['keys_reset_hwid']);

export function hasProductPermission(permissions = [], action = 'view') {
  if (!Array.isArray(permissions)) return false;
  if (permissions.includes('products')) return true;
  switch (action) {
    case 'view':
      return PRODUCT_SUB_PERMISSIONS.some((p) => permissions.includes(p));
    case 'add':
      return permissions.includes('products_add');
    case 'edit':
      return permissions.includes('products_edit');
    case 'delete':
      return permissions.includes('products_delete');
    default:
      return false;
  }
}

export function hasOrderPermission(permissions = [], action = 'view') {
  if (!Array.isArray(permissions)) return false;
  if (permissions.includes('orders')) return true;
  switch (action) {
    case 'view':
      return ORDER_SUB_PERMISSIONS.some((p) => permissions.includes(p));
    case 'approve':
      return permissions.includes('orders_approve');
    case 'reject':
      return permissions.includes('orders_reject');
    default:
      return false;
  }
}

export function hasMemberPermission(permissions = [], action = 'view') {
  if (!Array.isArray(permissions)) return false;
  if (permissions.includes('members')) return true;
  switch (action) {
    case 'view':
      return MEMBER_SUB_PERMISSIONS.some((p) => permissions.includes(p));
    case 'ban':
      return permissions.includes('members_ban');
    case 'unlock':
      return permissions.includes('members_unlock');
    default:
      return false;
  }
}

export function hasKeyPermission(permissions = [], action = 'view') {
  if (!Array.isArray(permissions)) return false;
  if (permissions.includes('keys')) return true;
  switch (action) {
    case 'view':
      return KEY_SUB_PERMISSIONS.some((p) => permissions.includes(p));
    case 'resetHwid':
      return permissions.includes('keys_reset_hwid');
    case 'ban':
    case 'updateKey':
      return permissions.includes('keys_ban');
    case 'createKey':
      return permissions.includes('keys_create');
    case 'time':
    case 'extendKeyTime':
    case 'extendAllKeys':
      return permissions.includes('keys_time');
    case 'deleteKey':
      return permissions.includes('keys_delete');
    default:
      return false;
  }
}

export function isTrustedStoreRole(role) {
  return role === 'owner' || role === 'staff' || role === 'support';
}

// Role assignments are independent of account writes such as password changes,
// notification updates and sign-ins. A session cookie never grants Staff or Support access.
export async function staffPermissions(store) {
  const saved = await store.getJson('meta/staff_permissions');
  // Legacy arrays predate Midman. A saved object records the owner's explicit selection,
  // including an empty selection, so a disabled permission stays disabled.
  const permissions = saved == null || Array.isArray(saved) ? [...(saved || []), 'midman'] : saved.permissions;
  return Array.isArray(permissions) ? STAFF_PERMISSIONS.filter((key) => permissions.includes(key)) : [];
}

export async function setStaffPermissions(store, permissions) {
  const next = STAFF_PERMISSIONS.filter((key) => permissions.includes(key));
  await store.setJson('meta/staff_permissions', { permissions: next });
  return next;
}

export async function supportPermissions(store) {
  const saved = await store.getJson('meta/support_permissions');
  if (saved == null) return [...SUPPORT_DEFAULT_PERMISSIONS];
  const permissions = Array.isArray(saved) ? saved : saved.permissions;
  return Array.isArray(permissions) ? STAFF_PERMISSIONS.filter((key) => permissions.includes(key)) : [];
}

export async function setSupportPermissions(store, permissions) {
  const next = STAFF_PERMISSIONS.filter((key) => permissions.includes(key));
  await store.setJson('meta/support_permissions', { permissions: next });
  return next;
}

export async function isStaffAccount(store, accountId) {
  return !!accountId && (await store.getJson(`staff/${accountId}`))?.accountId === accountId;
}

export async function isSupportAccount(store, accountId) {
  return !!accountId && (await store.getJson(`support/${accountId}`))?.accountId === accountId;
}

export async function assignStaff(store, accountId, assigned) {
  if (assigned) {
    await store.deleteKey(`support/${accountId}`);
    await store.setJson(`staff/${accountId}`, { accountId });
  } else {
    await store.deleteKey(`staff/${accountId}`);
  }
}

export async function assignSupport(store, accountId, assigned) {
  if (assigned) {
    await store.deleteKey(`staff/${accountId}`);
    await store.setJson(`support/${accountId}`, { accountId });
  } else {
    await store.deleteKey(`support/${accountId}`);
  }
}

const SELLER_BADGES = 'seller-badges/';

export async function getVerifiedSellers(store) {
  const records = await store.listJson(SELLER_BADGES);
  return new Set(records.map((entry) => entry.storeId));
}

export async function isVerifiedSeller(store, storeId) {
  return !!storeId && (await store.getJson(SELLER_BADGES + storeId))?.storeId === storeId;
}

export async function assignVerifiedSeller(store, accountId, verified) {
  const storeId = storeIdFor({ accountId });
  if (verified) await store.setJson(SELLER_BADGES + storeId, { storeId });
  else await store.deleteKey(SELLER_BADGES + storeId);
}

export async function getAccess(store, session) {
  const isOwner = !!session?.isOwner;
  const eligible = !isOwner && !!session?.emailVerified && !!session?.discordConnected && !!session?.accountId;
  const isStaff = eligible && (await isStaffAccount(store, session.accountId));
  const isSupport = eligible && !isStaff && (await isSupportAccount(store, session.accountId));
  return {
    role: isOwner ? 'owner' : isStaff ? 'staff' : isSupport ? 'support' : 'member',
    isOwner,
    isRootOwner: !!session?.isRootOwner,
    isStaff,
    isSupport,
    permissions: isOwner
      ? STAFF_PERMISSIONS
      : isStaff
        ? await staffPermissions(store)
        : isSupport
          ? await supportPermissions(store)
          : [],
  };
}

export function ownerIds(config) {
  const ids = getOwnerDiscordIds();
  for (const id of config.extraOwnerDiscordIds || []) {
    const clean = String(id || '').trim();
    if (clean) ids.add(clean);
  }
  return ids;
}

export async function getStoreRoleMap(store) {
  const [config, accounts, staffList, supportList] = await Promise.all([
    getGlobalConfig(store),
    getAllAccounts(store),
    store.listJson('staff/'),
    store.listJson('support/'),
  ]);
  const owners = ownerIds(config);
  const staffIds = new Set(staffList.map((entry) => entry.accountId));
  const supportIds = new Set(supportList.map((entry) => entry.accountId));
  const map = new Map();

  for (const discordId of owners) {
    map.set(storeIdFor({ discordId }), 'owner');
  }
  for (const acc of accounts) {
    if (!acc?.id) continue;
    const role = owners.has(String(acc.discordId))
      ? 'owner'
      : staffIds.has(acc.id)
        ? 'staff'
        : supportIds.has(acc.id)
          ? 'support'
          : 'member';
    map.set(storeIdFor({ accountId: acc.id }), role);
    if (acc.discordId) {
      const discordStoreId = storeIdFor({ discordId: acc.discordId });
      if (!map.has(discordStoreId) || role === 'owner') {
        map.set(discordStoreId, role);
      }
    }
  }
  return map;
}

export async function getStoreRole(store, storeId) {
  if (!storeId) return 'member';
  const map = await getStoreRoleMap(store);
  return map.get(storeId) || 'member';
}

export function publicConfig({ extraOwnerDiscordIds, liveRelayUrl, liveRelayUpdatedAt, liveRelaySigner, ...config }) {
  return config;
}
