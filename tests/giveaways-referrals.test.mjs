import test from 'node:test';
import assert from 'node:assert/strict';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import { storeIdFor } from '../netlify/functions/lib/identity.mjs';
import { createMemoryStore, getSessionSecret, saveAccount } from '../netlify/functions/lib/store.mjs';
import { handleMe } from '../netlify/functions/me.mjs';
import { handleProfile } from '../netlify/functions/profile.mjs';
import { handleReferrals } from '../netlify/functions/referrals.mjs';
import { handleGiveaways } from '../netlify/functions/giveaways.mjs';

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

function makeReq(url, { method = 'GET', cookie = '', body = null } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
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
});
