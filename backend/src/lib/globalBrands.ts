/**
 * International brands that phishing pages imitate, and the free hosting
 * services many of those pages are published on.
 */

/** Distinctive names: finding one anywhere inside a label is a signal. */
const DISTINCT_BRANDS = [
  'facebook', 'instagram', 'whatsapp', 'netflix', 'spotify', 'paypal',
  'microsoft', 'roblox', 'binance', 'coinbase', 'metamask', 'linkedin',
];

/** Everyday words or short names: only a whole word counts. */
const WORD_BRANDS = [
  'amazon', 'google', 'gmail', 'apple', 'icloud', 'booking', 'telegram',
  'tiktok', 'snapchat', 'outlook', 'aramex', 'dhl', 'fedex', 'usps',
];

/**
 * Domains the brands run themselves, subdomains included. Country sites are
 * listed one by one: `roblox.ly` and `roblox.com.pt` are phishing pages, so
 * "the brand name under any ending" is not proof of anything.
 */
const BRAND_DOMAINS = new Set([
  'facebook.com', 'facebook.net', 'instagram.com', 'cdninstagram.com', 'whatsapp.com', 'whatsapp.net',
  'netflix.com', 'netflix.net', 'spotify.com', 'spotify.design', 'paypal.com', 'paypal.me', 'paypalobjects.com',
  'microsoft.com', 'microsoftonline.com', 'microsoft.net', 'microsoft365.com', 'roblox.com',
  'binance.com', 'binance.us', 'coinbase.com', 'metamask.io', 'linkedin.com',
  'amazon.com', 'amazon.ae', 'amazon.sa', 'amazon.eg', 'amazon.co.uk', 'amazon.de', 'amazon.fr', 'amazon.it',
  'amazon.es', 'amazon.ca', 'amazon.in', 'amazon.co.jp', 'amazon.com.au', 'amazon.com.br', 'amazon.com.mx',
  'amazon.com.tr', 'amazon.nl', 'amazon.pl', 'amazon.se', 'amazon.dev', 'amazon.jobs', 'amazon.science',
  'google.com', 'google.dev',
  'gmail.com', 'apple.com', 'apple.news', 'icloud.com', 'booking.com', 'telegram.org', 'telegram.me',
  'tiktok.com', 'snapchat.com', 'outlook.com', 'aramex.com', 'dhl.com', 'dhl.de', 'fedex.com', 'usps.com',
]);

/** Services where anyone can publish a page under a free subdomain. */
const FREE_HOSTS = [
  'blogspot.com', 'vercel.app', 'netlify.app', 'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'r2.dev',
  'web.app', 'firebaseapp.com', 'herokuapp.com', 'onrender.com', 'gitbook.io', 'weebly.com', 'wixsite.com',
  'wordpress.com', 'glitch.me', 'surge.sh', 'webflow.io', 'framer.app', 'framer.website', 'replit.app', 'repl.co',
];

/** Google runs its search page under nearly every country ending. */
const GOOGLE_COUNTRY = /(^|\.)google\.((com?)\.)?[a-z]{2}$/;

/** The free hosting service a page is published on, or null. */
export function freeHostOf(hostname: string): string | null {
  return FREE_HOSTS.find((h) => hostname.endsWith(`.${h}`)) ?? null;
}

export function isGlobalBrandDomain(hostname: string): boolean {
  const labels = hostname.split('.');
  return GOOGLE_COUNTRY.test(hostname) || labels.some((_, i) => BRAND_DOMAINS.has(labels.slice(i).join('.')));
}

/** One added, missing or changed letter, or two neighbours swapped. */
function oneSlipApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/**
 * The international brand a hostname imitates, or null. Looks at every part
 * of the name, since the brand is often in the subdomain:
 * `facebook-login.blogspot.com`, `whatsapp.example.bid`.
 */
export function matchGlobalBrand(hostname: string): string | null {
  if (isGlobalBrandDomain(hostname)) return null;
  const host = freeHostOf(hostname);
  const own = host ? hostname.slice(0, -host.length - 1) : hostname;
  const labels = own.split('.');
  const words = labels.flatMap((l) => l.split(/[-_]/)).filter(Boolean);
  return (
    DISTINCT_BRANDS.find((b) => labels.some((l) => l.includes(b))) ??
    WORD_BRANDS.find((b) => words.includes(b)) ??
    DISTINCT_BRANDS.find((b) => b.length >= 7 && words.some((w) => oneSlipApart(w, b))) ??
    null
  );
}
