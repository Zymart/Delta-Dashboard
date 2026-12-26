import assert from 'node:assert/strict';
import test from 'node:test';
import { handleAdmin } from '../netlify/functions/admin.mjs';
import { signSession } from '../netlify/functions/lib/crypto.mjs';
import {
  apkUrl, compareVersions, fetchGithubRelease, liveRelease, parseRelease, releaseForPush,
} from '../netlify/functions/lib/releases.mjs';
import { createMemoryStore, getSessionSecret } from '../netlify/functions/lib/store.mjs';

function published(version, notes = 'Improved startup.') {
  return {
    tag_name: 'latest', draft: false, prerelease: false,
    name: 'ReLife v' + version,
    body: `## ReLife Update — v${version}\r\n- ${notes}`,
    assets: [{ name: 'DeltaCloner.apk', state: 'uploaded', browser_download_url: apkUrl, size: 54600000 }],
  };
}

test('only a matching, published Rejoiner APK can be imported', () => {
  const release = published('1.0.160');
  assert.deepEqual(parseRelease(release), {
    version: '1.0.160', notes: '## ReLife Update — v1.0.160\n- Improved startup.', url: apkUrl,
  });
  for (const change of [
    { draft: true }, { prerelease: true }, { tag_name: 'unpublished' },
    { name: 'ReLife Mobile v1.2.0' }, { name: 'ReLife v1.0.160-beta' },
    { body: '## ReLife Update — v1.0.159\nStale notes' }, { body: '' }, { assets: [] },
  ]) assert.equal(parseRelease({ ...release, ...change }), null);
  for (const asset of [
    { name: 'ReLife-Mobile.apk' }, { state: 'starter' }, { size: 0 },
    { browser_download_url: 'https://example.test/DeltaCloner.apk' },
  ]) assert.equal(parseRelease({ ...release, assets: [{ ...release.assets[0], ...asset }] }), null);
  assert.ok(compareVersions('1.0.160', '1.0.99') > 0);
  assert.ok(compareVersions('1.0.160', '1.1.0') < 0);
  assert.equal(compareVersions('1.0.160', '1.0.160+161'), 0);
});

test('concurrent checks share a snapshot, refresh bypasses cache and outages never appear fresh', async (t) => {
  let current = published('1.0.159');
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    current ? Response.json(current) : new Response(null, { status: 503 }));
  const [a, b] = await Promise.all([fetchGithubRelease(true), fetchGithubRelease(true)]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[0], 'https://api.github.com/repos/Zymart/Rejoiner-App/releases/tags/latest');
  assert.equal(fetch.mock.calls[0].arguments[1].cache, 'no-store');
  assert.equal(a.version, '1.0.159');
  assert.deepEqual(a, b);
  current = published('1.0.160');
  assert.equal((await fetchGithubRelease()).version, '1.0.159');
  assert.equal((await fetchGithubRelease(true)).version, '1.0.160');
  current = null;
  assert.equal(await fetchGithubRelease(true), null);
  assert.equal(await fetchGithubRelease(), null);
});

test('saved rollouts and manual APKs do not inherit notes from a different release', () => {
  const next = parseRelease(published('1.0.160'));
  const saved = { latestAppVersion: '1.0.159', updateNotes: '' };
  assert.deepEqual(liveRelease(saved, next), saved);
  assert.equal(liveRelease({}, next).updateNotes, next.notes);
  assert.equal(liveRelease({ ...saved, updateNotes: 'My notes' }, next).updateNotes, 'My notes');
  const manual = { version: '1.0.161', url: 'https://example.test/custom.apk', notes: 'Owner notes' };
  assert.deepEqual(releaseForPush(saved, null, manual), {
    latestAppVersion: manual.version, updateNotes: manual.notes, clonerApkUrl: manual.url,
  });
  assert.ok(releaseForPush(saved, null, { ...manual, url: 'javascript:alert(1)' }).error);
  assert.ok(releaseForPush(saved, null, { ...manual, version: '1.0.99' }).error);
  assert.ok(releaseForPush(saved, next, { ...manual, notes: next.notes }).error);
});

test('owner refresh is read-only, loads corrected notes and blocks a stale push without notifying devices', async (t) => {
  let current = published('1.0.160');
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    current ? Response.json(current) : new Response(null, { status: 503 }));
  const store = createMemoryStore();
  const original = {
    latestAppVersion: '1.0.159', updateNotes: 'Older notes', updateEpoch: 3,
    extraOwnerDiscordIds: ['test-owner'], announcement: 'Keep this',
  };
  await store.setJson('meta/global_config', original);
  async function admin(body, expected = 200, discordId = 'test-owner') {
    const session = signSession({ discordId, exp: Date.now() + 60_000 }, getSessionSecret());
    const req = new Request('https://example.test/api/admin?refresh=1', {
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
      headers: { cookie: 'delta_session=' + session, 'content-type': 'application/json' },
    });
    const res = await handleAdmin(req, store);
    assert.equal(res.status, expected);
    return res.json();
  }
  await admin(null, 403, 'ordinary-member');
  assert.equal(fetch.mock.callCount(), 0);
  const preview = await admin();
  assert.equal(preview.githubLatestVersion, '1.0.160');
  assert.equal(preview.githubApkUrl, apkUrl);
  assert.equal(preview.hasNewerGithubVersion, true);
  assert.equal(preview.canLoadGithubRelease, true);
  current = published('1.0.160', 'Corrected changelog.');
  assert.match((await admin()).githubLatestNotes, /Corrected changelog/);
  current = published('1.0.158');
  assert.equal((await admin()).canLoadGithubRelease, false);
  await admin({ action: 'updateConfig', latestAppVersion: '1.0.158' }, 409);
  current = null;
  assert.equal((await admin()).githubLatestVersion, '');
  await admin({ action: 'pushUpdateAll' }, 409);
  current = published('1.0.161', 'New notes');
  await admin({
    action: 'pushUpdateAll', latestAppVersion: preview.githubLatestVersion,
    updateNotes: preview.githubLatestNotes, clonerApkUrl: preview.githubApkUrl,
  }, 409);
  assert.deepEqual(await store.getJson('meta/global_config'), original);
  assert.deepEqual(await store.listJson('bot/outbox/'), []);
  const { config } = await admin({ action: 'pushUpdateAll' });
  assert.equal(config.latestAppVersion, '1.0.161');
  assert.equal(config.updateEpoch, 4);
  assert.equal(config.announcement, 'Keep this');
  assert.match(config.updateNotes, /New notes/);
  const [event] = await store.listJson('bot/outbox/');
  assert.equal(event.version, config.latestAppVersion);
  assert.equal(event.notes, config.updateNotes);
  const again = await admin();
  assert.equal(again.hasNewerGithubVersion, false);
  assert.equal(again.canLoadGithubRelease, true);
});
