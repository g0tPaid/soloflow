'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  PAYMENT_METHODS,
  createPaymentSchema,
  invoiceAmountPaid,
  invoiceBalanceDue,
  type PaymentMethod,
} from '@flowbooks/shared';
import { api, type Invoice, type InvoicePayment, type CustomerWalletBalance } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function todayInput() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

const selectClassName =
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function RecordPaymentDialog({
  invoice,
  organizationId,
  onClose,
  onRecorded,
  editingPayment,
}: {
  invoice: Invoice;
  editingPayment?: InvoicePayment;
  organizationId: string;
  onClose: () => void;
  onRecorded: (invoice: Invoice) => void;
}) {
  const { data: session } = useSession();
  const remaining = invoiceBalanceDue(invoice) + (editingPayment ? Number(editingPayment.amount) : 0);
  const alreadyPaid = invoiceAmountPaid(invoice);
  const [amount, setAmount] = useState(String(remaining));
  const [paidAt, setPaidAt] = useState(todayInput);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [wallet, setWallet] = useState<CustomerWalletBalance | null>(null);
  const [walletAmount, setWalletAmount] = useState('0');
  const requestId = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    setWallet(null);
    setWalletAmount('0');
    if (!editingPayment && invoice.customerId && session?.accessToken) {
      void api.customers.getWallet(session.accessToken, organizationId, invoice.customerId).then(value => { if (active) setWallet(value); }).catch(() => { /* Wallet access is admin-only; external payments still work. */ });
    }
    return () => { active = false; };
  }, [editingPayment, invoice.customerId, organizationId, session?.accessToken]);

  useEffect(() => {
    setAmount(String(editingPayment?.amount ?? remaining));
    setPaidAt(editingPayment?.paidAt.slice(0,10) ?? todayInput());
    setMethod(editingPayment?.method && editingPayment.method !== 'WALLET' ? editingPayment.method : 'CASH');
    setNote(editingPayment?.note ?? '');
    setError('');
  }, [invoice.id, remaining, editingPayment]);

  const parsedAmount = Number(amount);
  const parsedWallet = Number(walletAmount || 0);
  const walletUsable = !editingPayment && wallet?.currency === invoice.currency && Number(wallet.balance) > 0;
  const externalAmount = Math.max(0, Math.round((parsedAmount - parsedWallet) * 100) / 100);
  const canSubmit = useMemo(
    () => Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= remaining + 0.005 && Number.isFinite(parsedWallet) && parsedWallet >= 0 && parsedWallet <= parsedAmount && (parsedWallet === 0 || (walletUsable && parsedWallet <= Number(wallet?.balance))),
    [parsedAmount, remaining, parsedWallet, walletUsable, wallet?.balance],
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!session?.accessToken || submitting || !canSubmit) return;
    if (editingPayment?.method === 'WALLET') { setError('Remove the original wallet payment to refund it, then record the corrected payment.'); return; }
    const parsed = createPaymentSchema.safeParse({
      amount: parsedAmount,
      paidAt,
      method,
      note: note.trim() || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Check the payment details');
      return;
    }
    if (parsed.data.amount > remaining + 0.01) {
      setError(`Amount cannot be more than the remaining balance of ${remaining.toFixed(2)}`);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      if (editingPayment && !window.confirm('Correct this recorded payment? Only do this if the original payment details were incorrect. The original record will be retained as removed.')) return;
      const payload = { amount: parsed.data.amount, paidAt: parsed.data.paidAt ?? undefined, method: parsed.data.method, note: note.trim() };
      const updated = editingPayment
        ? await api.invoices.correctPayment(session.accessToken, organizationId, invoice.id, editingPayment.id, payload)
        : await api.invoices.recordPayment(
        session.accessToken,
        organizationId,
        invoice.id,
        {
          amount: parsed.data.amount,
          ...(parsedWallet > 0 ? { walletAmount: parsedWallet, walletRequestId: (requestId.current ??= crypto.randomUUID()) } : {}),
          paidAt: parsed.data.paidAt,
          method: parsed.data.method,
          note: parsed.data.note,
        },
      );
      onRecorded(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record payment');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-payment-title"
      onClick={submitting ? undefined : onClose}
    >
      <Card className="w-full max-w-md" onClick={(event) => event.stopPropagation()}>
        <CardHeader className="pb-3">
          <CardTitle id="record-payment-title" className="text-lg">
            {editingPayment ? 'Edit receipt payment' : 'Record payment'}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {invoice.number}
            {invoice.customer?.name ? ` · ${invoice.customer.name}` : ''}
          </p>
        </CardHeader>
        <CardContent>
          {editingPayment && <p className="mb-3 text-xs text-muted-foreground">Correct actual payment details only. The invoice and receipt totals will be recalculated; the previous payment stays in the history.</p>}
          <div className="mb-4 grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Invoice total</p>
              <p className="font-medium tabular-nums">
                {formatCurrency(Number(invoice.total), invoice.currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Already paid</p>
              <p className="font-medium tabular-nums">
                {formatCurrency(alreadyPaid, invoice.currency)}
              </p>
            </div>
            <div className="col-span-2">
              <p className="text-xs text-muted-foreground">{editingPayment?'Maximum corrected amount':'Remaining'}</p>
              <p className="text-base font-semibold tabular-nums text-amber-800">
                {formatCurrency(remaining, invoice.currency)}
              </p>
            </div>
          </div>

          <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-1.5">
              <Label htmlFor="payment-amount">Total payment to record</Label>
              <Input
                id="payment-amount"
                type="number"
                inputMode="decimal"
                min={0.01}
                max={remaining}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </div>
            {!editingPayment && wallet && (
              <div className="space-y-2 rounded-xl border bg-muted/30 p-3 text-sm">
                <div className="flex justify-between gap-2"><span>Available wallet balance</span><strong>{formatCurrency(Number(wallet.balance), wallet.currency)}</strong></div>
                {walletUsable ? <>
                  <Label htmlFor="payment-wallet">From wallet</Label>
                  <div className="flex gap-2"><Input id="payment-wallet" type="number" inputMode="decimal" min={0} max={Math.min(Number(wallet.balance), parsedAmount || 0)} step="0.01" value={walletAmount} onChange={event => setWalletAmount(event.target.value)} />
                    <Button type="button" variant="outline" onClick={() => setWalletAmount(String(Math.max(0, Math.min(Number(wallet.balance), parsedAmount || 0))))}>Use max</Button></div>
                  <div className="flex justify-between"><span>Remaining external payment</span><strong>{formatCurrency(externalAmount, invoice.currency)}</strong></div>
                  <div className="flex justify-between text-xs text-muted-foreground"><span>Wallet after payment</span><span>{formatCurrency(Math.max(0, Number(wallet.balance) - parsedWallet), wallet.currency)}</span></div>
                </> : wallet.currency !== invoice.currency ? <p className="text-xs text-muted-foreground">Wallet and invoice must use the same currency. No automatic currency conversion.</p> : null}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="payment-date">Date</Label>
                <Input
                  id="payment-date"
                  type="date"
                  value={paidAt}
                  onChange={(event) => setPaidAt(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payment-method">External payment method</Label>
                <select
                  id="payment-method"
                  className={selectClassName}
                  value={method}
                  disabled={parsedWallet > 0 && externalAmount === 0}
                  onChange={(event) => setMethod(event.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-note">Note (optional)</Label>
              <Input
                id="payment-note"
                value={note}
                maxLength={500}
                placeholder="e.g. first installment"
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" disabled={submitting} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={!canSubmit || submitting}>
                {submitting ? 'Saving…' : editingPayment ? 'Save correction' : 'Save payment'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
