'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { use, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, FileInput, Eye, EyeOff, Trash2, Send, CheckCircle2 } from 'lucide-react';
import { api, apiFetch } from '@/lib/api';
import { buildServerPdfUrl } from '@/lib/build-server-pdf-url';
import { useOrganizationId } from '@/hooks/use-organization';
import { QuoteForm } from '@/components/quotes/quote-form';
import { QuoteStatusBadge } from '@/components/quotes/quote-status-badge';
import { DownloadQuotePdfButton } from '@/components/quotes/download-quote-pdf-button';
import { ShareQuoteWhatsAppButton } from '@/components/quotes/share-quote-whatsapp-button';
import { loadCustomers, loadProducts } from '@/lib/offline/catalog';
import { offlineQueryOptions } from '@/lib/offline/network';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { UpdateQuoteInput } from '@flowbooks/shared';
import { PROJECT_STAGES } from '@flowbooks/shared';
import { completedProjectStages } from '@/lib/customer-projects';

export function QuoteDetailPageContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const pathname = usePathname();
  const mobileVersion = pathname.startsWith('/quotes-v5');
  const basePath = mobileVersion ? '/quotes-v5' : '/quotes';
  const searchParams = useSearchParams();
  const isNew = searchParams.get('new') === '1';
  const projectId = searchParams.get('projectId');
  const { data: session } = useSession();
  const { organizationId, businessCurrency, isReady } = useOrganizationId();
  const queryClient = useQueryClient();
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const [quoteAction, setQuoteAction] = useState<'visibility'|'delete'|null>(null);
  const [projectAction,setProjectAction] = useState(false);
  const [projectWorkflowError,setProjectWorkflowError] = useState('');
  const projectLinkAttempt=useRef(false);

  type LinkedProject = {
    id:string;
    name:string;
    stage:string;
    customer:{id:string;name:string};
    sampleQuoteId:string|null;
    details?:{completedStages?:string[]};
  };

  const { data: quote, isLoading, error } = useQuery({
    queryKey: ['quote', id, organizationId],
    queryFn: () => api.quotes.get(session!.accessToken!, organizationId!, id),
    enabled: !!session?.accessToken && !!organizationId,
  });

  const projectQuery = useQuery({
    queryKey: ['sample-quote-project', organizationId, projectId],
    queryFn: () => apiFetch<LinkedProject[]>('/projects', { token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!projectId && !!session?.accessToken && !!organizationId,
  });
  const linkedProject = projectQuery.data?.find(project => project.id === projectId);

  useEffect(() => {
    if (!projectId || !quote || !linkedProject || !session?.accessToken || !organizationId) return;
    if (linkedProject.customer.id !== quote.customerId) {
      setProjectWorkflowError('This quote belongs to a different customer and cannot be linked to this project.');
      return;
    }
    if (linkedProject.sampleQuoteId === quote.id || projectLinkAttempt.current) return;
    projectLinkAttempt.current = true;
    void apiFetch('/projects/'+projectId, {
      token: session.accessToken,
      organizationId,
      method: 'PATCH',
      body: JSON.stringify({ sampleQuoteId: quote.id }),
    }).then(async()=>{
      await projectQuery.refetch();
      void queryClient.invalidateQueries({ queryKey: ['sourcing-projects', organizationId] });
      void queryClient.invalidateQueries({ queryKey: ['project-financial-records', organizationId] });
      setProjectWorkflowError('');
    }).catch(error=>{
      setProjectWorkflowError(error instanceof Error ? error.message : 'Could not link this quote to the project.');
    }).finally(()=>{projectLinkAttempt.current=false;});
  }, [projectId,quote?.id,quote?.customerId,linkedProject?.sampleQuoteId,linkedProject?.customer.id,session?.accessToken,organizationId]);

  const pdfHistory = useQuery({
    queryKey: ['quote-pdf-versions', id, organizationId],
    queryFn: () => api.quotes.listPdfVersions(session!.accessToken!, organizationId!, id),
    enabled: !!session?.accessToken && !!organizationId && !!quote,
  });

  const { data: customersData } = useQuery({
    queryKey: ['customers', organizationId],
    queryFn: () => loadCustomers({ token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });

  const { data: productsData } = useQuery({
    queryKey: ['products', organizationId],
    queryFn: () => loadProducts({ token: session!.accessToken!, organizationId: organizationId! }),
    enabled: !!session?.accessToken && !!organizationId,
    ...offlineQueryOptions,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash !== '#edit-line-items' && window.location.hash !== '#edit-quote') {
      return;
    }
    const el =
      document.getElementById('edit-line-items') ?? document.getElementById('edit-quote');
    if (el) {
      window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }
  }, [quote]);

  async function handleUpdate(data: UpdateQuoteInput) {
    await api.quotes.update(session!.accessToken!, organizationId!, id, data);
    void queryClient.invalidateQueries({ queryKey: ['project-financial-records', organizationId] });
  }

  async function refreshQuote() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['quote', id, organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] }),
      queryClient.invalidateQueries({ queryKey: ['quote-pdf-versions', id, organizationId] }),
    ]);
  }

  async function confirmProjectQuoteSent() {
    if (!projectId || !linkedProject || !quote || !session?.accessToken || !organizationId || projectAction) return;
    if (linkedProject.customer.id !== quote.customerId) {
      setProjectWorkflowError('The project and quotation must belong to the same customer.');
      return;
    }
    setProjectAction(true);
    setProjectWorkflowError('');
    try {
      await api.quotes.update(session.accessToken,organizationId,id,{status:'SENT'});
      await api.quotes.setPortalVisibility(session.accessToken,organizationId,id,true);
      const completed = new Set(completedProjectStages(linkedProject.stage,linkedProject.details?.completedStages));
      completed.add(PROJECT_STAGES[4]);
      await apiFetch('/projects/'+projectId,{
        token:session.accessToken,
        organizationId,
        method:'PATCH',
        body:JSON.stringify({sampleQuoteId:id,details:{completedStages:PROJECT_STAGES.filter(stage=>completed.has(stage))}}),
      });
      await Promise.all([refreshQuote(),projectQuery.refetch()]);
    } catch (err) {
      setProjectWorkflowError(err instanceof Error ? err.message : 'Could not confirm the quote was sent.');
    } finally {
      setProjectAction(false);
    }
  }

  async function handleConvert() {
    if (!session?.accessToken || !organizationId || converting) return;
    setConverting(true);
    setConvertError('');
    try {
      const { invoice } = await api.quotes.convert(session.accessToken, organizationId, id);
      await queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['invoices', organizationId] });
      router.push(`/invoices/${invoice.id}`);
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : 'Failed to convert quote');
      setConverting(false);
    }
  }

  async function changeVisibility() {
    if (!quote || !session?.accessToken || !organizationId || quoteAction || converting) return;
    setQuoteAction('visibility'); setConvertError('');
    try {
      await api.quotes.setPortalVisibility(session.accessToken, organizationId, id, quote.portalVisible === false);
      await refreshQuote();
    } catch (err) { setConvertError(err instanceof Error ? err.message : 'Could not change quote visibility'); }
    finally { setQuoteAction(null); }
  }

  async function removeQuote() {
    if (!quote || !session?.accessToken || !organizationId || quoteAction || converting) return;
    if (!window.confirm('Delete this quotation? It will disappear from SoloFlow and the customer private link. Any converted invoices and payments will remain unchanged.')) return;
    setQuoteAction('delete'); setConvertError('');
    try {
      await api.quotes.delete(session.accessToken, organizationId, id);
      await queryClient.invalidateQueries({ queryKey: ['quotes', organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customers', organizationId] });
      router.push(basePath);
    } catch (err) { setConvertError(err instanceof Error ? err.message : 'Could not delete quote'); setQuoteAction(null); }
  }

  function scrollToEdit() {
    const el =
      document.getElementById('edit-line-items') ?? document.getElementById('edit-quote');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {isNew && quote && organizationId && (
        <Card className="border-[#E40046]/30 bg-[#E40046]/5">
          <CardContent className="flex flex-col gap-4 py-4">
            <div>
              <p className="font-medium">Quote created successfully</p>
              <p className="text-sm text-muted-foreground">
                Download the PDF, then share it with your customer.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-end">
              <DownloadQuotePdfButton
                quoteId={id}
                organizationId={organizationId}
                mobileVersion={mobileVersion}
                filename={`${quote.number.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`}
                size="lg"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {projectId && quote && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="space-y-3 py-4">
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-primary"/>
              <h2 className="font-semibold">Sample quote for project</h2>
            </div>
            {projectQuery.isLoading ? <p className="text-sm text-muted-foreground">Linking quote to project…</p> : null}
            {projectQuery.isSuccess && !linkedProject ? <p role="alert" className="text-sm text-destructive">Project not found or you do not have permission to manage it.</p> : null}
            {linkedProject ? (
              <p className="text-sm">Project: <strong>{linkedProject.name}</strong> · {linkedProject.customer.name}</p>
            ) : null}
            {projectQuery.isError ? <p role="alert" className="text-sm text-destructive">{projectQuery.error instanceof Error ? projectQuery.error.message : 'Could not load project.'}</p> : null}
            {linkedProject?.sampleQuoteId===quote.id ? (
              <p className="text-xs text-emerald-700">This quotation is linked to the project.</p>
            ) : null}
            <p className="text-sm text-muted-foreground">1. Send the PDF using the WhatsApp button. 2. After you have sent it, confirm below to publish it in the customer private link and complete stage 5.</p>
            <Button type="button" size="lg" onClick={()=>void confirmProjectQuoteSent()} disabled={!linkedProject||linkedProject.sampleQuoteId!==quote.id||projectAction||!!projectWorkflowError} className="gap-2">
              <CheckCircle2 className="h-4 w-4"/>
              {projectAction?'Updating project…':'Confirm quote sent to customer'}
            </Button>
            {projectWorkflowError ? <p role="alert" className="text-sm text-destructive">{projectWorkflowError}</p> : null}
            {linkedProject && linkedProject.details?.completedStages?.includes(PROJECT_STAGES[4]) && quote.status==='SENT' && quote.portalVisible!==false ? (
              <p className="text-xs text-emerald-700">Stage 5 is complete and the quotation is visible in the customer's private link.</p>
            ) : null}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {quote ? `Quote ${quote.number}` : 'Quote'}
          </h1>
          {quote && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <QuoteStatusBadge status={quote.status} />
              {quote.convertedInvoiceId && (
                <Link
                  href={`/invoices/${quote.convertedInvoiceId}`}
                  className="text-sm text-primary hover:underline"
                >
                  View latest invoice →
                </Link>
              )}
            </div>
          )}
        </div>
        <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
          {quote && organizationId && (
            <>
              <Button
                type="button"
                size="lg"
                onClick={scrollToEdit}
                className="gap-2 bg-[#E40046] text-white hover:bg-[#c4003c]"
              >
                <Pencil className="h-4 w-4" />
                Edit quote — change prices &amp; items
              </Button>
              {!isNew && (
                <DownloadQuotePdfButton
                  quoteId={id}
                  organizationId={organizationId}
                  mobileVersion={mobileVersion}
                  filename={`${quote.number.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf`}
                />
              )}
              <ShareQuoteWhatsAppButton
                quote={quote}
                quoteId={id}
                organizationId={organizationId}
                mobileVersion={mobileVersion}
                fullWidth
                buttonLabel={projectId ? 'Send quote to customer' : 'WhatsApp'}
              />
              <Button type="button" variant="outline" className="gap-2" disabled={!!quoteAction||converting} onClick={()=>void changeVisibility()}>
                {quote.portalVisible===false?<Eye className="h-4 w-4"/>:<EyeOff className="h-4 w-4"/>}
                {quoteAction==='visibility'?'Saving…':quote.portalVisible===false?'Show in private link':'Hide from private link'}
              </Button>
              <p className="text-xs text-muted-foreground">{quote.portalVisible===false?'Hidden from customer private link':'Visible in customer private link'}</p>
              <Button type="button" variant="outline" className="gap-2 border-red-300 text-red-600 hover:bg-red-50" disabled={!!quoteAction||converting} onClick={()=>void removeQuote()}><Trash2 className="h-4 w-4"/>{quoteAction==='delete'?'Deleting…':'Delete quote'}</Button>
              {quote.status !== 'CONVERTED' && (
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  onClick={() => void handleConvert()}
                  disabled={converting||!!quoteAction}
                  className="gap-2"
                >
                  <FileInput className="h-4 w-4" />
                  {converting ? 'Converting…' : quote.convertedInvoiceId ? 'Create new invoice' : 'Convert to invoice'}
                </Button>
              )}
              {convertError && (
                <p role="alert" className="text-sm text-destructive sm:text-right">{convertError}</p>
              )}
            </>
          )}
          <Link href={basePath} className="text-sm text-primary hover:underline sm:text-right">
            ← Back to quotes
          </Link>
        </div>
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

      {error && (
        <Card className="border-destructive/50">
          <CardContent className="py-6 text-sm text-destructive">
            {error instanceof Error ? error.message : 'Failed to load quote'}
          </CardContent>
        </Card>
      )}

      {isLoading && organizationId && (
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      )}

      {quote && organizationId && (
        <Card>
          <CardContent className="space-y-3 py-5">
            <h2 className="font-semibold">PDF version history</h2>
            {pdfHistory.isLoading ? <p className="text-sm text-muted-foreground">Loading PDF history…</p> : null}
            {pdfHistory.isError ? (
              <div className="flex items-center justify-between gap-3 text-sm">
                <p role="alert" className="text-destructive">Could not load PDF history.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void pdfHistory.refetch()}>Retry</Button>
              </div>
            ) : null}
            {pdfHistory.data?.length ? (
              <ul className="divide-y">
                {pdfHistory.data.map(({ version, savedAt }, index) => (
                  <li key={version} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="text-sm font-medium">PDF {version}{index === 0 ? ' · Latest' : ''}</p>
                      <time dateTime={savedAt} className="text-xs text-muted-foreground">{new Date(savedAt).toLocaleString()}</time>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <a href={buildServerPdfUrl('quotes', id, { organizationId, quoteVersion: version, filename: `quote-${id}-pdf-${version}.pdf` })}>
                        <Download className="h-4 w-4" aria-hidden="true" />
                        Download PDF {version}
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      )}

      {quote && organizationId && (
        <div id="edit-quote" className="scroll-mt-20 space-y-3">
          {quote.status === 'CONVERTED' ? (
            <p className="text-sm text-muted-foreground">Save your changes to create a new draft invoice from this quote.</p>
          ) : null}
          <QuoteForm
            mode="edit"
            quote={quote}
            customers={customersData?.data ?? []}
            products={productsData?.data ?? []}
            defaultCurrency={businessCurrency}
            draftIdentity={
              session?.user?.id && organizationId
                ? { userId: session.user.id, organizationId }
                : null
            }
            onSubmit={handleUpdate}
            onSaved={refreshQuote}
          />
        </div>
      )}
    </div>
  );
}
