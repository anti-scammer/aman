/**
 * Measures the detection engines against labelled samples.
 *
 *   npm run eval                        held-out samples, rules only
 *   npm run eval -- --ai                the same, with the Workers AI opinion
 *   npm run eval -- --split tune        the samples we may adjust rules on
 *   npm run eval -- --data eval/examples
 *
 * It calls the same functions the API calls, on an in-memory D1 with the real
 * schema and no reports, so the numbers describe the engines alone. Sample
 * reports would otherwise flag their own domains.
 *
 * eval/README.md explains how to collect and label the samples.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getPlatformProxy } from 'wrangler';
import {
  measure,
  parseCsv,
  privacyWarnings,
  splitOf,
  toSamples,
  type Metrics,
  type Rate,
  type Sample,
} from './lib';

const HERE = import.meta.dirname;
const ROOT = path.join(HERE, '..');
/** A message or link is flagged from "suspicious" up; see verdictForScore. */
const FLAGGED_FROM = 30;
const DANGEROUS_FROM = 60;
/** Below this many samples of either label the numbers are too loose to quote. */
const MIN_PER_LABEL = 50;

const { values: args } = parseArgs({
  options: {
    data: { type: 'string', default: path.join(HERE, 'data') },
    split: { type: 'string', default: 'test' },
    ai: { type: 'boolean', default: false },
  },
});
if (!['test', 'tune', 'all'].includes(args.split)) {
  console.error('--split must be test, tune or all');
  process.exit(1);
}

interface Result extends Sample {
  score: number;
  codes: string[];
  aiAnswered: boolean;
}

function load(file: string, column: 'text' | 'url'): Sample[] {
  const full = path.join(args.data, file);
  if (!existsSync(full)) return [];
  const { samples, problems } = toSamples(parseCsv(readFileSync(full, 'utf8')), column);
  for (const p of problems) console.warn(`  left out  ${file} ${p}`);
  if (column === 'text') {
    for (const s of samples) {
      for (const w of privacyWarnings(s.input)) console.warn(`  privacy   ${file} ${s.id}: ${w}`);
    }
  }
  return samples.filter((s) => args.split === 'all' || splitOf(s.input) === args.split);
}

const messages = load('messages.csv', 'text');
const links = load('links.csv', 'url');
if (messages.length + links.length === 0) {
  console.error(`No ${args.split} samples in ${args.data}. See eval/README.md.`);
  process.exit(1);
}

const platform = await getPlatformProxy<Env>({
  configPath: path.join(ROOT, 'wrangler.jsonc'),
  persist: false,
  remoteBindings: args.ai,
});
const env = { ...platform.env, LLM_ENABLED: args.ai ? 'true' : 'false' };

// The services read their bindings from `cloudflare:workers`, which only
// exists inside the Workers runtime. Point it at the bindings above.
(globalThis as Record<string, unknown>).__evalEnv = env;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'cloudflare:workers'
      ? {
          url: 'data:text/javascript,export const env = globalThis.__evalEnv;',
          format: 'module',
          shortCircuit: true,
        }
      : next(specifier, context),
});

for (const file of readdirSync(path.join(ROOT, 'migrations')).sort()) {
  const sql = readFileSync(path.join(ROOT, 'migrations', file), 'utf8').replace(/^\s*--.*$/gm, '');
  for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) {
    await env.DB.prepare(statement).run();
  }
}

// A link checked five times in a day gains points. That signal is about live
// traffic, and here it would only mean that several samples share a link.
await env.DB.prepare(
  'CREATE TRIGGER forget_checks AFTER INSERT ON CheckLog BEGIN DELETE FROM CheckLog; END'
).run();

const { analyzeMessage } = await import('../src/services/messageAnalyzer');
const { checkUrl } = await import('../src/services/urlChecker');

/** Results stay in sample order. */
async function runAll(samples: Sample[], one: (s: Sample) => Promise<Omit<Result, keyof Sample>>) {
  const out: Result[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < samples.length) {
        const i = next++;
        out[i] = { ...samples[i], ...(await one(samples[i])) };
      }
    })
  );
  return out;
}

