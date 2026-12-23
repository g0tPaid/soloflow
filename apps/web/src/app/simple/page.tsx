'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { ChevronRight, LogOut, Plus } from 'lucide-react';
import { SIMPLE_SECTIONS } from '@/components/simple/simple-shell';
import { Button } from '@/components/ui/button';
import { useOrganizationId } from '@/hooks/use-organization';

export default function SimpleHomePage() {
  const { organization, isReady, organizationId } = useOrganizationId();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{organization?.name ?? 'Welcome'}</h1>
      {isReady && !organizationId ? (
        <p role="alert" className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          This login is not connected to a company yet. Ask the account owner to send an invite.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Button asChild size="lg" className="h-14 gap-1.5 px-3 text-base">
          <Link href="/simple/invoices/new"><Plus className="!h-5 !w-5 shrink-0" />New invoice</Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-14 gap-1.5 px-3 text-base">
          <Link href="/simple/quotes/new"><Plus className="!h-5 !w-5 shrink-0" />New quote</Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-14 gap-1.5 px-3 text-base">
          <Link href="/simple/expenses/new"><Plus className="!h-5 !w-5 shrink-0" />Add expense</Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-14 gap-1.5 px-3 text-base">
          <Link href="/simple/customers/new"><Plus className="!h-5 !w-5 shrink-0" />Add customer</Link>
        </Button>
      </div>
      <div className="space-y-3">
        {SIMPLE_SECTIONS.map(({ href, label, hint, icon: Icon }) => (
          <Link key={href} href={href} className="flex items-center gap-4 rounded-2xl border bg-card p-4 shadow-sm active:bg-accent">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <Icon className="h-6 w-6" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">{label}</span>
              <span className="block text-sm text-muted-foreground">{hint}</span>
            </span>
            <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </div>
      <Button
        type="button"
        variant="ghost"
        className="w-full gap-2 text-muted-foreground"
        onClick={() => void signOut({ callbackUrl: '/login?callbackUrl=%2Fsimple' })}
      >
        <LogOut className="h-4 w-4" />Sign out
      </Button>
    </div>
  );
}
