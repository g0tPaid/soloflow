import { reportPeriod, summarizeMetrics } from './google-ads-reporting';

describe('Google Ads reporting', () => {
  it('only allows predefined reporting periods', () => {
    expect(reportPeriod('7')).toBe('LAST_7_DAYS');
    expect(reportPeriod('14')).toBe('LAST_14_DAYS');
    expect(reportPeriod('30')).toBe('LAST_30_DAYS');
    expect(() => reportPeriod('TODAY')).toThrow();
    expect(() => reportPeriod('constructor')).toThrow();
    expect(() => reportPeriod(['7'])).toThrow();
  });
  it('converts cost micros to the account currency and preserves fractions', () => {
    expect(summarizeMetrics({ impressions: '100', clicks: '12', costMicros: '12340000', conversions: 1.5, conversionsValue: 70 })).toEqual({ impressions: 100, clicks: 12, spend: 12.34, conversions: 1.5, conversionValue: 70 });
  });
  it('handles missing metrics without fabricated values', () => {
    expect(summarizeMetrics()).toEqual({ impressions: 0, clicks: 0, spend: 0, conversions: 0, conversionValue: 0 });
  });
});
