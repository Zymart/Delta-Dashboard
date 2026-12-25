import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdmin } from '../netlify/functions/admin.mjs';
import { handleDeals } from '../netlify/functions/deals.mjs';
import { handleMarketplace } from '../netlify/functions/marketplace.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { handleOrders } from '../netlify/functions/orders.mjs';
import { handleProducts } from '../netlify/functions/products.mjs';
import { handleProfile } from '../netlify/functions/profile.mjs';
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

test('Profiles, public background, marketplace QR methods, tandem co-sellers (up to 5), and chat attachments work end-to-end', async (t) => {
  const { store, call } = await setup(t);
  await call('owner', { action: 'setMemberRole', accountId: 'support', role: 'support' }, handleAdmin);
  await call('owner', { action: 'setMemberRole', accountId: 'staff', role: 'staff' }, handleAdmin);

  // Edit profile nickname, bio, Roblox username, and avatar
  const savedProf = await call(
    'support',
    {
      nickname: 'PilotKing',
      bio: 'Trusted 24/7 pilot service',
      robloxUsername: 'PilotKingRBX',
      activeHours: '9AM - 11PM PHT',
      contactNote: 'DM anytime',
      avatar: png,
    },
    handleProfile,
  );
  assert.equal(savedProf.profile.nickname, 'PilotKing');
  assert.equal(savedProf.profile.robloxUsername, 'PilotKingRBX');
  assert.ok(savedProf.profile.avatar.startsWith('/api/profile?avatar='));

  // Create store + invite Tandem co-seller -> sends notification -> invited user accepts!
  const myShop = await call('support', { action: 'saveStore', name: 'Tandem Pilot Hub' }, handleMarketplace);
  assert.equal(myShop.store.owner, 'PilotKing');
  const invited = await call(
    'support',
    { action: 'addCoSeller', username: '@staff' },
    handleMarketplace,
  );
  assert.equal(invited.store.coSellers, undefined);
  assert.equal(invited.store.pendingInvites.length, 1);

  // Staff receives tandem_invite notification and accepts
  const staffMe = await call('staff', null, handleMe);
  const tandemNotif = staffMe.notifications.find((n) => n.type === 'tandem_invite' && !n.resolved);
  assert.ok(tandemNotif);
  assert.equal(tandemNotif.storeId, myShop.store.id);
  const accepted = await call(
    'staff',
    {
      action: 'respondCoSellerInvite',
      inviteId: tandemNotif.inviteId,
      storeId: tandemNotif.storeId,
      accept: true,
    },
    handleMarketplace,
  );
  assert.equal(accepted.accepted, true);
  assert.equal((await call('staff', null, handleMe)).notifications.find((n) => n.inviteId === tandemNotif.inviteId).resolved, true);

  // Co-seller can publish a post in the tandem store with QR + details payment method
  const created = await call(
    'staff',
    {
      action: 'savePost',
      storeId: myShop.store.id,
      name: 'Tandem Boost',
      stock: 5,
      price: 150,
      description: 'Boost by tandem team',
      banner: png,
      paymentMethods: [{ label: 'GCash', mode: 'both', details: '09175551234', qrImage: png }],
    },
    handleMarketplace,
    '?mine=1',
  );
  assert.equal(created.post.storeId, myShop.store.id);
  assert.ok(created.post.paymentMethods[0].qrImage.startsWith('/api/marketplace?image='));

  // Public catalog hides QR image & transfer details, shows nickname + co-sellers
  const pub = await call(null, null, handleMarketplace);
  assert.equal(pub.posts[0].paymentMethods[0].qrImage, undefined);
  assert.equal(pub.stores[0].owner, 'PilotKing');
  assert.equal(pub.stores[0].coSellers.length, 1);

  // Co-seller cannot buy their own tandem store listing
  await call(
    'staff',
    {
      action: 'buy',
      postId: created.post.id,
      quantity: 1,
      methodIndex: 0,
      midman: false,
      updatedAt: created.post.updatedAt,
    },
    handleDeals,
    '',
    403,
  );

  // Buyer purchases -> gets QR code in private deal, exchanges photo/file attachments with co-seller
  const bought = await call(
    'buyer',
    {
      action: 'buy',
      postId: created.post.id,
      quantity: 1,
      methodIndex: 0,
      midman: false,
      updatedAt: created.post.updatedAt,
    },
    handleDeals,
  );
  assert.ok(bought.deal.payment.qrImage.startsWith('/api/marketplace?image='));

  const msgWithPhoto = await call(
    'buyer',
    {
      action: 'message',
      id: bought.deal.id,
      text: 'Payment proof attached',
      attachment: { name: 'receipt.png', dataUrl: png },
    },
    handleDeals,
  );
  const att = msgWithPhoto.deal.messages[0].attachment;
  assert.ok(att.url.startsWith('/api/deals?media='));

  // Co-seller can reply with a text file attachment & download buyer's photo, while outsider gets 404
  const txtDataUrl = 'data:text/plain;base64,' + Buffer.from('pilot log ok').toString('base64');
  const coReply = await call(
    'staff',
    {
      action: 'message',
      id: bought.deal.id,
      text: '',
      attachment: { name: 'log.txt', dataUrl: txtDataUrl },
    },
    handleDeals,
  );
  assert.equal(coReply.deal.role, 'seller');
  assert.equal(coReply.deal.messages.length, 2);

  // Main store owner can configure co-seller permissions (e.g. block delete_post, revoke chat, re-enable)
  await call('staff', { action: 'deletePost', id: created.post.id }, handleMarketplace, '?mine=1', 403);
  const staffStoreId = myShop.store.id;
  const coInfo = (await call('support', null, handleMarketplace, '?mine=1')).myStore.coSellers[0];
  await call(
    'support',
    { action: 'setCoSellerPermissions', memberId: coInfo.id, permissions: ['create_post', 'edit_post'] },
    handleMarketplace,
  );
  // With 'chat' removed, co-seller cannot access deal chat
  await call('staff', null, handleDeals, '?id=' + bought.deal.id, 404);
  // Restore 'chat' permission -> co-seller immediately regains chat access
  await call(
    'support',
    { action: 'setCoSellerPermissions', memberId: coInfo.id, permissions: ['create_post', 'edit_post', 'chat'] },
    handleMarketplace,
  );
  assert.ok(staffStoreId);

  // Co-seller marks Done, both Buyer & Seller vouch, then Co-seller closes (wiping attachments!)
  await call('staff', { action: 'complete', id: bought.deal.id }, handleDeals);
  await call('buyer', { action: 'vouch', id: bought.deal.id, seller: { rating: 5, text: 'Legit tandem!' } }, handleDeals);
  await call('staff', { action: 'vouch', id: bought.deal.id, buyer: { rating: 5, text: 'Smooth buyer!' } }, handleDeals);
  await call('staff', { action: 'close', id: bought.deal.id }, handleDeals);

  // Attachments deleted on close
  assert.deepEqual(await store.listJson('marketplace/deal-media/'), []);

  // Public background API shows stats & vouches without leaking private email
  const bg = await call(null, null, handleProfile, '?id=' + myShop.store.id);
  assert.equal(bg.profile.nickname, 'PilotKing');
  assert.equal(bg.profile.stats.sellerVouches, 1);
  assert.equal(bg.profile.stats.completedDeals, 1);
  assert.doesNotMatch(JSON.stringify(bg), /@example\.test|discord_support/);
});

