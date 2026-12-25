'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { api, type Organization } from '@/lib/api';
import { DEFAULT_CURRENCY } from '@flowbooks/shared';
import { isLikelyOfflineError } from '@/lib/offline/network';
import { getOfflineStore } from '@/lib/offline/store';
import { loadOrganizations } from '@/lib/organization-cache';
import { cachePrintImageUrls, collectOrganizationImageUrls } from '@/lib/print-pdf/embed-print-images';

export const ORG_STORAGE_KEY = 'soloflow_org_id';
export const LEGACY_ORG_STORAGE_KEY = 'flowbooks_org_id';

/** The organization object last saved for offline use, so shared results are stored once. */
let savedOrganization: Organization | null = null;

function saveForOffline(organization: Organization) {
  if (savedOrganization === organization) return;
  savedOrganization = organization;
  void getOfflineStore().writeOrganization(organization).catch(() => undefined);
  void cachePrintImageUrls(collectOrganizationImageUrls(organization)).catch(() => undefined);
}

export function useOrganizationId() {
  const { data: session, status } = useSession();
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const businessCurrency = organization?.settings?.currency ?? DEFAULT_CURRENCY;

  useEffect(() => {
    if (status === 'loading') return;

    let cancelled = false;

    async function resolveOrganization() {
      const stored =
        localStorage.getItem(ORG_STORAGE_KEY) ?? localStorage.getItem(LEGACY_ORG_STORAGE_KEY);
      const token = session?.accessToken;

      if (!token) {
        if (!cancelled) {
          setOrganizationId(stored);
          setOrganization(null);
          setIsReady(true);
        }
        return;
      }

      try {
        const orgs = await loadOrganizations(token, api.organizations.list);
        if (cancelled) return;

        if (orgs.length === 0) {
          setOrganizationId(null);
          setOrganization(null);
          localStorage.removeItem(ORG_STORAGE_KEY);
          setError(null);
          setIsReady(true);
          return;
        }

        const match = stored ? orgs.find((org) => org.id === stored) : undefined;
        const active = match ?? orgs[0];
        localStorage.setItem(ORG_STORAGE_KEY, active.id);
        setOrganizationId(active.id);
        setOrganization(active as Organization);
        setError(null);
        saveForOffline(active as Organization);
      } catch (err) {
        if (cancelled) return;
        setOrganizationId(stored);
        const cached =
          stored && isLikelyOfflineError(err)
            ? await getOfflineStore().readOrganization(stored).catch(() => null)
            : null;
        if (cancelled) return;
        setOrganization(cached);
        setError(cached ? null : err instanceof Error ? err.message : 'Failed to load organization');
      } finally {
        if (!cancelled) setIsReady(true);
      }
    }

    void resolveOrganization();

    return () => {
      cancelled = true;
    };
  }, [session?.accessToken, status]);

  return { organizationId, organization, businessCurrency, isReady, error, sessionStatus: status };
}
