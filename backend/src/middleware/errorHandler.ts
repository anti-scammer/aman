import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';

/** App-level error with an HTTP status and machine-readable code. */
export class ApiError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export function notFoundHandler(c: Context) {
  return c.json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } }, 404);
}

/** Central error handler → { error: { code, message } } per the spec. */
export function errorHandler(err: unknown, c: Context) {
  if (err instanceof ZodError) {
    const message = err.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    return c.json({ error: { code: 'VALIDATION_ERROR', message } }, 400);
  }
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message } }, err.status);
  }
  console.error(err);
  return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } }, 500);
}

/**
 * The request's JSON body, or undefined when there is none. An empty body
 * then fails schema validation with a VALIDATION_ERROR, as it did under
 * Express; a body that is not JSON is a 400 of its own.
 */
export async function readJson(c: Context): Promise<unknown> {
  const text = await c.req.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
}
