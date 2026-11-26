import { env, exports } from 'cloudflare:workers';

/** Send a request to the Worker under test, as a client would. */
export function api(path: string, init: RequestInit = {}): Promise<Response> {
  return exports.default.fetch(`http://aman.test/api${path}`, init);
}

export interface ReportFixture {
  type: string;
  value: string;
  normalizedValue: string;
  description: string;
  scamCategory: string;
  status: string;
  createdAt?: Date;
}

/** Insert one report directly into D1 and return its id. */
export async function insertReport(r: ReportFixture): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO Report (id, type, value, normalizedValue, description, scamCategory, status, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      r.type,
      r.value,
      r.normalizedValue,
      r.description,
      r.scamCategory,
      r.status,
      (r.createdAt ?? new Date()).toISOString()
    )
    .run();
  return id;
}

export async function deleteReportsFor(values: string[]): Promise<void> {
  await env.DB.prepare(
    `DELETE FROM Report WHERE normalizedValue IN (${values.map(() => '?').join(', ')})`
  )
    .bind(...values)
    .run();
}
