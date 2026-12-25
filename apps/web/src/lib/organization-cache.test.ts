import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Organization } from '@/lib/api';
import { clearOrganizationCache, loadOrganizations, ORGANIZATION_CACHE_MS } from './organization-cache';

const orgs = [{ id: 'org_1' }] as Organization[];

describe('loadOrganizations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearOrganizationCache();
  });
  afterEach(() => vi.useRealTimers());

  it('shares one request between components that mount together', async () => {
    const fetchList = vi.fn().mockResolvedValue(orgs);
    const results = await Promise.all([1, 2, 3].map(() => loadOrganizations('a', fetchList)));
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(results).toEqual([orgs, orgs, orgs]);
  });

  it('never reuses another session and refreshes once the entry expires', async () => {
    const fetchList = vi.fn().mockResolvedValue(orgs);
    await loadOrganizations('a', fetchList);
    await loadOrganizations('b', fetchList);
    expect(fetchList).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(ORGANIZATION_CACHE_MS);
    await loadOrganizations('b', fetchList);
    expect(fetchList).toHaveBeenCalledTimes(3);
  });

  it('asks again after a failure or an explicit clear', async () => {
    const fetchList = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(orgs);
    await expect(loadOrganizations('a', fetchList)).rejects.toThrow('offline');
    await loadOrganizations('a', fetchList);
    clearOrganizationCache();
    await loadOrganizations('a', fetchList);
    expect(fetchList).toHaveBeenCalledTimes(3);
  });
});
