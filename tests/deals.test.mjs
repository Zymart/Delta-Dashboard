import test from 'node:test';
import assert from 'node:assert/strict';
import { handleDeals } from '../netlify/functions/deals.mjs';
import { handleMarketplace } from '../netlify/functions/marketplace.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { assignStaff, assignVerifiedSeller, setStaffPermissions } from '../netlify/functions/lib/roles.mjs';
import { createMemoryStore, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';

const banner =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const payment = { label: 'Maya', details: 'private transfer instructions' };
const seller = { rating: 5, text: '  Delivered quickly  ', recipient: 'Spoof', author: 'Spoof' };
const midman = { rating: 4, text: 'Helpful', recipient: 'Spoof' };
const accountId = (name) => 'acc_' + name;
const transaction = (id) => 'marketplace/deals/' + id;
const detail = (id) => '?id=' + id;

async function setup() {
  const store = createMemoryStore();
  await store.setJson('meta/global_config', { extraOwnerDiscordIds: ['discord_Owner'] });
  const sessions = new Map();
  for (const name of ['Owner', 'Staff', 'Peer', 'Seller', 'Buyer', 'Other', 'Unverified', 'Banned']) {
    const id = accountId(name);
    await saveAccount(store, {
      id,
      email: name + '@example.test',
      emailVerified: name !== 'Unverified',
      banned: name === 'Banned',
      discordId: 'discord_' + name,
      discordGlobalName: name,
      discordUsername: name.toLowerCase() + '.test',
      webhookUrl: 'private-webhook',
      tokenVersion: 1,
    });
    const token = signSession(
      { accountId: id, tokenVersion: 1, exp: Date.now() + 60_000 },
      getSessionSecret(),
    );
    sessions.set(name, 'delta_session=' + token);
  }
  for (const name of ['Staff', 'Peer']) await assignStaff(store, accountId(name), true);

  async function send(name, input = '', handler = handleDeals) {
    const post = typeof input !== 'string';
    const path = handler === handleDeals ? '/api/deals' : '/api/marketplace';
    const response = await handler(
      new Request('https://example.test' + path + (post ? '' : input), {
        method: post ? 'POST' : 'GET',
        headers: { cookie: sessions.get(name) || '', 'content-type': 'application/json' },
        body: post ? JSON.stringify(input) : undefined,
      }),
      store,
    );
    return { status: response.status, data: await response.json() };
  }

  async function call(name, input, status = 200, handler) {
    const result = await send(name, input, handler);
    assert.equal(
      result.status,
      status,
      name + ' ' + (input?.action || input || 'list') + ' ' + (result.data.error || ''),
    );
    return result.data;
  }

  await call('Seller', { action: 'saveStore', name: 'Example store' }, 200, handleMarketplace);
  const { post } = await call(
    'Seller',
    {
      action: 'savePost',
      name: 'Example product',
      price: '25.75',
      stock: 3,
      description: 'Description',
      banner,
      paymentMethods: [{ label: 'GCash', details: 'unselected method' }, payment],
    },
    200,
    handleMarketplace,
  );
  const buy = {
    action: 'buy',
    postId: post.id,
    updatedAt: post.updatedAt,
    methodIndex: 1,
    quantity: 2,
    midman: true,
  };
  const postKey = 'marketplace/catalog/posts/' + post.id;
  return { store, send, call, buy, postKey, listing: () => store.getJson(postKey) };
}

// Force two requests to read the same revision, even if one request is faster.
function raceAt(store, matches) {
  const compare = store.compareJson;
  let count = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.compareJson = async (key, before, after) => {
    if (matches(key, before, after)) {
      if (++count === 2) {
        store.compareJson = compare;
        release();
      }
      await gate;
    }
    return compare(key, before, after);
  };
}

test('Mediated purchase protects payment and chat, authenticates both vouches and erases chat on close', async () => {
  const { store, buy, call, listing } = await setup();
  const { deal } = await call('Buyer', {
    ...buy,
    price: 1,
    name: 'Spoof',
    payment: { label: 'Spoof' },
    buyer: 'Spoof',
    seller: 'Spoof',
    role: 'owner',
  });
  const { id } = deal;
  assert.equal(deal.status, 'waiting');
  assert.equal(deal.name, 'Example product');
  assert.equal(deal.price, 25.75);
  assert.equal(deal.quantity, 2);
  assert.equal(deal.buyer, 'Buyer');
  assert.equal(deal.seller, 'Seller');
  assert.equal(deal.role, 'buyer');
  assert.equal(deal.payment, undefined);
  for (const actor of ['Buyer', 'Seller', 'Staff', 'Owner']) {
    assert.equal((await call(actor, detail(id))).deal.payment, undefined);
  }
  assert.deepEqual((await call('Other')).deals, []);
  await call('Other', detail(id), 404);
  await call('Buyer', { action: 'claim', id }, 403);
  await call('Seller', { action: 'claim', id }, 403);
  await call('Staff', { action: 'message', id, text: 'Too early' }, 403);
  const claimed = (await call('Staff', { action: 'claim', id, midman: 'Spoof' })).deal;
  assert.equal(claimed.midman, 'Staff');
  assert.equal(claimed.status, 'active');
  assert.deepEqual(claimed.payment, payment);
  await call('Peer', detail(id), 404);
  await call('Other', { action: 'message', id, text: 'No access' }, 404);
  const message = { action: 'message', id, text: '  secret chat  ', role: 'owner', name: 'Spoof' };
  await call('Buyer', { ...message, text: ' ' }, 400);
  await call('Buyer', { ...message, text: 'x'.repeat(1001) }, 400);
  const mine = (await call('Buyer', message)).deal.messages[0];
  assert.equal(mine.text, 'secret chat');
  assert.equal(mine.name, 'Buyer');
  assert.equal(mine.role, 'buyer');
  assert.equal(mine.mine, true);
  assert.equal(mine.author, undefined);
  for (const name of ['Seller', 'Staff', 'Owner']) {
    const active = (await call(name, detail(id))).deal;
    assert.deepEqual(active.payment, payment);
    assert.equal(active.messages[0].mine, false);
    assert.doesNotMatch(JSON.stringify(await call(name)), /secret chat|private|unselected method/);
  }
  assert.deepEqual(await call(null, '?vouches=1'), { vouches: [] });
  const vouch = {
    action: 'vouch',
    id,
    seller: { ...seller, image: banner },
    midman: { ...midman, image: banner },
    product: 'Spoof',
    author: 'Spoof',
  };
  await call('Buyer', vouch, 403);
  await call('Buyer', { action: 'complete', id }, 403);
  await call('Seller', { action: 'complete', id }, 403);
  const completed = (await call('Staff', { action: 'complete', id, quantity: 100 })).deal;
  assert.equal(completed.status, 'completed');
  assert.equal((await listing()).stock, 1);
  await call('Staff', { action: 'close', id }, 403);
  for (const name of ['Staff', 'Owner']) await call(name, vouch, 403);
  for (const malformed of [
    { midman: null },
    { seller: { rating: 0 } },
    { midman: { rating: 6 } },
    { seller: { rating: 1.5 } },
    { midman: { rating: 4, text: 'x'.repeat(501) } },
  ]) {
    await call('Buyer', { ...vouch, ...malformed }, 400);
  }
  assert.deepEqual(await call(null, '?vouches=1'), { vouches: [] });
  const afterBuyerVouch = (await call('Buyer', vouch)).deal;
  assert.equal(afterBuyerVouch.status, 'completed');
  assert.equal(afterBuyerVouch.buyerVouched, true);
  assert.equal(afterBuyerVouch.sellerVouched, false);
  await call('Buyer', vouch, 403);
  await call('Staff', { action: 'close', id }, 403);
  // With a midman, seller vouches ONLY the midman (no buyer vouch, no proof image allowed)
  const sellerVouch = {
    action: 'vouch',
    id,
    midman: { rating: 5, text: 'Smooth midman', image: banner },
  };
  const afterSellerVouch = (await call('Seller', sellerVouch)).deal;
  assert.equal(afterSellerVouch.status, 'vouched');
  assert.equal(afterSellerVouch.sellerVouched, true);
  await call('Seller', sellerVouch, 403);
  await call('Buyer', message, 403);
  await call('Seller', { action: 'close', id }, 403);
  const { vouches } = await call(null, '?vouches=1');
  // 1 seller vouch (from buyer, with proof image) + 1 combined midman vouch (buyer + seller merged, no spam!)
  assert.equal(vouches.length, 2);
  assert.doesNotMatch(
    JSON.stringify(vouches),
    /Spoof|secret chat|private|acc_|discord_|@example|unselected method/,
  );
  const sellerEntry = vouches.find((v) => v.type === 'seller');
  const midmanEntry = vouches.find((v) => v.type === 'midman');
  assert.equal(vouches.find((v) => v.type === 'buyer'), undefined);
  assert.equal(sellerEntry.recipient, 'Seller');
  assert.equal(sellerEntry.recipientUsername, 'seller.test');
  assert.equal(sellerEntry.text, 'Delivered quickly');
  assert.ok(sellerEntry.proofImage?.startsWith('/api/deals?vouchImage='));
  const imgRes = await handleDeals(new Request('https://example.test' + sellerEntry.proofImage), store);
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get('content-type'), 'image/png');
  // Combined midman vouch has both buyerReview + sellerReview, averaged rating, and NO proofImage
  assert.equal(midmanEntry.recipient, 'Staff');
  assert.equal(midmanEntry.recipientUsername, 'staff.test');
  assert.equal(midmanEntry.author, 'Buyer & Seller');
  assert.equal(midmanEntry.rating, 4.5);
  assert.equal(midmanEntry.proofImage, undefined);
  assert.equal(midmanEntry.buyerReview.author, 'Buyer');
  assert.equal(midmanEntry.buyerReview.rating, 4);
  assert.equal(midmanEntry.buyerReview.text, 'Helpful');
  assert.equal(midmanEntry.sellerReview.author, 'Seller');
  assert.equal(midmanEntry.sellerReview.rating, 5);
  assert.equal(midmanEntry.sellerReview.text, 'Smooth midman');
  await call('Staff', { action: 'close', id });
  for (const name of ['Buyer', 'Seller', 'Owner', 'Staff']) {
    const closed = (await call(name, detail(id))).deal;
    assert.equal(closed.status, 'closed');
    assert.deepEqual(closed.messages, []);
    assert.deepEqual(closed.actions, []);
    assert.equal(closed.payment, undefined);
  }
  assert.doesNotMatch(JSON.stringify(await store.getJson(transaction(id))), /secret chat|private transfer/);
  assert.deepEqual((await call(null, '?vouches=1')).vouches, vouches);
  // Public vouch proof image remains accessible after chat close
  const imgAfterClose = await handleDeals(new Request('https://example.test' + sellerEntry.proofImage), store);
  assert.equal(imgAfterClose.status, 200);
  await call('Buyer', message, 403);
});

