'use client';

import { useState } from 'react';
import { createCustomerSchema, type CreateCustomerInput } from '@flowbooks/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Customer } from '@/lib/api';

export type PartyKind = 'customer' | 'vendor';
export type PartyDetails = {
  name: string;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  currency?: string;
  address?: NonNullable<Customer['address']>;
};

const FIELDS = [
  { key: 'name', label: '', type: 'text', placeholder: '' },
  { key: 'taxId', label: 'TRN (if VAT registered)', type: 'text', placeholder: '15 digits' },
  { key: 'phone', label: 'Phone', type: 'tel', placeholder: '+971…' },
  { key: 'email', label: 'Email', type: 'email', placeholder: '' },
  { key: 'address', label: 'Address', type: 'text', placeholder: '' },
  { key: 'city', label: 'City / Emirate', type: 'text', placeholder: '' },
] as const;

/** Name, TRN and contact details for a customer or a vendor. Pass `initial` to edit one. */
export function SimplePartyForm({
  kind,
  currency,
  initial,
  onSave,
  onCancel,
}: {
  kind: PartyKind;
  currency: string;
  initial?: Customer;
  onSave: (data: PartyDetails) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState({
    name: initial?.name ?? '',
    taxId: initial?.taxId ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    address: initial?.address?.line1 ?? '',
    city: initial?.address?.city ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (saving) return;
    const trn = values.taxId.replace(/[\s-]/g, '');
    if (trn && !/^\d{15}$/.test(trn)) {
      setError(`A UAE TRN has 15 digits. Leave it empty if the ${kind} has none.`);
      return;
    }
    // Keep address parts this short form does not show.
    const address = { ...(initial?.address ?? {}) };
    const line1 = values.address.trim();
    const city = values.city.trim();
    if (line1) address.line1 = line1;
    else delete address.line1;
    if (city) address.city = city;
    else delete address.city;
    const details: PartyDetails = {
      name: values.name.trim(),
      phone: values.phone.trim() || null,
      email: values.email.trim() || null,
      taxId: trn || null,
      ...(initial ? {} : { currency }),
      ...(initial || line1 || city ? { address } : {}),
    };
    if (!details.name) {
      setError(`Enter the ${kind} name.`);
      return;
    }
    if (details.email && !createCustomerSchema.shape.email.safeParse(details.email).success) {
      setError('Check the email address.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(details);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not save the ${kind}.`);
    } finally {
      setSaving(false);
    }
  }

  // Not a <form>: this can be shown while an invoice, quote or expense is being filled in.
  return (
    <div className="space-y-4 p-5">
      <h2 className="text-lg font-semibold">{initial ? `Edit ${kind}` : `New ${kind}`}</h2>
      {FIELDS.map(({ key, label, type, placeholder }) => (
        <div key={key} className="space-y-1.5">
          <Label htmlFor={`simple-${kind}-${key}`}>{key === 'name' ? `${kind === 'vendor' ? 'Vendor' : 'Customer'} name *` : label}</Label>
          <Input
            id={`simple-${kind}-${key}`}
            type={type}
            inputMode={key === 'taxId' ? 'numeric' : undefined}
            placeholder={placeholder}
            className="h-11 text-base"
            value={values[key]}
            onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
          />
          {key === 'taxId' && kind === 'vendor' ? (
            <p className="text-sm text-muted-foreground">Needed to deduct the VAT you pay this vendor.</p>
          ) : null}
        </div>
      ))}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" size="lg" disabled={saving} onClick={onCancel}>Cancel</Button>
        <Button type="button" size="lg" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : `Save ${kind}`}</Button>
      </div>
    </div>
  );
}

export function SimpleCustomerForm({ onSave, ...props }: { currency: string; onSave: (data: CreateCustomerInput) => Promise<unknown>; onCancel: () => void }) {
  return <SimplePartyForm kind="customer" {...props} onSave={async (data) => onSave(createCustomerSchema.parse(data))} />;
}
