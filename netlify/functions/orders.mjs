import crypto from 'node:crypto';
import {
  appendAccountNotification,
  appendKeyToIndex,
  appendOrderToIndex,
  appendOrderToUser,
  enqueueBotEvent,
  getAccountById,
  getAllOrders,
  getGlobalConfig,
  getLicenseStore,
  getOrdersForUser,
  getProducts,
  isRefUsed,
  markRefUsed,
  saveProducts,
} from './lib/store.mjs';
import { convertToUsd } from './lib/fx.mjs';
import { generateLicenseKey, hashRefNo, normalizeRefNo, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';
import { storeIdFor } from './lib/identity.mjs';
import { getAccess, hasOrderPermission } from './lib/roles.mjs';

const MAX_PENDING_PER_USER = 5;
const RELIFE_APP_DOWNLOAD_URL =
  'https://www.mediafire.com/file/mi1s04hzsaouv3t/DeltaCloner.apk/file';

function normalizeHighlights(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || '').trim().slice(0, 80);
    const value = String(item.value || '').trim().slice(0, 600);
    if (!label && !value) continue;
    const kind = item.kind === 'key' ? 'key' : /^https?:\/\//i.test(value) ? 'link' : 'text';
    out.push({
      id: String(item.id || `hl_${crypto.randomBytes(4).toString('hex')}`),
      label: label || 'Info',
      value,
      kind,
    });
  }
  return out;
}

function sanitizeOrder(o, includePrivate = false) {
  if (!o) return null;
  return {
    id: o.id,
    productId: o.productId,
    productName: o.productName,
    optionId: o.optionId || '',
    optionLabel: o.optionLabel || '',
    chatDealId: o.chatDealId || '',
    includeRelifeSub: Boolean(o.includeRelifeSub),
    relifeTier: o.relifeTier || 'standard',
    relifeDays: Number(o.relifeDays || 0),
    quantity: Number(o.quantity || 1),
    currency: o.currency || 'USD',
    unitPrice: Number(o.unitPrice || 0),
    totalPrice: Number(o.totalPrice || 0),
    totalPriceUsd: Number(o.totalPriceUsd || 0),
    paymentMethodLabel: o.paymentMethodLabel || '',
    paymentMethodMode: o.paymentMethodMode || '',
    referenceNo: o.referenceNo || '',
    hasReceipt: Boolean(o.hasReceipt),
    status: o.status || 'pending',
    ownerMessage: o.ownerMessage || '',
    highlights: Array.isArray(o.highlights) ? o.highlights : [],
    createdAt: o.createdAt,
    reviewedAt: o.reviewedAt || null,
    ...(includePrivate
      ? {
          accountId: o.accountId || '',
          buyerEmail: o.buyerEmail || '',
          discordId: o.discordId,
          discordUsername: o.discordUsername,
          discordGlobalName: o.discordGlobalName,
          generatedKeys: Array.isArray(o.generatedKeys) ? o.generatedKeys : [],
        }
      : {}),
  };
}

function isOrderOwner(session, order) {
  if (!session || !order) return false;
  if (session.accountId && order.accountId && order.accountId === session.accountId) return true;
  if (session.discordId && order.discordId && order.discordId === String(session.discordId)) return true;
  return false;
}

function sanitizeOrderForReview(session, order, access = null) {
  const result = sanitizeOrder(order, true);
  const notOwn = session.isOwner || !isOrderOwner(session, order);
  result.canReview = notOwn;
  result.canApprove = notOwn && (session.isOwner || hasOrderPermission(access?.permissions, 'approve'));
  result.canReject = notOwn && (session.isOwner || hasOrderPermission(access?.permissions, 'reject'));
  if (!session.isOwner) {
    // Order review does not grant access to other buyers' delivered keys.
    delete result.generatedKeys;
    result.highlights = result.highlights.filter((h) => h.kind !== 'key');
  }
  return result;
}

