/**
 * Compresses a local image file client-side (JPEG/WebP) so banners, QR codes,
 * and payment receipts upload quickly and stay well within API size limits.
 */
export function compressImageFile(
  file,
  { maxWidth = 960, maxHeight = 960, quality = 0.82, forceJpeg = false, backgroundColor = '#070C14' } = {},
) {
  return new Promise((resolve, reject) => {
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      reject(new Error('Please select a valid image file (PNG, JPG, or WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupt image file.'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxWidth / w, maxHeight / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const mime = !forceJpeg && file.type === 'image/png' && w <= 700 && h <= 700 ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mime, quality);
        resolve(dataUrl);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function currencySymbol(code) {
  const map = {
    PHP: '₱',
    USD: '$',
    EUR: '€',
    GBP: '£',
    SGD: 'S$',
    MYR: 'RM',
    IDR: 'Rp',
    THB: '฿',
    VND: '₫',
    INR: '₹',
    BRL: 'R$',
    JPY: '¥',
    KRW: '₩',
  };
  return map[String(code || 'USD').toUpperCase()] || `${code} `;
}
