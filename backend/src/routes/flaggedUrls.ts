import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../lib/db';

const router = new Hono();
const PAGE_SIZE = 20;

interface FlaggedItem {
  url: string;
  verdict: string;
  score: number;
  timesChecked: number;
  lastSeenAt: Date;
  source: 'check' | 'report';
}

// GET /api/flagged-urls — "active scams right now" feed (§4.3b).
// Merges (a) URL checks that scored suspicious/dangerous with
// (b) approved URL reports. Deduped by normalized URL.
interface Row {
  normalizedValue: string;
  createdAt: string;
}

router.get('/', async (c) => {
  const { page } = z
    .object({ page: z.coerce.number().int().min(1).default(1) })
    .parse(c.req.query());

  // timesChecked counts ALL checks of that URL (any verdict)
  const [checksRaw, reportsRaw, allUrlChecks] = await db().batch([
    db().prepare(
      `SELECT normalizedValue, verdict, score, createdAt FROM CheckLog
       WHERE kind = 'URL' AND verdict IN ('suspicious', 'dangerous')
       ORDER BY createdAt DESC LIMIT 1000`
    ),
    db().prepare(
      `SELECT normalizedValue, createdAt FROM Report
       WHERE type = 'URL' AND status = 'APPROVED'
       ORDER BY createdAt DESC LIMIT 1000`
    ),
    db().prepare(
      "SELECT normalizedValue, COUNT(*) AS n FROM CheckLog WHERE kind = 'URL' GROUP BY normalizedValue"
    ),
  ]);
  const asDates = <T extends Row>(rows: T[]) =>
    rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
  const flaggedChecks = asDates(checksRaw.results as (Row & { verdict: string; score: number })[]);
  const approvedUrlReports = asDates(reportsRaw.results as Row[]);
  const checkCounts = new Map(
    (allUrlChecks.results as { normalizedValue: string; n: number }[]).map((r) => [
      r.normalizedValue,
      r.n,
    ])
  );

  const merged = new Map<string, FlaggedItem>();

  for (const log of flaggedChecks) {
    const existing = merged.get(log.normalizedValue);
    if (!existing || log.createdAt > existing.lastSeenAt) {
      merged.set(log.normalizedValue, {
        url: log.normalizedValue,
        verdict: log.verdict,
        score: log.score,
        timesChecked: checkCounts.get(log.normalizedValue) ?? 1,
        lastSeenAt: log.createdAt,
        source: 'check',
      });
    }
  }

  for (const report of approvedUrlReports) {
    const existing = merged.get(report.normalizedValue);
    if (!existing) {
      merged.set(report.normalizedValue, {
        url: report.normalizedValue,
        verdict: 'dangerous',
        score: 90,
        timesChecked: checkCounts.get(report.normalizedValue) ?? 0,
        lastSeenAt: report.createdAt,
        source: 'report',
      });
    } else {
      // Community-confirmed → escalate and attribute to the report
      existing.source = 'report';
      existing.verdict = 'dangerous';
      existing.score = Math.max(existing.score, 90);
      if (report.createdAt > existing.lastSeenAt) existing.lastSeenAt = report.createdAt;
    }
  }

  const items = [...merged.values()].sort(
    (a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime()
  );
  const total = items.length;
  const pageItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return c.json({ items: pageItems, total, page, pageSize: PAGE_SIZE });
});

export default router;
