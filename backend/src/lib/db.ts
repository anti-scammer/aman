/**
 * D1 access shared by the routes and services.
 *
 * The binding comes from `cloudflare:workers` rather than being threaded
 * through every call, so the services keep the same signatures they had
 * under Express.
 */
import { env } from 'cloudflare:workers';

export function db(): D1Database {
  return env.DB;
}

/** Current time in the column format: ISO-8601 UTC with milliseconds. */
export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return crypto.randomUUID();
}

/** `?, ?, ?` for an IN (...) list of `n` values. */
export function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(', ');
}

/** Run a COUNT(*) query that aliases its result as `n`. */
export async function count(sql: string, ...params: unknown[]): Promise<number> {
  const row = await db().prepare(sql).bind(...params).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Append one row to CheckLog, which feeds analytics and the flagged-URL feed. */
export async function logCheck(
  kind: 'URL' | 'MESSAGE' | 'SOCIAL',
  normalizedValue: string,
  verdict: string,
  score: number
): Promise<void> {
  await db()
    .prepare(
      'INSERT INTO CheckLog (id, kind, normalizedValue, verdict, score, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .bind(newId(), kind, normalizedValue, verdict, score, nowIso())
    .run();
}
