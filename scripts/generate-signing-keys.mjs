import { generateKeyPairSync } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  publicKeyEncoding: { type: 'spki', format: 'der' },
  privateKeyEncoding: { type: 'pkcs8', format: 'der' },
});

console.log('=== PUT THIS IN NETLIFY ENV VAR: LICENSE_PRIVATE_KEY ===');
console.log(privateKey.toString('base64'));
console.log('');
console.log('=== PINNED PUBLIC KEY FOR ANDROID APK (LicenseManager.kt) ===');
console.log(publicKey.toString('base64'));
