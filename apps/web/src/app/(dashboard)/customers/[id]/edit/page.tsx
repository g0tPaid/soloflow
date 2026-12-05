'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type CreateCustomerInput } from '@flowbooks/shared';
import { api, apiFetch } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { CustomerForm } from '@/components/customers/customer-form';

export default function EditCustomerPage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();
  const { data: session, status } = useSession();
  const { organizationId, organization, businessCurrency, isReady } = useOrganizationId();
  const canNotifyMembership = organization?.role === 'OWNER' || organization?.role === 'ADMIN';
  const [membershipFeedback, setMembershipFeedback] = useState<string | null>(null);
  const describeMembership = (state?: string) => ({
    accepted:'WhatsApp accepted the membership notification.',
    template_not_ready:'Membership saved. The approved WhatsApp template is not ready.',
    media_not_ready:'The membership notification image is not ready.',
    already_attempted:'Recently sent or delivery is uncertain. Check WhatsApp before resending.',
    no_upgrade:'No recorded upgrade to the current membership tier.',
    consent_required:'Customer opt-in is required.',
    not_configured:'WhatsApp gateway is not configured.',
    missing_phone_or_link:'A valid phone number and private link are required.',
    ambiguous_phone:'More than one customer uses this phone number.',
    rejected:'WhatsApp rejected the notification.',
    unknown:'Delivery not confirmed. Check WhatsApp before resending.',
    skipped:'Customer details changed. Refresh before sending.',
  } as Record<string,string>)[state??''] ?? 'Membership saved. WhatsApp delivery was not confirmed.';

  const token = session?.accessToken;
  const canFetch = status === 'authenticated' && !!token && !!organizationId;

  const { data: customer, isLoading, isError, error } = useQuery({
    queryKey: ['customer', organizationId, id],
    queryFn: () => api.customers.get(token!, organizationId!, id),
    enabled: canFetch,
  });

  const mutation = useMutation({
    mutationFn: ({data}: {data: CreateCustomerInput; notifyMembership?: boolean}) =>
      api.customers.update(token!, organizationId!, id, data),
    onSuccess: async (updated, variables) => {
      queryClient.setQueryData(['customer', organizationId, id], updated);
      await queryClient.invalidateQueries({ queryKey: ['customers', organizationId] });
      await queryClient.invalidateQueries({ queryKey: ['customer', organizationId, id] });
      if (variables.notifyMembership) setMembershipFeedback(describeMembership(updated.whatsappMembershipStatus));
      else router.push(`/customers/${id}`);
    },
  });

  const membershipMutation = useMutation({
    mutationFn: () => apiFetch<{state:string}>('/customers/'+encodeURIComponent(id)+'/whatsapp-membership',{
      method:'POST',token:token!,organizationId:organizationId!,
      body:JSON.stringify({consent:true,expectedPhone:(customer?.phone??'').replace(/[\s()-]/g,'')}),
    }),
    onSuccess: result => setMembershipFeedback(describeMembership(result.state)),
    onError: error => setMembershipFeedback(error instanceof Error?error.message:'WhatsApp delivery was not confirmed.'),
  });

  if (status === 'loading' || !isReady || isLoading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted" />;
  }

  if (!token) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-muted-foreground">Please sign in again.</p>
        <Link href="/login" className="text-sm text-primary hover:underline">
          Go to login →
        </Link>
      </div>
    );
  }

  if (!organizationId) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-muted-foreground">Set up your business first.</p>
        <Link href="/onboarding" className="text-sm text-primary hover:underline">
          Create your organization →
        </Link>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-12 text-center">
        <p className="text-destructive">
          {error instanceof Error ? error.message : 'Could not load customer'}
        </p>
        <Link href="/customers" className="text-sm text-primary hover:underline">
          Back to customers →
        </Link>
      </div>
    );
  }

  if (!customer) return null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Edit customer</h1>
        <p className="text-muted-foreground">{customer.name}</p>
        <Link href={`/customers/${id}`} className="text-sm text-primary hover:underline">
          ← Back to customer
        </Link>
      </div>

      <CustomerForm
        customer={customer}
        businessCurrency={businessCurrency}
        suggestDropshipperNumber={() => api.customers.suggestDropshipperNumber(session!.accessToken!, organizationId)}
        loading={mutation.isPending}
        errorMessage={mutation.isError && mutation.error instanceof Error ? mutation.error.message : null}
        onSubmit={data => {setMembershipFeedback(null);mutation.mutate({data});}}
        onSubmitMembership={canNotifyMembership?data=>{setMembershipFeedback(null);mutation.mutate({data,notifyMembership:true});}:undefined}
        onSendMembership={canNotifyMembership?()=>{setMembershipFeedback(null);membershipMutation.mutate();}:undefined}
        membershipSending={membershipMutation.isPending}
        membershipFeedback={membershipFeedback}
      />
    </div>
  );
}
