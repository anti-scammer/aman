import { env } from 'cloudflare:workers';
import { createMiddleware } from 'hono/factory';
import { ApiError } from './errorHandler';

/**
 * Shared-secret guard for the moderation API.
 *
 * The moderator sends `x-admin-token: <ADMIN_TOKEN>`. This is deliberately
 * simple — a graduation project with a single moderator does not need user
 * accounts — but it fails **closed**: when ADMIN_TOKEN is unset or blank the
 * admin routes are unreachable rather than open to everyone.
 *
 * A short token is also refused: an unguessable secret is the whole security
 * model here, so a 4-character one is treated as a misconfiguration.
 */
export const MIN_TOKEN_LENGTH = 16;

/** Read per request, so tests can change it between cases. */
function configuredToken(): string {
  return (env.ADMIN_TOKEN ?? '').trim();
}

/** Constant-time for equal lengths; the length check alone leaks only length. */
function tokensMatch(provided: string, expected: string): boolean {
  const enc = new TextEncoder();
  const a = enc.encode(provided);
  const b = enc.encode(expected);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

export const requireAdmin = createMiddleware(async (c, next) => {
  const expected = configuredToken();

  if (!expected) {
    throw new ApiError(
      503,
      'ADMIN_DISABLED',
      'Moderation is disabled: set ADMIN_TOKEN on the server to enable it'
    );
  }
  if (expected.length < MIN_TOKEN_LENGTH) {
    throw new ApiError(
      503,
      'ADMIN_DISABLED',
      `Moderation is disabled: ADMIN_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters`
    );
  }

  const header = c.req.header('x-admin-token');
  if (!header || !tokensMatch(header, expected)) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or missing admin token');
  }
  await next();
});
