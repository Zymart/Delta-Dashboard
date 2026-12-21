import crypto from 'node:crypto';

export function randomCode(bytes = 6) {
  return crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

export function generateLicenseKey() {
  const raw = randomCode(6); // 12 hex chars
  return `DC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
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
