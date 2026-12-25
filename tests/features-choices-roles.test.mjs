import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdmin } from '../netlify/functions/admin.mjs';
import { handleDeals } from '../netlify/functions/deals.mjs';
import { handleMarketplace } from '../netlify/functions/marketplace.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { handleOrders } from '../netlify/functions/orders.mjs';
import { handleProducts } from '../netlify/functions/products.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { createMemoryStore, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function setup(t) {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const store = createMemoryStore();
  const names = ['owner', 'staff', 'support', 'buyer', 'other'];
  const sessions = new Map();
  await store.setJson('meta/global_config', { extraOwnerDiscordIds: ['discord_owner'] });
  await store.setJson('meta/account_index', { ids: names });
  for (const id of names) {
    await saveAccount(store, {
      id,
      email: id + '@example.test',
      emailVerified: true,
      discordId: 'discord_' + id,
      discordGlobalName: id[0].toUpperCase() + id.slice(1),
      discordUsername: id,
      tokenVersion: 1,
    });
    const token = signSession(
      { accountId: id, tokenVersion: 1, exp: Date.now() + 60_000 },
      getSessionSecret(),
    );
    sessions.set(id, 'delta_session=' + token);
  }

  async function call(actor, body, handler, query = '', expectedStatus = 200) {
    const req = new Request('https://example.test/api/test' + query, {
      method: body ? 'POST' : 'GET',
      headers: {
        cookie: actor ? sessions.get(actor) : '',
        'content-type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await handler(req, store);
    const data = await res.json();
    assert.equal(res.status, expectedStatus, `${actor} ${body?.action || query}: ${data.error || ''}`);
    return data;
  }

  return { store, call };
}

test('Admin store supports product choices and auto-creates order chat when enabled', async (t) => {
  const { call } = await setup(t);
  await call('owner', { action: 'setMemberRole', accountId: 'staff', role: 'staff' }, handleAdmin);
  await call('owner', { action: 'setStaffPermissions', permissions: ['orders'] }, handleAdmin);

  const saved = await call(
    'owner',
    {
      action: 'saveProduct',
      product: {
        name: 'Pilot Service',
        description: 'Fast pilot',
        currency: 'PHP',
        stock: 10,
        createChatOnOrder: true,
        options: [
          { label: '7 days pilot', price: 100 },
          { label: '14 days pilot', price: 180 },
        ],
        paymentOptions: [{ id: 'pm_gcash', label: 'GCash', mode: 'details', accountDetails: '09170000000' }],
      },
    },
    handleProducts,
  );
  assert.equal(saved.product.price, 100);
  assert.equal(saved.product.options.length, 2);
  assert.equal(saved.product.createChatOnOrder, true);

  // Missing optionId is rejected
  await call(
    'buyer',
    {
      action: 'createOrder',
      productId: saved.product.id,
      paymentMethodId: 'pm_gcash',
      quantity: 1,
      referenceNo: 'REF123456',
      receiptImage: png,
    },
    handleOrders,
    '',
    400,
  );

  // Selecting 14 days pilot computes exact server-side price & creates private order chat
  const opt14 = saved.product.options[1];
  const created = await call(
    'buyer',
    {
      action: 'createOrder',
      productId: saved.product.id,
      optionId: opt14.id,
      paymentMethodId: 'pm_gcash',
      quantity: 2,
      referenceNo: 'REF998877',
      receiptImage: png,
    },
    handleOrders,
  );
  assert.equal(created.order.optionLabel, '14 days pilot');
  assert.equal(created.order.unitPrice, 180);
  assert.equal(created.order.totalPrice, 360);
  assert.ok(created.order.chatDealId);

  // Buyer, Owner, and Staff with orders perm can message; random user cannot view
  await call('other', null, handleDeals, '?id=' + created.order.chatDealId, 404);
  const buyerMsg = await call(
    'buyer',
    { action: 'message', id: created.order.chatDealId, text: 'Here are my pilot details' },
    handleDeals,
  );
  assert.equal(buyerMsg.deal.kind, 'store_order');
  assert.equal(buyerMsg.deal.messages.length, 2);
  const staffMsg = await call(
    'staff',
    { action: 'message', id: created.order.chatDealId, text: 'Got it, starting now!' },
    handleDeals,
  );
  assert.equal(staffMsg.deal.messages.length, 3);
  assert.ok(staffMsg.deal.actions.includes('close'));
});

test('Marketplace supports choices, seller role titles, and direct buy without midman for Support/Staff/Owner', async (t) => {
  const { call } = await setup(t);
  await call('owner', { action: 'setMemberRole', accountId: 'support', role: 'support' }, handleAdmin);
  await call('owner', { action: 'setMemberRole', accountId: 'staff', role: 'staff' }, handleAdmin);

  const shop = await call('support', { action: 'saveStore', name: 'Support Pilot Shop' }, handleMarketplace);
  assert.equal(shop.store.role, 'support');

  const created = await call(
    'support',
    {
      action: 'savePost',
      name: 'Pilot Package',
      stock: 5,
      description: 'Trusted support pilot service',
      banner: png,
      options: [
        { label: '7 days pilot', price: 100 },
        { label: '30 days pilot', price: 350 },
      ],
      paymentMethods: [{ label: 'GCash', details: '09171112222' }],
    },
    handleMarketplace,
  );
  assert.equal(created.post.price, 100);
  assert.equal(created.post.options.length, 2);

  const browse = await call(null, null, handleMarketplace);
  assert.equal(browse.stores[0].role, 'support');

  // Direct purchase succeeds without Verified Seller badge because seller is Support
  const bought = await call(
    'buyer',
    {
      action: 'buy',
      postId: created.post.id,
      optionIndex: 1,
      quantity: 1,
      methodIndex: 0,
      midman: false,
      updatedAt: created.post.updatedAt,
    },
    handleDeals,
  );
  assert.equal(bought.deal.status, 'active');
  assert.equal(bought.deal.price, 350);
  assert.equal(bought.deal.optionLabel, '30 days pilot');
});

test('Support role and granular License Key permissions restrict Staff/Support to Reset HWID only', async (t) => {
  const { store, call } = await setup(t);
  await store.setJson('meta/key_index', { keys: ['STDKEY1'] });
  await store.setJson('keys/STDKEY1', {
    key: 'STDKEY1',
    status: 'active',
    durationDays: 30,
    tier: 'standard',
    hwidBinding: { hwidHash: 'abc', deviceLabel: 'Phone' },
  });

  // Assign Support role (defaults to keys_reset_hwid) and configure Staff with ONLY keys_reset_hwid
  await call('owner', { action: 'setMemberRole', accountId: 'support', role: 'support' }, handleAdmin);
  await call('owner', { action: 'setMemberRole', accountId: 'staff', role: 'staff' }, handleAdmin);
  await call('owner', { action: 'setStaffPermissions', permissions: ['keys_reset_hwid'] }, handleAdmin);

  const supportMe = await call('support', null, handleMe);
  assert.equal(supportMe.role, 'support');
  assert.equal(supportMe.isSupport, true);
  assert.deepEqual(supportMe.permissions, ['keys_reset_hwid']);

  // Both Staff and Support can view keys and reset HWID
  for (const actor of ['staff', 'support']) {
    const dash = await call(actor, null, handleAdmin);
    assert.equal(dash.keys.length, 1);
    const reset = await call(actor, { action: 'resetHwid', key: 'STDKEY1' }, handleAdmin);
    assert.equal(reset.license.hwidBound, false);

    // But CANNOT create, edit time, bulk edit time, ban, or delete keys!
    await call(actor, { action: 'createKey', daysValid: 7, quantity: 1 }, handleAdmin, '', 403);
    await call(actor, { action: 'extendKeyTime', key: 'STDKEY1', mode: 'extend', days: 5 }, handleAdmin, '', 403);
    await call(actor, { action: 'extendAllKeys', days: 1 }, handleAdmin, '', 403);
    await call(actor, { action: 'updateKey', key: 'STDKEY1', status: 'banned' }, handleAdmin, '', 403);
    await call(actor, { action: 'deleteKey', key: 'STDKEY1' }, handleAdmin, '', 403);
  }

  // Owner can customize Support permissions independently
  const updatedSup = await call(
    'owner',
    { action: 'setSupportPermissions', permissions: ['keys_reset_hwid', 'midman'] },
    handleAdmin,
  );
  assert.deepEqual(updatedSup.supportPermissions, ['keys_reset_hwid', 'midman']);
  assert.deepEqual((await call('support', null, handleMe)).permissions, ['keys_reset_hwid', 'midman']);
});
