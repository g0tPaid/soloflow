'use client';

import { useState } from 'react';
import { SimplePartyForm, type PartyDetails } from '@/components/simple/simple-customer-form';
import { UAE_STANDARD_VAT_RATE } from '@/components/simple/simple-mode';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Vendor } from '@/lib/api';
import { splitExpenseAmount, type SimpleExpense } from '@/lib/simple-expense';
import { cn, formatCurrency } from '@/lib/utils';

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (value: T) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {options.map(([key, text]) => (
          <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={cn('min-h-11 rounded-lg px-2 text-sm font-medium', value === key ? 'bg-background shadow-sm' : 'text-muted-foreground')}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SimpleExpenseForm({
  vendors,
  currency,
  onCreateVendor,
  onSubmit,
}: {
  vendors: Vendor[];
  currency: string;
  onCreateVendor: (data: PartyDetails) => Promise<Vendor>;
  onSubmit: (expense: SimpleExpense) => Promise<unknown>;
}) {
  const [vendorId, setVendorId] = useState('');
  const [added, setAdded] = useState<Vendor[]>([]);
  const [addingVendor, setAddingVendor] = useState(false);
  const [number, setNumber] = useState('');
  const [issueDate, setIssueDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [basis, setBasis] = useState<'including' | 'before'>('including');
  const [vatChoice, setVatChoice] = useState<'yes' | 'no' | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const options = [...vendors, ...added.filter((extra) => !vendors.some((vendor) => vendor.id === extra.id))];
  const vendor = options.find((option) => option.id === vendorId);
  const hasTrn = Boolean(vendor?.taxId?.trim());
  // Only a registered vendor may charge VAT, so follow the TRN until it is set by hand.
  const vat = vatChoice ?? (hasTrn ? 'yes' : 'no');
  const vatRate = vat === 'yes' ? UAE_STANDARD_VAT_RATE : 0;
  const split = splitExpenseAmount(Number(amount), vatRate, basis === 'including');

  async function save() {
    if (saving) return;
    const problem = !vendor ? 'Choose the vendor.'
      : !number.trim() ? 'Enter the bill number.'
      : !issueDate ? 'Enter the bill date.'
      : !description.trim() ? 'Enter what the expense was for.'
      : !(split.net > 0) ? 'Enter the amount.'
      : split.total >= 1e10 ? 'Check the amount.'
      : '';
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      await onSubmit({ vendorId, number, issueDate, description, notes, currency, net: split.net, vatRate });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save the expense.';
      setError(/already in use/i.test(message)
        ? `Bill number "${number.trim()}" is already used in SoloFlow. If this is a different bill, add the vendor's name after the number.`
        : message);
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="space-y-2">
        <Label htmlFor="expense-vendor">Vendor *</Label>
        <select id="expense-vendor" className="h-11 w-full rounded-md border border-input bg-background px-3 text-base" value={vendorId} onChange={(event) => setVendorId(event.target.value)}>
          <option value="">Select vendor</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
        {vendor ? <p className={cn('text-sm', hasTrn ? 'text-muted-foreground' : 'text-amber-800')}>{hasTrn ? `TRN ${vendor.taxId}` : 'This vendor has no TRN saved.'}</p> : null}
        {addingVendor ? (
          <div className="rounded-xl border">
            <SimplePartyForm
              kind="vendor"
              currency={currency}
              onCancel={() => setAddingVendor(false)}
              onSave={async (data) => {
                const created = await onCreateVendor(data);
                setAdded((current) => [...current, created]);
                setVendorId(created.id);
                setAddingVendor(false);
              }}
            />
          </div>
        ) : <Button type="button" variant="outline" size="lg" onClick={() => setAddingVendor(true)}>+ Add vendor</Button>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="expense-number">Bill number *</Label>
        <Input id="expense-number" maxLength={50} className="h-11 text-base" placeholder="Number on the vendor's bill" value={number} onChange={(event) => setNumber(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="expense-date">Bill date *</Label>
        <Input id="expense-date" type="date" className="h-11 text-base" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="expense-description">What was it for? *</Label>
        <Input id="expense-description" className="h-11 text-base" placeholder="e.g. Packing boxes" value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <Choice label="VAT on this bill" value={vat} options={[['yes', `${UAE_STANDARD_VAT_RATE}% VAT`], ['no', 'No VAT']]} onChange={setVatChoice} />
      {vat === 'yes' && vendor && !hasTrn ? (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This VAT will not be deducted in the VAT report until the vendor&apos;s TRN is added.</p>
      ) : null}
      {vat === 'yes' ? <Choice label="The amount you type is" value={basis} options={[['including', 'Including VAT'], ['before', 'Before VAT']]} onChange={setBasis} /> : null}
      <div className="space-y-1.5">
        <Label htmlFor="expense-amount">Amount ({currency}) *</Label>
        <Input id="expense-amount" type="number" inputMode="decimal" min="0" step="0.01" className="h-12 text-lg" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </div>
      <ExpenseTotals {...split} currency={currency} />
      <div className="space-y-1.5">
        <Label htmlFor="expense-notes">Notes</Label>
        <Input id="expense-notes" className="h-11 text-base" value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">Check the details first. A saved expense cannot be changed here, and it is recorded as paid.</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="button" size="lg" className="h-12 w-full text-base" disabled={saving || addingVendor} onClick={() => void save()}>{saving ? 'Saving…' : 'Save expense'}</Button>
    </div>
  );
}

export function ExpenseTotals({ net, vat, total, currency }: { net: number; vat: number; total: number; currency: string }) {
  return (
    <dl className="space-y-2 rounded-xl bg-muted p-4 text-sm">
      <div className="flex justify-between"><dt>Before VAT</dt><dd className="tabular-nums">{formatCurrency(net, currency)}</dd></div>
      <div className="flex justify-between"><dt>VAT</dt><dd className="tabular-nums">{formatCurrency(vat, currency)}</dd></div>
      <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{formatCurrency(total, currency)}</dd></div>
    </dl>
  );
}
