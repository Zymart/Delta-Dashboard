import { getGlobalConfig, getLicenseStore } from './lib/store.mjs';
import { verifyLicenseActivation } from './lib/license-core.mjs';
import { json } from './lib/http.mjs';

export default async (req) => {
  if (req.method !== 'POST') {
    return json({ valid: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return json({ valid: false, code: 'INVALID_JSON', message: 'Malformed request body.' }, 400);
  }

  const store = getLicenseStore();
  const config = await getGlobalConfig(store);
  const privateKeyRaw = process.env.LICENSE_PRIVATE_KEY || '';
  const { statusCode, payload } = await verifyLicenseActivation({
    store,
    body,
    privateKeyRaw,
    deltaDriveUrl: config.deltaDriveUrl || '',
    globalConfig: config,
  });

  return json(payload, statusCode);
};
