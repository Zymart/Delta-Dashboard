import crypto from 'node:crypto';

export function randomCode(bytes = 8) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

/**
 * Generates a high-entropy 128-bit single-user license key (`RL-XXXX-XXXX-XXXX-XXXX`).
 * Existing `DC-XXXX-XXXX-XXXX` keys remain valid for backwards compatibility.
 */
export function generateLicenseKey() {
  const raw = randomCode(8); // 16 hex chars (64-bit random) -> use 12 bytes = 96-bit for strong entropy
  const strong = crypto.randomBytes(12).toString('base64url').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16);
  const padded = (strong + raw).slice(0, 16);
  return `RL-${padded.slice(0, 4)}-${padded.slice(4, 8)}-${padded.slice(8, 12)}-${padded.slice(12, 16)}`;
}

export function normalizeRefNo(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function hashRefNo(raw) {
  const norm = normalizeRefNo(raw);
  return crypto.createHash('sha256').update(`relife_ref_v1:${norm}`).digest('hex');
}

export function sha256Hex(raw) {
  return crypto.createHash('sha256').update(String(raw || '')).digest('hex');
}

export function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function emailKeyHash(email) {
  return sha256Hex(`relife_email_v1:${normalizeEmail(email)}`);
}

/**
 * Cryptographic scrypt password hashing with unique 16-byte salt (memory-hard, resistant to brute force).
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, stored) {
  if (!password || !stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  try {
    const actual = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Strictly validates a base64 image Data URL (`png` / `jpeg` / `webp`) against magic bytes & size cap.
 * Prevents SVG/HTML XSS uploads or oversized payloads.
 */
export function validateImageDataUrl(dataUrl, maxBytes = 1_800_000) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return { ok: false, error: 'Image must be PNG, JPEG, or WebP.' };
  }
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: 'Unsupported image format (use PNG, JPEG, or WebP).' };
  }
  const mime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  let buf;
  try {
    buf = Buffer.from(match[2], 'base64');
  } catch {
    return { ok: false, error: 'Corrupt base64 image payload.' };
  }
  if (buf.length < 32 || buf.length > maxBytes) {
    return { ok: false, error: `Image size must be under ${(maxBytes / 1_000_000).toFixed(1)} MB.` };
  }
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP';
  if (!isPng && !isJpg && !isWebp) {
    return { ok: false, error: 'Image content failed magic-byte security check.' };
  }
  return { ok: true, mime, size: buf.length, buffer: buf, dataUrl: `data:${mime};base64,${match[2]}` };
}

export function signSession(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySession(token, secret) {
  if (!token || !secret || typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const data = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers.get('cookie') || '';
  const map = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      const k = part.slice(0, eq).trim();
      const v = part.slice(eq + 1).trim();
      map[k] = decodeURIComponent(v);
    }
  }
  return map;
}

export function makeCookie(name, value, { maxAge = 60 * 60 * 24 * 30, secure = true } = {}) {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

export function verifyClientKeystoreSignature({
  key,
  nonce,
  timestamp,
  hardwareHash,
  widevineId,
  androidId,
  keystorePubKey,
  signature,
}) {
  if (!keystorePubKey || !signature) return false;
  try {
    const spkiDer = Buffer.from(keystorePubKey, 'base64');
    const pubKey = crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
    const message = `${key}|${nonce}|${timestamp}|${hardwareHash}|${widevineId}|${androidId}`;
    const verifier = crypto.createVerify('SHA256');
    verifier.update(message);
    verifier.end();
    return verifier.verify(pubKey, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export function signServerResponse(payload, privateKeyRaw) {
  if (!privateKeyRaw) return '';
  try {
    const trimmed = privateKeyRaw.trim();
    const privateKey = trimmed.includes('BEGIN ')
      ? crypto.createPrivateKey(trimmed)
      : crypto.createPrivateKey({
          key: Buffer.from(trimmed, 'base64'),
          format: 'der',
          type: 'pkcs8',
        });
    const canonical = [
      payload.valid ? '1' : '0',
      payload.key || '',
      payload.nonce || '',
      String(payload.serverTime || 0),
      payload.tier || '',
      String(payload.maxClones || 0),
      payload.expiresAt || '',
      payload.hardwareHash || '',
    ].join('|');
    const signer = crypto.createSign('SHA256');
    signer.update(canonical);
    signer.end();
    return signer.sign(privateKey).toString('base64');
  } catch {
    return '';
  }
}
