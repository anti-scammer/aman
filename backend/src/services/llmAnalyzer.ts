/**
 * Optional LLM analysis layer (Workers AI).
 *
 * A bounded "second opinion" on top of the rule engine in
 * messageAnalyzer.ts — the rules always run first and the LLM can only
 * nudge the score by ±25 points (see foldLlmSignal in messageAnalyzer.ts).
 *
 * Config (wrangler.jsonc):
 *   AI          — the Workers AI binding. Without it the layer is off.
 *   LLM_MODEL   — Workers AI model id.
 *   LLM_ENABLED — "true" | "false".
 *
 * `llmClassifyMessage` never throws: any failure (binding error, malformed
 * JSON, timeout) returns null and the caller falls back to rule-only
 * analysis.
 */
import { env } from 'cloudflare:workers';
import { z } from 'zod';

export const LLM_CATEGORIES = [
  'PRIZE_SCAM',
  'DELIVERY_SCAM',
  'JOB_SCAM',
  'BANK_PHISHING',
  'OTP_THEFT',
  'FAKE_SHOP',
  'CHARITY_SCAM',
  'CRYPTO_SCAM',
  'OTHER',
  'NONE',
] as const;

export type LlmCategory = (typeof LLM_CATEGORIES)[number];

export interface LlmVerdict {
  isScam: boolean;
  /** Clamped to [0, 1]. */
  confidence: number;
  category: LlmCategory;
  explanationEn: string;
  explanationAr: string;
}

/** The analyzer waits this long for the model before answering on rules alone. */
export const REQUEST_TIMEOUT_MS = 12_000;

/** Read per call so tests can change the bindings between cases. */
function config() {
  return {
    model: env.LLM_MODEL,
    enabled: (env.LLM_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    hasBinding: Boolean(env.AI),
  };
}

export function llmModel(): string {
  return config().model;
}

/** Should the analyzer consult the LLM right now? */
export async function isLlmAvailable(): Promise<boolean> {
  const { enabled, hasBinding } = config();
  return enabled && hasBinding;
}

/** GET /api/llm-status payload. */
export function getLlmStatus(): { enabled: boolean; reachable: boolean; model: string } {
  const { enabled, hasBinding, model } = config();
  return { enabled: enabled && hasBinding, reachable: hasBinding, model };
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a scam-detection classifier protecting Palestinian users. You analyze SMS/WhatsApp/social messages (Arabic, Palestinian dialect, or English) and decide whether the message is a scam.

Respond with STRICT JSON only — no prose, no markdown, no code fences — exactly this shape:
{"isScam": <boolean>, "confidence": <number between 0 and 1>, "category": "<PRIZE_SCAM|DELIVERY_SCAM|JOB_SCAM|BANK_PHISHING|OTP_THEFT|FAKE_SHOP|CHARITY_SCAM|CRYPTO_SCAM|OTHER|NONE>", "explanationEn": "<max 25 words, English>", "explanationAr": "<short Arabic explanation>"}
Use category "NONE" when isScam is false. Common scams here: fake Jawwal/Ooredoo prize draws, Bank of Palestine / PalPay / Jawwal Pay phishing, OTP theft, fake parcel fees, fake job offers, fake shops, fake charity appeals, crypto "guaranteed profit".

Examples:

Message: "مبروك! ربحت 5000 دولار من سحب جوال. اضغط على الرابط واستلم جائزتك فورا قبل انتهاء العرض"
Answer: {"isScam": true, "confidence": 0.95, "category": "PRIZE_SCAM", "explanationEn": "Unsolicited prize-win claim impersonating Jawwal with an urgent link — classic prize scam.", "explanationAr": "ادعاء فوز بجائزة من سحب لم تشارك فيه مع رابط واستعجال — احتيال جوائز نموذجي"}

Message: "السلام عليكم، كيفك يا أمي؟ رح أمر عليكم يوم الجمعة بعد الغدا إن شاء الله"
Answer: {"isScam": false, "confidence": 0.9, "category": "NONE", "explanationEn": "Ordinary family message arranging a visit; no links, payments, or requests for information.", "explanationAr": "رسالة عائلية عادية لترتيب زيارة، بدون روابط أو طلبات مالية أو معلومات"}`;

/** Loose schema for whatever the model emits; normalized afterwards. */
const rawLlmSchema = z.object({
  isScam: z.boolean(),
  confidence: z.number(),
  category: z.string().optional(),
  explanationEn: z.string().optional(),
  explanationAr: z.string().optional(),
});

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Strip code fences / surrounding prose and keep the first {...} block. */
function extractJsonObject(content: string): string | null {
  const stripped = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const match = stripped.match(/\{[\s\S]*\}/);
  return match ? match[0] : null;
}

/** Defensive parse of the model output. Returns null when unusable. */
export function parseLlmContent(content: string): LlmVerdict | null {
  const json = extractJsonObject(content);
  if (!json) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }

  const parsed = rawLlmSchema.safeParse(raw);
  if (!parsed.success || !Number.isFinite(parsed.data.confidence)) return null;

  const { isScam } = parsed.data;
  const upper = (parsed.data.category ?? '').trim().toUpperCase();
  const category: LlmCategory = (LLM_CATEGORIES as readonly string[]).includes(upper)
    ? (upper as LlmCategory)
    : isScam
      ? 'OTHER'
      : 'NONE';

  return {
    isScam,
    confidence: clamp01(parsed.data.confidence),
    category,
    explanationEn: (parsed.data.explanationEn ?? '').trim(),
    explanationAr: (parsed.data.explanationAr ?? '').trim(),
  };
}

/** JSON schema handed to the model, so it answers in the shape parseLlmContent reads. */
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    isScam: { type: 'boolean' },
    confidence: { type: 'number' },
    category: { type: 'string', enum: [...LLM_CATEGORIES] },
    explanationEn: { type: 'string' },
    explanationAr: { type: 'string' },
  },
  required: ['isScam', 'confidence', 'category', 'explanationEn', 'explanationAr'],
};

/**
 * Pull the model's text out of a Workers AI result. Models answer either in
 * the classic `{ response }` shape, where `response` is already an object
 * when JSON mode is on, or in the OpenAI-style `{ choices }` shape.
 */
function resultText(result: unknown): string | null {
  const r = result as {
    response?: unknown;
    choices?: { message?: { content?: unknown } }[];
  } | null;
  const value = r?.response ?? r?.choices?.[0]?.message?.content;
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return JSON.stringify(value);
  return null;
}

/**
 * Ask the LLM for a second opinion on a message.
 * Never throws — returns null on any failure or timeout (~12s).
 */
export async function llmClassifyMessage(text: string): Promise<LlmVerdict | null> {
  const { model } = config();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('LLM timeout')), REQUEST_TIMEOUT_MS);
    });
    const run = env.AI.run(model as keyof AiModels, {
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: text },
      ],
      response_format: { type: 'json_schema', json_schema: RESPONSE_SCHEMA },
      temperature: 0.1,
      max_tokens: 400,
      // Reasoning models spend the token budget thinking before they answer,
      // and take several seconds doing it. A one-line verdict needs neither.
      chat_template_kwargs: { enable_thinking: false },
    } as never);
    const content = resultText(await Promise.race([run, timeout]));
    return content === null ? null : parseLlmContent(content);
  } catch (err) {
    console.warn('LLM second opinion failed; using rules only', err);
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
