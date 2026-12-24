import { sha256Hex } from './crypto.mjs';

// Match existing store IDs. The same identity also represents a buyer or midman.
export function storeIdFor(session) {
  if (!session) return null;
  const identity = session.accountId ? 'account/' + session.accountId : 'discord/' + session.discordId;
  return sha256Hex('marketplace/' + identity).slice(0, 32);
}
