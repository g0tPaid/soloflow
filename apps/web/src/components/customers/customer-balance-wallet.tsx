'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useSession } from 'next-auth/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { CurrencySelect } from '@/components/currency-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';

export function CustomerBalanceWallet({
  customerId,
  organizationId,
}: {
  customerId: string;
  organizationId: string;
}) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const token = session?.accessToken;
  const queryKey = ['customer-wallet', organizationId, customerId] as const;
  const walletQuery = useQuery({
    queryKey,
    queryFn: () => api.customers.getWallet(token!, organizationId, customerId),
    enabled: !!token,
  });
  const [balance, setBalance] = useState('0.00');
  const [currency, setCurrency] = useState('USD');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!walletQuery.data) return;
    setBalance(String(walletQuery.data.balance));
    setCurrency(walletQuery.data.currency);
    setValidationError('');
  }, [walletQuery.data]);

  const mutation = useMutation({
    mutationFn: (data: { balance: number; currency: string }) =>
      api.customers.updateWallet(token!, organizationId, customerId, data),
    onSuccess: async (wallet) => {
      queryClient.setQueryData(queryKey, wallet);
      await queryClient.invalidateQueries({ queryKey: ['customer', organizationId, customerId] });
    },
  });

  function saveWallet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError('');
    const amount = Number(balance);
    if (!Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999.99) {
      setValidationError('Enter a valid non-negative wallet balance.');
      return;
    }
    if (Math.round(amount * 100) !== amount * 100) {
      setValidationError('Wallet balances can have up to two decimal places.');
      return;
    }
    const savedWallet = walletQuery.data;
    if (savedWallet && Number(savedWallet.balance) > 0 && savedWallet.currency !== currency) {
      const confirmed = window.confirm(
        'Change the wallet currency from ' + savedWallet.currency + ' to ' + currency +
        '? The numeric balance will remain ' + amount.toFixed(2) +
        '. No currency conversion will be performed.',
      );
      if (!confirmed) return;
    }
    mutation.mutate({ balance: amount, currency });
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="customer-wallet-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="customer-wallet-title" className="text-base font-semibold">Platinum customer wallet</h2>
          <p className="mt-1 text-xs text-muted-foreground">Manually managed stored balance for this customer.</p>
        </div>
        <div className="min-w-28 rounded-lg bg-muted/60 px-3 py-2 text-right">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Current balance</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {walletQuery.data
              ? formatCurrency(Number(walletQuery.data.balance), walletQuery.data.currency)
              : walletQuery.isLoading ? 'Loading…' : '—'}
          </p>
        </div>
      </div>

      {walletQuery.isLoading ? <div className="h-10 animate-pulse rounded-md bg-muted" /> : null}
      {walletQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {walletQuery.error instanceof Error ? walletQuery.error.message : 'Could not load this wallet.'}
        </p>
      ) : null}

      {walletQuery.data ? (
        <form onSubmit={saveWallet} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="customer-wallet-balance">Wallet balance</Label>
            <Input
              id="customer-wallet-balance"
              aria-label="Wallet balance"
              type="number"
              inputMode="decimal"
              min="0"
              max="9999999999.99"
              step="0.01"
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
              disabled={mutation.isPending}
              required
            />
          </div>
          <CurrencySelect id="customer-wallet-currency" value={currency} onChange={setCurrency} />
          <Button type="submit" loading={mutation.isPending} disabled={!token || mutation.isPending} className="bg-[#E40046] text-white hover:bg-[#c4003c]">
            {mutation.isPending ? 'Saving wallet…' : 'Save wallet'}
          </Button>
        </form>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Currency is stored separately for this wallet. Changing it does not convert the balance.
      </p>
      {validationError ? <p role="alert" className="text-sm text-destructive">{validationError}</p> : null}
      {mutation.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {mutation.error instanceof Error ? mutation.error.message : 'Could not save the wallet balance.'}
        </p>
      ) : null}
      {mutation.isSuccess ? <p role="status" className="text-sm text-emerald-700">Wallet balance saved.</p> : null}
    </section>
  );
}
