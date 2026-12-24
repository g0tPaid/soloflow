import { describe, expect, it } from 'vitest';
import { fillIn, isNumbered, newElement, readDesign, validDesignSize, wrapLines } from './design';

const size = { width: 50, height: 80 };

describe('custom labels', () => {
  it('fills in numbers, dates and times', () => {
    const now = new Date(2026, 0, 5, 9, 7);
    expect(fillIn('Box {n:3} of {n}', 7, now)).toBe('Box 007 of 7');
    expect(fillIn('{date} {time} {other}', 1, now)).toBe('05/01/2026 09:07 {other}');
  });
  it('knows when copies need their own number', () => {
    const text = newElement('text', size, { text: 'Box {n:3}' });
    expect(isNumbered({ ...size, elements: [text] })).toBe(true);
    expect(isNumbered({ ...size, elements: [{ ...text, text: 'Box' }] })).toBe(false);
  });
  it('wraps words, keeps line breaks and reports split words', () => {
    const wrap = (t: string, w: number) => wrapLines(x => x.length, t, w);
    expect(wrap('Green Oak Trading\nDubai', 9)).toEqual({ lines: ['Green Oak', 'Trading', 'Dubai'], split: false });
    expect(wrap('ABCDEFG', 3)).toEqual({ lines: ['ABC', 'DEF', 'G'], split: true });
  });
  it('limits label sizes', () => {
    expect(validDesignSize(size)).toBe(true);
    expect(validDesignSize({ width: 59, height: 80 })).toBe(false);
    expect(validDesignSize({ width: Number.NaN, height: 80 })).toBe(false);
  });
  it('restores saved designs and drops anything unsafe', () => {
    const design = { ...size, elements: [newElement('text', size, { text: 'Hi' }), newElement('line', size)] };
    expect(readDesign(JSON.parse(JSON.stringify(design)))).toEqual(design);
    expect(readDesign({ ...size, elements: [{ kind: 'image', src: 'https://example.com/x.png' }, { kind: 'script' }, null] })?.elements).toEqual([]);
    expect(readDesign({ width: 500, height: 80, elements: [] })).toBeNull();
    expect(readDesign(null)).toBeNull();
  });
});
