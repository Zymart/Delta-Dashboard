import { getOwnerDiscordIds } from './store.mjs';
import { storeIdFor } from './identity.mjs';

export const STAFF_PERMISSIONS = Object.freeze(['products', 'orders', 'members', 'keys', 'midman']);

// Role assignments are independent of account writes such as password changes,
// notification updates and sign-ins. A session cookie never grants Staff access.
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

export async function isStaffAccount(store, accountId) {
  return !!accountId && (await store.getJson(`staff/${accountId}`))?.accountId === accountId;
}

export async function assignStaff(store, accountId, assigned) {
  if (assigned) await store.setJson(`staff/${accountId}`, { accountId });
  else await store.deleteKey(`staff/${accountId}`);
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
  const isStaff =
    !isOwner &&
    !!session?.emailVerified &&
    !!session?.discordConnected &&
    (await isStaffAccount(store, session.accountId));
  return {
    role: isOwner ? 'owner' : isStaff ? 'staff' : 'member',
    isOwner,
    isRootOwner: !!session?.isRootOwner,
    isStaff,
    permissions: isOwner ? STAFF_PERMISSIONS : isStaff ? await staffPermissions(store) : [],
  };
}

export function ownerIds(config) {
  const ids = getOwnerDiscordIds();
  for (const id of config.extraOwnerDiscordIds) {
    const clean = String(id || '').trim();
    if (clean) ids.add(clean);
  }
  return ids;
}

export function publicConfig({ extraOwnerDiscordIds, ...config }) {
  return config;
}
