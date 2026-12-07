'use client';

import Link from 'next/link';
import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createCustomerSchema, type CreateCustomerInput, CURRENCIES, CUSTOMER_TIERS, CUSTOMER_TIER_LABELS, customerTierFromFields } from '@flowbooks/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { countries, resolveCountry } from '@/lib/countries';
import { z } from 'zod';
import type { Customer } from '@/lib/api';

const selectClassName = cn(
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

const customerFormSchema = createCustomerSchema.extend({
  customerTier: z.enum(CUSTOMER_TIERS),
  dropshipperNumber: z.string().optional(),
  dropshipperPrefix: z.string().optional(),
  email: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value?.trim() ? value.trim() : null))
    .refine((value) => !value || z.string().email().safeParse(value).success, {
      message: 'Invalid email address',
    }),
  phone: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value?.trim() ? value.trim() : null)),
  alternatePhone: z.string().optional().nullable()
    .transform(value => value?.replace(/[ ()-]/g, '') || null)
    .refine(value => !value || /^\+[1-9]\d{6,14}$/.test(value), { message: 'Enter a phone number with + country code.' }),
  taxId: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value?.trim() ? value.trim() : null)),
  notes: z
    .string()
    .optional()
    .nullable()
    .transform((value) => (value?.trim() ? value.trim() : null)),
}).superRefine((data, context) => {
  if (data.sendWhatsAppWelcome && !/^\+[1-9]\d{6,14}$/.test((data.phone ?? '').replace(/[\s()-]/g, ''))) {
    context.addIssue({ code: 'custom', path: ['phone'], message: 'Enter a phone number with + country code.' });
  }
  if (!data.isDropshipper) return;
  if (!/^[0-9]{4}$/.test(data.dropshipperNumber ?? '')) {
    context.addIssue({
      code: 'custom',
      path: ['dropshipperNumber'],
      message: 'Enter a four-digit dropshipper number.',
    });
  }
  if (!/^[a-z0-9]{0,12}$/i.test(data.dropshipperPrefix ?? '')) {
    context.addIssue({ code: 'custom', path: ['dropshipperPrefix'], message: 'Use up to 12 letters or numbers.' });
  }
});

export type CustomerFormInput = z.input<typeof customerFormSchema>;

type Props = {
  businessCurrency: string;
  customer?: Customer;
  suggestDropshipperNumber?: () => Promise<{ number: string | null }>;
  loading?: boolean;
  errorMessage?: string | null;
  onSubmit: (data: CreateCustomerInput) => void;
  onSubmitMembership?: (data: CreateCustomerInput) => void;
  onSendMembership?: () => void;
  membershipSending?: boolean;
  membershipFeedback?: string | null;
  onCancel?: () => void;
  idPrefix?: string;
};

function addressValue(customer: Customer | undefined, key: keyof NonNullable<Customer['address']>) {
  return customer?.address?.[key] ?? '';
}

function CountryPicker({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = id + '-options';
  const selected = resolveCountry(value);
  const term = query.trim().toLowerCase();
  const exact = resolveCountry(term);
  const options = [
    ...(!term ? [{ name: '', flag: '', label: 'No country selected' }] : []),
    ...(value && !selected && (!term || value.toLowerCase().includes(term))
      ? [{ name: value, flag: '', label: value + ' (saved)' }] : []),
    ...countries.filter(country => !term || country === exact ||
      [country.name, country.code, country.alpha3].some(field => field.toLowerCase().includes(term)))
      .sort((a, b) => Number(b === exact) - Number(a === exact))
      .map(country => ({ name: country.name, flag: country.flag, label: country.name })),
  ];

  function show() {
    if (open) return;
    setQuery('');
    setActive(0);
    setOpen(true);
  }

  function choose(name: string) {
    onChange(name);
    setQuery('');
    setOpen(false);
  }

  return (
    <div className="relative" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <Input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[active] ? listId + '-' + active : undefined}
        autoComplete="off"
        placeholder="Type to search countries..."
        value={open ? query : selected ? selected.flag + ' ' + selected.name : value}
        onFocus={show}
        onClick={show}
        onChange={event => {
          setOpen(true);
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            setOpen(false);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) { show(); return; }
            if (!options.length) return;
            const next = Math.max(0, Math.min(options.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
            setActive(next);
            document.getElementById(listId + '-' + next)?.scrollIntoView?.({ block: 'nearest' });
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            if (options[active]) choose(options[active].name);
          }
        }}
      />
      {open && (
        <div id={listId} role="listbox" aria-label="Countries" className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
          {options.length ? options.map((option, index) => (
            <div
              key={option.name}
              id={listId + '-' + index}
              role="option"
              aria-selected={option.name === value}
              className={cn('cursor-pointer rounded-sm px-3 py-2 text-sm', index === active && 'bg-accent text-accent-foreground')}
              onMouseDown={event => event.preventDefault()}
              onClick={() => choose(option.name)}
              onMouseEnter={() => setActive(index)}
            >
              {option.flag && <span className="mr-2">{option.flag}</span>}{option.label}
            </div>
          )) : <p className="px-3 py-2 text-sm text-muted-foreground">No matching countries.</p>}
        </div>
      )}
    </div>
  );
}

