import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadSourcePicker } from './lead-source-picker';
import { api, type Customer } from '@/lib/api';

const customer = { id: 'c1', name: 'Buyer' } as Customer;
function show(customFields: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><LeadSourcePicker customer={{ ...customer, customFields }} token="t" organizationId="o" /></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('LeadSourcePicker', () => {
  it('saves only the source with one tap, and clears it when tapped again', async () => {
    const update = vi.spyOn(api.customers, 'update').mockResolvedValue(customer as never);
    show({});
    expect(screen.getByText('Not marked yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Friend / referral' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('t', 'o', 'c1', { leadSource: 'REFERRAL' }));
    cleanup();
    show({ leadSource: 'REFERRAL', leadSourceBy: 'STAFF' });
    fireEvent.click(screen.getByRole('button', { name: 'Friend / referral' }));
    await waitFor(() => expect(update).toHaveBeenLastCalledWith('t', 'o', 'c1', { leadSource: null }));
  });
  it('shows the ad that filled it in, and reports a failed save', async () => {
    vi.spyOn(api.customers, 'update').mockRejectedValue(new Error('Offline'));
    show({ leadSource: 'META_ADS', leadSourceBy: 'AUTO', leadAd: { id: '1', headline: 'Products for Your Online Store' } });
    expect(screen.getByText('Filled in automatically')).toBeTruthy();
    expect(screen.getByText('Ad: Products for Your Online Store')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Offline');
  });
});
