export const LEAD_SOURCES = ['GOOGLE_ADS', 'META_ADS', 'WEBSITE', 'SOCIAL_POST', 'REFERRAL', 'OTHER'] as const;
export type LeadSource = typeof LEAD_SOURCES[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  GOOGLE_ADS: 'Google ad',
  META_ADS: 'Facebook / Instagram ad',
  WEBSITE: 'Google search / website',
  SOCIAL_POST: 'Social media post',
  REFERRAL: 'Friend / referral',
  OTHER: 'Other',
};

export type LeadSourceInfo = {
  source: LeadSource | null;
  /** True when SoloFlow filled it in from an ad click, false when staff chose it. */
  automatic: boolean;
  /** The Facebook or Instagram ad the customer tapped, when known. */
  ad: { id: string; headline: string } | null;
};

export function isLeadSource(value: unknown): value is LeadSource {
  return typeof value === 'string' && (LEAD_SOURCES as readonly string[]).includes(value);
}

export function leadSourceFromFields(fields: unknown): LeadSourceInfo {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { source: null, automatic: false, ad: null };
  const { leadSource, leadSourceBy, leadAd } = fields as Record<string, unknown>;
  const source = isLeadSource(leadSource) ? leadSource : null;
  const saved = leadAd && typeof leadAd === 'object' && !Array.isArray(leadAd) ? leadAd as Record<string, unknown> : null;
  const ad = source === 'META_ADS' && typeof saved?.id === 'string'
    ? { id: saved.id, headline: typeof saved.headline === 'string' ? saved.headline : '' } : null;
  return { source, automatic: source !== null && leadSourceBy === 'AUTO', ad };
}
