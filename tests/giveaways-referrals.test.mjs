import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { storeIdFor } from '../netlify/functions/lib/identity.mjs';
import { createMemoryStore, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { handleProfile } from '../netlify/functions/profile.mjs';
import { handleReferrals } from '../netlify/functions/referrals.mjs';
import { handleGiveaways } from '../netlify/functions/giveaways.mjs';
import { handleAccount } from '../netlify/functions/auth-account.mjs';
import { handleMarketplace } from '../netlify/functions/marketplace.mjs';
import { handleAppAuth } from '../netlify/functions/app-auth.mjs';
import { hashPassword } from '../netlify/functions/lib/crypto.mjs';
import { getClientIpHash } from '../netlify/functions/lib/http.mjs';

function makeCookie(account) {
  const token = signSession(
    {
      accountId: account.id,
      email: account.email,
      discordId: account.discordId,
      username: account.discordUsername,
      globalName: account.discordGlobalName,
      avatar: '',
      tokenVersion: 1,
      exp: Date.now() + 3600_000,
    },
    getSessionSecret(),
  );
  return `delta_session=${token}`;
}

function makeReq(url, { method = 'GET', cookie = '', body = null, ip = '' } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  if (ip) headers.set('x-vercel-forwarded-for', ip);
  if (body !== null) headers.set('content-type', 'application/json');
  return new Request(url, {
    method,
    headers,
    ...(body !== null ? { body: JSON.stringify(body) } : {}),
  });
}

async function seedAccount(store, { id, email, discordId, username, globalName }) {
  const acc = {
    id,
    email,
    emailHash: id,
    passwordHash: 'x',
    emailVerified: true,
    discordId,
    discordUsername: username,
    discordGlobalName: globalName,
    discordAvatar: '',
    keyIds: [],
    notifications: [],
    tokenVersion: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await saveAccount(store, acc);
  return { acc, cookie: makeCookie(acc), storeId: storeIdFor({ accountId: acc.id }) };
}

test('Permanent unique invite codes, discovery onboarding, profile setup, and Giveaway spin wheel flow', async () => {
  const store = createMemoryStore();
  const staff = await seedAccount(store, {
    id: 'acc_staff1',
    email: 'staff@example.com',
    discordId: '100001',
    username: 'staffhost',
    globalName: 'Staff Host',
  });
  await store.setJson(`staff/${staff.acc.id}`, { accountId: staff.acc.id });

  const alice = await seedAccount(store, {
    id: 'acc_alice',
    email: 'alice@example.com',
    discordId: '100002',
    username: 'alice',
    globalName: 'Alice',
  });
  const bob = await seedAccount(store, {
    id: 'acc_bob',
    email: 'bob@example.com',
    discordId: '100003',
    username: 'bob',
    globalName: 'Bob',
  });

  // 1) Before setup, /api/me reports profileConfigured=false & discoveryAnswered=false AND issues permanent invite code
  const meBefore = await (await handleMe(makeReq('https://example.test/api/me', { cookie: alice.cookie }), store)).json();
  assert.equal(meBefore.profileConfigured, false);
  assert.equal(meBefore.discoveryAnswered, false);
  assert.match(meBefore.inviteCode, /^RL-[A-Z0-9]{6}$/);

  // 2) Alice completes discovery (TikTok) and configures her profile
  const aliceOnb = await handleReferrals(
    makeReq('https://example.test/api/referrals', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'completeOnboarding', discoverySource: 'tiktok' },
    }),
    store,
  );
  assert.equal(aliceOnb.status, 200);

  const aliceProf = await handleProfile(
    makeReq('https://example.test/api/profile', {
      method: 'POST',
      cookie: alice.cookie,
      body: { nickname: 'AlicePro', bio: 'Active trader' },
    }),
    store,
  );
  assert.equal(aliceProf.status, 200);

  const meAfter = await (await handleMe(makeReq('https://example.test/api/me', { cookie: alice.cookie }), store)).json();
  assert.equal(meAfter.profileConfigured, true);
  assert.equal(meAfter.discoveryAnswered, true);
  assert.equal(meAfter.inviteCode, meBefore.inviteCode); // Permanent!

  // 3) Staff creates a giveaway requiring 1 invite; Member cannot create one
  const memberDenied = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: alice.cookie,
      body: {
        action: 'create',
        prize: 'Fake Prize',
        winnerCount: 1,
        drawAt: new Date(Date.now() + 86400_000).toISOString(),
        minInvites: 0,
      },
    }),
    store,
  );
  assert.equal(memberDenied.status, 403);

  const createdRes = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: staff.cookie,
      body: {
        action: 'create',
        prize: '1x 30-Day ReLife Key',
        winnerCount: 1,
        drawAt: new Date(Date.now() + 86400_000).toISOString(),
        minInvites: 1,
        description: 'Invite at least 1 friend!',
      },
    }),
    store,
  );
  assert.equal(createdRes.status, 200);
  const { giveaway } = await createdRes.json();
  assert.equal(giveaway.prize, '1x 30-Day ReLife Key');
  assert.equal(giveaway.minInvites, 1);

  // 4) Alice currently has 0 invites -> blocked from joining
  const joinBlocked = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'join', id: giveaway.id },
    }),
    store,
  );
  assert.equal(joinBlocked.status, 403);

  // 5) Bob signs up with "Invited by a Friend" using Alice's permanent code (and cannot use his own!)
  const bobSelf = await handleReferrals(
    makeReq('https://example.test/api/referrals', { cookie: bob.cookie }),
    store,
  );
  const bobRefData = await bobSelf.json();
  assert.match(bobRefData.referral.code, /^RL-[A-Z0-9]{6}$/);
  assert.notEqual(bobRefData.referral.code, meBefore.inviteCode);

  const selfRefBlocked = await handleReferrals(
    makeReq('https://example.test/api/referrals', {
      method: 'POST',
      cookie: bob.cookie,
      body: {
        action: 'completeOnboarding',
        discoverySource: 'friend',
        inviteCode: bobRefData.referral.code,
      },
    }),
    store,
  );
  assert.equal(selfRefBlocked.status, 400);

  const bobFriendOk = await handleReferrals(
    makeReq('https://example.test/api/referrals', {
      method: 'POST',
      cookie: bob.cookie,
      body: {
        action: 'completeOnboarding',
        discoverySource: 'friend',
        inviteCode: meBefore.inviteCode,
      },
    }),
    store,
  );
  assert.equal(bobFriendOk.status, 200);

  // 6) Verify Alice now has 1 invite in /api/referrals & leaderboard, and CAN join the giveaway!
  const aliceStats = await (
    await handleReferrals(makeReq('https://example.test/api/referrals', { cookie: alice.cookie }), store)
  ).json();
  assert.equal(aliceStats.referral.inviteCount, 1);
  assert.equal(aliceStats.referral.invitees.length, 1);
  assert.equal(aliceStats.leaderboard[0].id, alice.storeId);

  const joinOk = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'join', id: giveaway.id },
    }),
    store,
  );
  assert.equal(joinOk.status, 200);
  const joinedData = await joinOk.json();
  assert.equal(joinedData.giveaway.entryCount, 1);
  assert.equal(joinedData.giveaway.joined, true);

  // 7) Staff spins the wheel -> Alice wins and giveaway completes!
  const spinRes = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: staff.cookie,
      body: { action: 'spin', id: giveaway.id },
    }),
    store,
  );
  assert.equal(spinRes.status, 200);
  const spinData = await spinRes.json();
  assert.equal(spinData.pickedWinner.id, alice.storeId);
  assert.equal(spinData.pickedWinner.name, 'AlicePro');
  assert.equal(spinData.giveaway.status, 'completed');
  assert.equal(spinData.giveaway.winners.length, 1);

  // 8) Staff can cancel and Redo/Reopen a giveaway while keeping all participants intact
  const cancelRes = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: staff.cookie,
      body: { action: 'cancel', id: giveaway.id },
    }),
    store,
  );
  assert.equal(cancelRes.status, 200);
  assert.equal((await cancelRes.json()).giveaway.status, 'cancelled');

  const reopenRes = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: staff.cookie,
      body: { action: 'reopen', id: giveaway.id, clearWinners: true },
    }),
    store,
  );
  assert.equal(reopenRes.status, 200);
  const reopened = (await reopenRes.json()).giveaway;
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.entryCount, 1);
  assert.equal(reopened.winners.length, 0);
});

