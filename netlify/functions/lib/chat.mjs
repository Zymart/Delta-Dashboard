// Resolve mentions from this transaction, never from a directory search or
// client-provided recipient IDs. Mentions can't grant access to the chat.
export function chatTargets(deal, actor, profiles) {
  const targets = [];
  const handles = new Set(['buyer', 'seller', 'midman', 'owner', 'staff', 'everyone', 'here']);
  for (const role of ['buyer', 'seller', 'midman']) {
    const person = deal[role];
    if (!person?.id || person.id === actor.id || person.id === 'official_store') continue;
    const profile = profiles?.get(person.id);
    const username = String(person.username || '').toLowerCase();
    const handle = /^[a-z0-9_][a-z0-9_.]{0,31}$/.test(username) && !handles.has(username)
      ? username
      : role;
    handles.add(handle);
    targets.push({
      role,
      handle,
      id: person.id,
      name: profile?.nickname || person.name || role,
      ...(profile?.avatar ? { avatar: profile.avatar } : {}),
    });
  }
  // Role mentions reach only people who already have this deal in their inbox.
  if (deal.kind === 'store_order' && !actor.canManageOrders) {
    targets.push({ role: 'staff', handle: 'staff', name: 'Store staff' });
  }
  if (!actor.owner) targets.push({ role: 'owner', handle: 'owner', name: 'ReLife owner' });
  return targets;
}

export function resolveMentions(text, targets) {
  const names = new Map();
  for (const target of targets) {
    names.set(target.handle, target);
    names.set(target.role, target);
  }
  const mentions = [];
  // Skip email addresses and URL segments. Offsets use the same UTF-16 indices
  // as JS slice(), even when a message includes emoji or multilingual text.
  for (const match of text.matchAll(/(^|[\s(,;:!?])@([\p{L}\p{N}_.-]+)/gu)) {
    const handle = match[2].replace(/\.+$/, '').toLowerCase();
    const target = names.get(handle);
    if (!target || text[match.index + match[0].length] === '@') continue;
    const start = match.index + match[1].length;
    mentions.push({
      start,
      end: start + handle.length + 1,
      ...(target.id ? { id: target.id } : { role: target.role }),
    });
  }
  return mentions;
}

export function addressedTo(mention, actor) {
  if (mention.id) return mention.id === actor.id;
  if (mention.role === 'owner') return actor.owner;
  return mention.role === 'staff' && actor.canManageOrders;
}

export function latestAttention(deal, actor) {
  const byMe = new Set(deal.messages.filter((m) => m.author === actor.id).map((m) => m.id));
  for (let i = deal.messages.length - 1; i >= 0; i--) {
    const message = deal.messages[i];
    if (message.author === actor.id) continue;
    if (message.mentions?.some((mention) => addressedTo(mention, actor))) {
      return { type: 'mention', at: message.createdAt };
    }
    if (message.replyTo && byMe.has(message.replyTo)) return { type: 'reply', at: message.createdAt };
  }
}
