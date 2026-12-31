import { describe, expect, it } from 'vitest';
import { measure, parseCsv, privacyWarnings, rate, splitOf, toSamples } from '../eval/lib';

describe('evaluation CSV', () => {
  it('reads quoted commas, quotes, line breaks and a BOM', () => {
    const rows = parseCsv('\uFEFFid,text,label\r\nm1,"مبروك، ""ربحت""\nاضغط, هنا",scam\r\n');
    expect(rows).toEqual([{ id: 'm1', text: 'مبروك، "ربحت"\nاضغط, هنا', label: 'scam' }]);
  });

  it('leaves out bad rows and duplicates, and says why', () => {
    const { samples, problems } = toSamples(
      [
        { id: 'a', text: 'Hello  there', label: 'benign', source: 's' },
        { id: 'b', text: 'hello there', label: 'scam', source: 's' },
        { id: 'c', text: 'x', label: 'maybe', source: 's' },
        { id: 'd', text: 'y', label: 'scam', source: '' },
      ],
      'text'
    );
    expect(samples.map((s) => s.id)).toEqual(['a']);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain('different label');
  });
});

describe('evaluation split', () => {
  it('ignores spacing and case, and holds out about 70%', () => {
    expect(splitOf('Hello  There')).toBe(splitOf('hello there'));
    const held = Array.from({ length: 2000 }, (_, i) => splitOf(`message ${i}`)).filter(
      (s) => s === 'test'
    ).length;
    expect(held / 2000).toBeGreaterThan(0.65);
    expect(held / 2000).toBeLessThan(0.75);
  });
});

describe('evaluation metrics', () => {
  it('computes precision, recall, F1 and the false-positive rate', () => {
    const m = measure(
      [
        { label: 'scam', score: 90 },
        { label: 'scam', score: 30 },
        { label: 'scam', score: 29 },
        { label: 'benign', score: 45 },
        { label: 'benign', score: 0 },
      ],
      30
    );
    expect([m.tp, m.fp, m.fn, m.tn]).toEqual([2, 1, 1, 1]);
    expect(m.precision.value).toBeCloseTo(2 / 3);
    expect(m.recall.value).toBeCloseTo(2 / 3);
    expect(m.f1).toBeCloseTo(2 / 3);
    expect(m.falsePositiveRate.value).toBeCloseTo(0.5);
  });

  it('reports no number, rather than zero, when there is nothing to measure', () => {
    expect(measure([], 30).f1).toBeNull();
    expect(rate(0, 0).value).toBeNull();
  });

  it('matches a published Wilson interval (81 of 263)', () => {
    const r = rate(81, 263);
    expect(r.low).toBeCloseTo(0.2553, 3);
    expect(r.high).toBeCloseTo(0.3662, 3);
  });
});

describe('privacy check', () => {
  it('spots phone numbers in either digit set, and emails', () => {
    expect(privacyWarnings('call 0599 123 456')).toHaveLength(1);
    expect(privacyWarnings('اتصل ٠٥٩٩١٢٣٤٥٦')).toHaveLength(1);
    expect(privacyWarnings('mail me at a@b.com')).toHaveLength(1);
    expect(privacyWarnings('ربحت 10000 شيكل')).toEqual([]);
  });
});
