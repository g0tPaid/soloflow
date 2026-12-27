'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LEAD_SOURCES, LEAD_SOURCE_LABELS, leadSourceFromFields, type LeadSource } from '@flowbooks/shared';
import { Card, CardContent } from '@/components/ui/card';
import { api, type Customer } from '@/lib/api';
import { cn } from '@/lib/utils';

export function LeadSourcePicker({ customer, token, organizationId }: { customer: Customer; token: string; organizationId: string }) {
  const queryClient = useQueryClient();
  const info = leadSourceFromFields(customer.customFields);
  const mutation = useMutation({
    mutationFn: (leadSource: LeadSource | null) => api.customers.update(token, organizationId, customer.id, { leadSource }),
    onSuccess: async updated => {
      queryClient.setQueryData(['customer', organizationId, customer.id], updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['customers', organizationId] }),
        queryClient.invalidateQueries({ queryKey: ['lead-sources'] }),
      ]);
    },
  });
  const shown = mutation.isPending ? mutation.variables : info.source;

  return (
    <Card className="mx-auto max-w-2xl">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="lead-source-title" className="text-sm font-medium">Where did they come from?</h2>
          <p role="status" className="text-xs text-muted-foreground">
            {mutation.isPending ? 'Saving…' : info.automatic ? 'Filled in automatically' : info.source ? 'Marked by your team' : 'Not marked yet'}
          </p>
        </div>
        <div role="group" aria-labelledby="lead-source-title" className="flex flex-wrap gap-2">
          {LEAD_SOURCES.map(source => (
            <button
              key={source}
              type="button"
              aria-pressed={shown === source}
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(info.source === source ? null : source)}
              className={cn(
                'min-h-9 rounded-md border px-3 py-1.5 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                shown === source && 'border-[#E40046] bg-[#E40046]/10 font-medium text-[#E40046] hover:bg-[#E40046]/15',
              )}
            >
              {LEAD_SOURCE_LABELS[source]}
            </button>
          ))}
        </div>
        {info.ad && !mutation.isPending ? <p className="break-words text-xs text-muted-foreground">Ad: {info.ad.headline || info.ad.id}</p> : null}
        {mutation.isError ? <p role="alert" className="text-sm text-destructive">{mutation.error instanceof Error ? mutation.error.message : 'Could not save. Try again.'}</p> : null}
      </CardContent>
    </Card>
  );
}
