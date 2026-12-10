'use client';

import Link from 'next/link';
import { Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { api, apiFetch } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { offlineQueryOptions } from '@/lib/offline/network';
import { QuoteForm } from '@/components/quotes/quote-form';
import type { PortalQuoteRequest } from '@/components/quotes/incoming-quote-requests';
import { Card, CardContent } from '@/components/ui/card';
import type { CreateQuoteInput } from '@flowbooks/shared';

type ProjectQuoteSource = {
  id: string;
  name: string;
  currency: string;
  customer: { id: string; name: string };
  products: { id: string; name: string; specifications: string; quantity: number; sellingPrice: string | null; designUrl?: string | null; productImageUrl?: string | null }[];
};

function NewQuotePageContent() {
  const searchParams = useSearchParams();
  const projectId = searchParams.get('projectId');
  const rfqId = projectId ? null : searchParams.get('rfqId');
  const { data: session } = useSession();
  const { organizationId, businessCurrency, isReady } = useOrganizationId();

  const { data: customersData, isLoading: customersLoading, isError: customersError, error: customersLoadError } =
    useQuery({
      queryKey: ['customers', organizationId],
      queryFn: () => loadCustomers({ token: session!.accessToken!, organizationId: organizationId! }),
      enabled: !!session?.accessToken && !!organizationId,
      ...offlineQueryOptions,
    });

  const { data: productsData, isLoading: productsLoading, isError: productsError } = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });

  const { data: nextNumberData } = useQuery({
    queryKey: ['quote-next-number', organizationId],
    queryFn: () => api.quotes.nextNumber(session!.accessToken!, organizationId!),
    enabled: !!session?.accessToken && !!organizationId,
  });

  const projectQuery = useQuery({
    queryKey: ['sourcing-project-quote-prefill', organizationId, projectId],
    queryFn: async () => {
      const projects = await apiFetch<ProjectQuoteSource[]>('/projects', {
        token: session!.accessToken!,
        organizationId: organizationId!,
      });
      const project = projects.find(item => item.id === projectId);
      if (!project) throw new Error('Project not found or you do not have permission to manage it.');
      return project;
    },
    enabled: !!projectId && !!session?.accessToken && !!organizationId,
  });

  const rfqQuery=useQuery({queryKey:['incoming-rfq-prefill',organizationId,rfqId],queryFn:()=>apiFetch<PortalQuoteRequest>('/quote-requests/'+encodeURIComponent(rfqId!),{token:session!.accessToken!,organizationId:organizationId!}),enabled:!!rfqId&&!!session?.accessToken&&!!organizationId});
  const rfq=rfqQuery.data;
  const customers = customersData?.data ?? [];
  const products = productsData?.data ?? [];
  const project = projectQuery.data;
  const isLoading = customersLoading || productsLoading || Boolean(projectId && projectQuery.isLoading) || Boolean(rfqId&&rfqQuery.isLoading);
  const initialValues = useMemo<Partial<CreateQuoteInput> | undefined>(() => {
    if(rfq){
      const notes=['Customer quote request',rfq.quantity===null?'Quantity to be confirmed':'',...rfq.links].filter(Boolean).join('\n');
      return {customerId:rfq.customerId,currency:rfq.customer.currency,notes,items:[{name:rfq.description.split('\n')[0].slice(0,120)||'Requested product',description:rfq.description||'Product details supplied in quote request',quantity:rfq.quantity??1,unitPrice:0,taxRate:0,imageUrl:rfq.photos?.[0]}]};
    }
    if (!project) return undefined;
    return {
      customerId: project.customer.id,
      currency: project.currency,
      notes: 'Sample quotation for project: ' + project.name,
      items: project.products.length ? project.products.map(product => ({
        name: product.name,
        description: product.specifications || product.name,
        quantity: product.quantity,
        unitPrice: Number(product.sellingPrice ?? 0),
        taxRate: 0,
        imageUrl: product.productImageUrl || product.designUrl || undefined,
      })) : [{ name: '', description: '', quantity: 1, unitPrice: 0, taxRate: 0 }],
    };
  }, [project,rfq]);

  async function handleCreate(data: CreateQuoteInput) {
    return api.quotes.create(session!.accessToken!, organizationId!, data, {
      ...(projectId || rfqId ? { portalVisible: false } : {}),
      ...(rfqId ? { rfqId } : {}),
    });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{projectId ? 'Issue sample quote' : rfqId ? 'Prepare customer quote' : 'New quote'}</h1>
        <p className="text-muted-foreground">{project ? 'Prepared from project ' + project.name + '. Review the customer, products and prices before issuing.' : 'Fill in the details below'}</p>
      </div>

      {isReady && !organizationId && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <p className="text-muted-foreground mb-4">No organization selected</p>
            <Link href="/onboarding" className="text-primary hover:underline text-sm">
              Create your organization →
            </Link>
          </CardContent>
        </Card>
      )}

      {(customersError || productsError) && (
        <p className="text-sm text-destructive">
          {customersLoadError instanceof Error
            ? customersLoadError.message
            : 'Could not load customers or products. You can still open an unsaved draft and discard it.'}
        </p>
      )}
      {projectId && projectQuery.isError && (
        <p role="alert" className="text-sm text-destructive">
          {projectQuery.error instanceof Error ? projectQuery.error.message : 'Could not load project details.'}
        </p>
      )}
      {rfqId&&rfqQuery.isError&&<p role="alert" className="text-sm text-destructive">Could not load the quote request.</p>}
      {rfq?.quoteId&&<p className="text-sm">A quote is already linked. <Link className="underline" href={'/quotes/'+encodeURIComponent(rfq.quoteId)}>Open quote</Link></p>}
      {rfq&&rfq.status==='CLOSED'&&<p className="text-sm">This request is closed. Reopen it before preparing a quote.</p>}
      {rfq&&!rfq.quoteId&&rfq.status!=='CLOSED'&&<p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Review the requested products and enter prices before sharing this quote. The draft remains hidden from the customer.</p>}
      {project && project.products.some(item => item.sellingPrice === null) && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Some project products have no selling price yet. Enter the correct sample price for each line before creating the quote.
        </p>
      )}

      {isLoading && organizationId && (
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      )}

      {!isLoading && organizationId && customers.length === 0 && !customersError && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <p className="font-medium">No customers found</p>
            <p className="text-sm text-muted-foreground mt-1 mb-4">
              Add a customer before creating a quote
            </p>
            <Link
              href="/customers/new"
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Add customer
            </Link>
          </CardContent>
        </Card>
      )}

      {!isLoading && organizationId && (!projectId || project) && (!rfqId || (rfq && !rfq.quoteId && rfq.status!=='CLOSED')) && (
        <QuoteForm
          mode="create"
          customers={customers}
          products={products}
          defaultCurrency={project?.currency ?? rfq?.customer.currency ?? businessCurrency}
          suggestedNumber={nextNumberData?.number}
          initialValues={initialValues}
          redirectAfterCreate={projectId ? id => `/quotes/${id}?new=1&projectId=${encodeURIComponent(projectId)}` : undefined}
          draftDocumentId={projectId ? 'project-quote-'+projectId : rfqId ? 'rfq-quote-'+rfqId : undefined}
          draftIdentity={
            session?.user?.id && organizationId
              ? { userId: session.user.id, organizationId }
              : null
          }
          onSubmit={handleCreate}
        />
      )}
    </div>
  );
}

export default function NewQuotePage() {
  return <Suspense fallback={<div className="mx-auto max-w-3xl p-6"><div className="h-64 animate-pulse rounded-lg bg-muted" /></div>}>
    <NewQuotePageContent />
  </Suspense>;
}
