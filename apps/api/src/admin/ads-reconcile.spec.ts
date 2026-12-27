import { adsClickDigest, reconcileAdsClicks, resetAdsReconcile } from './ads-reconcile';
import type { PrismaService } from '../prisma/prisma.service';

describe('Google Ads lead recheck', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const saved = { ...process.env };
  const lead = (id: string, gclid: string, capturedAt: string, state?: string) => [
    { entityId: id, action: 'ads.attribution.captured', metadata: { clickDigest: adsClickDigest(gclid, 'k'), capturedAt } },
    ...(state ? [{ entityId: id, action: 'ads.attribution.result', metadata: { state, clickDigest: adsClickDigest(gclid, 'k'), capturedAt } }] : []),
  ];
  const database = (logs: unknown[]) => {
    const create = jest.fn();
    const executeRaw = jest.fn();
    return { create, executeRaw, prisma: { auditLog: { findMany: jest.fn().mockResolvedValue(logs), create }, $executeRaw: executeRaw } as unknown as PrismaService };
  };
  beforeEach(() => { resetAdsReconcile(); process.env.ADS_ATTRIBUTION_KEY = 'k'; process.env.GOOGLE_ADS_ORGANIZATION_ID = 'org'; jest.spyOn(console, 'log').mockImplementation(); });
  afterAll(() => { process.env = saved; jest.restoreAllMocks(); });

  it('matches an earlier unmatched lead and leaves verified leads alone', async () => {
    const { prisma, create, executeRaw } = database([...lead('old', 'click-old', '2026-12-20T10:00:00Z', 'UNMATCHED'), ...lead('done', 'click-done', '2026-12-20T10:00:00Z', 'VERIFIED')]);
    const list = jest.fn(async (date: string) => date === '2026-12-20' ? [{ gclid: 'click-old', campaignId: '9', campaignName: 'Buyers' }, { gclid: 'click-done', campaignId: '9', campaignName: 'Buyers' }] : []);
    expect(await reconcileAdsClicks(prisma, 'org', now, list)).toBe(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ entityId: 'old', action: 'ads.attribution.result', metadata: { state: 'VERIFIED', campaignId: '9', clickDate: '2026-12-20' } });
    expect(JSON.stringify(create.mock.calls)).not.toContain('click-old');
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw.mock.calls[0][0].join('')).toContain(`"customFields"->'leadSource' IS NULL`);
  });
  it('runs at most once every 30 minutes and never for another business', async () => {
    const { prisma } = database(lead('a', 'x', '2026-12-26T10:00:00Z'));
    const list = jest.fn().mockResolvedValue([]);
    await reconcileAdsClicks(prisma, 'other', now, list);
    expect(list).not.toHaveBeenCalled();
    await reconcileAdsClicks(prisma, 'org', now, list);
    const calls = list.mock.calls.length;
    await reconcileAdsClicks(prisma, 'org', now + 60_000, list);
    expect(list.mock.calls.length).toBe(calls);
    await reconcileAdsClicks(prisma, 'org', now + 31 * 60_000, list);
    expect(list.mock.calls.length).toBeGreaterThan(calls);
  });
  it('stops asking about old leads Google answered for, but retries after an outage', async () => {
    const { prisma } = database(lead('a', 'x', '2026-12-10T10:00:00Z'));
    const list = jest.fn().mockResolvedValueOnce(null).mockResolvedValue([]);
    await reconcileAdsClicks(prisma, 'org', now, list);
    expect(list).toHaveBeenCalledTimes(3);
    await reconcileAdsClicks(prisma, 'org', now + 31 * 60_000, list);
    expect(list).toHaveBeenCalledTimes(6);
    await reconcileAdsClicks(prisma, 'org', now + 62 * 60_000, list);
    expect(list).toHaveBeenCalledTimes(6);
  });
});
