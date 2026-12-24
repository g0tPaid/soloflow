'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useTheme } from 'next-themes';
import { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Package,
  FileText,
  FileSpreadsheet,
  FileSignature,
  Receipt,
  BadgeCheck,
  Landmark,
  BarChart3,
  Wallet,
  Boxes,
  FolderKanban,
  Contact,
  Settings,
  UserPlus,
  Moon,
  Sun,
  LogOut,
  ChevronLeft,
  Shield,
  Globe2,
  Tag,
} from 'lucide-react';
import { NAV_MODULES, APP_NAME } from '@flowbooks/shared';
import { DROPSHIPPER_INVOICE_PATH, isDropshipperInvoicePath } from '@/lib/invoice-version';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ModuleBackLink, MobileModuleBackBar } from '@/components/layout/module-back-nav';
import { GlobalSearch } from '@/components/layout/global-search';
import { ConnectivityIndicator } from '@/components/offline/connectivity-indicator';
import { useSession } from 'next-auth/react';
import { useOrganizationId } from '@/hooks/use-organization';
import { canManageProjects } from '@/lib/project-access';

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  customers: Users,
  vendors: Contact,
  products: Package,
  invoices: FileText,
  dropshipperInvoices: FileText,
  dropshipperOrders: Boxes,
  invoicesV5: FileText,
  invoicesV8: FileText,
  quotes: FileSpreadsheet,
  quotesV5: FileSpreadsheet,
  expenses: Receipt,
  receipts: BadgeCheck,
  banking: Landmark,
  reports: BarChart3,
  payroll: Wallet,
  inventory: Boxes,
  projects: FolderKanban,
  crm: Contact,
  settings: Settings,
  team: UserPlus,
  exporter: Globe2,
  ndas: FileSignature,
  labels: Tag,
  invitationLetters: FileText,
  exportAccounting: Landmark,
};

const sidebarModules = [...NAV_MODULES.flatMap((item) =>
  item.key === 'invoices'
    ? [
        { ...item, label: 'Invoice 1' },
        { ...item, key: 'dropshipperInvoices', label: 'Dropshippers Invoice', href: DROPSHIPPER_INVOICE_PATH },
        { ...item, key: 'dropshipperOrders', label: 'Dropshipper Orders', href: '/dropshipper-orders' },
        { ...item, key: 'invoicesV5', label: 'Mobile Invoice', href: '/invoices-v5' },
        { ...item, key: 'invoicesV8', label: 'Rep.markets Invoice', href: '/invoices-v8' },
      ]
    : item.key === 'quotes'
    ? [
        { ...item, label: 'Quote 1' },
        { ...item, key: 'quotesV5', label: 'Quote 5 · Mobile', href: '/quotes-v5' },
      ]
    : [item],
), { key: 'exporter', label: 'Exporter Module', href: '/exporter', enabled: true }, { key: 'exportAccounting', label: 'Exporter Module 2', href: '/export-accounting', enabled: true }, { key: 'labels', label: 'Custom Labels', href: '/labels', enabled: true }, { key: 'ndas', label: 'NDA Management', href: '/ndas', enabled: true }, { key: 'invitationLetters', label: 'Invitation letters', href: '/invitation-letters', enabled: true }];

function SidebarDesktop({ organizationName }: { organizationName?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const { data: session } = useSession();
  const { organization } = useOrganizationId();

  async function handleSignOut() {
    await signOut({ redirect: false });
    router.push('/login');
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2 border-b border-sidebar-border px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-sm font-bold text-white">
          SF
        </div>
        {!collapsed && (
          <div className="flex flex-col">
            <span className="text-sm font-semibold">{APP_NAME}</span>
            {organizationName && (
              <span className="max-w-[140px] truncate text-xs text-muted-foreground">{organizationName}</span>
            )}
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-7 w-7"
          onClick={() => setCollapsed(!collapsed)}
        >
          <ChevronLeft className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
        </Button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {sidebarModules.filter((item) => (!['projects','invitationLetters'].includes(item.key) || canManageProjects(organization?.role)) && (item.key !== 'ndas' || organization?.role === 'OWNER' || organization?.role === 'ADMIN')).map((item) => {
          const Icon = iconMap[item.key] || LayoutDashboard;
          const isActive =
            item.href === DROPSHIPPER_INVOICE_PATH
              ? isDropshipperInvoicePath(pathname)
              : item.href === '/settings'
              ? pathname === '/settings'
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const isDisabled = !item.enabled;

          if (isDisabled) {
            return (
              <div
                key={item.key}
                className={cn(
                  'flex cursor-not-allowed items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground/50',
                  collapsed && 'justify-center px-2',
                )}
                title="Coming soon"
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1">{item.label}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">Soon</span>
                  </>
                )}
              </div>
            );
          }

          return (
            <Link
              key={item.key}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                isActive
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                collapsed && 'justify-center px-2',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-sidebar-border p-2">
        {session?.user?.isSuperAdmin ? (
          <Button
            variant="ghost"
            size="sm"
            className={cn('w-full justify-start gap-3', collapsed && 'justify-center px-2')}
            asChild
          >
            <Link href="/admin">
              <Shield className="h-4 w-4" />
              {!collapsed && <span>Super Admin</span>}
            </Link>
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className={cn('w-full justify-start gap-3', collapsed && 'justify-center px-2')}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {!collapsed && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'w-full justify-start gap-3 text-muted-foreground hover:text-destructive',
            collapsed && 'justify-center px-2',
          )}
          onClick={() => void handleSignOut()}
        >
          <LogOut className="h-4 w-4" />
          {!collapsed && <span>Sign out</span>}
        </Button>
      </div>
    </div>
  );
}

export function TopBar() {
  const pathname = usePathname();
  const isHome = pathname === '/dashboard';

  return (
    <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur">
      <div className="flex min-h-14 items-center gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] lg:px-6 lg:pt-2">
        {!isHome ? (
          <div className="shrink-0 lg:hidden">
            <ModuleBackLink showLabel={false} />
          </div>
        ) : null}
        <GlobalSearch />
        <ConnectivityIndicator />
      </div>
    </header>
  );
}

export function AppShell({ children, organizationName }: { children: React.ReactNode; organizationName?: string }) {
  const pathname = usePathname();
  const isHome = pathname === '/dashboard';

  return (
    <div className="min-h-screen bg-background">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex',
        )}
      >
        <SidebarDesktop organizationName={organizationName} />
      </aside>
      <div className="lg:ml-60">
        <TopBar />
        <main className={cn('p-4 lg:p-6', isHome ? 'pb-6' : 'pb-24 lg:pb-6')}>{children}</main>
      </div>
      <MobileModuleBackBar />
    </div>
  );
}

/** @deprecated Mobile sidebar removed — desktop sidebar only */
export function Sidebar(props: { organizationName?: string; mobileOpen?: boolean; setMobileOpen?: (open: boolean) => void }) {
  return <SidebarDesktop organizationName={props.organizationName} />;
}
