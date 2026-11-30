'use client';

import { useSession } from 'next-auth/react';
import { useOrganizationId } from '@/hooks/use-organization';
import { SettingsNav } from '@/components/settings/settings-nav';
import { WhatsAppSettings } from '@/components/settings/whatsapp-settings';

export default function WhatsAppSettingsPage() {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <SettingsNav />
      {organizationId && session?.accessToken ? (
        <WhatsAppSettings token={session.accessToken} organizationId={organizationId} />
      ) : (
        <p className="text-sm text-muted-foreground">Loading…</p>
      )}
    </div>
  );
}
