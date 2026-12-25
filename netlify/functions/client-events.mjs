import {
  enqueueBotEvent,
  getKeysForUser,
  getLicenseStore,
  resolveOwnerDiscordIdForKey,
  saveAccount,
} from './lib/store.mjs';
import { sanitizeKeyForClient } from './lib/license-core.mjs';
import { json, resolveVerifiedSession } from './lib/http.mjs';

const MAX_NOTIFICATIONS = 25;

export default (req) => handleEvents(req, getLicenseStore());

export async function handleEvents(req, store) {
  if (req.method !== 'POST') {
    return json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ error: 'INVALID_JSON', message: 'Malformed request body.' }, 400);
  }

  const action = String(body.action || '').trim();

  const nowIso = new Date().toISOString();

  // Client-authenticated actions (from the ReLife Dashboard Notifications tab)
  if (action === 'submitDeltaKey' || action === 'clearNotifications') {
    const session = await resolveVerifiedSession(req, store);
    if (!session) {
      return json({ error: 'UNAUTHORIZED', message: 'Please log in first.' }, 401);
    }

    const ownedKeys = await getKeysForUser(store, {
      accountId: session.accountId,
      discordId: session.discordId,
    });

    if (action === 'clearNotifications') {
      if (session.account) {
        session.account.notifications = [];
        await saveAccount(store, session.account);
      }
      for (const rec of ownedKeys) {
        if (Array.isArray(rec.notifications) && rec.notifications.length > 0) {
          rec.notifications = [];
          await store.setJson(`keys/${rec.key}`, rec);
        }
      }
      return json({ ok: true });
    }

    if (action === 'submitDeltaKey') {
      const cleanKey = String(body.deltaKey || '').replace(/\s+/g, '');
      if (!cleanKey || cleanKey.length < 4) {
        return json({ error: 'INVALID_KEY', message: 'Enter a valid Delta key.' }, 400);
      }
      if (ownedKeys.length === 0) {
        return json({ error: 'KEY_NOT_FOUND', message: 'No license key linked to this account.' }, 404);
      }

      const targetKeyCode = String(body.licenseKey || '').trim().toUpperCase();
      const rec =
        (targetKeyCode && ownedKeys.find((k) => k.key === targetKeyCode)) ||
        ownedKeys.find((k) =>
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
        title: 'Delta Key Queued',
        message: 'Key saved! Your ReLife device will write it into Delta/.license on its next check-in (within ~30s).',
        keyUrl: '',
        cloneLabel: '',
        username: '',
        deviceLabel: rec.hwidBinding?.deviceLabel || '',
        licenseKey: rec.key,
        createdAt: nowIso,
        resolved: true,
      });
      rec.notifications = list.slice(0, MAX_NOTIFICATIONS);
      await store.setJson(`keys/${rec.key}`, rec);
      return json({ ok: true, license: sanitizeKeyForClient(rec) });
    }
  }

  // Device-authenticated actions (key + bound hardwareHash)
  if (action === 'reportDeltaKeyNeeded' || action === 'ackDeltaKey') {
    const key = String(body.key || '').trim().toUpperCase();
    const hardwareHash = String(body.hardwareHash || '').trim();
    if (!key || !hardwareHash) {
      return json({ error: 'INVALID_REQUEST', message: 'Missing key or hardwareHash.' }, 400);
    }
    const rec = await store.getJson(`keys/${key}`);
    if (!rec || !rec.hwidBinding || rec.hwidBinding.hardwareHash !== hardwareHash) {
      return json({ error: 'FORBIDDEN', message: 'Device binding mismatch.' }, 403);
    }

    const list = Array.isArray(rec.notifications) ? rec.notifications : [];

    if (action === 'reportDeltaKeyNeeded') {
      const keyUrl = String(body.keyUrl || '').trim().slice(0, 600);
      const safeUrl = keyUrl.startsWith('https://') || keyUrl.startsWith('http://') ? keyUrl : '';
      const cloneLabel = String(body.cloneLabel || '').trim().slice(0, 80);
      const deviceLabel = String(body.deviceLabel || rec.hwidBinding?.deviceLabel || 'Android Device').trim().slice(0, 80);

      // Avoid spamming duplicate open alerts within 2 minutes (or upgrade an existing
      // link-less open alert for up to 10 minutes once a real keyUrl is captured).
      const recentOpen = list.find((n) => {
        if (n.type !== 'delta_key_needed' || n.resolved) return false;
        const ageMs = Date.now() - new Date(n.createdAt).getTime();
        if (ageMs < 120_000) return true;
        return Boolean(safeUrl && !n.keyUrl && ageMs < 600_000);
      });
      if (recentOpen) {
        const gainedUrl = Boolean(safeUrl && !recentOpen.keyUrl);
        if (safeUrl) {
          recentOpen.keyUrl = safeUrl;
          recentOpen.message = `${deviceLabel} requested a Delta key. Key Link: ${safeUrl}`;
        }
        await store.setJson(`keys/${key}`, rec);
        if (gainedUrl) {
          const targetDiscordId = await resolveOwnerDiscordIdForKey(store, rec);
          if (targetDiscordId) {
            await enqueueBotEvent(store, {
              type: 'delta_key_needed',
              discordId: targetDiscordId,
              licenseKey: rec.key,
              deviceLabel,
              cloneLabel,
              keyUrl: safeUrl,
            });
          }
        }
        return json({ ok: true, deduped: true });
      }

      list.unshift({
        id: `n_${Date.now()}`,
        type: 'delta_key_needed',
        title: `${deviceLabel} needs a Delta key`,
        message: `${deviceLabel} requested a Delta key.${safeUrl ? ` Key Link: ${safeUrl}` : ' Could not auto-copy the Delta link yet — open the clone in Live Dashboard and tap Get key, or wait for auto-retry.'}`,
        keyUrl: safeUrl,
        cloneLabel,
        username: '',
        deviceLabel,
        licenseKey: rec.key,
        createdAt: nowIso,
        resolved: false,
      });
      rec.notifications = list.slice(0, MAX_NOTIFICATIONS);
      await store.setJson(`keys/${key}`, rec);
      const targetDiscordId = await resolveOwnerDiscordIdForKey(store, rec);
      if (targetDiscordId) {
        await enqueueBotEvent(store, {
          type: 'delta_key_needed',
          discordId: targetDiscordId,
          licenseKey: rec.key,
          deviceLabel,
          cloneLabel,
          keyUrl: safeUrl,
        });
      }
      return json({ ok: true });
    }

    if (action === 'ackDeltaKey') {
      rec.pendingDeltaKey = '';
      rec.pendingDeltaKeyAt = null;
      for (const n of list) {
        if (n.type === 'delta_key_needed' || n.type === 'delta_key_queued') {
          n.resolved = true;
        }
      }
      list.unshift({
        id: `n_${Date.now()}`,
        type: 'delta_key_applied',
        title: 'Delta Key Applied',
        message: `Your device wrote the Delta key into /Delta/Internals/Cache/license successfully.`,
        keyUrl: '',
        cloneLabel: '',
        username: '',
        deviceLabel: rec.hwidBinding?.deviceLabel || '',
        licenseKey: rec.key,
        createdAt: nowIso,
        resolved: true,
      });
      rec.notifications = list.slice(0, MAX_NOTIFICATIONS);
      await store.setJson(`keys/${key}`, rec);
      const targetDiscordId = await resolveOwnerDiscordIdForKey(store, rec);
      if (targetDiscordId) {
        await enqueueBotEvent(store, {
          type: 'delta_key_applied',
          discordId: targetDiscordId,
          licenseKey: rec.key,
          deviceLabel: rec.hwidBinding?.deviceLabel || '',
        });
      }
      return json({ ok: true });
    }
  }

  return json({ error: 'UNKNOWN_ACTION' }, 400);
};
