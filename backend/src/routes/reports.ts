import { Hono } from 'hono';
import { z } from 'zod';
import { count, db, newId, nowIso } from '../lib/db';
import { normalizeReportValue, normalizePhone, normalizeUrl, normalizeSocialAccount } from '../lib/normalize';
import { readJson } from '../middleware/errorHandler';

const router = new Hono();

const REPORT_TYPES = ['PHONE', 'URL', 'SOCIAL_ACCOUNT'] as const;
const SCAM_CATEGORIES = [
  'PRIZE_SCAM', 'DELIVERY_SCAM', 'JOB_SCAM', 'BANK_PHISHING', 'OTP_THEFT',
  'FAKE_SHOP', 'CHARITY_SCAM', 'CRYPTO_SCAM', 'OTHER',
] as const;

const PAGE_SIZE = 20;

const searchSchema = z.object({
  query: z.string().trim().max(500).optional(),
  type: z.enum(REPORT_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

// GET /api/reports — search; only APPROVED reports are public (§4.3)
router.get('/', async (c) => {
  const { query, type, page } = searchSchema.parse(c.req.query());

  const clauses = ["status = 'APPROVED'"];
  const params: unknown[] = [];
  if (type) {
    clauses.push('type = ?');
    params.push(type);
  }
  if (query) {
    // Normalize the query in every possible shape so "0599 123 456"
    // matches a report stored as "+970599123456", etc. instr() is a plain
    // substring test, so % and _ in the query are not wildcards.
    const candidates = [
      ...new Set(
        [query, normalizePhone(query), normalizeUrl(query), normalizeSocialAccount(query)]
          .map((s) => s.toLowerCase())
          .filter(Boolean)
      ),
    ];
    clauses.push(
      `(${candidates
        .map(() => 'instr(lower(normalizedValue), ?) > 0 OR instr(lower(value), ?) > 0')
        .join(' OR ')})`
    );
    for (const cand of candidates) params.push(cand, cand);
  }
  const where = clauses.join(' AND ');

  const [total, { results: items }] = await Promise.all([
    count(`SELECT COUNT(*) AS n FROM Report WHERE ${where}`, ...params),
    db()
      .prepare(
        `SELECT id, type, value, description, scamCategory, reporterName, createdAt
         FROM Report WHERE ${where}
         ORDER BY createdAt DESC LIMIT ? OFFSET ?`
      )
      .bind(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE)
      .all(),
  ]);

  return c.json({ items, total, page, pageSize: PAGE_SIZE });
});

/** `SELECT <col> AS k, COUNT(*) AS n ... GROUP BY <col>` → { k: n }. */
async function countBy(column: 'type' | 'scamCategory'): Promise<Record<string, number>> {
  const { results } = await db()
    .prepare(
      `SELECT ${column} AS k, COUNT(*) AS n FROM Report WHERE status = 'APPROVED' GROUP BY ${column}`
    )
    .all<{ k: string; n: number }>();
  return Object.fromEntries(results.map((r) => [r.k, r.n]));
}

// GET /api/reports/stats (§4.3)
router.get('/stats', async (c) => {
  const [total, byType, byCategory] = await Promise.all([
    count("SELECT COUNT(*) AS n FROM Report WHERE status = 'APPROVED'"),
    countBy('type'),
    countBy('scamCategory'),
  ]);
  return c.json({ total, byType, byCategory });
});

const createSchema = z.object({
  type: z.enum(REPORT_TYPES),
  value: z.string().trim().min(3).max(500),
  description: z.string().trim().min(5).max(2000),
  scamCategory: z.enum(SCAM_CATEGORIES),
  reporterName: z.string().trim().max(100).optional(),
});

// POST /api/reports — new reports start as PENDING (§4.3)
router.post('/', async (c) => {
  const data = createSchema.parse(await readJson(c));
  const id = newId();
  const createdAt = nowIso();
  await db()
    .prepare(
      `INSERT INTO Report (id, type, value, normalizedValue, description, scamCategory, reporterName, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`
    )
    .bind(
      id,
      data.type,
      data.value,
      normalizeReportValue(data.type, data.value),
      data.description,
      data.scamCategory,
      data.reporterName || null,
      createdAt
    )
    .run();
  return c.json(
    {
      id,
      type: data.type,
      value: data.value,
      status: 'PENDING',
      createdAt,
      message: 'Report submitted and pending moderation',
    },
    201
  );
});

export default router;
