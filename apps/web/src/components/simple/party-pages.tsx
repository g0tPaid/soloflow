'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react';
import { SimplePartyForm, type PartyDetails, type PartyKind } from '@/components/simple/simple-customer-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useOrganizationId } from '@/hooks/use-organization';
import { api, type Customer, type PaginatedResult } from '@/lib/api';

const TEXT = {
  customer: { title: 'Customers', path: '/simple/customers', queryKey: 'customers', client: api.customers },
  vendor: { title: 'Vendors', path: '/simple/vendors', queryKey: 'vendors', client: api.vendors },
} as const;

/** Every page of a list, for pickers and search that must not miss older entries. */
export async function loadAllPages<T>(load: (page: number) => Promise<PaginatedResult<T>>) {
  const first = await load(1);
  const rows = [...first.data];
  for (let page = 2; page <= first.pagination.totalPages; page += 1) rows.push(...(await load(page)).data);
  return rows;
}

export function useParties(kind: PartyKind) {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const token = session?.accessToken;
  return useQuery({
    queryKey: [TEXT[kind].queryKey, organizationId, 'simple-all'],
    queryFn: () => loadAllPages<Customer>((page) => TEXT[kind].client.list(token!, organizationId!, { page, limit: 100 })),
    enabled: !!token && !!organizationId,
  });
}

/** Creates a customer or vendor, or updates the one with `id`, and refreshes every list that shows it. */
export function useSaveParty(kind: PartyKind) {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const queryClient = useQueryClient();
  return async (data: PartyDetails, id?: string): Promise<Customer> => {
    const token = session?.accessToken;
    if (!token || !organizationId) throw new Error('Please sign out and sign in again, then retry.');
    const { client, queryKey } = TEXT[kind];
    const saved = id ? await client.update(token, organizationId, id, data) : await client.create(token, organizationId, data);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [queryKey, organizationId] }),
      // A vendor's TRN decides whether purchase VAT is deducted.
      queryClient.invalidateQueries({ queryKey: ['reports-vat', organizationId] }),
    ]);
    return saved;
  };
}

export function PartyListPage({ kind }: { kind: PartyKind }) {
  const { title, path } = TEXT[kind];
  const [search, setSearch] = useState('');
  const { data, isLoading, error } = useParties(kind);
  const term = search.trim().toLowerCase();
  const rows = (data ?? []).filter((row) => !term || [row.name, row.phone, row.taxId].some((value) => value?.toLowerCase().includes(term)));

  return (
    <div className="space-y-4">
      {kind === 'vendor' ? <BackLink href="/simple/expenses">Expenses</BackLink> : null}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Button asChild size="lg"><Link href={`${path}/new`}><Plus className="mr-2 h-4 w-4" />Add {kind}</Link></Button>
      </div>
      {data && data.length > 5 ? (
        <Input type="search" aria-label={`Search ${title.toLowerCase()}`} placeholder="Search name, phone or TRN" className="h-11 text-base" value={search} onChange={(event) => setSearch(event.target.value)} />
      ) : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : `Could not load ${title.toLowerCase()}.`}</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-muted" /> : null}
      {data && rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-8 text-center text-muted-foreground">{term ? 'Nothing found.' : `No ${title.toLowerCase()} yet.`}</p>
      ) : null}
      <div className="space-y-3">
        {rows.map((row) => (
          <Link key={row.id} href={`${path}/${row.id}`} className="flex items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm active:bg-accent">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold">{row.name}</span>
              {row.phone ? <span className="block text-sm text-muted-foreground">{row.phone}</span> : null}
              {row.taxId ? <span className="block text-sm text-muted-foreground">TRN {row.taxId}</span> : null}
              {kind === 'vendor' && !row.taxId?.trim() ? <span className="block text-sm text-amber-800">No TRN: VAT not deducted</span> : null}
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        ))}
      </div>
    </div>
  );
}

export function PartyNewPage({ kind }: { kind: PartyKind }) {
  const router = useRouter();
  const save = useSaveParty(kind);
  const { organizationId, businessCurrency } = useOrganizationId();
  const { path, title } = TEXT[kind];
  return (
    <div className="space-y-4">
      <BackLink href={path}>{title}</BackLink>
      {organizationId ? (
        <section className="rounded-2xl border bg-card shadow-sm">
          <SimplePartyForm kind={kind} currency={businessCurrency} onSave={async (data) => { await save(data); router.push(path); }} onCancel={() => router.push(path)} />
        </section>
      ) : <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
    </div>
  );
}

export function PartyEditPage({ kind }: { kind: PartyKind }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const save = useSaveParty(kind);
  const { data: session } = useSession();
  const { organizationId, businessCurrency } = useOrganizationId();
  const { path, title, queryKey, client } = TEXT[kind];
  const { data, error } = useQuery({
    queryKey: [queryKey, organizationId, 'simple-one', id],
    queryFn: () => client.get(session!.accessToken!, organizationId!, id),
    enabled: !!session?.accessToken && !!organizationId,
    // Always start editing from the saved details, never from an older copy.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="space-y-4">
      <BackLink href={path}>{title}</BackLink>
      {error ? <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : `Could not load this ${kind}.`}</p> : null}
      {data ? (
        <section className="rounded-2xl border bg-card shadow-sm">
          <SimplePartyForm key={data.id} kind={kind} currency={businessCurrency} initial={data} onSave={async (details) => { await save(details, data.id); router.push(path); }} onCancel={() => router.push(path)} />
        </section>
      ) : error ? null : <div className="h-64 animate-pulse rounded-2xl bg-muted" />}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground">
      <ArrowLeft className="h-4 w-4" aria-hidden />{children}
    </Link>
  );
}