test('1 account per IP blocks alt registration, same-IP invite farming, and duplicate-IP giveaway joins', async () => {
  const store = createMemoryStore();
  const sharedIp = '203.0.113.42';
  const sharedIpHash = getClientIpHash(makeReq('https://example.test/', { ip: sharedIp }));

  // Existing account bound to sharedIp
  const mainUser = await seedAccount(store, {
    id: 'acc_main_ip',
    email: 'main@example.com',
    discordId: '200001',
    username: 'mainuser',
    globalName: 'Main User',
  });
  await store.setJson(`ip_accounts/${sharedIpHash}`, {
    accountId: mainUser.acc.id,
    createdAt: new Date().toISOString(),
  });

  // 1) Alt registration from the same IP is blocked with 403
  const altReg = await handleAccount(
    makeReq('https://example.test/api/auth-account', {
      method: 'POST',
      ip: sharedIp,
      body: {
        action: 'register',
        email: 'alt@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      },
    }),
    store,
  );
  assert.equal(altReg.status, 403);

  // 2) Same-IP invite farming is blocked with 403
  const mainRefRes = await handleReferrals(
    makeReq('https://example.test/api/referrals', { cookie: mainUser.cookie, ip: sharedIp }),
    store,
  );
  const { referral: mainRef } = await mainRefRes.json();

  const altUser = await seedAccount(store, {
    id: 'acc_alt_ip',
    email: 'alt2@example.com',
    discordId: '200002',
    username: 'altuser',
    globalName: 'Alt User',
  });
  const sameIpRef = await handleReferrals(
    makeReq('https://example.test/api/referrals', {
      method: 'POST',
      cookie: altUser.cookie,
      ip: sharedIp,
      body: {
        action: 'completeOnboarding',
        discoverySource: 'friend',
        inviteCode: mainRef.code,
      },
    }),
    store,
  );
  assert.equal(sameIpRef.status, 403);

  // 3) Duplicate-IP giveaway join is blocked with 403
  const staff = await seedAccount(store, {
    id: 'acc_staff_ip',
    email: 'staff2@example.com',
    discordId: '200003',
    username: 'staff2',
    globalName: 'Staff 2',
  });
  await store.setJson(`staff/${staff.acc.id}`, { accountId: staff.acc.id });

  // Configure both profiles
  await handleProfile(
    makeReq('https://example.test/api/profile', {
      method: 'POST',
      cookie: mainUser.cookie,
      body: { nickname: 'MainUser' },
    }),
    store,
  );
  await handleProfile(
    makeReq('https://example.test/api/profile', {
      method: 'POST',
      cookie: altUser.cookie,
      body: { nickname: 'AltUser' },
    }),
    store,
  );

  const created = await (
    await handleGiveaways(
      makeReq('https://example.test/api/giveaways', {
        method: 'POST',
        cookie: staff.cookie,
        body: {
          action: 'create',
          prize: 'Free Key',
          winnerCount: 1,
          drawAt: new Date(Date.now() + 86400_000).toISOString(),
          minInvites: 0,
        },
      }),
      store,
    )
  ).json();

  const firstJoin = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: mainUser.cookie,
      ip: sharedIp,
      body: { action: 'join', id: created.giveaway.id },
    }),
    store,
  );
  assert.equal(firstJoin.status, 200);

  const dupIpJoin = await handleGiveaways(
    makeReq('https://example.test/api/giveaways', {
      method: 'POST',
      cookie: altUser.cookie,
      ip: sharedIp,
      body: { action: 'join', id: created.giveaway.id },
    }),
    store,
  );
  assert.equal(dupIpJoin.status, 403);
});

