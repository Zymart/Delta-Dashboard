import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdmin } from '../netlify/functions/admin.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { handleOrders } from '../netlify/functions/orders.mjs';
import { handleProducts } from '../netlify/functions/products.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { storeIdFor } from '../netlify/functions/lib/identity.mjs';
import { getVerifiedSellers, isVerifiedSeller } from '../netlify/functions/lib/roles.mjs';
import { createMemoryStore, getSessionSecret } from '../netlify/functions/lib/store.mjs';

const role = (accountId, role = 'staff') => ({ action: 'setMemberRole', accountId, role });
const badge = (accountId, verified = true) => ({ action: 'setVerifiedSeller', accountId, verified });
const configure = (...permissions) => ({ action: 'setStaffPermissions', permissions });
const ban = (accountId) => ({ action: 'manageUser', accountId, subAction: 'ban' });

async function setup(t, ...permissions) {
  // Keep the owner dashboard's release check offline, too.
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const store = createMemoryStore();
  const ids = ['owner', 'staff', 'peer', 'member', 'unverified'];
  const sessions = new Map();
  await store.setJson('meta/global_config', { extraOwnerDiscordIds: ['discord-owner'] });
  await store.setJson('meta/account_index', { ids });
  for (const id of ids) {
    sessions.set(
      id,
      signSession({ accountId: id, tokenVersion: 1, exp: Date.now() + 60_000 }, getSessionSecret()),
    );
    await store.setJson('accounts/' + id, {
      id,
      email: id + '@example.test',
      emailVerified: id !== 'unverified',
      discordId: 'discord-' + id,
      passwordHash: 'secret',
      webhookUrl: 'secret',
      tokenVersion: 1,
    });
  }

  async function call(accountId, body, handler = handleAdmin, query = '', status = 200) {
    const request = new Request('https://example.test/api/' + query, {
      method: body ? 'POST' : 'GET',
      headers: { cookie: 'delta_session=' + sessions.get(accountId), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const response = await handler(request, store);
    const data = await response.json();
    assert.equal(response.status, status, data.error || body?.action || query);
    return data;
  }

  await call('owner', role('staff'));
  if (permissions.length) await call('owner', configure(...permissions));
  const deny = (id, body, handler, query) => call(id, body, handler, query, 403);
  return { store, call, deny };
}

test('Staff starts with Midman only. Changes take effect on existing sessions', async (t) => {
  const { call, deny } = await setup(t);
  const me = () => call('staff', null, handleMe);
  const initial = await me();
  assert.equal(initial.role, 'staff');
  assert.equal(initial.isOwner, false);
  assert.deepEqual(initial.permissions, ['midman']);
  assert.equal(initial.config.extraOwnerDiscordIds, undefined);
  await deny('member');
  await deny('staff');
  await call('owner', role('peer'));
  await call('owner', configure('orders', 'orders'));
  assert.deepEqual((await me()).permissions, ['orders']);
  assert.deepEqual((await call('peer', null, handleMe)).permissions, ['orders']);
  await call('staff', null, handleOrders, '?all=1');
  const dashboard = await call('owner');
  assert.equal(dashboard.users.find((u) => u.id === 'staff').role, 'staff');
  assert.equal(dashboard.users.find((u) => u.id === 'owner').role, 'owner');
  assert.deepEqual(dashboard.staffPermissions, ['orders']);
  await call('owner', configure());
  await deny('staff', null, handleOrders, '?all=1');
  await deny('peer', null, handleOrders, '?all=1');
  await call('owner', configure('members'));
  await call('owner', role('staff', 'member'));
  assert.equal((await me()).role, 'member');
  await deny('staff', ban('member'));
  assert.deepEqual((await call('peer', null, handleMe)).permissions, ['members']);
});

test('Legacy Staff gets Midman by default. Owners can disable it for current and future staff', async (t) => {
  const { call, deny, store } = await setup(t);
  const permissions = async (id) => (await call(id, null, handleMe)).permissions;
  await store.setJson('meta/staff_permissions', ['orders', 'unknown']);
  assert.deepEqual(await permissions('staff'), ['orders', 'midman']);
  await store.setJson('meta/staff_permissions', []);
  assert.deepEqual((await call('owner')).staffPermissions, ['midman']);
  await deny('staff');
  await call('owner', configure());
  await call('owner', role('peer'));
  assert.deepEqual(await permissions('staff'), []);
  assert.deepEqual(await permissions('peer'), []);
  assert.ok((await permissions('owner')).includes('midman'));
  await call('owner', configure('midman'));
  assert.deepEqual(await permissions('staff'), ['midman']);
  assert.deepEqual(await permissions('peer'), ['midman']);
  await deny('peer');
  await deny('peer', ban('member'));
});

test('Only owners can grant and revoke Verified Seller, independently of Staff', async (t) => {
  const { call, deny, store } = await setup(t, 'members');
  const id = storeIdFor({ accountId: 'member' });
  await deny('staff', badge('member'));
  await deny('member', badge('member'));
  await call('owner', badge('unverified'), handleAdmin, '', 400);
  await call('owner', badge('member', 'false'), handleAdmin, '', 400);
  await call('owner', badge('missing'), handleAdmin, '', 404);
  assert.equal(await isVerifiedSeller(store, id), false);
  const result = await call('owner', { ...badge('member'), storeId: 'untrusted' });
  assert.equal(result.user.role, 'member');
  assert.equal(result.user.isVerifiedSeller, true);
  assert.deepEqual(await getVerifiedSellers(store), new Set([id]));
  const me = await call('member', null, handleMe);
  assert.equal(me.isVerifiedSeller, true);
  assert.deepEqual(me.permissions, []);
  await deny('member');
  assert.ok((await call('owner')).users.find((u) => u.id === 'member').isVerifiedSeller);
  assert.ok((await call('owner', role('member'))).user.isVerifiedSeller);
  assert.ok((await call('owner', role('member', 'member'))).user.isVerifiedSeller);
  await call('owner', role('member'));
  await deny('staff', badge('member', false));
  const revoked = await call('owner', badge('member', false));
  assert.equal(revoked.user.role, 'staff');
  assert.equal(revoked.user.isVerifiedSeller, false);
  assert.equal((await call('member', null, handleMe)).isVerifiedSeller, false);
  assert.equal(await isVerifiedSeller(store, id), false);
  assert.deepEqual(await getVerifiedSellers(store), new Set());
  await call('owner', ban('peer'));
  await call('owner', badge('peer'), handleAdmin, '', 400);
});

test('Only owners can assign Staff and configure permissions. Staff moderation excludes owners and staff', async (t) => {
  const { call, deny, store } = await setup(t, 'members');
  await call('owner', role('peer'));
  await call('owner', configure('members', 'owners'), handleAdmin, '', 400);
  await call('owner', role('unverified'), handleAdmin, '', 400);
  await call('owner', role('member', 'owner'), handleAdmin, '', 400);
  await deny('owner', role('owner'));
  await deny('member', role('member'));
  await deny('staff', role('member'));
  await deny('staff', configure('keys'));
  await deny('staff', { action: 'manageOwners' });
  await deny('staff', { action: 'updateOwnerControl' });
  await deny('staff', { action: 'createKey' });
  await deny('staff', ban('owner'));
  await deny('staff', ban('peer'));
  const dashboard = await call('staff');
  assert.doesNotMatch(JSON.stringify(dashboard), /secret/);
  assert.deepEqual(dashboard.config, {});
  assert.deepEqual(dashboard.rootOwnerIds, []);
  assert.deepEqual(dashboard.keys, []);
  await call('staff', ban('member'));
  assert.equal((await store.getJson('accounts/member')).banned, true);
  await call('owner', role('member'), handleAdmin, '', 400);
  await call('owner', ban('staff'));
  await deny('staff');
});

test('Key management excludes owner keys and sensitive fields on reads, edits and bulk actions', async (t) => {
  const { store, call, deny } = await setup(t, 'keys');
  const keys = ['STANDARD', 'OWNER', 'ADMIN'];
  await store.setJson('meta/key_index', { keys });
  for (const key of keys) {
    await store.setJson('keys/' + key, {
      key,
      status: 'active',
      durationDays: 5,
      tier: key === 'OWNER' ? 'owner' : 'standard',
      ownerDiscordId: key === 'ADMIN' ? 'discord-owner' : '',
      notifications: ['secret'],
      webhookUrl: 'secret',
      telemetry: { data: 'secret' },
    });
  }
  const dashboard = await call('staff');
  assert.deepEqual(
    dashboard.keys.map((k) => k.key),
    ['STANDARD'],
  );
  assert.deepEqual(dashboard.users, []);
  assert.doesNotMatch(JSON.stringify(dashboard), /secret/);
  await deny('staff', { action: 'createKey', tier: 'owner' });
  await deny('staff', { action: 'updateKey', key: 'STANDARD', tier: 'owner' });
  await deny('staff', { action: 'deleteKey', key: 'ADMIN' });
  await deny('staff', { action: 'resetHwid', key: 'OWNER' });
  const extended = await call('staff', { action: 'extendAllKeys', days: 1 });
  assert.equal(extended.updated, 1);
  assert.equal((await store.getJson('keys/OWNER')).durationDays, 5);
  const changed = await call('staff', { action: 'updateKey', key: 'STANDARD', status: 'banned' });
  assert.equal(changed.license.status, 'banned');
  assert.doesNotMatch(JSON.stringify(changed), /secret/);
  assert.equal((await call('owner')).keys.length, 3);
});

test('Product and order permissions are independent. Staff cannot review their own orders or read buyer keys', async (t) => {
  const { store, call, deny } = await setup(t, 'products');
  const product = { action: 'deleteProduct', id: 'official' };
  await store.setJson('store/products', { items: [{ id: 'official' }] });
  await deny('member', product, handleProducts);
  await call('staff', product, handleProducts);
  assert.deepEqual((await store.getJson('store/products')).items, []);
  await store.setJson('meta/order_index', { ids: ['mine', 'theirs'] });
  await store.setJson('orders/mine', { id: 'mine', accountId: 'staff', status: 'pending' });
  await store.setJson('orders/theirs', {
    id: 'theirs',
    accountId: 'member',
    discordId: 'discord-member',
    status: 'pending',
    includeRelifeSub: true,
    productName: 'Example',
  });
  await store.setJson('receipts/theirs', { dataUrl: 'receipt' });
  await deny('staff', null, handleOrders, '?all=1');
  await deny('staff', null, handleOrders, '?receipt=theirs');
  const approve = { action: 'approveOrder', orderId: 'theirs' };
  await deny('staff', approve, handleOrders);
  await call('owner', configure('orders'));
  await deny('staff', product, handleProducts);
  await call('staff', null, handleOrders, '?receipt=theirs');
  await deny('staff', { ...approve, orderId: 'mine' }, handleOrders);
  const result = await call('staff', approve, handleOrders);
  assert.equal(result.order.status, 'approved');
  const key = (await store.getJson('orders/theirs')).generatedKeys[0];
  const { orders } = await call('staff', null, handleOrders, '?all=1');
  assert.equal(orders.find((o) => o.id === 'mine').canReview, false);
  assert.ok(!JSON.stringify([orders, result]).includes(key));
  assert.ok(JSON.stringify(await call('owner', null, handleOrders, '?all=1')).includes(key));
});
