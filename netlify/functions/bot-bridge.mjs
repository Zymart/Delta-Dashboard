import crypto from 'node:crypto';
import { generateLicenseKey, safeEqualHex, sha256Hex } from './lib/crypto.mjs';
import {
  ackBotEvents,
  appendAccountNotification,
  appendKeyToIndex,
  enqueueBotEvent,
  fetchGithubLatestAppVersion,
  fetchGithubLatestReleaseNotes,
  getAccountByDiscordId,
  getAccountById,
  getAllAccounts,
  getAllKeyRecords,
  getAllOrders,
  getGlobalConfig,
  getKeysForUser,
  getLicenseStore,
  getOrdersForUser,
  getOwnerDiscordIds,
  getProducts,
  listPendingBotEvents,
  saveAccount,
  saveGlobalConfig,
  saveProducts,
} from './lib/store.mjs';
import { applyKeyTimeChange, sanitizeKeyForClient } from './lib/license-core.mjs';
import { json } from './lib/http.mjs';
import {
  getAccess,
  hasKeyPermission,
  hasMemberPermission,
  hasOrderPermission,
  isStaffAccount,
  isSupportAccount,
  ownerIds,
} from './lib/roles.mjs';

export const RELEASE_NOTES_CHANNEL_ID = '1585655471732293733';
const RELIFE_APP_DOWNLOAD_URL =
  'https://www.mediafire.com/file/mi1s04hzsaouv3t/DeltaCloner.apk/file';

function verifyBotSecret(req) {
  const header = (req.headers.get('x-bot-secret') || req.headers.get('x-admin-secret') || '').trim();
  if (!header) return false;
  const candidates = [
    (process.env.BOT_BRIDGE_SECRET || '').trim(),
    (process.env.ADMIN_API_SECRET || '').trim(),
  ].filter(Boolean);
  if (candidates.length === 0) return false;
  const incomingHash = sha256Hex(header);
  return candidates.some((secret) => safeEqualHex(sha256Hex(secret), incomingHash));
}

function cleanDiscordId(raw) {
  const s = String(raw || '').replace(/\D/g, '').trim();
  return s.length >= 15 && s.length <= 25 ? s : '';
}

async function resolveDiscordActor(store, discordId) {
  const id = cleanDiscordId(discordId);
  if (!id) return null;
  const [cfg, acc] = await Promise.all([
    getGlobalConfig(store),
    getAccountByDiscordId(store, id),
  ]);
  const owners = ownerIds(cfg);
  const rootOwners = getOwnerDiscordIds();
  const isOwner = owners.has(id);
  const isRootOwner = rootOwners.has(id);
  const sessionLike = {
    isOwner,
    isRootOwner,
    accountId: acc?.id || '',
    discordId: id,
    emailVerified: Boolean(acc?.emailVerified),
    discordConnected: Boolean(acc?.discordId),
  };
  const access = await getAccess(store, sessionLike);
  return {
    discordId: id,
    account: acc,
    config: cfg,
    owners,
    ...access,
  };
}

function compareSemver(a, b) {
  const pa = String(a || '').match(/\d+/g)?.map(Number) || [];
  const pb = String(b || '').match(/\d+/g)?.map(Number) || [];
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x - y;
  }
  return 0;
}

export default (req) => handleBotBridge(req, getLicenseStore());