const messageResults = await runAll(messages, async (s) => {
  const r = await analyzeMessage(s.input, s.sender || undefined);
  return { score: r.score, codes: r.reasons.map((x) => x.code), aiAnswered: Boolean(r.llm) };
});
const linkResults = await runAll(links, async (s) => {
  const r = await checkUrl(s.input, { log: false });
  return { score: r.score, codes: r.reasons.map((x) => x.code), aiAnswered: false };
});
await platform.dispose();

const pct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
const cell = (r: Rate) =>
  r.value === null ? 'n/a' : `${pct(r.value)} (${r.hits}/${r.total}, 95% CI ${pct(r.low)} to ${pct(r.high)})`;

function section(title: string, results: Result[]): string[] {
  if (results.length === 0) return [`## ${title}`, '', 'No samples.', ''];
  const scams = results.filter((r) => r.label === 'scam').length;
  const benign = results.length - scams;
  const at = (threshold: number): Metrics => measure(results, threshold);
  const flagged = at(FLAGGED_FROM);
  const dangerous = at(DANGEROUS_FROM);
  const lines = [`## ${title}`, '', `${scams} scam, ${benign} benign.`, ''];
  if (Math.min(scams, benign) < MIN_PER_LABEL) {
    lines.push(`**Preliminary: fewer than ${MIN_PER_LABEL} samples of one label. Do not quote these numbers.**`, '');
  }
  lines.push(
    '| Metric | Target | Flagged (suspicious or dangerous) | Dangerous only |',
    '| --- | --- | --- | --- |',
    `| Precision | 90% or more | ${cell(flagged.precision)} | ${cell(dangerous.precision)} |`,
    `| Recall | 85% or more | ${cell(flagged.recall)} | ${cell(dangerous.recall)} |`,
    `| F1 | 87% or more | ${pct(flagged.f1)} | ${pct(dangerous.f1)} |`,
    `| False-positive rate | 5% or less | ${cell(flagged.falsePositiveRate)} | ${cell(dangerous.falsePositiveRate)} |`,
    ''
  );
  for (const key of ['language', 'category', 'source'] as const) {
    lines.push(`| ${key} | Scams caught | Benign flagged |`, '| --- | --- | --- |');
    for (const value of [...new Set(results.map((r) => r[key]))].sort()) {
      const m = measure(results.filter((r) => r[key] === value), FLAGGED_FROM);
      lines.push(`| ${value} | ${m.tp}/${m.tp + m.fn} | ${m.fp}/${m.fp + m.tn} |`);
    }
    lines.push('');
  }
  return lines;
}

const mode = args.ai ? `rules + AI (${env.LLM_MODEL})` : 'rules only';
const report = [
  '# Detection accuracy',
  '',
  `${new Date().toISOString().slice(0, 10)}, ${mode}, split: ${args.split}.`,
  '',
];
if (args.ai) {
  const answered = messageResults.filter((r) => r.aiAnswered).length;
  report.push(`The model answered for ${answered} of ${messageResults.length} messages; the rest were judged on rules alone.`, '');
}
report.push(...section('Messages', messageResults), ...section('Links', linkResults));

const outDir = path.join(HERE, 'results');
mkdirSync(outDir, { recursive: true });
const name = `${args.split}-${args.ai ? 'ai' : 'rules'}`;
writeFileSync(path.join(outDir, `${name}.md`), report.join('\n'));
console.log(`\n${report.join('\n')}`);

const wrong = [...messageResults, ...linkResults].filter(
  (r) => (r.label === 'scam') !== r.score >= FLAGGED_FROM
);
if (args.split === 'test') {
  // Reading these and then changing a rule would make the held-out set part
  // of the tuning, and the numbers above would stop meaning anything.
  console.log(`${wrong.length} wrong. They are not listed, because this is the held-out split.`);
} else {
  const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = wrong.map((r) => [r.id, r.label, r.score, r.codes.join(' '), r.input].map(quote).join(','));
  const file = path.join(outDir, `${name}-errors.csv`);
  writeFileSync(file, `\uFEFFid,label,score,reasons,input\n${rows.join('\n')}\n`);
  console.log(`${wrong.length} wrong, listed in ${file}`);
}
process.exit(0);
