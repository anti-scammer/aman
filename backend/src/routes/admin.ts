import { Hono } from 'hono';
import { z } from 'zod';
import { count, db } from '../lib/db';
import { ApiError, readJson } from '../middleware/errorHandler';
import { requireAdmin } from '../middleware/adminAuth';

const router = new Hono();

// Every route below the guard requires a valid x-admin-token.
router.use(requireAdmin);

const REPORT_TYPES = ['PHONE', 'URL', 'SOCIAL_ACCOUNT'] as const;
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

const PAGE_SIZE = 20;

const queueSchema = z.object({
  // Moderators land on the pending queue; the other statuses are for review.
  status: z.enum(STATUSES).default('PENDING'),
  type: z.enum(REPORT_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

// GET /api/admin/reports — moderation queue (unlike the public route this
// returns every status and includes the description/reporter for review).
router.get('/reports', async (c) => {
  const { status, type, page } = queueSchema.parse(c.req.query());

  const where = type ? 'status = ? AND type = ?' : 'status = ?';
  const params = type ? [status, type] : [status];

  const [total, { results: items }] = await Promise.all([
    count(`SELECT COUNT(*) AS n FROM Report WHERE ${where}`, ...params),
    db()
      .prepare(
        `SELECT id, type, value, normalizedValue, description, scamCategory, reporterName, status, createdAt
         FROM Report WHERE ${where}
         ORDER BY createdAt ASC LIMIT ? OFFSET ?`
      )
      // Oldest first: the moderation queue is FIFO so nothing starves.
      .bind(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE)
      .all(),
  ]);

  return c.json({ items, total, page, pageSize: PAGE_SIZE });
});

// GET /api/admin/stats — queue depth by status, and pending split by type.
router.get('/stats', async (c) => {
  const [byStatusRaw, pendingByTypeRaw] = await Promise.all([
    db()
      .prepare('SELECT status AS k, COUNT(*) AS n FROM Report GROUP BY status')
      .all<{ k: string; n: number }>(),
    db()
      .prepare("SELECT type AS k, COUNT(*) AS n FROM Report WHERE status = 'PENDING' GROUP BY type")
      .all<{ k: string; n: number }>(),
  ]);

  // Always report every status/type key, so the UI never renders "undefined".
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<string, number>;
  for (const row of byStatusRaw.results) byStatus[row.k] = row.n;

  const pendingByType = Object.fromEntries(REPORT_TYPES.map((t) => [t, 0])) as Record<
    string,
    number
  >;
  for (const row of pendingByTypeRaw.results) pendingByType[row.k] = row.n;

  return c.json({
    byStatus,
    pendingByType,
    total: Object.values(byStatus).reduce((a, b) => a + b, 0),
  });
});

const decisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
});

interface ReportRow {
  id: string;
  type: string;
  value: string;
  status: string;
  createdAt: string;
}

// PATCH /api/admin/reports/:id — approve or reject. This is the only path that
// can make a community report publicly visible.
router.patch('/reports/:id', async (c) => {
  const { status } = decisionSchema.parse(await readJson(c));
  const id = c.req.param('id');

  // One batch, so the status we report as previous is the one we replaced.
  const [before, after] = await db().batch<ReportRow>([
    db().prepare('SELECT id, type, value, status, createdAt FROM Report WHERE id = ?').bind(id),
    db()
      .prepare('UPDATE Report SET status = ? WHERE id = ? RETURNING id, type, value, status, createdAt')
      .bind(status, id),
  ]);

  const existing = before.results[0];
  const report = after.results[0];
  if (!existing || !report) {
    throw new ApiError(404, 'NOT_FOUND', 'Report not found');
  }

  return c.json({ ...report, previousStatus: existing.status });
});

export default router;