test('Staff and above can pin a marketplace post above newer posts inside the same feed', async () => {
  const store = createMemoryStore();
  const seller = await seedAccount(store, {
    id: 'acc_pin_seller',
    email: 'pinseller@example.com',
    discordId: '300001',
    username: 'pinseller',
    globalName: 'Pin Seller',
  });
  const staff = await seedAccount(store, {
    id: 'acc_pin_staff',
    email: 'pinstaff@example.com',
    discordId: '300002',
    username: 'pinstaff',
    globalName: 'Pin Staff',
  });
  await store.setJson(`staff/${staff.acc.id}`, { accountId: staff.acc.id });

  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

  await handleMarketplace(
    makeReq('https://example.test/api/marketplace', {
      method: 'POST',
      cookie: seller.cookie,
      body: { action: 'saveStore', name: 'Pin Shop', description: 'Shop' },
    }),
    store,
  );

  const older = await (
    await handleMarketplace(
      makeReq('https://example.test/api/marketplace', {
        method: 'POST',
        cookie: seller.cookie,
        body: {
          action: 'savePost',
          name: 'Older Post',
          price: 100,
          stock: 5,
          description: 'First',
          banner: tinyPng,
          images: [],
          paymentMethods: [{ label: 'GCash', details: '09170000000', mode: 'details' }],
        },
      }),
      store,
    )
  ).json();

  await new Promise((r) => setTimeout(r, 15));

  const newer = await (
    await handleMarketplace(
      makeReq('https://example.test/api/marketplace', {
        method: 'POST',
        cookie: seller.cookie,
        body: {
          action: 'savePost',
          name: 'Newer Post',
          price: 200,
          stock: 5,
          description: 'Second',
          banner: tinyPng,
          images: [],
          paymentMethods: [{ label: 'GCash', details: '09170000000', mode: 'details' }],
        },
      }),
      store,
    )
  ).json();

  // Member cannot pin
  const memberPin = await handleMarketplace(
    makeReq('https://example.test/api/marketplace', {
      method: 'POST',
      cookie: seller.cookie,
      body: { action: 'pinPost', id: older.post.id, pinned: true },
    }),
    store,
  );
  assert.equal(memberPin.status, 403);

  // Staff pins the older post -> moves to index 0 above newer post
  const staffPin = await handleMarketplace(
    makeReq('https://example.test/api/marketplace', {
      method: 'POST',
      cookie: staff.cookie,
      body: { action: 'pinPost', id: older.post.id, pinned: true },
    }),
    store,
  );
  assert.equal(staffPin.status, 200);

  const feed = await (
    await handleMarketplace(makeReq('https://example.test/api/marketplace', { cookie: staff.cookie }), store)
  ).json();
  assert.equal(feed.canPin, true);
  assert.equal(feed.posts[0].id, older.post.id);
  assert.equal(feed.posts[0].pinned, true);
  assert.equal(feed.posts[1].id, newer.post.id);
});

