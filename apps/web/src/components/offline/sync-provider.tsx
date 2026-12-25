'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { api } from '@/lib/api';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { useOrganizationId } from '@/hooks/use-organization';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { offlineQueryOptions } from '@/lib/offline/network';
import { setSyncHandler, subscribeOfflineChanges } from '@/lib/offline/events';
import { loadInvoiceList } from '@/lib/offline/invoice-list';
import { getOfflineStore } from '@/lib/offline/store';
import { flushOutbox } from '@/lib/offline/sync';

type SyncContextValue = {
  online: boolean;
  pendingCount: number;
  errorCount: number;
  lastError: string | null;
  syncing: boolean;
  requestSync: () => Promise<void>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

const idleSync: SyncContextValue = {
  online: true,
  pendingCount: 0,
  errorCount: 0,
  lastError: null,
  syncing: false,
  requestSync: async () => undefined,
};

export function useSyncStatus() {
  return useContext(SyncContext) ?? idleSync;
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const [pendingCount, setPendingCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const token = session?.accessToken;

  const refreshCounts = useCallback(async () => {
    if (!organizationId) {
      setPendingCount(0);
      setErrorCount(0);
      setLastError(null);
      return;
    }
    const jobs = await getOfflineStore().listOutbox(organizationId).catch(() => []);
    const failed = jobs.filter((job) => job.status === 'error');
    setPendingCount(jobs.filter((job) => job.status === 'pending').length);
    setErrorCount(failed.length);
    setLastError(failed.find((job) => job.lastError)?.lastError ?? null);
  }, [organizationId]);

  const requestSync = useCallback(async () => {
    if (!token || !organizationId) return;
    setSyncing(true);
    try {
      const result = await flushOutbox(
        getOfflineStore(),
        organizationId,
        { createInvoice: (data) => api.invoices.create(token, organizationId, data) },
        { isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine) },
      );
      if (result.synced > 0 || result.failed > 0) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] }),
          queryClient.invalidateQueries({ queryKey: ['invoice'] }),
        ]);
      }
    } finally {
      setSyncing(false);
      await refreshCounts();
    }
  }, [token, organizationId, queryClient, refreshCounts]);

  useEffect(() => {
    return setSyncHandler(() => {
      void requestSync();
    });
  }, [requestSync]);

  useEffect(() => {
    void refreshCounts();
    return subscribeOfflineChanges(() => {
      void refreshCounts();
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
    });
  }, [refreshCounts, queryClient]);

  useEffect(() => {
    if (!token || !organizationId || !online) return;
    void requestSync();
    void queryClient.prefetchQuery({
      queryKey: ['customers', organizationId],
      queryFn: () => loadCustomers({ token, organizationId }),
    });
    void queryClient.prefetchQuery({
      queryKey: ['products', organizationId],
      queryFn: () => loadProducts({ token, organizationId }),
    });
    void queryClient.prefetchInfiniteQuery({
      // Must equal the invoices page key (no filter, all invoices) or the list loads twice.
      queryKey: ['invoices', organizationId, null, false],
      queryFn: ({ pageParam }) =>
        loadInvoiceList({ token, organizationId, params: { page: pageParam, limit: 50 } }),
      initialPageParam: 1,
      staleTime: 0,
      ...offlineQueryOptions,
    });
  }, [token, organizationId, online, requestSync, queryClient]);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible') void requestSync();
    }
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [requestSync]);

  return (
    <SyncContext.Provider value={{ online, pendingCount, errorCount, lastError, syncing, requestSync }}>
      {children}
    </SyncContext.Provider>
  );
}
