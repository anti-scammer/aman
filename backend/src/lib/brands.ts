/**
 * Palestinian brands commonly impersonated by scammers, shared between the
 * URL checker (domain lookalikes) and the social-account checker (handle
 * impersonation). Extracted from urlChecker so the logic isn't duplicated.
 */
import { levenshtein } from './levenshtein';

/** Palestinian brands commonly impersonated by phishers. */
export const PROTECTED_BRANDS = [
  'jawwalpay',
  'jawwal',
  'ooredoo',
  'paltel',
  'bankofpalestine',
  'palpay',
  'reflect',
  'bop',
];

export const BRAND_LABEL_AR: Record<string, string> = {
  jawwal: 'جوال',
  jawwalpay: 'جوال باي',
  ooredoo: 'أوريدو',
  paltel: 'بالتل',
  bankofpalestine: 'بنك فلسطين',
  palpay: 'بال باي',
  reflect: 'ريفلكت',
  bop: 'بنك فلسطين (BoP)',
};

/** Official domains — never flagged as lookalikes. */
export const OFFICIAL_DOMAINS = new Set([
  'jawwal.ps',
  'jawwal.com',
  'ooredoo.ps',
  'ooredoo.com',
  'paltel.ps',
  'paltel.net',
  'bankofpalestine.com',
  'bop.ps',
  'palpay.ps',
  'palpay.com',
  'jawwalpay.ps',
  'reflect.ps',
]);

/**
 * Does `label` (a domain label or a social-handle token) impersonate one of
 * the protected brands? Substring match or a Levenshtein distance of up to 2
 * (short brands must appear as a whole word), also tried with separators/digits
 * stripped (catches `jawwa1`, `jaw-wal`, `jawwal2026`).
 * Returns the matched brand or null.
 */
export function matchBrandImpersonation(label: string): string | null {
  const lower = label.toLowerCase();
  const labelNoSep = lower.replace(/[-_.0-9]/g, '');
  const words = lower.split(/[-_.]/);
  for (const brand of PROTECTED_BRANDS) {
    // "bop" is one letter from "box", "bot" and "top", so it must be a word.
    if (brand.length <= 4) {
      if (words.some((w) => w.replace(/[0-9]/g, '') === brand)) return brand;
      continue;
    }
    const matched =
      lower.includes(brand) ||
      levenshtein(lower, brand) <= (brand === 'reflect' ? 1 : 2) || // an everyday word: "cellect" is 2 away
     
      (labelNoSep !== lower && labelNoSep.length > 0 && levenshtein(labelNoSep, brand) <= 1);
    if (matched) return brand;
  }
  return null;
}
