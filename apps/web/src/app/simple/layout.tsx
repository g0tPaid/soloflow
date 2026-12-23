import type { Metadata } from 'next';
import { SyncProvider } from '@/components/offline/sync-provider';
import { SimpleModeProvider } from '@/components/simple/simple-mode';
import { SimpleShell } from '@/components/simple/simple-shell';

export const metadata: Metadata = { title: 'Invoicing' };

export default function SimpleLayout({ children }: { children: React.ReactNode }) {
  return (
    <SyncProvider>
      <SimpleModeProvider>
        <SimpleShell>{children}</SimpleShell>
      </SimpleModeProvider>
    </SyncProvider>
  );
}
