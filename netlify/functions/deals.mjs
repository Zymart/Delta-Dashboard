import { randomCode, sha256Hex } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getAccess, getStoreRole, isTrustedStoreRole, isVerifiedSeller } from './lib/roles.mjs';
import { getLicenseStore } from './lib/store.mjs';

const POST = 'marketplace/catalog/posts/';
const SHOP = 'marketplace/catalog/stores/';
const DEAL = 'marketplace/deals/';
const validId = /^[a-f0-9]{32}$/;
const now = () => new Date().toISOString();

class DealError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireId(value) {
  if (typeof value !== 'string' || !validId.test(value)) throw new DealError('Invalid ID.');
  return value;
}

function roleOf(deal, actor) {
  if (deal.kind === 'store_order') {
    if (deal.buyer.id === actor.id) return 'buyer';
    if (actor.owner) return 'owner';
    if (actor.canManageOrders) return 'staff';
    return null;
  }
  if (deal.buyer.id === actor.id) return 'buyer';
  if (deal.seller.id === actor.id) return 'seller';
  if (deal.midman?.id === actor.id && actor.canClaim) return 'midman';
  if (actor.owner) return 'owner';
  if (deal.status === 'waiting' && actor.canClaim) return 'staff';
  return null;
}

// Never trust roles, participants, payment details, prices or review recipients from a client.
function allowed(deal, role) {
  if (deal.kind === 'store_order') {
    const moderator = role === 'owner' || role === 'staff';
    if (deal.status === 'active') return moderator ? ['message', 'close'] : ['message'];
    return [];
  }
  const moderator = role === 'midman' || role === 'owner' || (!deal.mediated && role === 'seller');
  switch (deal.status) {
    case 'waiting':
      return role === 'staff' ? ['claim'] : role === 'owner' ? ['claim', 'cancel'] : ['cancel'];
    case 'active':
      return moderator ? ['message', 'complete', 'cancel'] : ['message'];
    case 'settling':
      return moderator ? ['complete'] : [];
    case 'completed':
      return role === 'buyer' ? ['message', 'vouch'] : ['message'];
    case 'vouched':
      return moderator ? ['close'] : [];
    default:
      return [];
  }
}

function present(deal, actor, detail = false) {
  const role = roleOf(deal, actor);
  if (!role) return null;
  const { id, name, quantity, price, createdAt, updatedAt, status } = deal;
  const result = {
    id,
    name,
    quantity,
    price,
    createdAt,
    updatedAt,
    status: status === 'settling' ? 'active' : status,
    buyer: deal.buyer.name,
    seller: deal.seller.name,
    midman: deal.midman?.name || '',
    role,
    actions: allowed(deal, role),
    ...(deal.kind ? { kind: deal.kind } : {}),
    ...(deal.orderId ? { orderId: deal.orderId } : {}),
    ...(deal.currency ? { currency: deal.currency } : {}),
    ...(deal.optionLabel ? { optionLabel: deal.optionLabel } : {}),
  };
  if (detail) {
    result.messages = deal.messages.map(({ author, ...m }) => ({ ...m, mine: author === actor.id }));
    if (!['waiting', 'closed', 'cancelled'].includes(status)) result.payment = deal.payment;
    result.vouches = deal.vouches;
  }
  return result;
}