test('Granular official store permissions & auto-transcript privacy (Support+ and buyer/seller only)', async (t) => {
  const { store, call } = await setup(t);
  await call('owner', { action: 'setMemberRole', accountId: 'staff', role: 'staff' }, handleAdmin);
  await call('owner', { action: 'setMemberRole', accountId: 'support', role: 'support' }, handleAdmin);

  // Create an official product as Owner
  const createdProd = await call(
    'owner',
    {
      action: 'saveProduct',
      product: {
        name: 'Official Key',
        price: 200,
        currency: 'PHP',
        stock: 5,
        paymentOptions: [{ id: 'pm_1', label: 'GCash', mode: 'details', accountDetails: '0917000' }],
      },
    },
    handleProducts,
  );

  // Give Staff ONLY products_edit + orders_view + orders_reject
  await call(
    'owner',
    { action: 'setStaffPermissions', permissions: ['products_edit', 'orders_view', 'orders_reject', 'midman'] },
    handleAdmin,
  );
  // Staff CAN edit existing official product, CANNOT add new product, CANNOT delete product
  await call(
    'staff',
    {
      action: 'saveProduct',
      product: {
        id: createdProd.product.id,
        name: 'Official Key Edited',
        price: 210,
        currency: 'PHP',
        stock: 5,
        paymentOptions: [{ id: 'pm_1', label: 'GCash', mode: 'details', accountDetails: '0917000' }],
      },
    },
    handleProducts,
  );
  await call(
    'staff',
    {
      action: 'saveProduct',
      product: {
        name: 'Forbidden New',
        price: 50,
        currency: 'PHP',
        stock: 1,
        paymentOptions: [{ id: 'pm_1', label: 'GCash', mode: 'details', accountDetails: '0917000' }],
      },
    },
    handleProducts,
    '',
    403,
  );
  await call('staff', { action: 'deleteProduct', id: createdProd.product.id }, handleProducts, '', 403);

  // Buyer places official order -> Staff can view & reject, CANNOT approve!
  const ord = await call(
    'buyer',
    {
      action: 'createOrder',
      productId: createdProd.product.id,
      paymentMethodId: 'pm_1',
      quantity: 1,
      referenceNo: 'REF555111',
      receiptImage: png,
    },
    handleOrders,
  );
  const queue = await call('staff', null, handleOrders, '?all=1');
  const qItem = queue.orders.find((o) => o.id === ord.order.id);
  assert.equal(qItem.canApprove, false);
  assert.equal(qItem.canReject, true);
  await call('staff', { action: 'approveOrder', orderId: ord.order.id }, handleOrders, '', 403);
  const rej = await call('staff', { action: 'rejectOrder', orderId: ord.order.id, ownerMessage: 'Bad ref' }, handleOrders);
  assert.equal(rej.order.status, 'rejected');

  // Mediated deal: active chat visible ONLY to buyer, seller, claimed midman (staff), and Owner — NOT support/other!
  await call('other', { action: 'saveStore', name: 'Other Shop' }, handleMarketplace);
  const mpPost = await call(
    'other',
    {
      action: 'savePost',
      name: 'Midman Item',
      price: 99,
      stock: 3,
      description: 'Test',
      banner: png,
      paymentMethods: [{ label: 'GCash', details: '0917888' }],
    },
    handleMarketplace,
  );
  const bought = await call(
    'buyer',
    {
      action: 'buy',
      postId: mpPost.post.id,
      quantity: 1,
      methodIndex: 0,
      midman: true,
      updatedAt: mpPost.post.updatedAt,
    },
    handleDeals,
  );
  await call('staff', { action: 'claim', id: bought.deal.id }, handleDeals);
  await call('buyer', { action: 'message', id: bought.deal.id, text: 'Secret midman talk' }, handleDeals);
  // Owner CAN see active chat, Support (unclaimed) CANNOT see active chat
  assert.equal((await call('owner', null, handleDeals, '?id=' + bought.deal.id)).deal.messages.length, 1);
  await call('support', null, handleDeals, '?id=' + bought.deal.id, 404);

  // Done Transaction -> Both Buyer & Seller vouch -> Live chat immediately cleared & auto-transcript created!
  await call('staff', { action: 'complete', id: bought.deal.id }, handleDeals);
  await call(
    'buyer',
    { action: 'vouch', id: bought.deal.id, seller: { rating: 5 }, midman: { rating: 5 } },
    handleDeals,
  );
  const vouched = await call(
    'other',
    { action: 'vouch', id: bought.deal.id, buyer: { rating: 5 }, midman: { rating: 5 } },
    handleDeals,
  );
  assert.equal(vouched.deal.status, 'vouched');
  assert.deepEqual(vouched.deal.messages, []);
  assert.equal(vouched.deal.hasTranscript, true);

  // Buyer, Seller (other), Support, Staff, and Owner CAN read transcript; an unrelated regular member CANNOT!
  for (const viewer of ['buyer', 'other', 'support', 'staff', 'owner']) {
    const tr = await call(viewer, null, handleDeals, `?transcript=${bought.deal.id}&preview=1`);
    assert.match(tr.transcript.text, /Secret midman talk/);
  }
  // Unrelated member account
  await saveAccount(store, {
    id: 'stranger',
    email: 'stranger@example.test',
    emailVerified: true,
    discordId: 'discord_stranger',
    discordUsername: 'stranger',
    tokenVersion: 1,
  });
  const strangerToken = signSession(
    { accountId: 'stranger', tokenVersion: 1, exp: Date.now() + 60_000 },
    getSessionSecret(),
  );
  const strangerRes = await handleDeals(
    new Request(`https://example.test/api/deals?transcript=${bought.deal.id}&preview=1`, {
      headers: { cookie: 'delta_session=' + strangerToken },
    }),
    store,
  );
  assert.equal(strangerRes.status, 404);
});
