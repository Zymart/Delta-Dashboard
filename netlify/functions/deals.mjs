import { randomCode, sha256Hex, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getAccess, getStoreRole, hasOrderPermission, isTrustedStoreRole, isVerifiedSeller } from './lib/roles.mjs';
import { getLicenseStore } from './lib/store.mjs';
import { getPublicProfileMap } from './profile.mjs';
import { addressedTo, chatTargets, latestAttention, resolveMentions } from './lib/chat.mjs';
import { signDealWebhookToken } from './lib/live-token.mjs';

const POST = 'marketplace/catalog/posts/';
const SHOP = 'marketplace/catalog/stores/';
const DEAL = 'marketplace/deals/';
const DEAL_MEDIA = 'marketplace/deal-media/';
const VOUCH_MEDIA = 'marketplace/vouch-media/';
const VOUCH_IMAGE_URL = '/api/deals?vouchImage=';
const DEAL_TRANSCRIPT = 'marketplace/deal-transcripts/';
const validId = /^[a-f0-9]{32}$/;
const MAX_ATTACHMENT_BYTES = 3_200_000;
const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
]);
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

function coSellerCanChat(shop, actorId) {
  if (!shop || !Array.isArray(shop.coSellers)) return false;
  const co = shop.coSellers.find((c) => c.id === actorId);
  if (!co) return false;
  if (!Array.isArray(co.permissions)) return true;
  return co.permissions.includes('chat');
}

function roleOf(deal, actor, shopMap = null) {
  if (deal.kind === 'store_order') {
    if (deal.buyer.id === actor.id) return 'buyer';
    if (actor.owner) return 'owner';
    if (actor.canManageOrders) return 'staff';
    if (['closed', 'cancelled'].includes(deal.status) && deal.hasTranscript && actor.isSupportOrAbove) {
      return 'transcript';
    }
    return null;
  }
  if (deal.buyer.id === actor.id) return 'buyer';
  if (deal.seller.id === actor.id) return 'seller';
  if (shopMap) {
    if (coSellerCanChat(shopMap.get(deal.seller.id), actor.id)) return 'seller';
  } else if (Array.isArray(deal.coSellerIds) && deal.coSellerIds.includes(actor.id)) {
    return 'seller';
  }
  // Only the ONE staff/support member who claimed this midman deal (plus Owner) can see the active chat!
  if (deal.midman?.id === actor.id && actor.canClaim) return 'midman';
  if (actor.owner) return 'owner';
  if (deal.status === 'waiting' && actor.canClaim) return 'staff';
  // Once vouched/closed/cancelled, Support+ can view/download the archived transcript (read-only).
  if (['vouched', 'closed', 'cancelled'].includes(deal.status) && deal.hasTranscript && actor.isSupportOrAbove) {
    return 'transcript';
  }
  return null;
}

function canViewTranscript(deal, actor, shopMap = null) {
  if (!deal || !actor) return false;
  if (actor.isSupportOrAbove) return true;
  if (deal.buyer?.id === actor.id) return true;
  if (deal.seller?.id === actor.id) return true;
  if (shopMap && coSellerCanChat(shopMap.get(deal.seller?.id), actor.id)) return true;
  if (Array.isArray(deal.coSellerIds) && deal.coSellerIds.includes(actor.id)) return true;
  return false;
}