test('Users get 1 free self-service HWID reset per 24h on their own active bound key', async () => {
  const store = createMemoryStore();
  const alice = await seedAccount(store, {
    id: 'acc_hwid_alice',
    email: 'hwidalice@example.com',
    discordId: '400001',
    username: 'hwidalice',
    globalName: 'HWID Alice',
  });
  const bob = await seedAccount(store, {
    id: 'acc_hwid_bob',
    email: 'hwidbob@example.com',
    discordId: '400002',
    username: 'hwidbob',
    globalName: 'HWID Bob',
  });

  const keyCode = 'RL-TEST-HWID-FREE-0001';
  await store.setJson(`keys/${keyCode}`, {
    key: keyCode,
    status: 'active',
    tier: 'pro',
    maxClones: 9,
    durationDays: 30,
    ownerAccountId: alice.acc.id,
    ownerDiscordId: alice.acc.discordId,
    redeemedAt: new Date().toISOString(),
    hwidBinding: { hardwareHash: 'a'.repeat(64), deviceLabel: 'Phone 1', boundAt: new Date().toISOString() },
    createdAt: new Date().toISOString(),
  });
  alice.acc.keyIds = [keyCode];
  await saveAccount(store, alice.acc);

  // Bob cannot reset Alice's key
  const bobTry = await handleMe(
    makeReq('https://example.test/api/me', {
      method: 'POST',
      cookie: bob.cookie,
      body: { action: 'resetOwnHwid', key: keyCode },
    }),
    store,
  );
  assert.equal(bobTry.status, 404);

  // Alice resets her own bound key -> succeeds & clears hwidBinding
  const firstReset = await handleMe(
    makeReq('https://example.test/api/me', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'resetOwnHwid', key: keyCode },
    }),
    store,
  );
  assert.equal(firstReset.status, 200);
  const firstData = await firstReset.json();
  assert.equal(firstData.resetHwidKey, keyCode);
  assert.equal(firstData.keys[0].hwidBound, false);
  assert.ok(firstData.keys[0].nextSelfHwidResetAt);

  // Re-bind to a second device immediately -> 2nd reset within 24h is blocked (429)
  const recAfter = await store.getJson(`keys/${keyCode}`);
  recAfter.hwidBinding = { hardwareHash: 'b'.repeat(64), deviceLabel: 'Phone 2', boundAt: new Date().toISOString() };
  await store.setJson(`keys/${keyCode}`, recAfter);

  const secondTooSoon = await handleMe(
    makeReq('https://example.test/api/me', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'resetOwnHwid', key: keyCode },
    }),
    store,
  );
  assert.equal(secondTooSoon.status, 429);

  // After 24h elapses, next daily free reset succeeds again
  recAfter.lastSelfHwidResetAt = new Date(Date.now() - 25 * 3600_000).toISOString();
  await store.setJson(`keys/${keyCode}`, recAfter);

  const nextDayReset = await handleMe(
    makeReq('https://example.test/api/me', {
      method: 'POST',
      cookie: alice.cookie,
      body: { action: 'resetOwnHwid', key: keyCode },
    }),
    store,
  );
  assert.equal(nextDayReset.status, 200);
  const nextDayData = await nextDayReset.json();
  assert.equal(nextDayData.keys[0].hwidBound, false);
});

