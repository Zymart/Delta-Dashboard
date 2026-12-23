import fs from 'node:fs';
import path from 'node:path';

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const TABLE = (process.env.SUPABASE_KV_TABLE || 'relife_kv').trim();
const IN_FILE = process.env.BACKUP_IN || path.resolve('backup-netlify-blobs.json');

if (!SB_URL || !SB_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY first.');
  process.exit(1);
}
if (!fs.existsSync(IN_FILE)) {
  console.error(`Backup file not found: ${IN_FILE}`);
  process.exit(1);
}

const parsed = JSON.parse(fs.readFileSync(IN_FILE, 'utf8'));
const entries = Object.entries(parsed.data || {});
console.log(`Importing ${entries.length} entries into Supabase table "${TABLE}"...`);

const endpoint = `${SB_URL}/rest/v1/${encodeURIComponent(TABLE)}`;
const BATCH = 40;
for (let i = 0; i < entries.length; i += BATCH) {
  const chunk = entries.slice(i, i + BATCH).map(([key, value]) => ({
    key,
    value,
    updated_at: new Date().toISOString(),
  }));
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: SB_KEY,
      authorization: `Bearer ${SB_KEY}`,
      'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(chunk),
  });
  if (!res.ok) {
    throw new Error(`Batch ${i}-${i + chunk.length} failed (${res.status}): ${await res.text()}`);
  }
  console.log(`  Imported ${Math.min(i + BATCH, entries.length)}/${entries.length}`);
}

console.log('Done! All entries imported into Supabase.');
