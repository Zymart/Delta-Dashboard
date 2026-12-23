import fs from 'node:fs';
import path from 'node:path';

const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
const REDIS_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
const PREFIX = (process.env.KV_KEY_PREFIX || 'relife:').trim();
const IN_FILE = process.env.BACKUP_IN || path.resolve('backup-netlify-blobs.json');

if (!REDIS_URL || !REDIS_TOKEN) {
  console.error('Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL / KV_REST_API_TOKEN).');
  process.exit(1);
}
if (!fs.existsSync(IN_FILE)) {
  console.error(`Backup file not found: ${IN_FILE}`);
  process.exit(1);
}

const parsed = JSON.parse(fs.readFileSync(IN_FILE, 'utf8'));
const entries = Object.entries(parsed.data || {});
console.log(`Importing ${entries.length} entries into Upstash Redis (prefix "${PREFIX}")...`);

const BATCH = 25;
for (let i = 0; i < entries.length; i += BATCH) {
  const cmds = entries.slice(i, i + BATCH).map(([key, value]) => ['SET', `${PREFIX}${key}`, JSON.stringify(value)]);
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${REDIS_TOKEN}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(cmds),
  });
  if (!res.ok) {
    throw new Error(`Batch ${i}-${i + cmds.length} failed (${res.status}): ${await res.text()}`);
  }
  const results = await res.json();
  const failed = Array.isArray(results) ? results.find((r) => r?.error) : null;
  if (failed) throw new Error(`Pipeline error: ${failed.error}`);
  console.log(`  Imported ${Math.min(i + BATCH, entries.length)}/${entries.length}`);
}

console.log('Done! All entries imported into Upstash Redis.');
