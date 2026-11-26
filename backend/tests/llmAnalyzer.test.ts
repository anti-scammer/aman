/**
 * LLM analysis layer (src/services/llmAnalyzer.ts) + its integration into
 * analyzeMessage. env.AI is replaced with a stub — no real Workers AI call.
 *
 * LLM_ENABLED is "false" for every test (vitest.config.ts); tests that
 * exercise the layer turn it on here.
 */
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLlmStatus, isLlmAvailable, llmClassifyMessage } from '../src/services/llmAnalyzer';
import { analyzeMessage } from '../src/services/messageAnalyzer';

/** "مبروك! ربحت جائزة" → PRIZE_CONGRATS (30) + PRIZE_CLAIM (30) = rule score 60. */
const SCAM_TEXT = 'مبروك! ربحت جائزة';
/** "عاجل: منشوفك بكرا" → URGENCY (15) only = rule score 15. */
const MILD_TEXT = 'عاجل: منشوفك بكرا';

const realAi = env.AI;
const MODEL = env.LLM_MODEL;

/** Replace env.AI with a stub whose run() is `impl`. */
function stubAi(impl: (...args: unknown[]) => Promise<unknown>) {
  const run = vi.fn(impl);
  (env as { AI: unknown }).AI = { run };
  return run;
}

/** A model that answers with `content` in Workers AI's classic shape. */
function mockChat(content: unknown) {
  return stubAi(async () => ({ response: content }));
}

const validScamJson = (extra = '') =>
  `{"isScam": true, "confidence": 0.9, "category": "PRIZE_SCAM", "explanationEn": "Classic prize scam.", "explanationAr": "احتيال جوائز نموذجي"${extra}}`;

beforeEach(() => {
  env.LLM_ENABLED = 'true';
});

afterEach(() => {
  env.LLM_ENABLED = 'false';
  (env as { AI: unknown }).AI = realAi;
});

