import { describe, expect, it } from 'vitest';
import { heuristicCheckUrl, registrableDomain, verdictForScore } from '../src/services/urlChecker';

describe('verdictForScore', () => {
  it('maps score bands to verdicts (safe <30, suspicious 30-59, dangerous >=60)', () => {
    expect(verdictForScore(0)).toBe('safe');
    expect(verdictForScore(29)).toBe('safe');
    expect(verdictForScore(30)).toBe('suspicious');
    expect(verdictForScore(59)).toBe('suspicious');
    expect(verdictForScore(60)).toBe('dangerous');
    expect(verdictForScore(100)).toBe('dangerous');
  });
});

describe('registrableDomain', () => {
  it('extracts eTLD+1', () => {
    expect(registrableDomain('www.google.com')).toBe('google.com');
    expect(registrableDomain('login.jawwal-prize.win')).toBe('jawwal-prize.win');
    expect(registrableDomain('portal.jawwal.com.ps')).toBe('jawwal.com.ps');
  });
});

describe('heuristicCheckUrl', () => {
  it('flags a phishy brand-lookalike URL as dangerous', () => {
    const r = heuristicCheckUrl('https://jawwal-prize.win/claim');
    expect(r.verdict).toBe('dangerous');
    expect(r.score).toBeGreaterThanOrEqual(60);
    const codes = r.reasons.map((x) => x.code);
    expect(codes).toContain('BRAND_LOOKALIKE');
    expect(codes).toContain('SUSPICIOUS_TLD');
    expect(codes).toContain('SCAM_KEYWORDS');
  });

  it('rates https://www.google.com as safe', () => {
    const r = heuristicCheckUrl('https://www.google.com');
    expect(r.verdict).toBe('safe');
    expect(r.score).toBeLessThan(30);
  });

  it('does not flag official Palestinian brand domains as lookalikes', () => {
    const r = heuristicCheckUrl('https://www.jawwal.ps/offers');
    expect(r.reasons.map((x) => x.code)).not.toContain('BRAND_LOOKALIKE');
    expect(r.verdict).toBe('safe');
  });

  it('detects a Levenshtein lookalike (bankofpalestlne)', () => {
    const r = heuristicCheckUrl('https://bankofpalestlne.com/login');
    expect(r.reasons.map((x) => x.code)).toContain('BRAND_LOOKALIKE');
  });

  it('marks URL shorteners as at least suspicious', () => {
    const r = heuristicCheckUrl('https://bit.ly/3xYzAbC');
    expect(r.reasons.map((x) => x.code)).toContain('URL_SHORTENER');
    expect(['suspicious', 'dangerous']).toContain(r.verdict);
  });

  it('flags IP-literal hosts', () => {
    const r = heuristicCheckUrl('http://192.168.13.37/bank/login');
    expect(r.reasons.map((x) => x.code)).toContain('IP_LITERAL');
    expect(r.reasons.map((x) => x.code)).toContain('NO_HTTPS');
  });

  it('flags punycode domains', () => {
    const r = heuristicCheckUrl('https://xn--jwwal-hva.com/login');
    expect(r.reasons.map((x) => x.code)).toContain('PUNYCODE_DOMAIN');
  });

  it('flags @ credential trick', () => {
    const r = heuristicCheckUrl('https://bankofpalestine.com@evil-site.top/login');
    expect(r.reasons.map((x) => x.code)).toContain('AT_IN_URL');
  });

  it('provides bilingual reasons', () => {
    const r = heuristicCheckUrl('https://jawwal-prize.win/claim');
    for (const reason of r.reasons) {
      expect(reason.message.length).toBeGreaterThan(0);
      expect(reason.messageEn.length).toBeGreaterThan(0);
    }
  });
});

describe('malformed percent-encoding', () => {
  it('still checks a link with a stray % in it', () => {
    const r = heuristicCheckUrl('https://jawwal-prize.win/claim/%zz');
    expect(r.verdict).toBe('dangerous');
  });

  it('still reads the valid escapes around a bad one', () => {
    const r = heuristicCheckUrl(`https://example.com/%zz/${encodeURIComponent('جائزة')}`);
    expect(r.reasons.map((x) => x.code)).toContain('SCAM_KEYWORDS');
  });
});

describe('international brands and free hosting', () => {
  const codes = (url: string) => heuristicCheckUrl(url).reasons.map((r) => r.code);

  it.each([
    'https://facebook-login.blogspot.com/',
    'https://whatsapp.example.bid/',
    'https://www.roblox.com.pt/users/1/profile',
    'https://netfilx-app.vercel.app/',
    'https://paypal.com.secure-check.example/',
  ])('flags %s as using a brand name that is not its own', (url) => {
    expect(codes(url)).toContain('GLOBAL_BRAND_LOOKALIKE');
    expect(heuristicCheckUrl(url).verdict).not.toBe('safe');
  });

  it.each([
    'https://www.paypal.com/signin',
    'https://box.com/',
    'https://www.facebook.com/login',
    'https://login.microsoftonline.com/',
    'https://www.google.com.sa/',
    'https://google.ps/',
    'https://www.amazon.co.uk/',
    'https://cellect.ai/',
    'https://pineapple-recipes.com/',
  ])('leaves the genuine site %s alone', (url) => {
    expect(heuristicCheckUrl(url).verdict).toBe('safe');
  });

  it('finds a Palestinian brand in a free-hosted subdomain', () => {
    expect(codes('https://jawwal-prize.vercel.app/')).toContain('BRAND_LOOKALIKE');
  });

  it('flags an account appeal form on free hosting', () => {
    const r = heuristicCheckUrl('https://check-1234.pages.dev/help/contact/5678');
    expect(r.reasons.map((x) => x.code)).toEqual(['FREE_HOSTING', 'ACCOUNT_BAIT']);
    expect(r.verdict).toBe('suspicious');
  });

  it('does not flag a site only for being on free hosting', () => {
    expect(heuristicCheckUrl('https://aman.khudair.workers.dev/').verdict).toBe('safe');
    expect(heuristicCheckUrl('http://someone.github.io/portfolio').verdict).toBe('safe');
  });

  it('matches "win" and "won" only as whole words', () => {
    expect(codes('https://windows-help.example.com/')).not.toContain('SCAM_KEYWORDS');
    expect(codes('https://win-now.example.com/')).toContain('SCAM_KEYWORDS');
  });
});
