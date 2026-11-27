/**
 * The Android app, downloadable from the site itself.
 *
 * The APK is about 55 MB, over the 25 MiB limit for a static asset, so it
 * lives in R2. Each release uploads a versioned file and then rewrites
 * android/latest.json to point at it (see .github/workflows/release.yml).
 * Older APKs stay in the bucket, so rolling back is an edit to that one file.
 *
 *   GET /api/app/android      what the latest build is, for the download page
 *   GET /download/aman.apk    the file itself
 */
import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../middleware/errorHandler';

const LATEST_KEY = 'android/latest.json';
const APK_TYPE = 'application/vnd.android.package-archive';

const latestSchema = z.object({
  version: z.string().min(1),
  /** Object key of the APK in the bucket, e.g. android/aman-1.0.1.apk */
  key: z.string().startsWith('android/').endsWith('.apk'),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  publishedAt: z.string().datetime(),
});

export type LatestAndroid = z.infer<typeof latestSchema>;

/** The current release, or null when nothing has been published yet. */
async function latest(): Promise<LatestAndroid | null> {
  const obj = await env.DOWNLOADS.get(LATEST_KEY);
  if (!obj) return null;
  const parsed = latestSchema.safeParse(await obj.json());
  if (!parsed.success) {
    // A broken pointer is our mistake, not the visitor's; say so in the logs.
    console.error('android/latest.json is malformed', parsed.error.issues);
    return null;
  }
  return parsed.data;
}

export const appInfoRouter = new Hono();

appInfoRouter.get('/android', async (c) => {
  const info = await latest();
  if (!info) {
    throw new ApiError(404, 'APP_NOT_AVAILABLE', 'No Android build has been published yet');
  }
  const { key: _key, ...publicInfo } = info;
  c.header('cache-control', 'public, max-age=60');
  return c.json({ ...publicInfo, url: '/download/aman.apk' });
});

export const downloadRouter = new Hono();

downloadRouter.on(['GET', 'HEAD'], '/aman.apk', async (c) => {
  const info = await latest();
  if (!info) {
    return c.text('The Android app has not been published yet.', 404);
  }

  // Passing the request headers lets R2 answer Range requests, which phone
  // browsers send to resume a large download that dropped.
  const obj = await env.DOWNLOADS.get(info.key, {
    range: c.req.raw.headers,
    onlyIf: c.req.raw.headers,
  });
  if (!obj) {
    console.error(`android/latest.json points at a missing object: ${info.key}`);
    return c.text('The Android app is temporarily unavailable.', 503);
  }

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('content-type', APK_TYPE);
  headers.set('content-disposition', `attachment; filename="aman-${info.version}.apk"`);
  headers.set('etag', obj.httpEtag);
  headers.set('accept-ranges', 'bytes');
  // Short, because the same URL serves a new file after every release.
  headers.set('cache-control', 'public, max-age=300');

  // onlyIf matched an If-None-Match / If-Modified-Since: no body to send.
  if (!('body' in obj)) {
    return new Response(null, { status: 304, headers });
  }
  // HEAD gets the headers only; release the body R2 opened for us.
  if (c.req.method === 'HEAD') await obj.body.cancel();

  const range = obj.range as { offset?: number; length?: number } | undefined;
  if (range && c.req.header('range')) {
    const start = range.offset ?? 0;
    const length = range.length ?? obj.size - start;
    headers.set('content-range', `bytes ${start}-${start + length - 1}/${obj.size}`);
    headers.set('content-length', String(length));
    return new Response(c.req.method === 'HEAD' ? null : obj.body, { status: 206, headers });
  }

  headers.set('content-length', String(obj.size));
  return new Response(c.req.method === 'HEAD' ? null : obj.body, { status: 200, headers });
});