describe('llmClassifyMessage parsing', () => {
  it('parses a valid strict-JSON response', async () => {
    const run = mockChat(validScamJson());
    const v = await llmClassifyMessage(SCAM_TEXT);
    expect(v).toEqual({
      isScam: true,
      confidence: 0.9,
      category: 'PRIZE_SCAM',
      explanationEn: 'Classic prize scam.',
      explanationAr: 'احتيال جوائز نموذجي',
    });
    // called the configured model with the system prompt and JSON mode
    const [model, input] = run.mock.calls[0] as [string, any];
    expect(model).toBe(MODEL);
    expect(input.messages[0].role).toBe('system');
    expect(input.messages[1]).toEqual({ role: 'user', content: SCAM_TEXT });
    expect(input.response_format.type).toBe('json_schema');
    expect(input.temperature).toBe(0.1);
    // reasoning off: it used up the token budget before any answer
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('accepts JSON mode answers that arrive already parsed', async () => {
    mockChat({ isScam: true, confidence: 0.7, category: 'OTP_THEFT', explanationEn: 'e', explanationAr: 'ش' });
    expect((await llmClassifyMessage(SCAM_TEXT))?.category).toBe('OTP_THEFT');
  });

  it('accepts the OpenAI-style choices shape', async () => {
    stubAi(async () => ({ choices: [{ message: { content: validScamJson() } }] }));
    expect((await llmClassifyMessage(SCAM_TEXT))?.isScam).toBe(true);
  });

  it('strips code fences, normalizes category case and clamps confidence', async () => {
    mockChat(
      '```json\n{"isScam": true, "confidence": 1.7, "category": "prize_scam", "explanationEn": "e", "explanationAr": "ش"}\n```'
    );
    const v = await llmClassifyMessage(SCAM_TEXT);
    expect(v?.confidence).toBe(1);
    expect(v?.category).toBe('PRIZE_SCAM');
  });

  it('maps an unknown category to OTHER (scam) / NONE (not scam)', async () => {
    mockChat('{"isScam": true, "confidence": 0.5, "category": "WEIRD_CAT"}');
    expect((await llmClassifyMessage(SCAM_TEXT))?.category).toBe('OTHER');
    mockChat('{"isScam": false, "confidence": 0.5, "category": "WEIRD_CAT"}');
    expect((await llmClassifyMessage(SCAM_TEXT))?.category).toBe('NONE');
  });

  it('returns null on malformed JSON', async () => {
    mockChat('sorry, I cannot classify this message');
    expect(await llmClassifyMessage(SCAM_TEXT)).toBeNull();
    mockChat('{"isScam": "yes", "confidence": "high"}'); // wrong types
    expect(await llmClassifyMessage(SCAM_TEXT)).toBeNull();
    stubAi(async () => ({})); // no answer at all
    expect(await llmClassifyMessage(SCAM_TEXT)).toBeNull();
  });

  it('returns null when the binding fails (never throws)', async () => {
    stubAi(async () => Promise.reject(new Error('3040: Capacity temporarily exceeded')));
    expect(await llmClassifyMessage(SCAM_TEXT)).toBeNull();
  });

  it('returns null when the model does not answer in time', async () => {
    vi.useFakeTimers();
    try {
      stubAi(() => new Promise(() => {})); // never settles
      const pending = llmClassifyMessage(SCAM_TEXT);
      await vi.advanceTimersByTimeAsync(12_000);
      expect(await pending).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('availability (LLM_ENABLED / binding)', () => {
  it('is off when LLM_ENABLED=false and on when =true', async () => {
    env.LLM_ENABLED = 'false';
    expect(await isLlmAvailable()).toBe(false);
    env.LLM_ENABLED = 'true';
    expect(await isLlmAvailable()).toBe(true);
  });

  it('is off without an AI binding, whatever LLM_ENABLED says', async () => {
    (env as { AI: unknown }).AI = undefined;
    expect(await isLlmAvailable()).toBe(false);
    expect(getLlmStatus()).toEqual({ enabled: false, reachable: false, model: MODEL });
  });
});

describe('analyzeMessage integration (rules-first hybrid)', () => {
  it('high-confidence isScam raises the score and appends AI_ANALYSIS + category', async () => {
    mockChat(
      '{"isScam": true, "confidence": 0.9, "category": "BANK_PHISHING", "explanationEn": "Phishing.", "explanationAr": "تصيد"}'
    );
    const r = await analyzeMessage(SCAM_TEXT); // rule score 60
    expect(r.score).toBe(83); // 60 + round(0.9 * 25) = 60 + 23
    expect(r.verdict).toBe('dangerous');
    expect(r.categories).toContain('BANK_PHISHING'); // appended (not from rules)
    const ai = r.reasons.find((x) => x.code === 'AI_ANALYSIS');
    expect(ai?.message).toBe('تحليل الذكاء الاصطناعي: تصيد');
    expect(ai?.messageEn).toBe('AI analysis: Phishing.');
    expect(r.llm).toEqual({ used: true, model: MODEL, isScam: true, confidence: 0.9 });
  });

  it('does not duplicate a category the rules already found', async () => {
    mockChat(validScamJson()); // category PRIZE_SCAM, already detected by rules
    const r = await analyzeMessage(SCAM_TEXT);
    expect(r.categories.filter((c) => c === 'PRIZE_SCAM')).toHaveLength(1);
  });

  it('confident not-scam lowers the score of a mild message', async () => {
    mockChat(
      '{"isScam": false, "confidence": 0.8, "category": "NONE", "explanationEn": "Benign.", "explanationAr": "سليمة"}'
    );
    const r = await analyzeMessage(MILD_TEXT); // rule score 15
    expect(r.score).toBe(0); // 15 - 20, clamped at 0
    expect(r.verdict).toBe('safe');
    expect(r.categories).toEqual([]); // NONE is never appended
    expect(r.llm).toEqual({ used: true, model: MODEL, isScam: false, confidence: 0.8 });
  });

  it('guard: the LLM cannot push a rule score >= 60 below suspicious', async () => {
    mockChat(
      '{"isScam": false, "confidence": 1, "category": "NONE", "explanationEn": "Looks fine.", "explanationAr": "تبدو سليمة"}'
    );
    const r = await analyzeMessage(SCAM_TEXT); // rule score 60 (dangerous by rules)
    expect(r.score).toBe(35); // max(35, 60 - 25)
    expect(r.verdict).toBe('suspicious'); // never "safe"
  });

  it('malformed LLM output falls back to rule-only analysis (no llm key)', async () => {
    mockChat('total garbage, not json');
    const r = await analyzeMessage(SCAM_TEXT);
    expect(r.score).toBe(60); // pure rule score, untouched
    expect(r.verdict).toBe('dangerous');
    expect(r.llm).toBeUndefined();
    expect(r.reasons.map((x) => x.code)).not.toContain('AI_ANALYSIS');
  });

  it('a failed LLM call falls back to rule-only analysis (no llm key)', async () => {
    stubAi(async () => Promise.reject(new Error('LLM timeout')));
    const r = await analyzeMessage(SCAM_TEXT);
    expect(r.score).toBe(60);
    expect(r.llm).toBeUndefined();
  });

  it('LLM disabled: no model call at all, rule-only result', async () => {
    env.LLM_ENABLED = 'false';
    const run = mockChat(validScamJson());
    const r = await analyzeMessage(SCAM_TEXT);
    expect(r.score).toBe(60);
    expect(r.llm).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });
});
