import type { Organization } from '@/lib/api';

/** Matches the default query staleTime, so every screen sees one refresh rhythm. */
export const ORGANIZATION_CACHE_MS = 60_000;

type Entry = { token: string; expiresAt: number; request: Promise<Organization[]> };

let entry: Entry | null = null;

/**
 * One organization list request shared by every component on the page.
 * The payload carries the logo and invoice artwork, so asking for it once per
 * component is slow. Failures are not kept, so the next caller tries again.
 */
export function loadOrganizations(
  token: string,
  fetchList: (token: string) => Promise<Organization[]>,
): Promise<Organization[]> {
  if (entry && entry.token === token && Date.now() < entry.expiresAt) return entry.request;
  const next: Entry = {
    token,
    expiresAt: Date.now() + ORGANIZATION_CACHE_MS,
    request: fetchList(token),
  };
  entry = next;
  next.request.catch(() => {
    if (entry === next) entry = null;
  });
  return next.request;
}

/** Call after anything that changes the organization or the user's memberships. */
export function clearOrganizationCache() {
  entry = null;
}
