import { createHmac } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { listAdsClicks, type AdsClick } from './google-ads-reporting';

const day = 86_400_000;
const retryAfter = 30 * 60_000;
// Google only keeps click records for 90 days.
const lookback = 89;
type Evidence = { clickDigest?: string; capturedAt?: string; state?: string };

export function adsClickDigest(gclid: string, key: string) {
  return createHmac('sha256', key).update('ads-click-v1:' + gclid).digest('hex');
}

let lastRun = 0;
let running: Promise<number> | undefined;
const gaveUp = new Set<string>();
export function resetAdsReconcile() { lastRun = 0; running = undefined; gaveUp.clear(); }

/**
 * Google publishes click records some hours after the click, so the lookup made when
 * a WhatsApp message arrives usually finds nothing. Match those leads again later by
 * comparing digests of the day's clicks; raw click IDs are never stored.
 */
export async function reconcileAdsClicks(prisma: PrismaService, organizationId: string, now = Date.now(), list = listAdsClicks): Promise<number> {
  const key = process.env.ADS_ATTRIBUTION_KEY;
  if (!key || organizationId !== process.env.GOOGLE_ADS_ORGANIZATION_ID) return 0;
  if (running) return running;
  if (now - lastRun < retryAfter) return 0;
  lastRun = now;
  running = reconcile(prisma, organizationId, key, now, list).finally(() => { running = undefined; });
  return running;
}

async function reconcile(prisma: PrismaService, organizationId: string, key: string, now: number, list: (date: string) => Promise<AdsClick[] | null>) {
  const logs = await prisma.auditLog.findMany({
    where: { organizationId, entityType: 'customer', action: { in: ['ads.attribution.captured', 'ads.attribution.result'] }, createdAt: { gte: new Date(now - lookback * day) } },
    select: { entityId: true, action: true, metadata: true }, orderBy: { createdAt: 'asc' },
  });
  const leads = new Map<string, Evidence>();
  for (const log of logs) {
    if (!log.entityId || !log.metadata || typeof log.metadata !== 'object' || Array.isArray(log.metadata)) continue;
    const metadata = log.metadata as Evidence;
    if (log.action === 'ads.attribution.captured') leads.set(log.entityId, metadata);
    else if (leads.has(log.entityId)) leads.set(log.entityId, { ...leads.get(log.entityId), ...metadata });
  }
  if (!leads.size) return 0;

  // A sealed ad reference already proves these came from a Google ad.
  // Never replace a source that staff chose or cleared.
  await prisma.$executeRaw`UPDATE customers
    SET "customFields" = coalesce("customFields", '{}'::jsonb) || '{"leadSource":"GOOGLE_ADS","leadSourceBy":"AUTO"}'::jsonb
    WHERE "organizationId" = ${organizationId} AND id = ANY(${[...leads.keys()]}) AND "customFields"->'leadSource' IS NULL`;

  const open = [...leads].flatMap(([customerId, e]) => {
    const captured = Date.parse(e.capturedAt ?? '');
    if (e.state === 'VERIFIED' || !e.clickDigest || !Number.isFinite(captured) || gaveUp.has(e.clickDigest)) return [];
    // The account's day can differ from UTC, so check the days either side too.
    const dates = [-1, 0, 1].map(n => captured + n * day)
      .filter(t => t <= now + day && t >= now - lookback * day)
      .map(t => new Date(t).toISOString().slice(0, 10));
    return [{ customerId, digest: e.clickDigest, capturedAt: e.capturedAt!, captured, dates }];
  });
  const dates = [...new Set(open.flatMap(lead => lead.dates))];
  const clicks = new Map<string, AdsClick & { clickDate: string }>();
  const failed = new Set<string>();
  const queue = [...dates];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let date = queue.shift(); date; date = queue.shift()) {
      const rows = await list(date).catch(() => null);
      if (!rows) { failed.add(date); continue; }
      for (const row of rows) clicks.set(adsClickDigest(row.gclid, key), { ...row, clickDate: date });
    }
  }));
  let matched = 0;
  for (const lead of open) {
    const click = clicks.get(lead.digest);
    if (click) {
      await prisma.auditLog.create({ data: { organizationId, action: 'ads.attribution.result', entityType: 'customer', entityId: lead.customerId,
        metadata: { state: 'VERIFIED', clickDigest: lead.digest, capturedAt: lead.capturedAt, campaignId: click.campaignId, campaignName: click.campaignName, clickDate: click.clickDate } } });
      matched++;
    } else if (now - lead.captured > 3 * day && !lead.dates.some(date => failed.has(date))) gaveUp.add(lead.digest);
  }
  console.log('Ads attribution recheck: ' + matched + ' of ' + open.length + ' matched, ' + failed.size + ' of ' + dates.length + ' days unavailable');
  return matched;
}