function buildTranscriptText(deal, statusLabel) {
  const lines = [
    '========================================',
    '      RELIFE TRANSACTION TRANSCRIPT',
    '========================================',
    `Ticket ID : ${deal.id}`,
    ...(deal.orderId ? [`Order ID  : ${deal.orderId}`] : []),
    `Item      : ${deal.name}`,
    `Amount    : ${deal.quantity} x ${deal.price} ${deal.currency || 'PHP'} (Total: ${deal.quantity * deal.price} ${deal.currency || 'PHP'})`,
    `Status    : ${statusLabel}`,
    `Buyer     : ${deal.buyer?.name || 'Buyer'}`,
    `Seller    : ${deal.seller?.name || 'Seller'}`,
    ...(deal.midman?.name ? [`Midman    : ${deal.midman.name}`] : []),
    `Created   : ${deal.createdAt || ''}`,
    `Archived  : ${new Date().toISOString()}`,
    '----------------------------------------',
    'CHAT LOG:',
    '',
  ];
  const msgs = Array.isArray(deal.messages) ? deal.messages : [];
  if (!msgs.length) {
    lines.push('(No messages were sent in this chat.)');
  } else {
    const linesById = new Map(msgs.map((m, index) => [m.id, index + 1]));
    for (const m of msgs) {
      const ts = m.createdAt ? new Date(m.createdAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '';
      const role = m.role ? ` (${m.role})` : '';
      const textPart = m.text ? m.text : '';
      const attPart = m.attachment?.name ? ` [Attachment: ${m.attachment.name}]` : '';
      const reply = linesById.has(m.replyTo) ? ` [reply to #${linesById.get(m.replyTo)}]` : '';
      lines.push(`#${linesById.get(m.id)} [${ts}] ${m.name || 'User'}${role}${reply}: ${textPart}${attPart}`.trimEnd());
    }
  }
  if (Array.isArray(deal.vouches) && deal.vouches.length) {
    lines.push('', '----------------------------------------', 'VOUCHES:');
    for (const v of deal.vouches) {
      if (v.type === 'midman' && (v.buyerReview || v.sellerReview)) {
        const parts = [];
        if (v.buyerReview) {
          parts.push(`Buyer ${v.buyerReview.author}: ${v.buyerReview.rating}/5${v.buyerReview.text ? ` "${v.buyerReview.text}"` : ''}`);
        }
        if (v.sellerReview) {
          parts.push(`Seller ${v.sellerReview.author}: ${v.sellerReview.rating}/5${v.sellerReview.text ? ` "${v.sellerReview.text}"` : ''}`);
        }
        lines.push(`- Midman ${v.recipient} (${v.rating}/5) -> ${parts.join(' | ')}`);
      } else {
        lines.push(`- ${v.author} -> ${v.recipient} (${v.type}): ${v.rating}/5 ${v.text ? `"${v.text}"` : ''}`.trim());
      }
    }
  }
  lines.push('========================================', '');
  return lines.join('\n');
}

async function saveTranscriptSnapshot(store, deal, statusLabel) {
  const existing = await store.getJson(DEAL_TRANSCRIPT + deal.id);
  const hasMessages = Array.isArray(deal.messages) && deal.messages.length > 0;
  // If transcript already exists (e.g. saved when vouched, now closing), preserve chat log and append vouches/status.
  if (existing && !hasMessages) {
    const updated = {
      ...existing,
      status: statusLabel,
      updatedAt: now(),
    };
    await store.setJson(DEAL_TRANSCRIPT + deal.id, updated);
    return true;
  }
  const text = buildTranscriptText(deal, statusLabel);
  await store.setJson(DEAL_TRANSCRIPT + deal.id, {
    dealId: deal.id,
    name: deal.name,
    status: statusLabel,
    createdAt: deal.createdAt,
    archivedAt: now(),
    text,
  });
  return true;
}

async function readTranscript(store, actor, dealId, preview, shopMap) {
  const deal = await store.getJson(DEAL + requireId(dealId));
  if (!deal || !canViewTranscript(deal, actor, shopMap)) {
    throw new DealError('Transcript unavailable.', 404);
  }
  const record = await store.getJson(DEAL_TRANSCRIPT + deal.id);
  if (!record) throw new DealError('Transcript not found.', 404);
  if (preview) {
    return json({ transcript: record });
  }
  return new Response(record.text, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="relife-transcript-${deal.id.slice(0, 8)}.txt"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function canManageDealWebhook(deal, actor, role) {
  if (!deal || !actor || !role) return false;
  if (['closed', 'cancelled'].includes(deal.status)) return false;
  return Boolean(
    role === 'midman' ||
      role === 'owner' ||
      role === 'staff' ||
      actor.isSupportOrAbove,
  );
}

// Never trust roles, participants, payment details, prices or review recipients from a client.
function allowed(deal, role, actor = null) {
  const canSetOngoing = Boolean(
    deal.status === 'active' &&
      deal.stage !== 'ongoing' &&
      (role === 'midman' || role === 'owner' || role === 'staff' || actor?.isSupportOrAbove),
  );
  if (deal.kind === 'store_order') {
    const moderator = role === 'owner' || role === 'staff';
    if (deal.status === 'active') {
      return moderator ? ['message', ...(canSetOngoing ? ['ongoing'] : []), 'close'] : ['message'];
    }
    return [];
  }
  const moderator = role === 'midman' || role === 'owner' || (!deal.mediated && role === 'seller');
  switch (deal.status) {
    case 'waiting':
      return role === 'staff' ? ['claim'] : role === 'owner' ? ['claim', 'cancel'] : ['cancel'];
    case 'active':
      return moderator
        ? ['message', ...(canSetOngoing ? ['ongoing'] : []), 'complete', 'cancel']
        : ['message', ...(canSetOngoing ? ['ongoing'] : [])];
    case 'settling':
      return moderator ? ['complete'] : [];
    case 'completed': {
      const list = ['message'];
      const doneConfirmed = !deal.mediated || (Boolean(deal.midman?.id) && deal.doneConfirmed !== false);
      if (doneConfirmed) {
        if (role === 'buyer' && !deal.buyerVouched) list.push('vouch');
        if (role === 'seller' && !deal.sellerVouched) list.push('vouch');
      }
      if (role === 'midman' || role === 'owner') list.push('cancel');
      return list;
    }
    case 'vouched':
      return moderator ? ['close'] : [];
    default:
      return [];
  }
}

function present(deal, actor, detail = false, profileMap = null, shopMap = null) {
  const role = roleOf(deal, actor, shopMap);
  if (!role) return null;
  const { id, name, quantity, price, createdAt, updatedAt, status } = deal;
  const buyerProf = profileMap?.get(deal.buyer.id);
  const sellerProf = profileMap?.get(deal.seller.id);
  const midmanProf = deal.midman?.id ? profileMap?.get(deal.midman.id) : null;
  const result = {
    id,
    name,
    quantity,
    price,
    createdAt,
    updatedAt,
    status: status === 'settling' ? 'active' : status,
    stage: deal.stage === 'ongoing' ? 'ongoing' : 'queued',
    ...(deal.ongoingBy?.name ? { ongoingBy: deal.ongoingBy.name } : {}),
    hasWebhook: Boolean(deal.hasWebhook),
    ...(deal.webhookChannelId ? { webhookChannelId: deal.webhookChannelId } : {}),
    canManageWebhook: canManageDealWebhook(deal, actor, role),
    buyer: buyerProf?.nickname || deal.buyer.name,
    buyerId: deal.buyer.id,
    ...(buyerProf?.avatar ? { buyerAvatar: buyerProf.avatar } : {}),
    seller: sellerProf?.nickname || deal.seller.name,
    sellerId: deal.seller.id,
    ...(sellerProf?.avatar ? { sellerAvatar: sellerProf.avatar } : {}),
    midman: midmanProf?.nickname || deal.midman?.name || '',
    midmanId: deal.midman?.id || '',
    ...(midmanProf?.avatar ? { midmanAvatar: midmanProf.avatar } : {}),
    mediated: Boolean(deal.mediated),
    doneConfirmed: Boolean(
      ['completed', 'vouched', 'closed'].includes(status) &&
        (!deal.mediated || (Boolean(deal.midman?.id) && deal.doneConfirmed !== false)),
    ),
    doneClickedBy: deal.doneClickedBy?.name || (status === 'completed' ? deal.midman?.name || '' : ''),
    paymentMethodLabel: deal.payment?.label || '',
    buyerVouched: Boolean(deal.buyerVouched),
    sellerVouched: Boolean(deal.sellerVouched),
    hasTranscript: Boolean(deal.hasTranscript),
    canDownloadTranscript: Boolean(deal.hasTranscript) && canViewTranscript(deal, actor, shopMap),
    role,
    actions: allowed(deal, role, actor),
    ...(deal.kind ? { kind: deal.kind } : {}),
    ...(deal.orderId ? { orderId: deal.orderId } : {}),
    ...(deal.currency ? { currency: deal.currency } : {}),
    ...(deal.optionLabel ? { optionLabel: deal.optionLabel } : {}),
  };
  if (result.actions.includes('message')) {
    if (detail) result.mentionTargets = chatTargets(deal, actor, profileMap);
    else result.attention = latestAttention(deal, actor);
  }
  if (detail) {
    result.messages = deal.messages.map(({ author, mentions, ...m }) => {
      const p = validId.test(author || '') ? profileMap?.get(author) : null;
      return {
        ...m,
        ...(mentions?.length ? {
          mentions: mentions.map((mention) => ({
            start: mention.start,
            end: mention.end,
            mine: addressedTo(mention, actor),
          })),
        } : {}),
        name: p?.nickname || m.name,
        ...(p?.avatar ? { avatar: p.avatar } : {}),
        mine: author === actor.id,
        ...(validId.test(author || '') ? { profileId: author } : {}),
      };
    });
    if (!['waiting', 'closed', 'cancelled'].includes(status)) result.payment = deal.payment;
    result.vouches = deal.vouches;
  }
  return result;
}

async function buy(store, actor, body) {
  const postId = requireId(body.postId);
  const post = await store.getJson(POST + postId);
  if (!post) throw new DealError('This listing is no longer available.', 404);
  const [shop, history] = await Promise.all([store.getJson(SHOP + post.storeId), store.listJson(DEAL)]);
  if (!shop) throw new DealError('Store unavailable.', 404);
  const coSellerIds = Array.isArray(shop.coSellers)
    ? shop.coSellers.filter((c) => !Array.isArray(c.permissions) || c.permissions.includes('chat')).map((c) => c.id)
    : [];
  const allCoSellerIds = Array.isArray(shop.coSellers) ? shop.coSellers.map((c) => c.id) : [];
  if (post.storeId === actor.id || allCoSellerIds.includes(actor.id)) {
    throw new DealError('You cannot buy your own listing.', 403);
  }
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
  if (!midman && !verified && !trustedRole && body.acknowledgeUnverifiedRisk !== true) {
    throw new DealError(
      'This seller is not verified. Confirm the unverified seller warning to buy without a midman, or call a midman.',
      403,
    );
  }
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
    buyer: { id: actor.id, name: actor.name, username: actor.username || '' },
    seller: { id: shop.id, name: shop.owner, username: shop.username || '' },
    ...(coSellerIds.length ? { coSellerIds } : {}),
    mediated: effectiveMidman,
    midman: null,
    status: effectiveMidman ? 'waiting' : 'active',
    stage: 'queued',
    buyerVouched: false,
    sellerVouched: false,
    createdAt,
    updatedAt: createdAt,
    messages: [],
    vouches: [],
  };
  if (!(await store.compareJson(DEAL + id, null, deal)))
    throw new DealError('Transaction already started.', 409);
  return deal;
}

async function buildReviewEntry(store, deal, actor, body, type) {
  const rating = body[type]?.rating;
  const text = body[type]?.text ?? '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof text !== 'string' || text.length > 500)
    throw new DealError('Choose 1–5 stars and up to 500 characters per vouch.');
  const target = deal[type];
  let proofImage = '';
  // Transaction proof images are supported for seller & buyer vouches only (not needed for midman)
  if (type !== 'midman' && typeof body[type]?.image === 'string' && body[type].image.startsWith('data:image/')) {
    const checked = validateImageDataUrl(body[type].image, 1_500_000);
    if (!checked.ok) throw new DealError(`Proof image: ${checked.error}`);
    const mediaId = randomCode(16).toLowerCase();
    await store.setJson(VOUCH_MEDIA + mediaId, {
      dealId: deal.id,
      mime: checked.mime,
      base64: checked.buffer.toString('base64'),
      createdAt: now(),
    });
    proofImage = VOUCH_IMAGE_URL + mediaId;
  }
  return {
    id: randomCode(12).toLowerCase(),
    dealId: deal.id,
    type,
    recipientId: target.id,
    recipient: target.name,
    recipientUsername: target.username || '',
    author: actor.name,
    authorId: actor.id,
    product: deal.name,
    rating,
    text: text.trim(),
    ...(proofImage ? { proofImage } : {}),
    createdAt: now(),
  };
}

function mergeMidmanVouch(existingVouches, deal, actor, role, body) {
  const rating = body.midman?.rating;
  const text = body.midman?.text ?? '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof text !== 'string' || text.length > 500) {
    throw new DealError('Choose 1–5 stars and up to 500 characters per vouch.');
  }
  const part = {
    author: actor.name,
    authorId: actor.id,
    rating,
    text: text.trim(),
    createdAt: now(),
  };
  const sideKey = role === 'seller' ? 'sellerReview' : 'buyerReview';
  const list = [...existingVouches];
  const idx = list.findIndex((v) => v.type === 'midman');
  if (idx >= 0) {
    const prev = list[idx];
    const buyerReview = sideKey === 'buyerReview' ? part : prev.buyerReview || null;
    const sellerReview = sideKey === 'sellerReview' ? part : prev.sellerReview || null;
    const ratings = [buyerReview?.rating, sellerReview?.rating].filter((r) => Number.isFinite(r));
    const avg = ratings.length
      ? Math.round((ratings.reduce((s, r) => s + r, 0) / ratings.length) * 10) / 10
      : rating;
    const authors = [buyerReview?.author, sellerReview?.author].filter(Boolean);
    list[idx] = {
      ...prev,
      dealId: deal.id,
      buyerReview,
      sellerReview,
      buyerName: deal.buyer?.name || prev.buyerName || '',
      sellerName: deal.seller?.name || prev.sellerName || '',
      dealAmount: deal.quantity * deal.price,
      currency: deal.currency || prev.currency || 'PHP',
      author: authors.join(' & ') || actor.name,
      rating: avg,
      text: '',
      updatedAt: now(),
    };
    return list;
  }

  const target = deal.midman;
  const created = {
    id: randomCode(12).toLowerCase(),
    dealId: deal.id,
    type: 'midman',
    recipientId: target.id,
    recipient: target.name,
    recipientUsername: target.username || '',
    buyerName: deal.buyer?.name || '',
    sellerName: deal.seller?.name || '',
    dealAmount: deal.quantity * deal.price,
    currency: deal.currency || 'PHP',
    buyerReview: sideKey === 'buyerReview' ? part : null,
    sellerReview: sideKey === 'sellerReview' ? part : null,
    author: actor.name,
    authorId: actor.id,
    product: deal.name,
    rating,
    text: '',
    createdAt: now(),
    updatedAt: now(),
  };
  return [...list, created];
}

async function readVouchImage(store, id) {
  if (!validId.test(id)) throw new DealError('Image not found.', 404);
  const file = await store.getJson(VOUCH_MEDIA + id);
  if (!file) throw new DealError('Image not found.', 404);
  return new Response(Buffer.from(file.base64, 'base64'), {
    headers: {
      'content-type': file.mime,
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

function parseAttachment(raw) {
  if (!raw || typeof raw !== 'object') throw new DealError('Invalid attachment.');
  const dataUrl = typeof raw.dataUrl === 'string' ? raw.dataUrl : '';
  const match = /^data:([a-z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) throw new DealError('Unsupported attachment format.');
  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIMES.has(mime)) {
    throw new DealError('Unsupported file type. Attach photos, videos, PDF, TXT, DOC, or ZIP.');
  }
  const base64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64, 'base64');
  if (!buffer.length || buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new DealError('Attachments must be 3 MB or smaller.');
  }
  const rawName = typeof raw.name === 'string' ? raw.name.replace(/[\0\r\n\\/]/g, '').trim() : '';
  const name = rawName.slice(0, 100) || (mime.startsWith('image/') ? 'photo' : mime.startsWith('video/') ? 'video' : 'file');
  return { name, mime, size: buffer.length, base64: buffer.toString('base64') };
}

async function deleteDealMedia(store, messages) {
  const ids = (messages || [])
    .map((m) => m?.attachment?.id)
    .filter((id) => typeof id === 'string' && validId.test(id));
  if (!ids.length) return;
  await Promise.allSettled(ids.map((id) => store.deleteKey(DEAL_MEDIA + id)));
}

async function readDealMedia(store, actor, dealId, mediaId, shopMap) {
  const deal = await store.getJson(DEAL + requireId(dealId));
  if (!deal || !roleOf(deal, actor, shopMap)) throw new DealError('Attachment unavailable.', 404);
  if (!validId.test(mediaId)) throw new DealError('Attachment not found.', 404);
  const file = await store.getJson(DEAL_MEDIA + mediaId);
  if (!file || file.dealId !== deal.id) throw new DealError('Attachment not found.', 404);
  const inline = file.mime.startsWith('image/') || file.mime.startsWith('video/');
  const safeName = String(file.name || 'file').replace(/"/g, '');
  return new Response(Buffer.from(file.base64, 'base64'), {
    headers: {
      'content-type': file.mime,
      'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
      'cache-control': 'private, max-age=600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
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
async function complete(store, deal, actor, role) {
  const key = POST + deal.postId;
  const donePatch = {
    status: 'completed',
    doneConfirmed: true,
    doneClickedAt: now(),
    doneClickedBy: { id: actor.id, name: actor.name, role },
  };
  const pending = deal.status === 'settling' ? deal : await update(store, deal, { status: 'settling' });
  for (let i = 0; i < 4; i++) {
    const post = await store.getJson(key);
    if (post?.sales?.includes(deal.id)) return update(store, pending, donePatch);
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
    if (await store.compareJson(key, post, next)) return update(store, pending, donePatch);
  }
  throw new DealError('Stock is changing. Retry completion.', 409);
}

async function change(store, actor, body, shopMap) {
  if (body.action === 'buy') return buy(store, actor, body);
  const key = DEAL + requireId(body.id);
  for (let attempt = 0; attempt < 4; attempt++) {
    const deal = await store.getJson(key);
    const role = deal && roleOf(deal, actor, shopMap);
    if (!role) throw new DealError('Transaction unavailable.', 404);
    if (body.action === 'markWebhook') {
      if (!canManageDealWebhook(deal, actor, role)) {
        throw new DealError('Only Staff, Midman, or Owner can configure transaction webhooks.', 403);
      }
      const created = body.created !== false;
      const cleanChannelId = typeof body.channelId === 'string' && /^\d{6,25}$/.test(body.channelId.trim())
        ? body.channelId.trim()
        : deal.webhookChannelId || '';
      return update(store, deal, {
        hasWebhook: created,
        ...(cleanChannelId ? { webhookChannelId: cleanChannelId } : {}),
      });
    }
    if (!allowed(deal, role, actor).includes(body.action)) throw new DealError('This action is unavailable.', 403);
    switch (body.action) {
      case 'claim':
        return update(store, deal, {
          status: 'active',
          stage: deal.stage || 'queued',
          midman: { id: actor.id, name: actor.name, username: actor.username },
        });
      case 'ongoing':
        return update(store, deal, {
          stage: 'ongoing',
          ongoingAt: now(),
          ongoingBy: { id: actor.id, name: actor.name, role },
        });
      case 'cancel':
      case 'close': {
        const nextStatus = body.action === 'close' ? 'closed' : 'cancelled';
        const previousMessages = deal.messages;
        const hasTranscript = await saveTranscriptSnapshot(store, deal, nextStatus);
        const closed = await update(store, deal, {
          status: nextStatus,
          hasTranscript,
          messages: [],
          payment: null,
        });
        await deleteDealMedia(store, previousMessages);
        return closed;
      }
      case 'complete':
        return complete(store, deal, actor, role);
      case 'vouch': {
        if (!deal.midman && body.midman) throw new DealError('No midman for this transaction.');
        // With midman: Buyer vouches BOTH seller & midman; Seller vouches ONLY midman (combined into 1 midman vouch card!)
        // Direct (no midman): Buyer vouches seller; Seller vouches buyer.
        const recipients =
          role === 'buyer'
            ? deal.midman
              ? ['seller', 'midman']
              : ['seller']
            : deal.midman
              ? ['midman']
              : ['buyer'];
        let nextVouches = [...(deal.vouches || [])];
        for (const type of recipients) {
          if (type === 'midman') {
            nextVouches = mergeMidmanVouch(nextVouches, deal, actor, role, body);
          } else {
            const entry = await buildReviewEntry(store, deal, actor, body, type);
            nextVouches = [...nextVouches, entry];
          }
        }
        const nextBuyerVouched = Boolean(deal.buyerVouched || role === 'buyer');
        const nextSellerVouched = Boolean(deal.sellerVouched || role === 'seller');
        const allVouched = nextBuyerVouched && nextSellerVouched;
        if (allVouched) {
          const previousMessages = deal.messages;
          await saveTranscriptSnapshot(store, { ...deal, vouches: nextVouches }, 'vouched');
          const updatedDeal = await update(store, deal, {
            status: 'vouched',
            buyerVouched: true,
            sellerVouched: true,
            hasTranscript: true,
            messages: [],
            vouches: nextVouches,
          });
          await deleteDealMedia(store, previousMessages);
          return updatedDeal;
        }
        return update(store, deal, {
          status: 'completed',
          buyerVouched: nextBuyerVouched,
          sellerVouched: nextSellerVouched,
          vouches: nextVouches,
        });
      }
      case 'message': {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const hasAttachment = body.attachment != null;
        if (!text && !hasAttachment) throw new DealError('Enter a message or attach a file.');
        if (text.length > 1000) throw new DealError('Enter a message up to 1,000 characters.');
        if (deal.messages.length >= 300) throw new DealError('Chat limit reached.', 409);
        const replyTo = body.replyTo;
        if (replyTo !== undefined && (typeof replyTo !== 'string' || !deal.messages.some((m) => m.id === replyTo))) {
          throw new DealError('Choose a message from this conversation to reply to.');
        }
        const mentions = resolveMentions(text, chatTargets(deal, actor));

        let attachmentMeta = null;
        let uploadedMediaId = '';
        if (hasAttachment) {
          const parsed = parseAttachment(body.attachment);
          uploadedMediaId = randomCode(16).toLowerCase();
          await store.setJson(DEAL_MEDIA + uploadedMediaId, {
            dealId: deal.id,
            ...parsed,
          });
          attachmentMeta = {
            id: uploadedMediaId,
            name: parsed.name,
            mime: parsed.mime,
            size: parsed.size,
            url: `/api/deals?media=${uploadedMediaId}&deal=${deal.id}`,
          };
        }

        const message = {
          id: randomCode(10),
          name: actor.name,
          role,
          author: actor.id,
          text,
          ...(replyTo ? { replyTo } : {}),
          ...(mentions.length ? { mentions } : {}),
          ...(attachmentMeta ? { attachment: attachmentMeta } : {}),
          createdAt: new Date(Math.max(Date.now(), Date.parse(deal.updatedAt) + 1)).toISOString(),
        };
        try {
          return await update(store, deal, { messages: [...deal.messages, message] });
        } catch (err) {
          if (uploadedMediaId) await store.deleteKey(DEAL_MEDIA + uploadedMediaId).catch(() => {});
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
    if (req.method === 'GET' && query.has('vouchImage')) {
      return await readVouchImage(store, query.get('vouchImage') || '');
    }
    if (req.method === 'GET' && query.get('vouches') === '1') {
      const all = await store.listJson(DEAL);
      return json({ vouches: all.flatMap((d) => d.vouches || []) });
    }
    const session = await resolveVerifiedSession(req, store);
    if (!session) throw new DealError('Sign in to use transactions.', 401);
    if (!session.isOwner && (!session.emailVerified || !session.discordConnected))
      throw new DealError('Verify your email and link Discord first.', 403);
    const actorId = storeIdFor(session);
    const [access, customProfile] = await Promise.all([
      getAccess(store, session),
      store.getJson('profiles/' + actorId),
    ]);
    const username = session.account ? session.account.discordUsername : session.username;
    const displayName =
      customProfile?.nickname || (session.account ? session.account.discordGlobalName : session.globalName);
    const actor = {
      id: actorId,
      owner: access.isOwner,
      isSupportOrAbove: access.isOwner || access.isStaff || access.isSupport,
      canClaim: access.permissions.includes('midman'),
      canManageOrders: access.isOwner || hasOrderPermission(access.permissions, 'view'),
      name: displayName || username || 'Member',
      username: username || '',
    };
    const shops = await store.listJson(SHOP);
    const shopMap = new Map(shops.map((s) => [s.id, s]));
    if (req.method === 'GET') {
      if (query.has('transcript')) {
        return await readTranscript(
          store,
          actor,
          query.get('transcript'),
          query.get('preview') === '1',
          shopMap,
        );
      }
      if (query.has('media') && query.has('deal')) {
        return await readDealMedia(store, actor, query.get('deal'), query.get('media'), shopMap);
      }
      if (query.has('id')) {
        const [record, profileMap] = await Promise.all([
          store.getJson(DEAL + requireId(query.get('id'))),
          getPublicProfileMap(store),
        ]);
        const deal = record && present(record, actor, true, profileMap, shopMap);
        if (!deal) throw new DealError('Transaction unavailable.', 404);
        return json({ deal });
      }
      const deals = (await store.listJson(DEAL))
        .map((d) => present(d, actor, false, null, shopMap))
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
    if (body.action === 'webhookToken') {
      const dealId = requireId(body.id);
      const deal = await store.getJson(DEAL + dealId);
      const role = deal && roleOf(deal, actor, shopMap);
      if (!role) throw new DealError('Transaction unavailable.', 404);
      const canManage = canManageDealWebhook(deal, actor, role);
      const rawConfig = (await store.getJson('meta/global_config')) || {};
      const relayWss = String(rawConfig.liveRelayUrl || '').trim().replace(/\/+$/, '');
      if (!relayWss || !/^wss?:\/\//i.test(relayWss)) {
        throw new DealError('Discord bot webhook relay is offline. Make sure Relife Bot is running.', 503);
      }
      const signed = signDealWebhookToken({
        dealId: deal.id,
        accountId: actor.id,
        canManage,
        dealName: deal.name,
        signer: rawConfig.liveRelaySigner,
        ttlSec: 3600,
      });
      if (!signed) {
        throw new DealError('Webhook relay credentials are not configured on the server.', 503);
      }
      const relayHttp = relayWss.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
      return json({
        ok: true,
        dealId: deal.id,
        canManage,
        token: signed.token,
        expiresAt: signed.expiresAt,
        wsUrl: relayWss,
        httpUrl: relayHttp,
      });
    }
    const [updatedDeal, profileMap] = await Promise.all([
      change(store, actor, body, shopMap),
      getPublicProfileMap(store),
    ]);
    return json({ deal: present(updatedDeal, actor, true, profileMap, shopMap) });
  } catch (error) {
    if (error instanceof DealError) return json({ error: error.message }, error.status);
    console.error('Transaction error', error?.name);
    return json({ error: 'Transactions unavailable. Please retry.' }, 500);
  }
}

export default (req) => handleDeals(req, getLicenseStore());
