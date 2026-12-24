import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMarketplace } from '../netlify/functions/marketplace.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { createMemoryStore, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';

const origin = 'https://example.test';
const endpoint = '/api/marketplace';
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const shop = { action: 'saveStore', name: 'My store', description: 'Store bio' };
const item = {
  action: 'savePost',
  name: 'Example',
  description: 'Details',
  price: '123.45',
  stock: '5',
  banner: png,
  images: [png, png, png],
};

function request(store, cookie = '', body, path = endpoint) {
  return handleMarketplace(
    new Request(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }),
    store,
  );
}

async function member(store, name, overrides = {}) {
  const account = {
    id: 'acc_' + name,
    email: 'private-' + name + '@example.test',
    discordId: 'discord_' + name,
    discordUsername: name.toLowerCase(),
    discordGlobalName: name,
    emailVerified: true,
    webhookUrl: 'private-hook',
    tokenVersion: 2,
    ...overrides,
  };
  await saveAccount(store, account);
  const token = signSession(
    { accountId: account.id, tokenVersion: 2, exp: Date.now() + 60000 },
    getSessionSecret(),
  );
  return 'delta_session=' + token;
}

async function success(...args) {
  const response = await request(...args);
  const result = await response.json();
  assert.equal(response.status, 200, result.error);
  return result;
}

test('store and listing are public, but account data and official Products stay separate', async () => {
  const store = createMemoryStore();
  await store.setJson('store/products', { items: [{ name: 'Official' }] });
  const user = await member(store, 'Dan');
  const { store: first } = await success(store, user, { ...shop, owner: 'Fake', username: 'Fake' });
  const { post } = await success(store, user, { ...item, storeId: 'fake', paymentOptions: ['fake'] });
  const { store: edited } = await success(store, user, { ...shop, name: 'Renamed' });
  assert.equal(edited.id, first.id);
  assert.equal(first.owner, 'Dan');
  assert.equal(first.username, 'dan');
  assert.equal(post.storeId, first.id);
  assert.equal(post.price, 123.45);
  assert.equal(post.stock, 5);
  assert.equal(post.images.length, 3);
  assert.equal((await success(store, user)).myStore.name, 'Renamed');
  const publicPage = await success(store);
  assert.deepEqual(publicPage, { myStore: null, stores: [edited], posts: [post] });
  assert.doesNotMatch(
    JSON.stringify(publicPage),
    /private|acc_Dan|discord_Dan|data:image|paymentOptions|Official/,
  );
  assert.deepEqual(await store.getJson('store/products'), { items: [{ name: 'Official' }] });
  const image = await request(store, '', null, post.banner);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'), png.split(',')[1]);
});

test('only the publishing seller can change the shop, posts, or image references', async () => {
  const store = createMemoryStore();
  const a = await member(store, 'Dan');
  const b = await member(store, 'Kim');
  const { store: first } = await success(store, a, shop);
  const { post } = await success(store, a, item);
  const { store: second } = await success(store, b, shop);
  assert.notEqual(first.id, second.id);
  for (const action of [
    { ...shop, id: first.id },
    { ...item, id: post.id, storeId: first.id },
    { action: 'deletePost', id: post.id },
  ]) {
    assert.equal((await request(store, b, action)).status, 403);
  }
  assert.equal((await request(store, b, { ...item, banner: post.banner })).status, 400);
  assert.deepEqual((await success(store, b)).posts, [post]);
  const { post: edit } = await success(store, a, {
    ...item,
    id: post.id,
    banner: post.banner,
    images: [post.images[2]],
    stock: 0,
    price: 0,
  });
  assert.equal(edit.createdAt, post.createdAt);
  assert.equal(edit.stock, 0);
  assert.equal(edit.price, 0);
  assert.equal((await request(store, '', null, post.images[0])).status, 404);
  assert.equal((await request(store, '', null, edit.images[0])).status, 200);
  assert.equal((await store.listJson('marketplace/media/')).length, 2);
  await success(store, a, { action: 'deletePost', id: post.id });
  assert.deepEqual((await success(store)).posts, []);
  assert.deepEqual(await store.listJson('marketplace/media/'), []);
});

test('session and store requirements are checked before marketplace writes', async () => {
  const store = createMemoryStore();
  assert.equal((await request(store, '', shop)).status, 401);
  for (const [fields, status] of [
    [{ banned: true }, 401],
    [{ tokenVersion: 3 }, 401],
    [{ emailVerified: false }, 403],
    [{ discordId: '' }, 403],
  ]) {
    const user = await member(store, 'Dan', fields);
    assert.equal((await request(store, user, shop)).status, status);
  }
  const user = await member(store, 'Dan');
  assert.equal((await request(store, user, item)).status, 403);
  await store.setJson('meta/global_config', { maintenanceMode: true });
  assert.equal((await request(store, user, shop)).status, 503);
  assert.deepEqual((await success(store)).stores, []);
});

test('invalid prices, counts, text and media are rejected without partial uploads', async () => {
  const store = createMemoryStore();
  const user = await member(store, 'Dan');
  await success(store, user, shop);
  for (const changes of [
    { name: '  ' },
    { description: 'a'.repeat(3001) },
    { stock: -1 },
    { stock: 1000000 },
    { price: -1 },
    { price: true },
    { price: null },
    { price: 1.234 },
    { stock: 1.5 },
    { banner: '' },
    { images: 'one' },
    { images: [png, png, png, png] },
    { images: ['data:image/svg+xml;base64,abcd'] },
    { banner: png.replace('png', 'jpeg') },
    { id: '../store/products' },
    { images: [png, 'https://example.test/image.jpg'] },
  ]) {
    assert.equal((await request(store, user, { ...item, ...changes })).status, 400);
  }
  assert.equal((await request(store, user, { ...item, banner: 'x'.repeat(900001) })).status, 413);
  assert.deepEqual(await store.listJson('marketplace/media/'), []);
  assert.deepEqual((await success(store)).posts, []);
});

test('concurrent creates persist independently and upload failure preserves the live post', async () => {
  const store = createMemoryStore();
  const a = await member(store, 'Dan');
  const b = await member(store, 'Kim');
  await Promise.all([success(store, a, shop), success(store, b, shop)]);
  const [{ post }] = await Promise.all([
    success(store, a, item),
    success(store, a, item),
    success(store, b, item),
  ]);
  const page = await success(store);
  assert.equal(page.posts.length, 3);
  assert.equal(page.stores.length, 2);
  const prev = await store.listJson('marketplace/media/');
  const fail = {
    ...store,
    async setJson(key, value) {
      if (key.startsWith('marketplace/catalog/posts/')) throw new Error('Storage unavailable');
      return store.setJson(key, value);
    },
  };
  assert.equal((await request(fail, a, { ...item, id: post.id })).status, 500);
  assert.deepEqual(await success(store), page);
  assert.deepEqual(await store.listJson('marketplace/media/'), prev);
});
