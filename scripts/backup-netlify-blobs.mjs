import fs from 'node:fs';
import path from 'node:path';
import { getStore } from '@netlify/blobs';

const SITE_ID = process.env.NETLIFY_SITE_ID || 'ce7dd3b2-95d2-4690-b421-55499d84318e';
const STORE_NAME = process.env.NETLIFY_STORE_NAME || 'delta-cloner-licenses';
const TOKEN = (process.env.NETLIFY_TOKEN || process.argv[2] || '').trim();
const OUT_FILE = process.env.BACKUP_OUT || path.resolve('backup-netlify-blobs.json');

if (!TOKEN) {
  console.error('Usage: NETLIFY_TOKEN=<your_token> node scripts/backup-netlify-blobs.mjs');
  process.exit(1);
}

const store = getStore({
  name: STORE_NAME,
  siteID: SITE_ID,
  token: TOKEN,
  consistency: 'strong',
});

console.log(`Listing blobs in "${STORE_NAME}" (site ${SITE_ID})...`);
const allBlobs = [];
let cursor;
do {
  const page = await store.list({ cursor });
  if (Array.isArray(page.blobs)) allBlobs.push(...page.blobs);
  cursor = page.cursor;
} while (cursor);

console.log(`Found ${allBlobs.length} blobs. Downloading...`);
const data = {};
let done = 0;
for (const entry of allBlobs) {
  const raw = await store.get(entry.key, { type: 'text' });
  try {
    data[entry.key] = JSON.parse(raw);
  } catch {
    data[entry.key] = raw;
  }
  done++;
  if (done % 25 === 0 || done === allBlobs.length) {
    console.log(`  ${done}/${allBlobs.length}`);
  }
}

const out = {
  exportedAt: new Date().toISOString(),
  siteID: SITE_ID,
  storeName: STORE_NAME,
  count: allBlobs.length,
  data,
};
fs.writeFileSync(OUT_FILE, JSON.stringify(out, null, 2), 'utf8');
console.log(`Saved full backup (${allBlobs.length} entries) to ${OUT_FILE}`);