test('Mentions are resolved inside each private chat and inbox alerts omit message contents', async () => {
  const { call, buy } = await setup();
  const { id } = (await call('Buyer', buy)).deal;
  assert.equal((await call('Peer', detail(id))).deal.mentionTargets, undefined);
  await call('Staff', { action: 'claim', id });
  const targets = (await call('Buyer', detail(id))).deal.mentionTargets;
  assert.deepEqual(targets.map((person) => person.handle), ['seller.test', 'staff.test', 'owner']);
  const text = '📦 Secret delivery @SeLLer.Test, @midman! @owner. @other.test test@owner hello@buyer.test';
  const sent = await call('Buyer', {
    action: 'message', id, text, mentions: [{ role: 'staff' }], participants: ['Other'], replyName: 'Fake',
  });
  const mine = sent.deal.messages[0];
  assert.deepEqual(mine.mentions.map(({ start, end }) => text.slice(start, end)), ['@SeLLer.Test', '@midman', '@owner']);
  assert.ok(mine.mentions.every((mention) => !mention.mine && !mention.id));
  for (const [i, name] of ['Seller', 'Staff', 'Owner'].entries()) {
    const { messages } = (await call(name, detail(id))).deal;
    assert.deepEqual(messages[0].mentions.map((m) => m.mine), [0, 1, 2].map((j) => i === j));
    const inbox = (await call(name)).deals[0];
    assert.deepEqual(inbox.attention, { type: 'mention', at: mine.createdAt });
    assert.doesNotMatch(JSON.stringify(inbox), /Secret delivery|mentions|mentionTargets|@owner/);
  }
  assert.equal((await call('Buyer')).deals[0].attention, undefined);
  await call('Other', detail(id), 404);
  await call('Peer', detail(id), 404);
  await call('Seller', { action: 'message', id, text: 'Other text', mentions: [{ role: 'buyer' }] });
  assert.equal((await call('Buyer')).deals[0].attention, undefined);
  assert.equal((await call('Staff')).deals[0].attention.at, mine.createdAt);
  await call('Owner', { action: 'cancel', id });
  const closed = (await call('Buyer', detail(id))).deal;
  assert.equal(closed.mentionTargets, undefined);
  assert.equal((await call('Owner')).deals[0].attention, undefined);
});

