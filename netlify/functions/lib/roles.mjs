import { getOwnerDiscordIds } from './store.mjs';

export const STAFF_PERMISSIONS = Object.freeze(['products', 'orders', 'members', 'keys']);

// Role assignments are independent of account writes such as password changes,
// notification updates and sign-ins. A session cookie never grants Staff access.
export async function staffPermissions(store) {
  const saved = await store.getJson('meta/staff_permissions');
  return Array.isArray(saved) ? STAFF_PERMISSIONS.filter((key) => saved.includes(key)) : [];
}

export async function setStaffPermissions(store, permissions) {
  const next = STAFF_PERMISSIONS.filter((key) => permissions.includes(key));
  await store.setJson('meta/staff_permissions', next);
  return next;
}

export async function isStaffAccount(store, accountId) {
  return !!accountId && (await store.getJson(`staff/${accountId}`))?.accountId === accountId;
}

export async function assignStaff(store, accountId, assigned) {
  if (assigned) await store.setJson(`staff/${accountId}`, { accountId });
  else await store.deleteKey(`staff/${accountId}`);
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