export default (req) => handleOrders(req, getLicenseStore());

export async function handleOrders(req, store) {
  const session = await resolveVerifiedSession(req, store);
  if (!session) {
    return json({ error: 'UNAUTHORIZED', message: 'Please log in first.' }, 401);
  }
  if (!session.isOwner && (!session.emailVerified || !session.discordConnected)) {
    return json(
      {
        error: 'ONBOARDING_INCOMPLETE',
        message: 'Verify your Gmail and connect your Discord account first.',
      },
      403
    );
  }

  const url = new URL(req.url);
  let cachedAccess = null;
  const orderAccess = async () => {
    if (!cachedAccess) cachedAccess = await getAccess(store, session);
    return cachedAccess;
  };
  const canOrder = async (kind) => {
    const a = await orderAccess();
    return a.isOwner || hasOrderPermission(a.permissions, kind);
  };

  if (req.method === 'GET') {
    const receiptId = (url.searchParams.get('receipt') || '').trim();
    if (receiptId) {
      const order = await store.getJson(`orders/${receiptId}`);
      if (!order) return json({ error: 'NOT_FOUND' }, 404);
      if (!isOrderOwner(session, order) && !(await canOrder('view'))) {
        return json({ error: 'FORBIDDEN' }, 403);
      }
      const receipt = await store.getJson(`receipts/${receiptId}`);
      if (!receipt?.dataUrl) return json({ error: 'NO_RECEIPT' }, 404);
      return json({ ok: true, dataUrl: receipt.dataUrl });
    }

    if (url.searchParams.get('all') === '1') {
      if (!(await canOrder('view'))) return json({ error: 'FORBIDDEN' }, 403);
      const access = await orderAccess();
      const all = await getAllOrders(store);
      const sorted = all.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      return json({ orders: sorted.map((o) => sanitizeOrderForReview(session, o, access)) });
    }

    const mine = session.discordId ? await getOrdersForUser(store, session.discordId) : [];
    return json({ orders: mine.map((o) => sanitizeOrder(o, false)) });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return json({ error: 'INVALID_JSON' }, 400);
    }
    const action = String(body.action || '');
    const nowIso = new Date().toISOString();

    if (action === 'createOrder') {
      const cfg = await getGlobalConfig(store);
      if (!session.isOwner && cfg.storeOpen === false) {
        return json({ error: 'The store is temporarily closed for new orders. Please check back soon.' }, 403);
      }
      if (!session.discordId) {
        return json({ error: 'Connect your Discord account before placing an order.' }, 403);
      }
      const productId = String(body.productId || '').trim();
      const paymentMethodId = String(body.paymentMethodId || '').trim();
      const qty = Math.floor(Number(body.quantity || 1));
      const rawRef = String(body.referenceNo || '').trim();
      const normRef = normalizeRefNo(rawRef);

      if (!productId) return json({ error: 'Missing product ID.' }, 400);
      if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
        return json({ error: 'Quantity must be between 1 and 50.' }, 400);
      }
      if (normRef.length < 4 || normRef.length > 80) {
        return json({ error: 'Enter a valid transaction Reference No.' }, 400);
      }

      const userOrders = await getOrdersForUser(store, session.discordId);
      const pendingCount = userOrders.filter((o) => o.status === 'pending').length;
      if (pendingCount >= MAX_PENDING_PER_USER) {
        return json(
          { error: 'You already have too many pending orders in queue. Wait for approval first.' },
          429
        );
      }

      const refHash = hashRefNo(normRef);
      if (await isRefUsed(store, refHash)) {
        return json({ error: 'This Reference No. has already been submitted on another order.' }, 409);
      }

      const receiptChk = validateImageDataUrl(String(body.receiptImage || ''), 1_800_000);
      if (!receiptChk.ok) {
        return json({ error: `Receipt image: ${receiptChk.error}` }, 400);
      }

      const products = await getProducts(store);
      const product = products.find((p) => p.id === productId);
      if (!product) return json({ error: 'Product not found.' }, 404);
      if (Number(product.stock || 0) < qty) {
        return json({ error: `Only ${product.stock || 0} left in stock.` }, 409);
      }

      const method = (product.paymentOptions || []).find((m) => m.id === paymentMethodId);
      if (!method) return json({ error: 'Selected payment option is unavailable.' }, 400);

      const productOptions = Array.isArray(product.options) ? product.options : [];
      let selectedOption = null;
      if (productOptions.length > 0) {
        const requestedOptionId = String(body.optionId || '').trim();
        selectedOption = productOptions.find((o) => o.id === requestedOptionId);
        if (!selectedOption) {
          return json({ error: 'Please select a valid product option.' }, 400);
        }
      }

      const unitPrice = Math.round(Number(selectedOption ? selectedOption.price : product.price || 0) * 100) / 100;
      const totalPrice = Math.round(unitPrice * qty * 100) / 100;
      const totalPriceUsd = await convertToUsd(totalPrice, product.currency);
      const effectiveRelifeDays =
        selectedOption && selectedOption.relifeDays != null
          ? Number(selectedOption.relifeDays)
          : Number(product.relifeDays || 0);

      const orderId = `ORD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const optionLabel = selectedOption ? selectedOption.label : '';
      let chatDealId = '';
      if (product.createChatOnOrder) {
        chatDealId = crypto.randomBytes(16).toString('hex');
        const buyerName = String(session.globalName || session.username || session.email || 'Buyer');
        const displayName = optionLabel ? `${product.name} (${optionLabel})` : product.name;
        const chatDeal = {
          id: chatDealId,
          kind: 'store_order',
          orderId,
          postId: '',
          name: displayName,
          optionLabel,
          quantity: qty,
          price: unitPrice,
          currency: product.currency || 'PHP',
          payment: {
            label: method.label,
            details: `Order ${orderId} · Ref: ${normRef}`,
          },
          buyer: {
            id: storeIdFor(session),
            name: buyerName,
            username: String(session.username || ''),
          },
          seller: {
            id: 'official_store',
            name: 'ReLife Store',
            username: '',
          },
          mediated: false,
          midman: null,
          status: 'active',
          stage: 'queued',
          createdAt: nowIso,
          updatedAt: nowIso,
          messages: [
            {
              id: crypto.randomBytes(5).toString('hex'),
              name: 'ReLife Store',
              role: 'owner',
              author: 'official_store',
              text: `Order ${orderId} placed for ${displayName} × ${qty} (${product.currency || 'PHP'} ${totalPrice.toLocaleString()}). Staff or Owner will assist you here shortly.`,
              createdAt: nowIso,
            },
          ],
          vouches: [],
        };
        await store.setJson(`marketplace/deals/${chatDealId}`, chatDeal);
      }

      const order = {
        id: orderId,
        accountId: String(session.accountId || ''),
        buyerEmail: String(session.email || ''),
        discordId: String(session.discordId),
        discordUsername: String(session.username || ''),
        discordGlobalName: String(session.globalName || session.username || ''),
        productId: product.id,
        productName: product.name,
        optionId: selectedOption ? selectedOption.id : '',
        optionLabel,
        chatDealId,
        includeRelifeSub: Boolean(product.includeRelifeSub),
        relifeTier: 'standard',
        relifeMaxClones: 9,
        relifeDays: effectiveRelifeDays,
        quantity: qty,
        currency: product.currency || 'USD',
        unitPrice,
        totalPrice,
        totalPriceUsd,
        paymentMethodId: method.id,
        paymentMethodLabel: method.label,
        paymentMethodMode: method.mode,
        referenceNo: normRef,
        refHash,
        hasReceipt: true,
        status: 'pending',
        ownerMessage: '',
        createdAt: nowIso,
        reviewedAt: null,
      };

      await store.setJson(`receipts/${orderId}`, { dataUrl: receiptChk.dataUrl, mime: receiptChk.mime });
      await store.setJson(`orders/${orderId}`, order);
      await markRefUsed(store, refHash, orderId);
      await appendOrderToIndex(store, orderId);
      await appendOrderToUser(store, session.discordId, orderId);

      return json({ ok: true, order: sanitizeOrder(order, false) });
    }

    if (action === 'approveOrder' || action === 'rejectOrder') {
      const needed = action === 'approveOrder' ? 'approve' : 'reject';
      if (!(await canOrder(needed))) return json({ error: 'FORBIDDEN' }, 403);
      const access = await orderAccess();
      const orderId = String(body.orderId || '').trim();
      const order = await store.getJson(`orders/${orderId}`);
      if (!order) return json({ error: 'Order not found.' }, 404);
      if (!session.isOwner && isOrderOwner(session, order)) {
        return json({ error: 'Another reviewer must handle your order.' }, 403);
      }
      if (order.status !== 'pending') {
        return json({ error: `Order is already ${order.status}.` }, 409);
      }

      const ownerMessage = String(body.ownerMessage || '').trim().slice(0, 2000);

      if (action === 'rejectOrder') {
        order.status = 'rejected';
        order.ownerMessage =
          ownerMessage || 'Order rejected — please check your payment details or contact support.';
        order.reviewedAt = nowIso;
        await store.setJson(`orders/${orderId}`, order);

        await appendAccountNotification(store, {
          accountId: order.accountId,
          discordId: order.discordId,
          notification: {
            id: `ord_rej_${Date.now()}`,
            type: 'order_rejected',
            title: `Order Rejected: ${order.productName}`,
            message: order.ownerMessage,
            createdAt: nowIso,
            resolved: true,
          },
        });
        let buyerDiscordId = String(order.discordId || '').replace(/\D/g, '');
        if (!buyerDiscordId && order.accountId) {
          const acc = await getAccountById(store, order.accountId);
          buyerDiscordId = String(acc?.discordId || '').replace(/\D/g, '');
        }
        if (buyerDiscordId.length >= 15) {
          await enqueueBotEvent(store, {
            type: 'order_rejected',
            discordId: buyerDiscordId,
            orderId,
            productName: order.productName,
            ownerMessage: order.ownerMessage,
          });
        }
        return json({ ok: true, order: sanitizeOrderForReview(session, order, access) });
      }

      // Approve order: decrement stock safely, auto-generate ReLife key(s) if included, attach Highlights + App link!
      const products = await getProducts(store);
      const pIdx = products.findIndex((p) => p.id === order.productId);
      const orderQty = Math.max(1, Number(order.quantity || 1));
      let subDays = Number(order.relifeDays || 0);
      let includeSub = Boolean(order.includeRelifeSub);
      if (pIdx >= 0) {
        const curStock = Math.max(0, Number(products[pIdx].stock || 0));
        if (curStock < orderQty) {
          return json(
            { error: `Insufficient stock (${curStock} remaining). Update product stock first.` },
            409
          );
        }
        // Always reflect the latest product timer/include setting if present
        if (typeof products[pIdx].includeRelifeSub === 'boolean') {
          includeSub = products[pIdx].includeRelifeSub;
          const matchedOpt = order.optionId
            ? (products[pIdx].options || []).find((o) => o.id === order.optionId)
            : null;
          subDays = Number(matchedOpt?.relifeDays ?? products[pIdx].relifeDays ?? subDays);
        }
        products[pIdx].stock = curStock - orderQty;
        products[pIdx].updatedAt = nowIso;
        await saveProducts(store, products);
      }

      const customHighlights = normalizeHighlights(body.highlights);
      const finalHighlights = [];
      const generatedKeys = [];

      if (includeSub) {
        for (let i = 0; i < orderQty; i++) {
          let newKey = generateLicenseKey();
          while (await store.getJson(`keys/${newKey}`)) {
            newKey = generateLicenseKey();
          }
          const rec = {
            key: newKey,
            label: `${order.productName} (${orderId})`.slice(0, 80),
            ownerAccountId: '',
            ownerEmail: '',
            ownerDiscordId: '',
            ownerUsername: '',
            ownerGlobalName: '',
            ownerAvatar: '',
            redeemedAt: null,
            tier: 'standard',
            maxClones: 9,
            strictOneHwid: true,
            status: 'active',
            durationDays: Math.max(0, Math.min(3650, Math.floor(subDays))),
            firstActivatedAt: null,
            expiresAt: null,
            createdAt: nowIso,
            lastSeenAt: null,
            hwidBinding: null,
            spoofAttempts: 0,
            lastSpoofReason: '',
            lastSpoofAt: null,
            telemetry: null,
            webhookUrl: '',
          };
          await store.setJson(`keys/${newKey}`, rec);
          await appendKeyToIndex(store, newKey);
          generatedKeys.push(newKey);
          finalHighlights.push({
            id: `hl_key_${i}_${crypto.randomBytes(3).toString('hex')}`,
            label: orderQty > 1 ? `ReLife License Key #${i + 1}` : 'ReLife License Key',
            value: newKey,
            kind: 'key',
          });
        }
      }

      for (const h of customHighlights) {
        finalHighlights.push(h);
      }

      if (includeSub) {
        const hasDownload = finalHighlights.some(
          (h) =>
            h.value === RELIFE_APP_DOWNLOAD_URL ||
            h.label.toLowerCase() === 'download relife app'
        );
        if (!hasDownload) {
          finalHighlights.push({
            id: `hl_app_${crypto.randomBytes(3).toString('hex')}`,
            label: 'Download ReLife App',
            value: RELIFE_APP_DOWNLOAD_URL,
            kind: 'link',
          });
        }
      }

      order.includeRelifeSub = includeSub;
      order.relifeDays = Math.max(0, Math.min(3650, Math.floor(subDays)));
      order.status = 'approved';
      order.ownerMessage = ownerMessage || 'Order approved! Thank you for purchasing.';
      order.highlights = finalHighlights;
      order.generatedKeys = generatedKeys;
      order.reviewedAt = nowIso;
      await store.setJson(`orders/${orderId}`, order);

      await appendAccountNotification(store, {
        accountId: order.accountId,
        discordId: order.discordId,
        notification: {
          id: `ord_ok_${Date.now()}`,
          type: 'order_approved',
          title: `Order Approved: ${order.productName}`,
          message: includeSub
            ? `Your order (${orderId}) was approved! ${generatedKeys.length} ReLife key(s) & app download link are ready in your Orders tab. Redeem your key in My Keys.`
            : `Your order (${orderId}) was approved! Open your Orders tab to view your seller message & highlights.`,
          createdAt: nowIso,
          resolved: true,
        },
      });
      let buyerDiscordId = String(order.discordId || '').replace(/\D/g, '');
      if (!buyerDiscordId && order.accountId) {
        const acc = await getAccountById(store, order.accountId);
        buyerDiscordId = String(acc?.discordId || '').replace(/\D/g, '');
      }
      if (buyerDiscordId.length >= 15) {
        await enqueueBotEvent(store, {
          type: 'order_approved',
          discordId: buyerDiscordId,
          orderId,
          productName: order.productName,
          ownerMessage: order.ownerMessage,
          includeRelifeSub: includeSub,
          generatedKeys,
          highlights: finalHighlights,
        });
      }

      return json({
        ok: true,
        order: sanitizeOrderForReview(session, order, access),
        ...(session.isOwner ? { generatedKeys } : {}),
      });
    }

    return json({ error: 'UNKNOWN_ACTION' }, 400);
  }

  return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
}
