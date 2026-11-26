/**
 * Writes the seed data in ../seed/data.ts to the database.
 *
 * Run with: npm run seed
 */
import { PrismaClient } from '@prisma/client';
import { articles, quizQuestions, reports } from '../seed/data';
import { normalizeReportValue } from '../src/lib/normalize';

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------

async function main() {
  console.log('Seeding database...');

  // Idempotent: wipe and re-create
  await prisma.report.deleteMany();
  await prisma.article.deleteMany();
  await prisma.quizQuestion.deleteMany();
  await prisma.checkLog.deleteMany();

  for (const a of articles) {
    await prisma.article.create({ data: a });
  }
  console.log(`  ${articles.length} articles`);

  for (const q of quizQuestions) {
    const { options, ...rest } = q;
    await prisma.quizQuestion.create({
      data: { ...rest, optionsJson: JSON.stringify(options) },
    });
  }
  console.log(`  ${quizQuestions.length} quiz questions`);

  for (const r of reports) {
    const { daysAgo, ...rest } = r;
    await prisma.report.create({
      data: {
        ...rest,
        reporterName: rest.reporterName ?? null,
        normalizedValue: normalizeReportValue(r.type, r.value),
        createdAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
      },
    });
  }
  console.log(`  ${reports.length} reports (${reports.filter((r) => r.status === 'APPROVED').length} approved, ${reports.filter((r) => r.status === 'PENDING').length} pending)`);

  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