test('App login supports resendCode and in-app Reset HWID key picker (1 reset per 24h)', async () => {
  const store = createMemoryStore();
  const acc = {
    id: 'acc_app_flow',
    email: 'appflow@example.com',
    emailHash: '0123456789abcdef',
    passwordHash: hashPassword('SecretPass123!'),
    emailVerified: true,
    discordId: '500001',
    discordUsername: 'appflow',
    discordGlobalName: 'App Flow',
    discordAvatar: '',
    keyIds: ['RL-APP-RESET-0001'],
    notifications: [],
    tokenVersion: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await saveAccount(store, acc);
  const { emailKeyHash } = await import('../netlify/functions/lib/crypto.mjs');
  await store.setJson(`email_index/${emailKeyHash(acc.email)}`, { accountId: acc.id });
  await store.setJson('keys/RL-APP-RESET-0001', {
    key: 'RL-APP-RESET-0001',
    status: 'active',
    tier: 'pro',
    maxClones: 9,
    durationDays: 30,
    ownerAccountId: acc.id,
    ownerDiscordId: acc.discordId,
    redeemedAt: new Date().toISOString(),
    hwidBinding: { hardwareHash: 'old_device_hash', deviceLabel: 'Old Cloud Phone', boundAt: new Date().toISOString() },
    createdAt: new Date().toISOString(),
  });

  // 1) startLogin sends first OTP
  const startRes = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: {
        action: 'startLogin',
        email: acc.email,
        password: 'SecretPass123!',
        deviceLabel: 'New Cloud Phone',
        hardwareHash: 'new_device_hash',
      },
    }),
    store,
  );
  assert.equal(startRes.status, 200);
  const { challengeId } = await startRes.json();

  // 2) Immediate resendCode hits 30s cooldown (429), then succeeds once cooldown elapses
  const tooFast = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: { action: 'resendCode', challengeId },
    }),
    store,
  );
  assert.equal(tooFast.status, 429);

  const otpRec = await store.getJson(`app_otp/${challengeId}`);
  otpRec.lastSentAt = Date.now() - 35_000;
  await store.setJson(`app_otp/${challengeId}`, otpRec);

  const resent = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: { action: 'resendCode', challengeId },
    }),
    store,
  );
  assert.equal(resent.status, 200);

  // Read the fresh code from account notifications
  const updatedAcc = await store.getJson(`accounts/${acc.id}`);
  const freshNotif = updatedAcc.notifications.find((n) => n.type === 'app_login_code' && !n.resolved);
  assert.ok(freshNotif?.loginCode);

  // 3) verifyCode returns key bound to Old Cloud Phone with canResetHwid=true
  const verified = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: {
        action: 'verifyCode',
        challengeId,
        code: freshNotif.loginCode,
        fingerprint: { hardwareHash: 'new_device_hash' },
      },
    }),
    store,
  );
  assert.equal(verified.status, 200);
  const verData = await verified.json();
  assert.equal(verData.keys.length, 1);
  assert.equal(verData.keys[0].selectable, false);
  assert.equal(verData.keys[0].canResetHwid, true);

  // 4) resetKeyHwid unlocks the key right inside the app picker!
  const resetRes = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: {
        action: 'resetKeyHwid',
        selectionToken: verData.selectionToken,
        keyId: verData.keys[0].keyId,
        hardwareHash: 'new_device_hash',
      },
    }),
    store,
  );
  assert.equal(resetRes.status, 200);
  const resetData = await resetRes.json();
  assert.equal(resetData.keys[0].selectable, true);
  assert.equal(resetData.keys[0].hwidBound, false);
  assert.equal(resetData.keys[0].canResetHwid, false);
  assert.ok(resetData.keys[0].nextSelfHwidResetAt);

  // 5) selectKey now succeeds on the newly unlocked key!
  const selRes = await handleAppAuth(
    makeReq('https://example.test/api/app-auth', {
      method: 'POST',
      body: {
        action: 'selectKey',
        selectionToken: verData.selectionToken,
        keyId: resetData.keys[0].keyId,
        hardwareHash: 'new_device_hash',
      },
    }),
    store,
  );
  assert.equal(selRes.status, 200);
  const selData = await selRes.json();
  assert.equal(selData.key, 'RL-APP-RESET-0001');
});
