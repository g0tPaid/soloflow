import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { sign } from 'node:crypto';

type AccountKey = { client_email: string; private_key: string };
type AdsMetrics = { impressions?: string; clicks?: string; costMicros?: string; conversions?: number; conversionsValue?: number };
type AdsRow = { clickView?: { gclid?: string }; campaign?: { id?: string; name?: string; status?: string }; customer?: { currencyCode?: string; timeZone?: string }; metrics?: AdsMetrics; searchTermView?: { searchTerm?: string } };
type StreamPage = { results?: AdsRow[] };

const scope = 'https://www.googleapis.com/auth/adwords';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const base64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
export function reportPeriod(value: unknown) {
  const periods: Record<string, string> = { '7': 'LAST_7_DAYS', '14': 'LAST_14_DAYS', '30': 'LAST_30_DAYS' };
  if (typeof value !== 'string' || !Object.hasOwn(periods, value)) throw new BadRequestException('Choose 7, 14 or 30 days.');
  return periods[value];
}
export function summarizeMetrics(m: AdsMetrics = {}) {
  const impressions = Number(m.impressions ?? 0), clicks = Number(m.clicks ?? 0), spend = Number(m.costMicros ?? 0) / 1_000_000;
  const conversions = Number(m.conversions ?? 0), conversionValue = Number(m.conversionsValue ?? 0);
  return { impressions, clicks, spend, conversions, conversionValue };
}
let cachedToken: { token: string; until: number } | undefined;
const reportCache = new Map<string, { until: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();

async function accessToken(key: AccountKey) {
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.token;
  const now = Math.floor(Date.now() / 1000);
  const assertion = base64({ alg: 'RS256', typ: 'JWT' }) + '.' + base64({ iss: key.client_email, scope, aud: tokenUrl, iat: now, exp: now + 3600 });
  const jwt = assertion + '.' + sign('RSA-SHA256', Buffer.from(assertion), key.private_key).toString('base64url');
  const response = await fetch(tokenUrl, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000), body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  if (!response.ok) throw new ServiceUnavailableException('Google Ads authentication failed. Check the service account credentials.');
  const value = await response.json() as { access_token?: string; expires_in?: number };
  if (!value.access_token) throw new ServiceUnavailableException('Google Ads authentication failed.');
  cachedToken = { token: value.access_token, until: Date.now() + Math.max(0, (Number(value.expires_in ?? 3600) - 120) * 1000) };
  return value.access_token;
}

async function search(customer: string, token: string, query: string): Promise<AdsRow[]> {
  const response = await fetch('https://googleads.googleapis.com/v26/customers/' + customer + '/googleAds:searchStream', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!response.ok) throw new ServiceUnavailableException('Google Ads reporting is unavailable. Confirm Explorer access and the read-only account grant.');
  const pages = await response.json() as StreamPage[];
  return pages.flatMap(page => page.results ?? []);
}

async function loadReport(customer: string, key: AccountKey, period: string) {
  const token = await accessToken(key);
  const fields = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value';
  const rows = await search(customer, token, 'SELECT campaign.id, campaign.name, campaign.status, customer.currency_code, ' + fields + ' FROM campaign WHERE segments.date DURING ' + period);
  const campaigns = rows.map(row => ({ id: row.campaign?.id ?? '', name: row.campaign?.name ?? '', status: row.campaign?.status ?? '', ...summarizeMetrics(row.metrics) })).sort((a, b) => b.spend - a.spend);
  const totals = campaigns.reduce((sum, row) => ({ impressions: sum.impressions + row.impressions, clicks: sum.clicks + row.clicks, spend: sum.spend + row.spend, conversions: sum.conversions + row.conversions, conversionValue: sum.conversionValue + row.conversionValue }), summarizeMetrics());
  const account = await search(customer, token, 'SELECT customer.currency_code, customer.time_zone FROM customer LIMIT 1');
  return { currency: account[0]?.customer?.currencyCode ?? rows[0]?.customer?.currencyCode ?? null, timeZone: account[0]?.customer?.timeZone ?? 'Asia/Shanghai', totals, campaigns, fetchedAt: new Date().toISOString() };
}

export async function googleAdsReport(days: unknown = '30') {
  const period = reportPeriod(days);
  const customer = process.env.GOOGLE_ADS_CUSTOMER_ID?.replace(/-/g, '') ?? '';
  const json = process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  if (!json || !/^\d{10}$/.test(customer)) return { configured: false };
  const cached = reportCache.get(period);
  if (cached && cached.until > Date.now()) return cached.value;
  const active = pending.get(period);
  if (active) return active;
  const work = (async () => {
    try {
      const key = JSON.parse(json) as AccountKey;
      if (typeof key.client_email !== 'string' || typeof key.private_key !== 'string') throw new Error('Invalid key');
      const value = { configured: true, ...await loadReport(customer, key, period) };
      reportCache.set(period, { until: Date.now() + 300000, value });
      return value;
    } catch (e) {
      if (e instanceof ServiceUnavailableException) throw e;
      throw new ServiceUnavailableException('Google Ads reporting could not be loaded. Check configuration and try again.');
    } finally { pending.delete(period); }
  })();
  pending.set(period, work);
  return work;
}

export type AdsClick = { gclid: string; campaignId: string; campaignName: string };

/** Every ad click on one account day, or null when Google could not answer. */
export async function listAdsClicks(date: string): Promise<AdsClick[] | null> {
  const customer = process.env.GOOGLE_ADS_CUSTOMER_ID?.replace(/-/g, '') ?? '';
  const json = process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  if (!json || !/^\d{10}$/.test(customer) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  try {
    const token = await accessToken(JSON.parse(json) as AccountKey);
    const rows = await search(customer, token, "SELECT click_view.gclid, campaign.id, campaign.name FROM click_view WHERE segments.date = '" + date + "'");
    return rows.flatMap(row => row.clickView?.gclid && row.campaign?.id
      ? [{ gclid: row.clickView.gclid, campaignId: row.campaign.id, campaignName: row.campaign.name ?? '' }] : []);
  } catch { return null; }
}

/** Resolve a single verified click against Google Ads; never send CRM identifiers. */
export async function findAdsClickCampaign(gclid: string, capturedAt: number) {
  if (!/^[A-Za-z0-9_-]{8,180}$/.test(gclid) || !Number.isInteger(capturedAt)) return null;
  const customer = process.env.GOOGLE_ADS_CUSTOMER_ID?.replace(/-/g, '') ?? '';
  const json = process.env.GOOGLE_ADS_SERVICE_ACCOUNT_JSON;
  if (!json || !/^\d{10}$/.test(customer)) return null;
  try {
    const token = await accessToken(JSON.parse(json) as AccountKey);
    const dates = [0, 1, -1].map(offset => new Date(capturedAt * 1000 + offset * 86400000).toISOString().slice(0, 10));
    for (const date of dates) {
      // Validate the day and click ID before inserting into the fixed query.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      let rows: AdsRow[];
      try { rows = await search(customer, token, "SELECT campaign.id, campaign.name FROM click_view WHERE segments.date = '" + date + "' AND click_view.gclid = '" + gclid + "' LIMIT 1"); } catch { continue; }
      const campaign = rows[0]?.campaign;
      if (campaign?.id && /^\d+$/.test(campaign.id)) return { campaignId: campaign.id, campaignName: campaign.name ?? '', clickDate: date };
    }
  } catch { /* leave the lead unverified, never guess a campaign */ }
  return null;
}
