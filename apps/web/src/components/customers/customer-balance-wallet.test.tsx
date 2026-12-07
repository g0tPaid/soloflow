import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { CustomerBalanceWallet } from '@/components/customers/customer-balance-wallet';

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { accessToken: 'test-token' } }) }));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      customers: {
        ...actual.api.customers,
        getWallet: vi.fn(),
        updateWallet: vi.fn(),
      },
    },
  };
});

function renderWallet() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CustomerBalanceWallet customerId="cus_1" organizationId="org_1" />
    </QueryClientProvider>,
  );
}

describe('CustomerBalanceWallet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.customers.getWallet).mockResolvedValue({
      customerId: 'cus_1',
      balance: '100.00',
      currency: 'USD',
    });
    vi.mocked(api.customers.updateWallet).mockResolvedValue({
      customerId: 'cus_1',
      balance: '125.50',
      currency: 'AED',
    });
  });

  it('loads the saved balance, allows currency selection and saves the exact entered amount', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      renderWallet();
      await screen.findByText(/USD.*100\.00/);
      expect(screen.getByLabelText('Wallet balance')).toHaveValue(100);

      fireEvent.change(screen.getByLabelText('Wallet balance'), { target: { value: '125.50' } });
      fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'AED' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save wallet' }));

      await waitFor(() => {
        expect(api.customers.updateWallet).toHaveBeenCalledWith('test-token', 'org_1', 'cus_1', {
          balance: 125.5,
          currency: 'AED',
        });
      });
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('No currency conversion will be performed.'));
      expect(await screen.findByText('Wallet balance saved.')).toBeInTheDocument();
    } finally {
      confirm.mockRestore();
    }
  });

  it('does not save a currency change when the administrator cancels confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      renderWallet();
      await screen.findByText(/USD.*100\.00/);
      fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'AED' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save wallet' }));
      expect(confirm).toHaveBeenCalled();
      expect(api.customers.updateWallet).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });
});
