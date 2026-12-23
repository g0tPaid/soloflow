import { describe, expect, it } from 'vitest';
import { vatPeriod } from './vat-period';

const december = new Date('2026-12-23T10:00:00Z');

describe('vatPeriod', () => {
  it('uses calendar quarters and crosses the year', () => {
    expect(vatPeriod('quarterly', 0, december)).toEqual({ from: '2026-10-01', to: '2026-12-31', label: 'Oct–Dec 2026' });
    expect(vatPeriod('quarterly', -4, december)).toMatchObject({ from: '2025-10-01', to: '2025-12-31' });
  });
  it('uses calendar months and handles February', () => {
    expect(vatPeriod('monthly', 0, december)).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(vatPeriod('monthly', -10, december)).toEqual({ from: '2026-02-01', to: '2026-02-28', label: 'Feb 2026' });
  });
});
