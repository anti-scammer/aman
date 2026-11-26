/**
 * Turns the seed data into SQL statements for D1.
 *
 * Used twice: scripts/seed-sql.ts writes them to a file for
 * `wrangler d1 execute`, and the test setup applies them to the test
 * database. The first statements empty every table, so running the seed
 * replaces whatever was there.
 */
import { normalizeReportValue } from '../src/lib/normalize.ts';
import { articles, quizQuestions, reports } from './data.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

function literal(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${value.replace(/'/g, "''")}'`;
}

function insert(table: string, row: Record<string, string | number | null | undefined>): string {
  const columns = Object.keys(row);
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns
    .map((c) => literal(row[c]))
    .join(', ')});`;
}

/** @param now the moment the seed treats as "today", in epoch ms. */
export function seedStatements(now = Date.now()): string[] {
  const statements = [
    'DELETE FROM Report;',
    'DELETE FROM Article;',
    'DELETE FROM QuizQuestion;',
    'DELETE FROM CheckLog;',
  ];

  // One millisecond apart, so "newest first" lists the last one first, as
  // it did when each article was created in turn.
  articles.forEach((a, i) => {
    statements.push(
      insert('Article', { id: crypto.randomUUID(), ...a, createdAt: new Date(now + i).toISOString() })
    );
  });

  for (const { options, ...q } of quizQuestions) {
    statements.push(
      insert('QuizQuestion', { id: crypto.randomUUID(), ...q, optionsJson: JSON.stringify(options) })
    );
  }

  for (const { daysAgo, ...r } of reports) {
    statements.push(
      insert('Report', {
        id: crypto.randomUUID(),
        ...r,
        reporterName: r.reporterName ?? null,
        normalizedValue: normalizeReportValue(r.type, r.value),
        createdAt: new Date(now - daysAgo * DAY_MS).toISOString(),
      })
    );
  }

  return statements;
}
