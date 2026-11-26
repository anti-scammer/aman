-- Initial schema, carried over from the Prisma SQLite schema.
--
-- Timestamps are ISO-8601 UTC strings with milliseconds, the same shape
-- JavaScript's Date.prototype.toISOString() produces. That keeps the API's
-- JSON unchanged and lets plain string comparison order them.

CREATE TABLE "Report" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "scamCategory" TEXT NOT NULL,
    "reporterName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE "Article" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL,
    "titleEn" TEXT NOT NULL,
    "summaryAr" TEXT NOT NULL,
    "summaryEn" TEXT NOT NULL,
    "bodyAr" TEXT NOT NULL,
    "bodyEn" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE "QuizQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionAr" TEXT NOT NULL,
    "questionEn" TEXT NOT NULL,
    "optionsJson" TEXT NOT NULL,
    "correctOptionId" TEXT NOT NULL,
    "explanationAr" TEXT NOT NULL,
    "explanationEn" TEXT NOT NULL
);

CREATE TABLE "CheckLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX "Report_normalizedValue_idx" ON "Report"("normalizedValue");
CREATE INDEX "Report_status_type_idx" ON "Report"("status", "type");
CREATE UNIQUE INDEX "Article_slug_key" ON "Article"("slug");
CREATE INDEX "CheckLog_normalizedValue_idx" ON "CheckLog"("normalizedValue");
CREATE INDEX "CheckLog_kind_verdict_createdAt_idx" ON "CheckLog"("kind", "verdict", "createdAt");
