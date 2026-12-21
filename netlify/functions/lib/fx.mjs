// Server-side FX conversion to USD with live rate caching + safe static fallback table.
export const SUPPORTED_CURRENCIES = [
  { code: 'PHP', symbol: '₱', label: 'PHP (Philippine Peso)' },
  { code: 'USD', symbol: '$', label: 'USD (US Dollar)' },
  { code: 'EUR', symbol: '€', label: 'EUR (Euro)' },
  { code: 'GBP', symbol: '£', label: 'GBP (British Pound)' },
  { code: 'SGD', symbol: 'S$', label: 'SGD (Singapore Dollar)' },
  { code: 'MYR', symbol: 'RM', label: 'MYR (Malaysian Ringgit)' },
  { code: 'IDR', symbol: 'Rp', label: 'IDR (Indonesian Rupiah)' },
  { code: 'THB', symbol: '฿', label: 'THB (Thai Baht)' },
  { code: 'VND', symbol: '₫', label: 'VND (Vietnamese Dong)' },
  { code: 'INR', symbol: '₹', label: 'INR (Indian Rupee)' },
  { code: 'BRL', symbol: 'R$', label: 'BRL (Brazilian Real)' },
  { code: 'JPY', symbol: '¥', label: 'JPY (Japanese Yen)' },
  { code: 'KRW', symbol: '₩', label: 'KRW (South Korean Won)' },
];

const FALLBACK_PER_USD = {
  USD: 1,
  PHP: 58.0,
  EUR: 0.92,
  GBP: 0.79,
  SGD: 1.35,
  MYR: 4.45,
  IDR: 16200,
  THB: 35.0,
  VND: 25400,
  INR: 85.0,
  BRL: 6.0,
  JPY: 155.0,
  KRW: 1430.0,
};

let _ratesCache = { rates: FALLBACK_PER_USD, fetchedAt: 0 };

export async function getUsdRates() {
  const now = Date.now();
  if (now - _ratesCache.fetchedAt < 6 * 60 * 60 * 1000 && _ratesCache.fetchedAt > 0) {
    return _ratesCache.rates;
  }
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      headers: { 'user-agent': 'ReLife-Store' },
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.rates && typeof json.rates === 'object') {
        _ratesCache = { rates: { ...FALLBACK_PER_USD, ...json.rates, USD: 1 }, fetchedAt: now };
        return _ratesCache.rates;
      }
    }
  } catch {
    // Fallback to static table safely
  }
  return _ratesCache.rates;
}

export async function convertToUsd(amount, currencyCode) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const code = String(currencyCode || 'USD').toUpperCase();
  if (code === 'USD') return Math.round(num * 100) / 100;
  const rates = await getUsdRates();
  const rate = Number(rates[code] || FALLBACK_PER_USD[code] || 1);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round((num / rate) * 100) / 100;
}

export function currencySymbol(code) {
  const c = String(code || 'USD').toUpperCase();
  return SUPPORTED_CURRENCIES.find((x) => x.code === c)?.symbol || `${c} `;
}
