import crypto from 'node:crypto';
import {
  appendAccountNotification,
  appendOrderToIndex,
  appendOrderToUser,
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
import { hashRefNo, normalizeRefNo, validateImageDataUrl } from './lib/crypto.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';

const MAX_PENDING_PER_USER = 5;

function sanitizeOrder(o, includePrivate = false) {
  if (!o) return null;
  return {
    id: o.id,
    productId: o.productId,
    productName: o.productName,
    includeRelifeSub: Boolean(o.includeRelifeSub),
    relifeTier: o.relifeTier || 'pro',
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
    createdAt: o.createdAt,
    reviewedAt: o.reviewedAt || null,
    ...(includePrivate
      ? {
          accountId: o.accountId || '',
          buyerEmail: o.buyerEmail || '',
          discordId: o.discordId,
          discordUsername: o.discordUsername,
          discordGlobalName: o.discordGlobalName,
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

export default async (req) => {
  const store = getLicenseStore();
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

  if (req.method === 'GET') {
    const receiptId = (url.searchParams.get('receipt') || '').trim();
    if (receiptId) {
      const order = await store.getJson(`orders/${receiptId}`);
      if (!order) return json({ error: 'NOT_FOUND' }, 404);
      if (!session.isOwner && !isOrderOwner(session, order)) {
        return json({ error: 'FORBIDDEN' }, 403);
      }
      const receipt = await store.getJson(`receipts/${receiptId}`);
      if (!receipt?.dataUrl) return json({ error: 'NO_RECEIPT' }, 404);
      return json({ ok: true, dataUrl: receipt.dataUrl });
    }

    if (url.searchParams.get('all') === '1') {
      if (!session.isOwner) return json({ error: 'FORBIDDEN' }, 403);
      const all = await getAllOrders(store);
      const sorted = all.sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      return json({ orders: sorted.map((o) => sanitizeOrder(o, true)) });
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

      const unitPrice = Math.round(Number(product.price || 0) * 100) / 100;
      const totalPrice = Math.round(unitPrice * qty * 100) / 100;
      const totalPriceUsd = await convertToUsd(totalPrice, product.currency);

      const orderId = `ORD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      const order = {
        id: orderId,
        accountId: String(session.accountId || ''),
        buyerEmail: String(session.email || ''),
        discordId: String(session.discordId),
        discordUsername: String(session.username || ''),
        discordGlobalName: String(session.globalName || session.username || ''),
        productId: product.id,
        productName: product.name,
        includeRelifeSub: Boolean(product.includeRelifeSub),
        relifeTier: product.relifeTier || 'pro',
        relifeMaxClones: Number(product.relifeMaxClones || 9),
        relifeDays: Number(product.relifeDays || 0),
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
      if (!session.isOwner) return json({ error: 'FORBIDDEN' }, 403);
      const orderId = String(body.orderId || '').trim();
      const order = await store.getJson(`orders/${orderId}`);
      if (!order) return json({ error: 'Order not found.' }, 404);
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
        return json({ ok: true, order: sanitizeOrder(order, true) });
      }

      // Approve order: decrement stock safely and send owner's message directly to buyer's Orders tab!
      const products = await getProducts(store);
      const pIdx = products.findIndex((p) => p.id === order.productId);
      if (pIdx >= 0) {
        const curStock = Math.max(0, Number(products[pIdx].stock || 0));
        if (curStock < Number(order.quantity || 1)) {
          return json(
            { error: `Insufficient stock (${curStock} remaining). Update product stock first.` },
            409
          );
        }
        products[pIdx].stock = curStock - Number(order.quantity || 1);
        products[pIdx].updatedAt = nowIso;
        await saveProducts(store, products);
      }

      order.status = 'approved';
      order.ownerMessage = ownerMessage || 'Order approved! Thank you for purchasing.';
      order.reviewedAt = nowIso;
      await store.setJson(`orders/${orderId}`, order);

      await appendAccountNotification(store, {
        accountId: order.accountId,
        discordId: order.discordId,
        notification: {
          id: `ord_ok_${Date.now()}`,
          type: 'order_approved',
          title: `Order Approved: ${order.productName}`,
          message: `Your order (${orderId}) was approved! Open your Orders tab to read the seller's message, then redeem any ReLife key in My Keys.`,
          createdAt: nowIso,
          resolved: true,
        },
      });

      return json({ ok: true, order: sanitizeOrder(order, true) });
    }

    return json({ error: 'UNKNOWN_ACTION' }, 400);
  }

  return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
};
