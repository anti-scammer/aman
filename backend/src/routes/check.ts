import { Hono } from 'hono';
import { z } from 'zod';
import { readJson } from '../middleware/errorHandler';
import { getLlmStatus } from '../services/llmAnalyzer';
import { analyzeMessage } from '../services/messageAnalyzer';
import { checkSender } from '../services/senderChecker';
import { checkSocial } from '../services/socialChecker';
import { checkUrl } from '../services/urlChecker';

const router = new Hono();

const checkUrlSchema = z.object({
  url: z.string().trim().min(4, 'URL is too short').max(2048, 'URL is too long'),
});

// POST /api/check-url (§4.1)
router.post('/check-url', async (c) => {
  const { url } = checkUrlSchema.parse(await readJson(c));
  const result = await checkUrl(url);
  return c.json({
    url,
    verdict: result.verdict,
    score: result.score,
    reasons: result.reasons,
    communityReports: result.communityReports,
  });
});

const analyzeSchema = z.object({
  text: z.string().trim().min(3, 'Message is too short').max(10000, 'Message is too long'),
  sender: z.string().trim().min(1, 'Sender is empty').max(100, 'Sender is too long').optional(),
});

// POST /api/analyze-message (§4.2, sender-aware per §4.2c)
router.post('/analyze-message', async (c) => {
  const { text, sender } = analyzeSchema.parse(await readJson(c));
  return c.json(await analyzeMessage(text, sender));
});

const checkSocialSchema = z.object({
  input: z.string().trim().min(2, 'Input is too short').max(300, 'Input is too long'),
});

// POST /api/check-social (§4.2b)
router.post('/check-social', async (c) => {
  const { input } = checkSocialSchema.parse(await readJson(c));
  const result = await checkSocial(input);
  return c.json({
    input,
    platform: result.platform,
    handle: result.handle,
    verdict: result.verdict,
    score: result.score,
    reasons: result.reasons,
    communityReports: result.communityReports,
  });
});

const checkSenderSchema = z.object({
  value: z.string().trim().min(1, 'Value is empty').max(100, 'Value is too long'),
});

// GET /api/check-sender?value=... (§4.2c)
router.get('/check-sender', async (c) => {
  const { value } = checkSenderSchema.parse(c.req.query());
  return c.json(await checkSender(value));
});

// GET /api/llm-status — LLM layer status for UI/debugging
router.get('/llm-status', (c) => c.json(getLlmStatus()));

export default router;
