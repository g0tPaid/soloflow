'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';

type Status = { configured: boolean; connected: boolean };
type Location = { name: string; title: string; storeCode?: string };

export default function BusinessProfilePage() {
  const { data: session, status: sessionStatus } = useSession();
  const { organizationId, organization, isReady } = useOrganizationId();
  const allowed = !!organizationId && ['OWNER', 'ADMIN'].includes(organization?.role ?? '');
  const credentials = { token: session?.accessToken, organizationId: organizationId ?? undefined };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [oauthFailed] = useState(() => typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('google') === 'connection_failed');
  const key = ['business-profile', organizationId, session?.user?.id];
  const connection = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<Status>('/google-business-profile', credentials),
    enabled: allowed && !!credentials.token,
    retry: false,
  });
  const locations = useQuery({
    queryKey: [...key, 'locations'],
    queryFn: () => apiFetch<{ locations: Location[] }>('/google-business-profile/locations', credentials),
    enabled: allowed && !!credentials.token && !!connection.data?.connected,
    retry: false,
    refetchOnWindowFocus: false,
  });

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const { url } = await apiFetch<{ url: string }>('/google-business-profile/connect', { ...credentials, method: 'POST' });
      window.location.assign(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection could not be started.');
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError('');
    try {
      await apiFetch('/google-business-profile/connection', { ...credentials, method: 'DELETE' });
      await connection.refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SoloFlow could not disconnect Google.');
    } finally {
      setBusy(false);
    }
  }

  if (sessionStatus === 'loading' || !isReady) return <p>Loading.</p>;
  if (!allowed) return <p>Google Business Profile requires organization administrator access.</p>;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Google Business Profile</h1>
      <p className="text-sm text-muted-foreground">View the locations managed by your connected Google account.</p>
      {(error || connection.error || locations.error || oauthFailed) && (
        <p role="alert" className="text-sm text-destructive">
          {error || connection.error?.message || locations.error?.message || 'Google authorization did not complete. Try connecting again.'}
        </p>
      )}
      {connection.isLoading && <p>Checking connection.</p>}
      {connection.data && !connection.data.configured && <p>Google OAuth credentials are required to connect.</p>}
      {connection.data?.configured && (
        <div className="flex flex-wrap gap-2">
          <button className="rounded-md border px-3 py-2 text-sm" disabled={busy} onClick={() => void connect()}>
            {connection.data.connected ? 'Reconnect Google' : 'Connect Google'}
          </button>
          {connection.data.connected && (
            <>
              <button className="rounded-md border px-3 py-2 text-sm" disabled={busy || locations.isFetching} onClick={() => void locations.refetch()}>Refresh locations</button>
              <button className="rounded-md border px-3 py-2 text-sm" disabled={busy} onClick={() => void disconnect()}>Disconnect SoloFlow</button>
            </>
          )}
        </div>
      )}
      {connection.data?.connected && locations.isFetching && <p>Reading Google locations.</p>}
      {connection.data?.connected && locations.data && (
        locations.data.locations.length ? (
          <ul className="divide-y rounded-lg border bg-card">
            {locations.data.locations.map(location => (
              <li className="p-3" key={location.name}>
                <p className="font-medium">{location.title}</p>
                {location.storeCode && <p className="text-sm text-muted-foreground">{location.storeCode}</p>}
              </li>
            ))}
          </ul>
        ) : <p>Google returned no locations for this account.</p>
      )}
    </section>
  );
}
