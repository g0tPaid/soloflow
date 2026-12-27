import { describe, expect, it } from 'vitest';
import { leadSourceFromFields } from './lead-source';

describe('leadSourceFromFields', () => {
  it('treats missing, cleared and unknown values as not marked', () => {
    for (const fields of [null, [], {}, { leadSource: null, leadSourceBy: 'STAFF' }, { leadSource: 'TV' }]) {
      expect(leadSourceFromFields(fields)).toEqual({ source: null, automatic: false, ad: null });
    }
  });
  it('shows the ad only while the source is a Facebook or Instagram ad', () => {
    const leadAd = { id: '123', headline: 'Products' };
    expect(leadSourceFromFields({ leadSource: 'META_ADS', leadSourceBy: 'AUTO', leadAd })).toEqual({ source: 'META_ADS', automatic: true, ad: leadAd });
    expect(leadSourceFromFields({ leadSource: 'REFERRAL', leadSourceBy: 'STAFF', leadAd })).toEqual({ source: 'REFERRAL', automatic: false, ad: null });
  });
});
