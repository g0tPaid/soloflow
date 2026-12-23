'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BadgeCheck, BarChart3, FileSpreadsheet, FileText, Home, Users, Wallet } from 'lucide-react';
import { ConnectivityIndicator } from '@/components/offline/connectivity-indicator';
import { cn } from '@/lib/utils';

export const SIMPLE_SECTIONS = [
  { href: '/simple/invoices', label: 'Invoices', hint: 'Create, send and record payments', icon: FileText },
  { href: '/simple/receipts', label: 'Receipts', hint: 'Send a receipt for money received', icon: BadgeCheck },
  { href: '/simple/quotes', label: 'Quotes', hint: 'Send a price, then turn it into an invoice', icon: FileSpreadsheet },
  { href: '/simple/expenses', label: 'Expenses', hint: 'Add bills you paid, and your vendors', icon: Wallet },
  { href: '/simple/customers', label: 'Customers', hint: 'Add customers and change their details', icon: Users },
  { href: '/simple/vat', label: 'VAT report', hint: 'UAE VAT totals for your return', icon: BarChart3 },
] as const;

// Only five fit on a phone; receipts and customers are opened from Home.
const TAB_PATHS: string[] = ['/simple/invoices', '/simple/quotes', '/simple/expenses', '/simple/vat'];
const TABS = [{ href: '/simple', label: 'Home', icon: Home }, ...SIMPLE_SECTIONS.filter(({ href }) => TAB_PATHS.includes(href))];

export function SimpleShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-3xl items-center justify-between gap-2 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <Link href="/simple" className="flex items-center gap-2 text-base font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-sm font-bold text-white">SF</span>
            SoloFlow
          </Link>
          <ConnectivityIndicator />
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4 pb-28">{children}</main>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid max-w-3xl grid-cols-5">
          {TABS.map(({ href, label, icon: Icon }) => {
            const active = href === '/simple' ? pathname === href : pathname.startsWith(href) || (href === '/simple/expenses' && pathname.startsWith('/simple/vendors'));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-medium',
                  active ? 'text-red-600' : 'text-muted-foreground',
                )}
              >
                <Icon className="h-6 w-6" aria-hidden />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
