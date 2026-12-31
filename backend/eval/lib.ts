/**
 * The parts of the accuracy evaluation that touch neither files nor bindings:
 * reading the CSV, splitting it, and turning results into metrics.
 */

export type Label = 'scam' | 'benign';
export type Split = 'tune' | 'test';

export interface Sample {
  id: string;
  /** The message text, or the link. */
  input: string;
  label: Label;
  category: string;
  language: string;
  source: string;
  sender: string;
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes and line breaks. */
export function parseCsv(text: string): Record<string, string>[] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (quoted) throw new Error('CSV ends inside a quoted field');
  if (field !== '' || row.length > 0) rows.push([...row, field]);

  const [header, ...body] = rows.filter((r) => r.some((f) => f.trim() !== ''));
  if (!header) return [];
  const names = header.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, (r[i] ?? '').trim()])));
}

/** Same text, ignoring case and spacing, counts as the same sample. */
const sampleKey = (input: string) => input.toLowerCase().replace(/\s+/g, ' ').trim();

export interface Loaded {
  samples: Sample[];
  /** Rows left out, and why. */
  problems: string[];
}

/** Validate rows. A bad row is reported and left out, never guessed at. */
export function toSamples(rows: Record<string, string>[], inputColumn: 'text' | 'url'): Loaded {
  const samples: Sample[] = [];
  const problems: string[] = [];
  const seen = new Map<string, Sample>();
  rows.forEach((r, i) => {
    const id = r.id || `row-${i + 1}`;
    const input = r[inputColumn] ?? '';
    const label = (r.label ?? '').toLowerCase();
    if (!input) return void problems.push(`${id}: empty ${inputColumn}`);
    if (label !== 'scam' && label !== 'benign') {
      return void problems.push(`${id}: label must be scam or benign, got "${r.label ?? ''}"`);
    }
    if (!r.source) return void problems.push(`${id}: no source`);
    const twin = seen.get(sampleKey(input));
    if (twin) {
      const clash = twin.label === label ? '' : ', with a different label';
      return void problems.push(`${id}: duplicate of ${twin.id}${clash}`);
    }
    const sample: Sample = {
      id,
      input,
      label,
      category: r.category || 'unspecified',
      language: r.language || 'unspecified',
      source: r.source,
      sender: r.sender ?? '',
    };
    seen.set(sampleKey(input), sample);
    samples.push(sample);
  });
  return { samples, problems };
}

/**
 * Which half a sample belongs to: about 30% for adjusting rules, 70% held
 * out. It depends only on the text, so adding samples never moves an old one
 * and nobody chooses which ones the final numbers are measured on.
 */
export function splitOf(input: string): Split {
  let h = 0x811c9dc5; // FNV-1a
  for (const byte of new TextEncoder().encode(sampleKey(input))) {
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  // FNV's low bits are weak on short strings; mix before taking a remainder.
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % 10 < 3 ? 'tune' : 'test';
}

export interface Rate {
  value: number | null;
  hits: number;
  total: number;
  /** 95% Wilson interval. */
  low: number | null;
  high: number | null;
}

export function rate(hits: number, total: number): Rate {
  if (total === 0) return { value: null, hits, total, low: null, high: null };
  const z = 1.96;
  const p = hits / total;
  const d = 1 + (z * z) / total;
  const mid = p + (z * z) / (2 * total);
  const half = z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
  return {
    value: p,
    hits,
    total,
    low: Math.max(0, (mid - half) / d),
    high: Math.min(1, (mid + half) / d),
  };
}

export interface Metrics {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: Rate;
  recall: Rate;
  falsePositiveRate: Rate;
  f1: number | null;
}

/** `threshold` is the lowest score that counts as flagging the sample. */
export function measure(results: { label: Label; score: number }[], threshold: number): Metrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const r of results) {
    const flagged = r.score >= threshold;
    if (r.label === 'scam') flagged ? tp++ : fn++;
    else flagged ? fp++ : tn++;
  }
  const denominator = 2 * tp + fp + fn;
  return {
    tp,
    fp,
    fn,
    tn,
    precision: rate(tp, tp + fp),
    recall: rate(tp, tp + fn),
    falsePositiveRate: rate(fp, fp + tn),
    f1: tp + fn === 0 || denominator === 0 ? null : (2 * tp) / denominator,
  };
}

/** Personal data that should have been replaced before the sample was saved. */
export function privacyWarnings(text: string): string[] {
  const digits = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const found: string[] = [];
  if (/(?:\+|00)?\d(?:[\s-]?\d){8,}/.test(digits)) found.push('a long number (phone, ID or card)');
  if (/[^\s@/]+@[^\s@/]+\.[a-z]{2,}/i.test(text)) found.push('an email address');
  return found;
}