async function buy(store, actor, body) {
  const postId = requireId(body.postId);
  const post = await store.getJson(POST + postId);
  if (!post) throw new DealError('This listing is no longer available.', 404);
  if (post.storeId === actor.id) throw new DealError('You cannot buy your own listing.', 403);
  const { quantity, methodIndex, midman, optionIndex } = body;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > post.stock)
    throw new DealError('Check available stock.', 409);
  if (body.updatedAt !== post.updatedAt)
    throw new DealError('This listing changed. Refresh before buying.', 409);
  if (!Number.isInteger(methodIndex) || !post.paymentMethods?.[methodIndex])
    throw new DealError('Choose an available payment method.');
  let selectedOption = null;
  if (Array.isArray(post.options) && post.options.length > 0) {
    if (!Number.isInteger(optionIndex) || !post.options[optionIndex]) {
      throw new DealError('Choose an available product option.');
    }
    selectedOption = post.options[optionIndex];
  }
  if (typeof midman !== 'boolean') throw new DealError('Choose how to complete this deal.');
  const [verified, sellerRole] = await Promise.all([
    isVerifiedSeller(store, post.storeId),
    getStoreRole(store, post.storeId),
  ]);
  const trustedRole = isTrustedStoreRole(sellerRole);
  if (!midman && !verified && !trustedRole)
    throw new DealError('This seller is not verified. Call a midman.', 403);
  const [shop, history] = await Promise.all([store.getJson(SHOP + post.storeId), store.listJson(DEAL)]);
  if (!shop) throw new DealError('Store unavailable.', 404);
  const previous = history.filter((d) => d.buyer.id === actor.id && d.postId === postId);
  const open = previous.find((d) => !['closed', 'cancelled', 'vouched'].includes(d.status));
  if (open) throw new DealError('You already have a transaction for this listing. Open Transactions.', 409);
  // Concurrent double clicks resolve to exactly one new transaction per buyer/listing.
  const id = sha256Hex([actor.id, postId, previous.length].join('/')).slice(0, 32);
  const createdAt = now();
  const effectiveMidman = trustedRole ? false : midman;
  const deal = {
    id,
    postId,
    name: selectedOption ? `${post.name} (${selectedOption.label})` : post.name,
    ...(selectedOption ? { optionLabel: selectedOption.label } : {}),
    quantity,
    price: selectedOption ? selectedOption.price : post.price,
    payment: post.paymentMethods[methodIndex],
    buyer: { id: actor.id, name: actor.name },
    seller: { id: shop.id, name: shop.owner, username: shop.username || '' },
    mediated: effectiveMidman,
    midman: null,
    status: effectiveMidman ? 'waiting' : 'active',
    createdAt,
    updatedAt: createdAt,
    messages: [],
    vouches: [],
  };
  if (!(await store.compareJson(DEAL + id, null, deal)))
    throw new DealError('Transaction already started.', 409);
  return deal;
}

function review(deal, body, type) {
  const rating = body[type]?.rating;
  const text = body[type]?.text ?? '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof text !== 'string' || text.length > 500)
    throw new DealError('Choose 1–5 stars and up to 500 characters per vouch.');
  return {
    id: randomCode(12).toLowerCase(),
    type,
    recipient: deal[type].name,
    recipientUsername: deal[type].username || '',
    author: deal.buyer.name,
    product: deal.name,
    rating,
    text: text.trim(),
    createdAt: now(),
  };
}

async function update(store, deal, changes) {
  const next = {
    ...deal,
    ...changes,
    updatedAt: new Date(Math.max(Date.now(), Date.parse(deal.updatedAt) + 1)).toISOString(),
  };
  if (!(await store.compareJson(DEAL + deal.id, deal, next)))
    throw new DealError('Transaction updated by someone else. Refresh and try again.', 409);
  return next;
}

// The settling state blocks cancellation. The sale ID is written with the stock change,
// so retrying after an interrupted request can finish without deducting twice.
async function complete(store, deal) {
  const key = POST + deal.postId;
  const pending = deal.status === 'settling' ? deal : await update(store, deal, { status: 'settling' });
  for (let i = 0; i < 4; i++) {
    const post = await store.getJson(key);
    if (post?.sales?.includes(deal.id)) return update(store, pending, { status: 'completed' });
    if (!post || post.storeId !== deal.seller.id || post.stock < deal.quantity) {
      await update(store, pending, { status: 'active' });
      throw new DealError(
        'Listing unavailable or insufficient stock. Ask the seller to update stock or cancel.',
        409,
      );
    }
    const next = {
      ...post,
      stock: post.stock - deal.quantity,
      sales: [...(post.sales || []), deal.id],
      updatedAt: new Date(Math.max(Date.now(), Date.parse(post.updatedAt) + 1)).toISOString(),
    };
    if (await store.compareJson(key, post, next)) return update(store, pending, { status: 'completed' });
  }
  throw new DealError('Stock is changing. Retry completion.', 409);
}

