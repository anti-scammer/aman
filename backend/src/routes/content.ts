import { Hono } from 'hono';
import { db } from '../lib/db';
import { ApiError } from '../middleware/errorHandler';

export const articlesRouter = new Hono();

// GET /api/articles — list (§4.4)
articlesRouter.get('/', async (c) => {
  const { results } = await db()
    .prepare(
      `SELECT id, slug, titleAr, titleEn, summaryAr, summaryEn, category, createdAt
       FROM Article ORDER BY createdAt DESC`
    )
    .all();
  return c.json(results);
});

// GET /api/articles/:slug — full article (§4.4)
articlesRouter.get('/:slug', async (c) => {
  const article = await db()
    .prepare('SELECT * FROM Article WHERE slug = ?')
    .bind(c.req.param('slug'))
    .first();
  if (!article) throw new ApiError(404, 'ARTICLE_NOT_FOUND', 'Article not found');
  return c.json(article);
});

export const quizRouter = new Hono();

interface QuizRow {
  id: string;
  questionAr: string;
  questionEn: string;
  optionsJson: string;
  correctOptionId: string;
  explanationAr: string;
  explanationEn: string;
}

// GET /api/quiz (§4.4)
quizRouter.get('/', async (c) => {
  const { results } = await db().prepare('SELECT * FROM QuizQuestion').all<QuizRow>();
  return c.json(
    results.map((q) => ({
      id: q.id,
      questionAr: q.questionAr,
      questionEn: q.questionEn,
      options: JSON.parse(q.optionsJson),
      correctOptionId: q.correctOptionId,
      explanationAr: q.explanationAr,
      explanationEn: q.explanationEn,
    }))
  );
});
