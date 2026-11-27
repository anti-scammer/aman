import { env, exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from './helpers';

const APK = new TextEncoder().encode('PK\u0003\u0004 fake apk body for tests, 0123456789');
const KEY = 'android/aman-1.2.3.apk';

function download(init: RequestInit = {}) {
  return exports.default.fetch('http://aman.test/download/aman.apk', init);
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function publish(overrides: Record<string, unknown> = {}) {
  await env.DOWNLOADS.put(KEY, APK);
  const latest = {
    version: '1.2.3',
    key: KEY,
    size: APK.byteLength,
    sha256: await sha256(APK),
    publishedAt: '2026-11-27T08:00:00.000Z',
    ...overrides,
  };
  await env.DOWNLOADS.put('android/latest.json', JSON.stringify(latest));
  return latest;
}

beforeEach(async () => {
  const listed = await env.DOWNLOADS.list({ prefix: 'android/' });
  for (const o of listed.objects) await env.DOWNLOADS.delete(o.key);
});

describe('before anything is published', () => {
  it('reports that no build is available', async () => {
    const res = await api('/app/android');
    expect(res.status).toBe(404);
    expect(((await res.json()) as any).error.code).toBe('APP_NOT_AVAILABLE');
  });

  it('answers the download URL with a plain 404', async () => {
    expect((await download()).status).toBe(404);
  });
});

describe('GET /api/app/android', () => {
  it('describes the latest build without exposing the bucket key', async () => {
    const latest = await publish();
    const res = await api('/app/android');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      version: '1.2.3',
      size: APK.byteLength,
      sha256: latest.sha256,
      publishedAt: latest.publishedAt,
      url: '/download/aman.apk',
    });
  });

  it('treats a malformed pointer as nothing published', async () => {
    await publish({ sha256: 'not-a-hash' });
    expect((await api('/app/android')).status).toBe(404);
  });

  it('refuses a pointer outside the android/ prefix', async () => {
    await publish({ key: 'secrets/other.apk' });
    expect((await api('/app/android')).status).toBe(404);
  });
});

describe('GET /download/aman.apk', () => {
  it('serves the APK as an attachment named after its version', async () => {
    await publish();
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/vnd.android.package-archive');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="aman-1.2.3.apk"');
    expect(res.headers.get('content-length')).toBe(String(APK.byteLength));
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(APK);
  });

  it('resumes a dropped download with a Range request', async () => {
    await publish();
    const res = await download({ headers: { range: 'bytes=10-19' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 10-19/${APK.byteLength}`);
    expect(res.headers.get('content-length')).toBe('10');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(APK.slice(10, 20));
  });

  it('answers HEAD with the headers and no body', async () => {
    await publish();
    const res = await download({ method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe(String(APK.byteLength));
    expect((await res.arrayBuffer()).byteLength).toBe(0);
  });

  it('answers a matching If-None-Match with 304', async () => {
    await publish();
    const etag = (await download()).headers.get('etag')!;
    const res = await download({ headers: { 'if-none-match': etag } });
    expect(res.status).toBe(304);
  });

  it('is a 503, not a broken file, when the pointer names a missing APK', async () => {
    await publish();
    await env.DOWNLOADS.delete(KEY);
    expect((await download()).status).toBe(503);
  });
});