export async function handleBotBridge(req, store) {
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  if (!verifyBotSecret(req)) {
    return json({ ok: false, error: 'UNAUTHORIZED', message: 'Invalid bot bridge secret.' }, 401);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = String(body.action || '').trim();
  const nowIso = new Date().toISOString();

  // 1) Outbox polling & acknowledgements (no user discordId required)
  if (action === 'updateLiveRelay') {
    const rawUrl = String(body.relayUrl || '').trim().replace(/\/+$/, '');
    if (!/^(wss|https):\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s]*)?$/i.test(rawUrl) || rawUrl.length > 160) {
      return json({ ok: false, error: 'INVALID_RELAY_URL', message: 'Provide a valid wss:// or https:// relay URL.' }, 400);
    }
    const wssUrl = rawUrl.replace(/^https:\/\//i, 'wss://');
    const cfg = await getGlobalConfig(store);
    cfg.liveRelayUrl = wssUrl;
    cfg.liveRelayUpdatedAt = nowIso;
    await saveGlobalConfig(store, cfg);
    return json({ ok: true, liveRelayUrl: wssUrl, updatedAt: nowIso });
  }

  if (action === 'updateDiscordInvite') {
    const rawUrl = String(body.inviteUrl || '').trim();
    if (!/^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/i.test(rawUrl)) {
      return json({ ok: false, error: 'INVALID_INVITE_URL', message: 'Provide a valid discord.gg invite URL.' }, 400);
    }
    const serverName = String(body.serverName || 'ReLife Discord Server').trim().slice(0, 80);
    const cfg = await getGlobalConfig(store);
    cfg.discordInviteUrl = rawUrl;
    cfg.discordServerName = serverName;
    cfg.discordInviteUpdatedAt = nowIso;
    if (!cfg.supportDiscordUrl) cfg.supportDiscordUrl = rawUrl;
    await saveGlobalConfig(store, cfg);
    return json({ ok: true, discordInviteUrl: rawUrl, discordServerName: serverName, updatedAt: nowIso });
  }

  if (action === 'pollEvents') {
    const limit = Math.max(1, Math.min(50, Number(body.limit || 25)));
    const events = await listPendingBotEvents(store, limit);
    return json({ ok: true, events });
  }

  if (action === 'ackEvents') {
    const removed = await ackBotEvents(store, body.ids);
    return json({ ok: true, removed });
  }

  if (action === 'getLatestRelease') {
    const [cfg, ghVer, ghNotes] = await Promise.all([
      getGlobalConfig(store),
      fetchGithubLatestAppVersion(Boolean(body.force)),
      fetchGithubLatestReleaseNotes(Boolean(body.force)),
    ]);
    return json({
      ok: true,
      liveVersion: cfg.latestAppVersion || ghVer || '',
      githubLatestVersion: ghVer || '',
      updateNotes: cfg.updateNotes || ghNotes || '',
      githubLatestNotes: ghNotes || '',
      forceUpdate: Boolean(cfg.forceUpdate),
      updateEpoch: Number(cfg.updateEpoch || 0),
      releaseChannelId: RELEASE_NOTES_CHANNEL_ID,
    });
  }

  // All remaining actions act on behalf of a verified Discord user ID
  const actor = await resolveDiscordActor(store, body.discordId);
  if (!actor) {
    return json({ ok: false, error: 'INVALID_DISCORD_ID', message: 'Valid Discord User ID required.' }, 400);
  }
  const can = (perm) => actor.isOwner || actor.permissions.includes(perm);

  // 2) Self-service member actions
  if (action === 'getUserProfile') {
    const [keys, orders, ghVer, ghNotes] = await Promise.all([
      getKeysForUser(store, { accountId: actor.account?.id || '', discordId: actor.discordId }),
      getOrdersForUser(store, { accountId: actor.account?.id || '', discordId: actor.discordId }),
      fetchGithubLatestAppVersion(false),
      fetchGithubLatestReleaseNotes(false),
    ]);
    return json({
      ok: true,
      linked: Boolean(actor.account || keys.length > 0 || actor.isOwner),
      role: actor.role,
      isOwner: actor.isOwner,
      isStaff: actor.isStaff,
      isSupport: actor.isSupport,
      permissions: actor.permissions,
      account: actor.account
        ? {
            id: actor.account.id,
            email: actor.account.email || '',
            emailVerified: Boolean(actor.account.emailVerified),
            discordId: actor.account.discordId || '',
            discordUsername: actor.account.discordUsername || '',
            banned: Boolean(actor.account.banned),
            createdAt: actor.account.createdAt || null,
          }
        : null,
      keys: keys.map(sanitizeKeyForClient),
      orders: orders.slice(0, 15).map((o) => ({
        id: o.id,
        productName: o.productName,
        quantity: Number(o.quantity || 1),
        currency: o.currency || 'USD',
        totalPrice: Number(o.totalPrice || 0),
        status: o.status || 'pending',
        ownerMessage: o.ownerMessage || '',
        highlights: Array.isArray(o.highlights) ? o.highlights : [],
        generatedKeys: Array.isArray(o.generatedKeys) ? o.generatedKeys : [],
        createdAt: o.createdAt,
        reviewedAt: o.reviewedAt || null,
      })),
      latestAppVersion: actor.config.latestAppVersion || ghVer || '',
      updateNotes: actor.config.updateNotes || ghNotes || '',
    });
  }

  if (action === 'submitDeltaKey') {
    const cleanKey = String(body.deltaKey || '').replace(/\s+/g, '');
    if (!cleanKey || cleanKey.length < 4) {
      return json({ ok: false, error: 'INVALID_KEY', message: 'Enter a valid Delta key.' }, 400);
    }
    const ownedKeys = await getKeysForUser(store, {
      accountId: actor.account?.id || '',
      discordId: actor.discordId,
    });
    if (ownedKeys.length === 0) {
      return json({
        ok: false,
        error: 'KEY_NOT_FOUND',
        message: 'No ReLife license key is linked to your Discord account. Link Discord on the ReLife website first.',
      }, 404);
    }
    const targetCode = String(body.licenseKey || '').trim().toUpperCase();
    const rec =
      (targetCode && ownedKeys.find((k) => k.key === targetCode)) ||
      ownedKeys.find(
        (k) =>
          Array.isArray(k.notifications) &&
          k.notifications.some((n) => n.type === 'delta_key_needed' && !n.resolved)
      ) ||
      ownedKeys.find((k) => k.hwidBinding) ||
      ownedKeys[0];

    rec.pendingDeltaKey = cleanKey.slice(0, 256);
    rec.pendingDeltaKeyAt = nowIso;
    const list = Array.isArray(rec.notifications) ? rec.notifications : [];
    list.unshift({
      id: `n_${Date.now()}`,
      type: 'delta_key_queued',
      title: 'Delta Key Queued (via Discord Bot)',
      message: 'Key saved! Your ReLife device will write it into Delta/.license on its next check-in (~30s).',
      keyUrl: '',
      cloneLabel: '',
      username: '',
      deviceLabel: rec.hwidBinding?.deviceLabel || '',
      licenseKey: rec.key,
      createdAt: nowIso,
      resolved: true,
    });
    rec.notifications = list.slice(0, 25);
    await store.setJson(`keys/${rec.key}`, rec);
    return json({
      ok: true,
      licenseKey: rec.key,
      deviceLabel: rec.hwidBinding?.deviceLabel || rec.label || rec.key,
      message: `Delta key queued for ${rec.hwidBinding?.deviceLabel || rec.key}! Your cloud phone will apply it within ~30s.`,
    });
  }

  // 3) Staff & Owner actions (strictly checked against website roles & delegated permissions!)
  if (action === 'getStats') {
    if (!actor.isOwner && !actor.isStaff) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Staff or Owner website role required.' }, 403);
    }
    const [records, accounts, orders, ghVer] = await Promise.all([
      getAllKeyRecords(store),
      getAllAccounts(store),
      getAllOrders(store),
      fetchGithubLatestAppVersion(false),
    ]);
    const sanitized = records.map(sanitizeKeyForClient);
    return json({
      ok: true,
      role: actor.role,
      permissions: actor.permissions,
      stats: {
        totalKeys: sanitized.length,
        unclaimedKeys: sanitized.filter((k) => !k.isRedeemed && k.status === 'active').length,
        boundDevices: sanitized.filter((k) => k.hwidBound).length,
        bannedKeys: sanitized.filter((k) => k.status === 'banned').length,
        totalUsers: accounts.length,
        pendingOrders: orders.filter((o) => o.status === 'pending').length,
        liveAppVersion: actor.config.latestAppVersion || '',
        githubLatestVersion: ghVer || '',
        updateEpoch: Number(actor.config.updateEpoch || 0),
      },
    });
  }

  if (action === 'listPendingOrders') {
    if (!actor.isOwner && !hasOrderPermission(actor.permissions, 'view')) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Orders permission required.' }, 403);
    }
    const orders = (await getAllOrders(store))
      .filter((o) => o.status === 'pending')
      .slice(0, 15)
      .map((o) => ({
        id: o.id,
        productName: o.productName,
        quantity: Number(o.quantity || 1),
        currency: o.currency || 'USD',
        totalPrice: Number(o.totalPrice || 0),
        paymentMethodLabel: o.paymentMethodLabel || '',
        referenceNo: o.referenceNo || '',
        buyerDiscordId: o.discordId || '',
        buyerUsername: o.discordUsername || o.buyerEmail || 'Unknown',
        includeRelifeSub: Boolean(o.includeRelifeSub),
        relifeDays: Number(o.relifeDays || 0),
        createdAt: o.createdAt,
      }));
    return json({ ok: true, orders });
  }

  if (action === 'reviewOrder') {
    const decision = String(body.decision || '').trim().toLowerCase();
    const neededOrderPerm = decision === 'reject' ? 'reject' : 'approve';
    if (!actor.isOwner && !hasOrderPermission(actor.permissions, neededOrderPerm)) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Order permission required.' }, 403);
    }
    const orderId = String(body.orderId || '').trim();
    const ownerMessage = String(body.ownerMessage || '').trim().slice(0, 2000);
    if (!orderId || !['approve', 'reject'].includes(decision)) {
      return json({ ok: false, error: 'INVALID_REQUEST', message: 'Provide orderId and approve/reject.' }, 400);
    }
    const order = await store.getJson(`orders/${orderId}`);
    if (!order) return json({ ok: false, error: 'Order not found.' }, 404);
    if (!actor.isOwner && order.discordId && String(order.discordId) === actor.discordId) {
      return json({ ok: false, error: 'Another reviewer must handle your own order.' }, 403);
    }
    if (order.status !== 'pending') {
      return json({ ok: false, error: `Order is already ${order.status}.` }, 409);
    }

    let buyerDiscordId = cleanDiscordId(order.discordId);
    if (!buyerDiscordId && order.accountId) {
      const buyerAcc = await getAccountById(store, order.accountId);
      buyerDiscordId = cleanDiscordId(buyerAcc?.discordId);
    }

    if (decision === 'reject') {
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
      if (buyerDiscordId) {
        await enqueueBotEvent(store, {
          type: 'order_rejected',
          discordId: buyerDiscordId,
          orderId,
          productName: order.productName,
          ownerMessage: order.ownerMessage,
        });
      }
      return json({ ok: true, status: 'rejected', orderId, productName: order.productName });
    }

    // Approve order (mirrors orders.mjs approval logic cleanly)
    const products = await getProducts(store);
    const pIdx = products.findIndex((p) => p.id === order.productId);
    const orderQty = Math.max(1, Number(order.quantity || 1));
    let subDays = Number(order.relifeDays || 0);
    let includeSub = Boolean(order.includeRelifeSub);
    if (pIdx >= 0) {
      const curStock = Math.max(0, Number(products[pIdx].stock || 0));
      if (curStock < orderQty) {
        return json({ ok: false, error: `Insufficient stock (${curStock} remaining).` }, 409);
      }
      if (typeof products[pIdx].includeRelifeSub === 'boolean') {
        includeSub = products[pIdx].includeRelifeSub;
        subDays = Number(products[pIdx].relifeDays ?? subDays);
      }
      products[pIdx].stock = curStock - orderQty;
      products[pIdx].updatedAt = nowIso;
      await saveProducts(store, products);
    }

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
      finalHighlights.push({
        id: `hl_app_${crypto.randomBytes(3).toString('hex')}`,
        label: 'Download ReLife App',
        value: RELIFE_APP_DOWNLOAD_URL,
        kind: 'link',
      });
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

    if (buyerDiscordId) {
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
      status: 'approved',
      orderId,
      productName: order.productName,
      generatedCount: generatedKeys.length,
      ...(actor.isOwner ? { generatedKeys } : {}),
    });
  }

  if (action === 'createKey') {
    if (!actor.isOwner && !hasKeyPermission(actor.permissions, 'createKey')) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Create keys permission required.' }, 403);
    }
    const rawTier = String(body.tier || 'standard').toLowerCase();
    const tier = actor.isOwner && ['standard', 'pro', 'owner'].includes(rawTier) ? rawTier : 'standard';
    if (!actor.isOwner && rawTier !== 'standard') {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Only owners can create elevated key tiers.' }, 403);
    }
    const durationDays = Math.max(0, Math.min(3650, Math.floor(Number(body.days ?? 30))));
    const maxClones = Math.max(1, Math.min(9, Math.floor(Number(body.maxClones ?? 9))));
    const label = String(body.label || 'Discord Created Key').trim().slice(0, 80);

    let newKey = generateLicenseKey();
    while (await store.getJson(`keys/${newKey}`)) {
      newKey = generateLicenseKey();
    }
    const rec = {
      key: newKey,
      label,
      ownerAccountId: '',
      ownerEmail: '',
      ownerDiscordId: '',
      ownerUsername: '',
      ownerGlobalName: '',
      ownerAvatar: '',
      redeemedAt: null,
      tier,
      maxClones,
      strictOneHwid: true,
      status: 'active',
      durationDays,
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
    return json({ ok: true, key: sanitizeKeyForClient(rec) });
  }

  if (action === 'keyAction') {
    const subAction = String(body.subAction || '').trim();
    const permNeeded =
      subAction === 'info'
        ? 'view'
        : subAction === 'extend'
          ? 'time'
          : subAction === 'resetHwid'
            ? 'resetHwid'
            : subAction === 'ban' || subAction === 'unban'
              ? 'ban'
              : 'view';
    if (!actor.isOwner && !hasKeyPermission(actor.permissions, permNeeded)) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Permission required for this key action.' }, 403);
    }
    const key = String(body.key || '').trim().toUpperCase();
    if (!key) return json({ ok: false, error: 'Provide a license key.' }, 400);
    const rec = await store.getJson(`keys/${key}`);
    if (!rec) return json({ ok: false, error: 'License key not found.' }, 404);
    if (!actor.isOwner && (rec.tier === 'owner' || actor.owners.has(String(rec.ownerDiscordId)))) {
      return json({ ok: false, error: 'Staff cannot view or modify owner keys.' }, 403);
    }

    if (subAction === 'info') {
      return json({ ok: true, key: sanitizeKeyForClient(rec) });
    }
    if (subAction === 'extend') {
      const days = Number(body.days || 0);
      if (!Number.isFinite(days) || days === 0) {
        return json({ ok: false, error: 'Provide non-zero days.' }, 400);
      }
      applyKeyTimeChange(rec, { addDays: days }, Date.now());
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, key: sanitizeKeyForClient(rec) });
    }
    if (subAction === 'resetHwid') {
      rec.hwidBinding = null;
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, key: sanitizeKeyForClient(rec) });
    }
    if (subAction === 'ban' || subAction === 'unban') {
      rec.status = subAction === 'ban' ? 'banned' : 'active';
      await store.setJson(`keys/${key}`, rec);
      return json({ ok: true, key: sanitizeKeyForClient(rec) });
    }
    return json({ ok: false, error: 'Unknown keyAction.' }, 400);
  }

  if (action === 'userAction') {
    const subAction = String(body.subAction || '').trim();
    const neededMemberPerm =
      subAction === 'info' ? 'view' : subAction === 'unlock' ? 'unlock' : 'ban';
    if (!actor.isOwner && !hasMemberPermission(actor.permissions, neededMemberPerm)) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Members permission required.' }, 403);
    }
    const targetId = cleanDiscordId(body.targetDiscordId);
    if (!targetId) return json({ ok: false, error: 'Valid target Discord ID required.' }, 400);
    const acc = await getAccountByDiscordId(store, targetId);
    if (!acc) return json({ ok: false, error: 'No website account linked to that Discord user.' }, 404);

    const targetRole = actor.owners.has(targetId)
      ? 'owner'
      : (await isStaffAccount(store, acc.id))
        ? 'staff'
        : (await isSupportAccount(store, acc.id))
          ? 'support'
          : 'member';

    if (subAction === 'info') {
      const [keys, orders] = await Promise.all([
        getKeysForUser(store, { accountId: acc.id, discordId: targetId }),
        getOrdersForUser(store, { accountId: acc.id, discordId: targetId }),
      ]);
      return json({
        ok: true,
        user: {
          id: acc.id,
          role: targetRole,
          email: acc.email || '',
          emailVerified: Boolean(acc.emailVerified),
          discordId: acc.discordId || '',
          discordUsername: acc.discordUsername || '',
          banned: Boolean(acc.banned),
          keyCount: keys.length,
          orderCount: orders.length,
          createdAt: acc.createdAt || null,
          lastLoginAt: acc.lastLoginAt || null,
        },
        keys: actor.isOwner
          ? keys.map(sanitizeKeyForClient)
          : keys.filter((k) => k.tier !== 'owner').map(sanitizeKeyForClient),
      });
    }

    if (getOwnerDiscordIds().has(targetId)) {
      return json({ ok: false, error: 'Cannot moderate a primary Root Owner.' }, 403);
    }
    const allowedTarget = actor.isOwner || (actor.isStaff ? (targetRole === 'member' || targetRole === 'support') : targetRole === 'member');
    if (!allowedTarget) {
      return json({ ok: false, error: 'Cannot moderate accounts with equal or higher role.' }, 403);
    }
    if (subAction === 'ban') {
      acc.banned = true;
      acc.tokenVersion = Number(acc.tokenVersion || 1) + 1;
    } else if (subAction === 'unban') {
      acc.banned = false;
    } else if (subAction === 'unlock') {
      acc.failedLogins = 0;
      acc.lockedUntil = 0;
    } else {
      return json({ ok: false, error: 'Unknown userAction.' }, 400);
    }
    acc.updatedAt = nowIso;
    await saveAccount(store, acc);
    return json({ ok: true, banned: Boolean(acc.banned), discordId: targetId, role: targetRole });
  }

  if (action === 'pushUpdate') {
    if (!actor.isOwner) {
      return json({ ok: false, error: 'FORBIDDEN', message: 'Owner role required to push app updates.' }, 403);
    }
    const [ghVer, ghNotes] = await Promise.all([
      fetchGithubLatestAppVersion(true),
      fetchGithubLatestReleaseNotes(true),
    ]);
    let requestedVer = typeof body.version === 'string' && body.version.trim()
      ? body.version.trim()
      : ghVer || actor.config.latestAppVersion;
    if (ghVer && (!requestedVer || compareSemver(ghVer, requestedVer) > 0)) {
      requestedVer = ghVer;
    }
    const finalNotes = (typeof body.notes === 'string' && body.notes.trim())
      ? body.notes.trim()
      : ghNotes || actor.config.updateNotes || `ReLife v${requestedVer} is now available!`;

    const next = await saveGlobalConfig(store, {
      latestAppVersion: requestedVer,
      updateNotes: finalNotes,
      forceUpdate: typeof body.forceUpdate === 'boolean' ? body.forceUpdate : actor.config.forceUpdate,
      bumpEpoch: true,
    });
    await enqueueBotEvent(store, {
      type: 'release_announcement',
      channelId: RELEASE_NOTES_CHANNEL_ID,
      version: next.latestAppVersion,
      notes: next.updateNotes,
      forceUpdate: Boolean(next.forceUpdate),
      updateEpoch: Number(next.updateEpoch || 0),
    });
    return json({
      ok: true,
      version: next.latestAppVersion,
      notes: next.updateNotes,
      forceUpdate: Boolean(next.forceUpdate),
      updateEpoch: Number(next.updateEpoch || 0),
      channelId: RELEASE_NOTES_CHANNEL_ID,
    });
  }

  return json({ ok: false, error: 'UNKNOWN_ACTION' }, 400);
}
