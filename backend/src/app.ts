import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { ApiError, errorHandler, notFoundHandler } from './middleware/errorHandler';
import adminRouter from './routes/admin';
import blocklistRouter from './routes/blocklist';
import checkRouter from './routes/check';
import { articlesRouter, quizRouter } from './routes/content';
import flaggedUrlsRouter from './routes/flaggedUrls';
import reportsRouter from './routes/reports';

export function createApp() {
  const api = new Hono().basePath('/api');

  // The web app is same-origin; this is for the Flutter web build and other
  // clients on another origin.
  api.use(cors());
  api.use(
    bodyLimit({
      maxSize: 256 * 1024,
      onError: () => {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
      },
    })
  );

  api.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));
  api.route('/', checkRouter); // POST /check-url, POST /analyze-message, POST /check-social, GET /check-sender
  api.route('/reports', reportsRouter);
  api.route('/flagged-urls', flaggedUrlsRouter);
  api.route('/blocklist', blocklistRouter);
  api.route('/articles', articlesRouter);
  api.route('/quiz', quizRouter);
  api.route('/admin', adminRouter); // token-guarded moderation (§4.5)

  api.notFound(notFoundHandler);
  api.onError(errorHandler);
  return api;
}