async function change(store, actor, body) {
  if (body.action === 'buy') return buy(store, actor, body);
  const key = DEAL + requireId(body.id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const deal = await store.getJson(key);
    const role = deal && roleOf(deal, actor);
    if (!role) throw new DealError('Transaction unavailable.', 404);
    if (!allowed(deal, role).includes(body.action)) throw new DealError('This action is unavailable.', 403);
    switch (body.action) {
      case 'claim':
        return update(store, deal, {
          status: 'active',
          midman: { id: actor.id, name: actor.name, username: actor.username },
        });
      case 'cancel':
      case 'close':
        return update(store, deal, {
          status: body.action === 'close' ? 'closed' : 'cancelled',
          messages: [],
          payment: null,
        });
      case 'complete':
        return complete(store, deal);
      case 'vouch': {
        if (!deal.midman && body.midman) throw new DealError('No midman for this transaction.');
        const vouches = (deal.midman ? ['midman', 'seller'] : ['seller']).map((type) =>
          review(deal, body, type),
        );
        return update(store, deal, { status: 'vouched', vouches });
      }
      case 'message': {
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 1000)
          throw new DealError('Enter a message up to 1,000 characters.');
        if (deal.messages.length >= 300) throw new DealError('Chat limit reached.', 409);
        const message = {
          id: randomCode(10),
          name: actor.name,
          role,
          author: actor.id,
          text: body.text.trim(),
          createdAt: now(),
        };
        try {
          return await update(store, deal, { messages: [...deal.messages, message] });
        } catch (err) {
          if (err.status !== 409) throw err;
        }
        break;
      }
    }
  }
  throw new DealError('Chat busy. Send again.', 409);
}

export async function handleDeals(req, store) {
  try {
    const query = new URL(req.url).searchParams;
    if (req.method === 'GET' && query.get('vouches') === '1') {
      const all = await store.listJson(DEAL);
      return json({ vouches: all.flatMap((d) => d.vouches) });
    }
    const session = await resolveVerifiedSession(req, store);
    if (!session) throw new DealError('Sign in to use transactions.', 401);
    if (!session.isOwner && (!session.emailVerified || !session.discordConnected))
      throw new DealError('Verify your email and link Discord first.', 403);
    const access = await getAccess(store, session);
    const username = session.account ? session.account.discordUsername : session.username;
    const displayName = session.account ? session.account.discordGlobalName : session.globalName;
    const actor = {
      id: storeIdFor(session),
      owner: access.isOwner,
      canClaim: access.permissions.includes('midman'),
      canManageOrders: access.permissions.includes('orders'),
      name: displayName || username || 'Member',
      username: username || '',
    };
    if (req.method === 'GET') {
      if (query.has('id')) {
        const record = await store.getJson(DEAL + requireId(query.get('id')));
        const deal = record && present(record, actor, true);
        if (!deal) throw new DealError('Transaction unavailable.', 404);
        return json({ deal });
      }
      const deals = (await store.listJson(DEAL))
        .map((d) => present(d, actor))
        .filter(Boolean)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return json({ deals });
    }
    if (req.method !== 'POST') throw new DealError('Method not allowed.', 405);
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      throw new DealError('Use JSON.', 415);
    if (!actor.owner && (await store.getJson('meta/global_config'))?.maintenanceMode)
      throw new DealError('Under maintenance.', 503);
    const body = await req.json().catch(() => null);
    if (!body || typeof body.action !== 'string') throw new DealError('Invalid action.');
    return json({ deal: present(await change(store, actor, body), actor, true) });
  } catch (error) {
    if (error instanceof DealError) return json({ error: error.message }, error.status);
    console.error('Transaction error', error?.name);
    return json({ error: 'Transactions unavailable. Please retry.' }, 500);
  }
}

export default (req) => handleDeals(req, getLicenseStore());