test('Store staff mentions follow current order permissions and never target the store placeholder', async () => {
  const { call, buy, store } = await setup();
  const { id } = (await call('Buyer', buy)).deal;
  const key = transaction(id);
  await store.setJson(key, {
    ...(await store.getJson(key)),
    kind: 'store_order',
    seller: { id: 'official_store', name: 'ReLife Store' },
    status: 'active',
    mediated: false,
  });
  const { mentionTargets } = (await call('Buyer', detail(id))).deal;
  assert.deepEqual(mentionTargets.map((p) => p.handle), ['staff', 'owner']);
  await call('Buyer', { action: 'message', id, text: '@staff Please assist.' });
  await call('Staff', detail(id), 404);
  assert.deepEqual((await call('Staff')).deals, []);
  await setStaffPermissions(store, ['orders_view']);
  assert.equal((await call('Staff')).deals[0].attention.type, 'mention');
  assert.equal((await call('Staff', detail(id))).deal.messages[0].mentions[0].mine, true);
  await setStaffPermissions(store, []);
  await call('Staff', detail(id), 404);
  assert.deepEqual((await call('Staff')).deals, []);
});

test('Replies point only to messages in this transaction, preserve archive context and alert the author', async () => {
  const { call, buy, store } = await setup();
  const { id } = (await call('Buyer', buy)).deal;
  await call('Staff', { action: 'claim', id });
  const { id: otherId } = (await call('Other', buy)).deal;
  await call('Peer', { action: 'claim', id: otherId });
  const other = (await call('Other', { action: 'message', id: otherId, text: 'Other conversation' })).deal.messages[0];
  const reply = { action: 'message', id, text: 'Thanks', replyTo: other.id };
  await call('Buyer', reply, 400);
  await call('Other', reply, 404);
  await call('Staff', { ...reply, replyTo: { id: other.id } }, 400);
  const parent = (await call('Seller', { action: 'message', id, text: 'Ready?' })).deal.messages[0];
  const buyer = (await call('Buyer', { ...reply, replyTo: parent.id, quote: 'Fake text' })).deal;
  assert.equal(buyer.messages[1].replyTo, parent.id);
  assert.equal(buyer.messages[1].quote, undefined);
  assert.equal((await call('Seller')).deals[0].attention.type, 'reply');
  assert.equal((await call('Staff')).deals[0].attention, undefined);
  await call('Owner', { action: 'cancel', id });
  assert.deepEqual((await store.getJson(transaction(id))).messages, []);
  const { transcript } = await call('Seller', '?transcript=' + id + '&preview=1');
  assert.match(transcript.text, /reply to #1/);
  assert.doesNotMatch(transcript.text, /Other conversation|Fake text/);
  await call('Other', '?transcript=' + id + '&preview=1', 404);
});

test('Buy validates account, stock, method, listing version and verified status on the server', async () => {
  const { store, call, buy, listing } = await setup();
  await call(null, buy, 401);
  await call('Banned', buy, 401);
  await call('Unverified', buy, 403);
  await call('Seller', buy, 403);
  await call('Buyer', { ...buy, midman: false, verified: true }, 403);
  await call('Buyer', { ...buy, postId: '../../invalid' }, 400);
  await call('Buyer', { ...buy, postId: 'f'.repeat(32) }, 404);
  for (const quantity of [-1, 0, 1.5, '2', 4]) await call('Buyer', { ...buy, quantity }, 409);
  for (const methodIndex of [-1, 2, '1', null]) await call('Buyer', { ...buy, methodIndex }, 400);
  await call('Buyer', { ...buy, midman: 'yes' }, 400);
  await call('Buyer', { ...buy, updatedAt: 'old' }, 409);
  assert.equal((await listing()).stock, 3);
  assert.deepEqual(await store.listJson('marketplace/deals/'), []);
  const { deal } = await call('Buyer', buy);
  await call('Buyer', buy, 409);
  await call('Buyer', { action: 'cancel', id: deal.id });
  assert.notEqual((await call('Buyer', buy)).deal.id, deal.id);
});

test('Direct purchase requires verification, gives the seller control and permits a seller vouch only', async () => {
  const { store, call, buy } = await setup();
  await assignVerifiedSeller(store, accountId('Seller'), true);
  const direct = { ...buy, midman: false };
  const { deal } = await call('Buyer', direct);
  const { id } = deal;
  assert.equal(deal.status, 'active');
  assert.deepEqual(deal.payment, payment);
  assert.equal(deal.midman, '');
  await call('Staff', detail(id), 404);
  await call('Staff', { action: 'claim', id }, 404);
  await call('Buyer', { action: 'complete', id }, 403);
  await call('Seller', { action: 'message', text: 'Test', id });
  await call('Seller', { action: 'complete', id });
  await call('Buyer', { action: 'vouch', id, seller, midman }, 400);
  await call('Buyer', { action: 'vouch', id, seller: { ...seller, image: banner } });
  await call('Seller', { action: 'close', id }, 403);
  await call('Seller', { action: 'vouch', id, buyer: { rating: 5, text: 'Great buyer', image: banner } });
  await call('Seller', { action: 'close', id });
  const { vouches } = await call(null, '?vouches=1');
  assert.equal(vouches.length, 2);
  assert.ok(vouches.find((v) => v.type === 'seller')?.proofImage?.startsWith('/api/deals?vouchImage='));
  assert.ok(vouches.find((v) => v.type === 'buyer')?.proofImage?.startsWith('/api/deals?vouchImage='));
  const { posts } = await call(null, '', 200, handleMarketplace);
  assert.equal(posts[0].stock, 1);
  assert.equal(posts[0].sales, undefined);
  assert.doesNotMatch(JSON.stringify(posts), /private transfer|unselected method/);
  await assignVerifiedSeller(store, accountId('Seller'), false);
  // Buying without midman from an unverified seller requires explicit warning acknowledgment
  await call('Other', { ...direct, quantity: 1, updatedAt: posts[0].updatedAt }, 403);
  const directUnverified = await call('Other', {
    ...direct,
    quantity: 1,
    acknowledgeUnverifiedRisk: true,
    updatedAt: posts[0].updatedAt,
  });
  assert.equal(directUnverified.deal.status, 'active');
  assert.equal(directUnverified.deal.mediated, false);
});

test('Staff loses access immediately on permission or role removal. Owners can take over and cancel', async () => {
  const { store, call, buy, listing } = await setup();
  const { id } = (await call('Buyer', buy)).deal;
  await call('Staff', { action: 'claim', id });
  await call('Buyer', { action: 'message', id, text: 'secret chat' });
  await setStaffPermissions(store, ['orders']);
  assert.deepEqual((await call('Staff')).deals, []);
  await call('Staff', detail(id), 404);
  await call('Staff', { action: 'complete', id }, 404);
  await setStaffPermissions(store, ['midman']);
  assert.equal((await call('Staff', detail(id))).deal.role, 'midman');
  await assignStaff(store, accountId('Staff'), false);
  await call('Staff', { action: 'message', id, text: 'too late' }, 404);
  await setStaffPermissions(store, []);
  const supervisor = (await call('Owner', detail(id))).deal;
  assert.equal(supervisor.role, 'owner');
  assert.equal(supervisor.messages[0].text, 'secret chat');
  await call('Owner', { action: 'cancel', id });
  assert.equal((await listing()).stock, 3);
  assert.doesNotMatch(JSON.stringify(await store.getJson(transaction(id))), /secret chat|private transfer/);
  const repeat = (await call('Buyer', buy)).deal.id;
  await call('Peer', { action: 'claim', id: repeat }, 404);
  await call('Owner', { action: 'claim', id: repeat });
  await call('Owner', { action: 'complete', id: repeat });
  assert.equal((await listing()).stock, 1);
});

test('Concurrent buys and claims have one winner. Parallel chat messages survive a revision conflict', async () => {
  const { send, call, buy, store } = await setup();
  raceAt(store, (key, before) => key.startsWith('marketplace/deals/') && before === null);
  const purchases = await Promise.all([send('Buyer', buy), send('Buyer', buy)]);
  assert.deepEqual(purchases.map((p) => p.status).sort(), [200, 409]);
  const { id } = purchases.find((p) => p.status === 200).data.deal;
  assert.equal((await call('Buyer')).deals.length, 1);

  raceAt(store, (key, before) => key === transaction(id) && before.status === 'waiting');
  const claim = { action: 'claim', id };
  const claims = await Promise.all([send('Staff', claim), send('Peer', claim)]);
  assert.deepEqual(claims.map((c) => c.status).sort(), [200, 409]);
  const winner = claims.find((c) => c.status === 200).data.deal.midman;
  const loser = winner === 'Staff' ? 'Peer' : 'Staff';
  assert.equal((await call('Buyer', detail(id))).deal.midman, winner);
  await call(loser, detail(id), 404);
  await call(loser, { action: 'complete', id }, 404);

  raceAt(store, (key, before) => key === transaction(id) && !before.messages.length);
  await Promise.all([
    call('Buyer', { action: 'message', id, text: 'First' }),
    call('Seller', { action: 'message', id, text: 'Second' }),
  ]);
  const { messages } = (await call(winner, detail(id))).deal;
  assert.equal(messages.length, 2);
  assert.equal(new Set(messages.map((m) => m.id)).size, 2);
  assert.deepEqual(messages.map((m) => [m.role, m.text]).sort(), [
    ['buyer', 'First'],
    ['seller', 'Second'],
  ]);
});

test('Two reviewers completing one sale cannot double charge stock or double publish vouches', async () => {
  const { store, call, send, buy, listing } = await setup();
  const { id } = (await call('Buyer', { ...buy, quantity: 1 })).deal;
  await call('Staff', { action: 'claim', id });
  const complete = { action: 'complete', id };
  raceAt(store, (key, before) => key === transaction(id) && before.status === 'active');
  const results = await Promise.all([send('Staff', complete), send('Owner', complete)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  await call('Staff', complete, 403);
  assert.equal((await listing()).stock, 2);
  assert.deepEqual((await listing()).sales, [id]);

  const vouch = { action: 'vouch', id, midman, seller };
  raceAt(store, (key, before) => key === transaction(id) && before.status === 'completed');
  const reviews = await Promise.all([send('Buyer', vouch), send('Buyer', vouch)]);
  assert.deepEqual(reviews.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await call(null, '?vouches=1')).vouches.length, 2);
});

test('Competing sales cannot oversell the last units. The losing deal can be cancelled', async () => {
  const { store, call, send, buy, listing, postKey } = await setup();
  const ids = await Promise.all(
    ['Buyer', 'Other'].map(async (name) => {
      const { id } = (await call(name, buy)).deal;
      await call('Staff', { action: 'claim', id });
      return id;
    }),
  );
  raceAt(store, (key) => key === postKey);
  const results = await Promise.all(ids.map((id) => send('Staff', { action: 'complete', id })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const completed = results.find((r) => r.status === 200).data.deal;
  assert.equal((await listing()).stock, 1);
  assert.deepEqual((await listing()).sales, [completed.id]);
  const other = ids.find((id) => id !== completed.id);
  assert.equal((await call('Staff', detail(other))).deal.status, 'active');
  await call('Staff', { action: 'cancel', id: other });
  assert.equal((await listing()).stock, 1);
});

test('Retrying an interrupted completion after the stock write resumes without deducting twice', async () => {
  const { store, call, buy, listing } = await setup();
  const { id } = (await call('Buyer', { ...buy, quantity: 1 })).deal;
  await call('Staff', { action: 'claim', id });
  const complete = { action: 'complete', id };
  const compare = store.compareJson;
  store.compareJson = async (key, expected, value) => {
    if (key === transaction(id) && value.status === 'completed') {
      store.compareJson = compare;
      return false;
    }
    return compare(key, expected, value);
  };
  await call('Staff', complete, 409);
  assert.equal((await listing()).stock, 2);
  assert.deepEqual((await call('Staff', detail(id))).deal.actions, ['complete']);
  await call('Staff', { action: 'cancel', id }, 403);
  assert.equal((await call('Owner', complete)).deal.status, 'completed');
  assert.equal((await listing()).stock, 2);
  assert.deepEqual((await listing()).sales, [id]);
});

test('Transactions start In Queue (queued), Staff/Midman can set Ongoing, and webhook tokens stay strictly isolated per chat', async () => {
  const prevSecret = process.env.BOT_BRIDGE_SECRET;
  process.env.BOT_BRIDGE_SECRET = 'test-webhook-bridge-secret-12345';
  try {
    const { store, call, buy } = await setup();
    await store.setJson('meta/global_config', {
      extraOwnerDiscordIds: ['discord_Owner'],
      liveRelayUrl: 'wss://relay-test.trycloudflare.com',
      liveRelaySigner: 'bot',
    });

    const { deal: opened } = await call('Buyer', buy);
    assert.equal(opened.stage, 'queued');
    const claimed = (await call('Staff', { action: 'claim', id: opened.id })).deal;
    assert.equal(claimed.status, 'active');
    assert.equal(claimed.stage, 'queued');
    assert.ok(claimed.actions.includes('ongoing'));
    assert.equal(claimed.canManageWebhook, true);

    // Buyer and Seller cannot mark Ongoing or markWebhook
    await call('Buyer', { action: 'ongoing', id: opened.id }, 403);
    await call('Seller', { action: 'ongoing', id: opened.id }, 403);
    await call('Buyer', { action: 'markWebhook', id: opened.id, created: true }, 403);
    await call('Seller', { action: 'markWebhook', id: opened.id, created: true }, 403);

    // Midman/Staff sets Ongoing
    const ongoingDeal = (await call('Staff', { action: 'ongoing', id: opened.id })).deal;
    assert.equal(ongoingDeal.stage, 'ongoing');
    assert.equal(ongoingDeal.ongoingBy, 'Staff');
    assert.ok(!ongoingDeal.actions.includes('ongoing'));

    // Webhook token is strictly scoped to THIS dealId and role-isolated
    const staffGrant = await call('Staff', { action: 'webhookToken', id: opened.id });
    assert.equal(staffGrant.ok, true);
    assert.equal(staffGrant.dealId, opened.id);
    assert.equal(staffGrant.canManage, true);
    assert.equal(staffGrant.httpUrl, 'https://relay-test.trycloudflare.com');
    assert.equal(staffGrant.wsUrl, 'wss://relay-test.trycloudflare.com');
    assert.ok(staffGrant.token.startsWith('v1.'));

    const buyerGrant = await call('Buyer', { action: 'webhookToken', id: opened.id });
    assert.equal(buyerGrant.dealId, opened.id);
    assert.equal(buyerGrant.canManage, false);

    // Unrelated user & unclaimed Peer staff CANNOT get a webhook token for this deal!
    await call('Other', { action: 'webhookToken', id: opened.id }, 404);
    await call('Peer', { action: 'webhookToken', id: opened.id }, 404);

    // Staff marks webhook created -> Buyer sees hasWebhook: true on THIS chat only
    const marked = (await call('Staff', {
      action: 'markWebhook',
      id: opened.id,
      created: true,
      channelId: '1393817548998443109',
    })).deal;
    assert.equal(marked.hasWebhook, true);
    assert.equal(marked.webhookChannelId, '1393817548998443109');
    const buyerView = (await call('Buyer', detail(opened.id))).deal;
    assert.equal(buyerView.hasWebhook, true);
    assert.equal(buyerView.canManageWebhook, false);
  } finally {
    if (prevSecret === undefined) delete process.env.BOT_BRIDGE_SECRET;
    else process.env.BOT_BRIDGE_SECRET = prevSecret;
  }
});