export function CustomerForm({
  businessCurrency,
  customer,
  suggestDropshipperNumber,
  loading = false,
  errorMessage,
  onSubmit,
  onSubmitMembership,
  onSendMembership,
  membershipSending = false,
  membershipFeedback,
  onCancel,
  idPrefix = '',
}: Props) {
  const isEdit = Boolean(customer);
  const [numberMessage, setNumberMessage] = useState('');

  const {
    register,
    handleSubmit,
    watch,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<CustomerFormInput>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: {
      name: customer?.name ?? '',
      sendWhatsAppWelcome: false,
      customerTier: customerTierFromFields(customer?.customFields),
      isDropshipper: customer?.isDropshipper === true,
      dropshipperNumber: customer?.dropshipperNumber ?? '',
      dropshipperPrefix: customer?.dropshipperPrefix ?? '',
      email: customer?.email ?? '',
      phone: customer?.phone ?? '',
      alternatePhone: customer?.alternatePhone ?? '',
      currency: customer?.currency ?? businessCurrency,
      taxId: customer?.taxId ?? '',
      notes: customer?.notes ?? '',
      address: {
        line1: addressValue(customer, 'line1'),
        line2: addressValue(customer, 'line2'),
        city: addressValue(customer, 'city'),
        state: addressValue(customer, 'state'),
        postalCode: addressValue(customer, 'postalCode'),
        country: resolveCountry(addressValue(customer, 'country'))?.name ?? addressValue(customer, 'country'),
      },
    },
  });

  const [membershipConsent,setMembershipConsent]=useState<'keep'|'grant'|'revoke'>('keep');
  const isDropshipper = watch('isDropshipper');
  const phoneForWelcome = (watch('phone') ?? '').replace(/[\s()-]/g, '');
  const canSendWelcome = !isEdit && /^\+[1-9]\d{6,14}$/.test(phoneForWelcome);
  const savedTier = customerTierFromFields(customer?.customFields);
  const selectedTier = watch('customerTier');
  const isUpgrade = CUSTOMER_TIERS.indexOf(selectedTier) > CUSTOMER_TIERS.indexOf(savedTier);
  const canNotifyMembership = Boolean(customer && onSendMembership && (isUpgrade || (selectedTier === savedTier && savedTier !== 'BRONZE')));
  const savedPhone = (customer?.phone ?? '').replace(/[\s()-]/g, '');
  const validMembershipPhone = /^\+[1-9]\d{6,14}$/.test(phoneForWelcome);
  const membershipDisabled = loading || membershipSending || !validMembershipPhone || membershipConsent === 'revoke' || (!isUpgrade && phoneForWelcome !== savedPhone);

  async function fillSuggestedNumber(checked: boolean) {
    if (!checked || getValues('dropshipperNumber') || !suggestDropshipperNumber) return;
    setNumberMessage('');
    try {
      const { number } = await suggestDropshipperNumber();
      if (!getValues('isDropshipper') || getValues('dropshipperNumber')) return;
      if (number) {
        setValue('dropshipperNumber', number, { shouldValidate: true });
      } else {
        setNumberMessage('All four-digit numbers are in use.');
      }
    } catch {
      setNumberMessage('Enter an available four-digit number.');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isEdit ? 'Edit customer' : 'Customer details'}</CardTitle>
        <CardDescription>
          Choose a currency for this customer. Default is {businessCurrency}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit((data, event) => {
            const { dropshipperNumber, dropshipperPrefix, sendWhatsAppWelcome: _previousChoice, ...fields } = data;
            const submitter = (event?.nativeEvent as SubmitEvent | undefined)?.submitter as HTMLButtonElement | null | undefined;
            const sendWhatsAppWelcome = !isEdit && submitter?.value === 'save-and-send' && /^\+[1-9]\d{6,14}$/.test((data.phone ?? '').replace(/[\s()-]/g, ''));
            const notifyMembership = Boolean(onSendMembership && isUpgrade && submitter?.value === 'save-and-notify-membership');
            if (notifyMembership && (membershipDisabled || !window.confirm('Save the upgrade to '+CUSTOMER_TIER_LABELS[selectedTier]+' and send a WhatsApp notification to '+phoneForWelcome+'? Confirm the customer has opted in to membership updates.'))) return;
            const payload = {
              ...fields,
              ...(!isEdit ? { sendWhatsAppWelcome } : {}),
              ...(notifyMembership?{whatsappMembershipConsent:true}:isEdit&&membershipConsent!=='keep'?{whatsappMembershipConsent:membershipConsent==='grant'}:{}),
              ...(data.isDropshipper ? { dropshipperNumber, dropshipperPrefix } : {}),
            } as CreateCustomerInput;
            if(notifyMembership && onSubmitMembership) onSubmitMembership(payload);
            else onSubmit(payload);
          })}
          className="space-y-6"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor={idPrefix + 'name'}>Name *</Label>
              <Input id={idPrefix + 'name'} placeholder="Acme Corp" {...register('name')} />
              {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor={idPrefix + 'customerTier'}>Customer tier</Label>
              <select id={idPrefix + 'customerTier'} className={selectClassName} {...register('customerTier')}>
                {CUSTOMER_TIERS.map(tier => <option key={tier} value={tier}>{CUSTOMER_TIER_LABELS[tier]}</option>)}
              </select>
              {canNotifyMembership && <Button
                type={isUpgrade?'submit':'button'}
                value="save-and-notify-membership"
                className="w-full gap-2 bg-[#128C7E] text-white hover:bg-[#075E54] hover:text-white"
                disabled={membershipDisabled} loading={membershipSending || loading}
                onClick={isUpgrade?undefined:()=>{if(window.confirm('Send the latest '+CUSTOMER_TIER_LABELS[savedTier]+' membership upgrade to '+savedPhone+'? Confirm the customer has opted in to WhatsApp membership notifications.'))onSendMembership?.();}}
              ><MessageCircle className="h-4 w-4 shrink-0"/>{membershipSending||loading?'Sending…':isUpgrade?'Save upgrade & send WhatsApp notification':'Send WhatsApp notification'}</Button>}
              {canNotifyMembership&&membershipFeedback&&<p role="status" className="text-xs text-muted-foreground">{membershipFeedback}</p>}
              <p className="text-xs text-muted-foreground">Shown beneath the customer name on their private tracking page.</p>
              {isEdit&&onSendMembership&&<div className="space-y-1 rounded-md border p-3">
                <Label htmlFor={idPrefix+'membership-consent'}>WhatsApp membership updates</Label>
                <select id={idPrefix+'membership-consent'} className={selectClassName} value={membershipConsent} onChange={event=>setMembershipConsent(event.target.value as 'keep'|'grant'|'revoke')}>
                  <option value="keep">Keep existing permission</option>
                  <option value="grant">Confirm customer has opted in</option>
                  <option value="revoke">Stop automatic membership WhatsApp updates</option>
                </select>
                <p className="text-xs text-muted-foreground">An opted-in customer receives a WhatsApp notification when upgraded to a higher tier. Confirm permission for their saved international phone number.</p>
              </div>}
            </div>
            <label className="flex items-center gap-2 rounded-md border p-3 text-sm font-medium sm:col-span-2">
              <input type="checkbox" className="size-4 accent-[#E40046]" {...register('isDropshipper', { onChange: (event) => void fillSuggestedNumber(event.target.checked) })} />
              This customer is a dropshipper
            </label>
            {isDropshipper ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor={idPrefix + 'dropshipperNumber'}>Dropshipper number *</Label>
                  <Input id={idPrefix + 'dropshipperNumber'} inputMode="numeric" pattern="[0-9]{4}" maxLength={4}
                    placeholder="0001" required aria-invalid={Boolean(errors.dropshipperNumber)}
                    {...register('dropshipperNumber')} />
                  <p className={errors.dropshipperNumber ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
                    {errors.dropshipperNumber?.message ?? (numberMessage || 'Four digits, including leading zeros.')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={idPrefix + 'dropshipperPrefix'}>ID prefix</Label>
                  <Input id={idPrefix + 'dropshipperPrefix'} maxLength={12} placeholder="AJ" {...register('dropshipperPrefix')} />
                  <p className={errors.dropshipperPrefix ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
                    {errors.dropshipperPrefix?.message ?? 'Optional letters or numbers.'}
                  </p>
                </div>
              </>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor={idPrefix + 'email'}>Email</Label>
              <Input id={idPrefix + 'email'} type="email" placeholder="billing@acme.com" {...register('email')} />
              {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor={idPrefix + 'phone'}>Phone</Label>
              <Input id={idPrefix + 'phone'} placeholder="+91 98765 43210" {...register('phone')} />
              {errors.phone && <p className="text-sm text-destructive">{errors.phone.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor={idPrefix + 'alternatePhone'}>Additional phone (optional)</Label>
              <Input id={idPrefix + 'alternatePhone'} type="tel" placeholder="+971 50 123 4567" {...register('alternatePhone')} />
              {errors.alternatePhone && <p className="text-sm text-destructive">{errors.alternatePhone.message}</p>}
            </div>
            {!isEdit && <div className="rounded-md border border-[#25D366]/40 bg-[#25D366]/5 p-3 text-sm sm:col-span-2">
              <strong>Automatic WhatsApp welcome</strong>
              <p className="mt-1 text-xs text-muted-foreground">{canSendWelcome ? 'Saving with WhatsApp will create the private dashboard link and send the welcome message immediately. By choosing Save & send WhatsApp, you confirm the customer has agreed to receive it.' : 'Enter a WhatsApp number with + and country code to enable automatic welcome. A private link is created even if you save without sending.'}</p>
            </div>}
            <div className="space-y-2">
              <Label htmlFor={idPrefix + 'currency'}>Currency</Label>
              <select id={idPrefix + 'currency'} className={selectClassName} {...register('currency')}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.symbol} {c.code} — {c.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Default is {businessCurrency}. You can change it per customer.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor={idPrefix + 'taxId'}>TRN Number</Label>
              <Input
                id={idPrefix + 'taxId'}
                placeholder="Customer tax registration number"
                {...register('taxId')}
              />
              <p className="text-xs text-muted-foreground">
                Shown on invoices as TRN under the customer name.
              </p>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor={idPrefix + 'notes'}>Notes</Label>
              <textarea
                id={idPrefix + 'notes'}
                rows={3}
                className={cn(
                  'flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
                {...register('notes')}
              />
            </div>
          </div>

          <div className="space-y-4">
            <h3 className="font-medium">Billing address</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="address.line1">Address line 1</Label>
                <Input id="address.line1" {...register('address.line1')} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="address.line2">Address line 2</Label>
                <Input id="address.line2" {...register('address.line2')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={idPrefix + 'address.city'}>City</Label>
                <Input id={idPrefix + 'address.city'} {...register('address.city')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={idPrefix + 'address.state'}>State</Label>
                <Input id={idPrefix + 'address.state'} {...register('address.state')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={idPrefix + 'address.postalCode'}>Postal code</Label>
                <Input id={idPrefix + 'address.postalCode'} {...register('address.postalCode')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={idPrefix + 'address.country'}>Country</Label>
                <input type="hidden" {...register('address.country')} />
                <CountryPicker
                  id={idPrefix + 'address.country'}
                  value={watch('address.country') ?? ''}
                  onChange={value => setValue('address.country', value, { shouldDirty: true, shouldTouch: true, shouldValidate: true })}
                />
              </div>
            </div>
          </div>

          {errorMessage && <p className="text-sm text-destructive">{errorMessage}</p>}

          <div className="flex gap-2 pt-2">
            <Button type="submit" value={canSendWelcome ? 'save-and-send' : 'save-only'} disabled={loading} loading={loading} className={canSendWelcome ? 'bg-[#128C7E] text-white hover:bg-[#075E54]' : undefined}>
              {loading ? 'Saving...' : isEdit ? 'Save changes' : canSendWelcome ? 'Save & send WhatsApp' : 'Save customer'}
            </Button>
            {canSendWelcome && <Button type="submit" value="save-only" variant="outline" disabled={loading}>Save only</Button>}
            {onCancel ? (
              <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>Cancel</Button>
            ) : (
              <Button type="button" variant="outline" asChild>
                <Link href="/customers">Cancel</Link>
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
