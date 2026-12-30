'use client';

import { DROPSHIPPER_INVOICE_DRAFT_ID, invoicePathForRoute, isDropshipperInvoicePath } from '@/lib/invoice-version';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Search } from 'lucide-react';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createInvoiceSchema,
  updateInvoiceSchema,
  isProvisionalInvoiceNumber,
  isDropshippingPartnerInvoice,
  PROVISIONAL_INVOICE_NUMBER,
  type CreateInvoiceInput,
  type CreateCustomerInput,
  type ShipmentContact,
  type UpdateInvoiceInput,
} from '@flowbooks/shared';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { useDocumentDraft, usePublishFormDraft, type DocumentDraftController } from '@/hooks/use-document-draft';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CustomerForm } from '@/components/customers/customer-form';
import { CurrencySelect } from '@/components/currency-select';
import { DropshipInvoiceFields } from '@/components/invoices/dropship-invoice-fields';
import { DraftStatus } from '@/components/invoices/draft-status';
import { LineItemsEditor } from '@/components/invoices/line-items-editor';
import { ShippingFields } from '@/components/invoices/shipping-fields';
import { SimpleCustomerForm } from '@/components/simple/simple-customer-form';
import { useSimpleMode } from '@/components/simple/simple-mode';
import { VatFields } from '@/components/invoices/vat-fields';
import { type LineItemInput, parseStoredLineItem } from '@/lib/line-items';
import type { Customer, Invoice, Product } from '@/lib/api';
import {
  NEW_DOCUMENT_DRAFT_ID,
  draftLineFromInput,
  formDraftContent,
  formDraftFingerprint,
  lineInputFromDraft,
  type FormDraftContent,
} from '@/lib/form-draft/model';
import type { FormDraftRepository } from '@/lib/form-draft/repository';
import { cn } from '@/lib/utils';

const selectClassName = cn(
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

const textareaClassName = cn(
  'flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm',
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

function toDateInput(value?: string | Date | null) {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 10);
}

function toLineItems(items?: Invoice['items']): LineItemInput[] {
  if (!items?.length) {
    return [{ name: '', description: '', quantity: 1, unitPrice: 0, taxRate: 0 }];
  }
  return items.map((item) => {
    const { name, description } = parseStoredLineItem(item);
    return {
      productId: item.productId,
      name,
      description,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      taxRate: Number(item.taxRate),
      imageUrl: item.imageUrl ?? undefined,
    };
  });
}

const createInvoiceFormSchema = createInvoiceSchema.omit({ items: true });
type CreateInvoiceFormValues = Omit<CreateInvoiceInput, 'items'>;

const INVOICE_STATUSES = [
  'DRAFT',
  'SENT',
  'VIEWED',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'CANCELLED',
  'VOID',
] as const;

interface DraftFormExtras {
  /** Signed-in user and organization. Drafts are stored only when both are present. */
  draftIdentity?: { userId: string; organizationId: string } | null;
  draftRepository?: FormDraftRepository;
  onSaved?: () => void | Promise<void>;
}

interface CreateInvoiceFormProps extends DraftFormExtras {
  mode: 'create';
  customers: Customer[];
  products: Product[];
  defaultCurrency?: string;
  suggestedNumber?: string;
  /** Prefill from a customer card. A saved draft on this device still wins. */
  initialCustomerId?: string;
  /** VAT percent preselected on a blank invoice. */
  defaultTaxRate?: number;
  /** Copy of another invoice. Applied only after the page has consent to replace a draft. */
  initialDraft?: FormDraftContent;
  catalogTruncated?: boolean;
  onCreateCustomer?: (data: CreateCustomerInput) => Promise<Customer>;
  suggestDropshipperNumber?: () => Promise<{ number: string | null }>;
  onSubmit: (data: CreateInvoiceInput) => Promise<{ id: string; offlinePending?: boolean }>;
}

interface EditInvoiceFormProps extends DraftFormExtras {
  mode: 'edit';
  invoice: Invoice;
  customers: Customer[];
  products: Product[];
  defaultCurrency?: string;
  onSubmit: (data: UpdateInvoiceInput) => Promise<void>;
}

type InvoiceFormProps = CreateInvoiceFormProps | EditInvoiceFormProps;

const emptyShipmentContact: ShipmentContact = { phone: '', addressLine2: '', city: '', region: '', postcode: '', country: '' };

function buildInvoiceBaseline(props: InvoiceFormProps, today: string, dedicatedDropshipForm: boolean): FormDraftContent {
  if (props.mode === 'edit') {
    const invoice = props.invoice;
    return formDraftContent({
      customerId: invoice.customerId ?? '',
      dropshippingPartner: isDropshippingPartnerInvoice(invoice),
      partnerOrderNumber: invoice.partnerOrderNumber ?? '',
      endRecipientName: invoice.endRecipientName ?? '',
      endRecipientAddress: invoice.endRecipientAddress ?? '',
      shipmentCarrier: invoice.shipmentCarrier ?? '',
      shipmentContact: invoice.shipmentContact ?? null,
      shipmentWeightKg: invoice.shipmentWeightKg == null ? null : Number(invoice.shipmentWeightKg),
      number: invoice.number ?? '',
      issueDate: toDateInput(invoice.issueDate) || today,
      dueDate: toDateInput(invoice.dueDate),
      notes: invoice.notes ?? '',
      discount: Number(invoice.discount ?? 0),
      shipping: Number(invoice.shipping ?? 0),
      taxRate: Number(invoice.taxRate ?? 0),
      shippingMethod: invoice.shippingMethod ?? null,
      shippingTerms: invoice.shippingTerms ?? null,
      shippingFromCountry: invoice.shippingFromCountry ?? '',
      shippingToCountry: invoice.shippingToCountry ?? '',
      status: invoice.status ?? 'DRAFT',
      currency: invoice.currency,
      currencyTouched: true,
      items: toLineItems(invoice.items).map(draftLineFromInput),
    });
  }
  if (props.initialDraft) {
    return formDraftContent({
      ...props.initialDraft,
      dropshippingPartner: dedicatedDropshipForm || props.initialDraft.dropshippingPartner,
      number: props.initialDraft.number || props.suggestedNumber || '',
      issueDate: props.initialDraft.issueDate || today,
    });
  }
  const prefilled = props.customers.find((customer) => customer.id === props.initialCustomerId);
  return formDraftContent({
    customerId: props.initialCustomerId ?? '',
    dropshippingPartner: dedicatedDropshipForm || prefilled?.isDropshipper === true,
    number: props.suggestedNumber ?? '',
    issueDate: today,
    currency: prefilled?.currency || props.defaultCurrency || 'INR',
    taxRate: props.defaultTaxRate ?? 0,
    currencyTouched: false,
  });
}

export function InvoiceForm(props: InvoiceFormProps) {
  const pathname = usePathname();
  const dedicatedDropshipForm = isDropshipperInvoicePath(pathname);
  const today = useRef(toDateInput(new Date())).current;
  const baseline = useMemo(
    () => buildInvoiceBaseline(props, today, dedicatedDropshipForm),
    // Suggested numbers and saved invoices update the baseline for a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      props.mode,
      props.mode === 'edit' ? props.invoice.id : props.suggestedNumber,
      props.mode === 'edit' ? props.invoice.updatedAt : props.defaultCurrency,
      'initialCustomerId' in props ? props.initialCustomerId ?? '' : '',
      'defaultTaxRate' in props ? props.defaultTaxRate ?? 0 : 0,
      'initialDraft' in props ? formDraftFingerprint(props.initialDraft ?? formDraftContent({})) : '',
      today,
      dedicatedDropshipForm,
    ],
  );
  const draftId = dedicatedDropshipForm ? DROPSHIPPER_INVOICE_DRAFT_ID : NEW_DOCUMENT_DRAFT_ID;
  const identity = props.draftIdentity;
  const scope =
    identity?.userId && identity.organizationId
      ? {
          userId: identity.userId,
          organizationId: identity.organizationId,
          kind: 'invoice' as const,
          documentId: props.mode === 'edit' ? props.invoice.id : draftId,
        }
      : null;
  const draft = useDocumentDraft({
    scope,
    baseline,
    repository: props.draftRepository,
  });
  if (scope && !draft.ready) {
    return (
      <div
        className="h-64 animate-pulse rounded-lg bg-muted"
        aria-busy="true"
        aria-label="Checking for a saved draft"
      />
    );
  }
  return (
    <InvoiceFormEditor
      key={draft.generation}
      {...props}
      invoicePath={invoicePathForRoute(pathname)}
      initialContent={scope ? draft.initialContent : baseline}
      draft={draft.controller}
    />
  );
}

function InvoiceFormEditor(
  props: InvoiceFormProps & {
    invoicePath: string;
    initialContent?: FormDraftContent;
    draft: DocumentDraftController;
  },
) {
  const router = useRouter();
  const simple = useSimpleMode();
  const { invoicePath } = props;
  const isEdit = props.mode === 'edit';
  const invoice = isEdit ? props.invoice : undefined;
  const businessCurrency = props.defaultCurrency ?? 'INR';
  const seed = props.initialContent;
  const draftRef = useRef(props.draft);
  draftRef.current = props.draft;

  const [items, setItems] = useState<LineItemInput[]>(() =>
    seed ? seed.items.map(lineInputFromDraft) : toLineItems(invoice?.items),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [invoiceCurrency, setInvoiceCurrency] = useState(
    seed?.currency ?? (isEdit ? invoice!.currency : businessCurrency),
  );
  const [shipping, setShipping] = useState(seed ? seed.shipping : isEdit ? Number(invoice!.shipping ?? 0) : 0);
  const [taxRate, setTaxRate] = useState(seed ? seed.taxRate : isEdit ? Number(invoice!.taxRate ?? 0) : 0);
  const currencyTouched = useRef(seed ? seed.currencyTouched : isEdit);
  const online = useOnlineStatus();
  const [customerDialogOpen, setCustomerDialogOpen] = useState(false);
  const [customerSaving, setCustomerSaving] = useState(false);
  const [customerError, setCustomerError] = useState('');
  const customerDialogRef = useRef<HTMLDialogElement>(null);
  const [inlineCustomers, setInlineCustomers] = useState<Customer[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const selectableCustomers = [...props.customers, ...inlineCustomers.filter((entry) => !props.customers.some((customer) => customer.id === entry.id))];
  useEffect(() => {
    const dialog = customerDialogRef.current;
    if (customerDialogOpen && dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
  }, [customerDialogOpen]);

  const createForm = useForm<CreateInvoiceFormValues>({
    resolver: zodResolver(createInvoiceFormSchema),
    defaultValues: {
      customerId: seed?.customerId ?? '',
      dropshippingPartner: seed?.dropshippingPartner ?? false,
      partnerOrderNumber: seed?.partnerOrderNumber ?? '',
      endRecipientName: seed?.endRecipientName ?? '',
      endRecipientAddress: seed?.endRecipientAddress ?? '',
      shipmentCarrier: seed?.shipmentCarrier ?? '',
      shipmentContact: seed?.shipmentContact ?? emptyShipmentContact,
      shipmentWeightKg: seed?.shipmentWeightKg ?? null,
      shipmentTrackingCode: seed?.shipmentTrackingCode ?? '',
      number: seed?.number ?? (props.mode === 'create' ? props.suggestedNumber ?? '' : ''),
      issueDate: seed?.issueDate || toDateInput(new Date()),
      dueDate: seed?.dueDate ?? '',
      currency: seed?.currency ?? (isEdit ? invoice!.currency : businessCurrency),
      notes: seed?.notes ?? '',
      discount: seed?.discount ?? 0,
      shipping: seed?.shipping ?? 0,
      taxRate: seed?.taxRate ?? 0,
      shippingMethod: seed?.shippingMethod ?? null,
      shippingTerms: seed?.shippingTerms ?? null,
      shippingFromCountry: seed?.shippingFromCountry ?? '',
      shippingToCountry: seed?.shippingToCountry ?? '',
    },
  });

  const editForm = useForm<UpdateInvoiceInput>({
    resolver: zodResolver(updateInvoiceSchema),
    defaultValues: {
      number: seed?.number ?? invoice?.number ?? '',
      dropshippingPartner: seed?.dropshippingPartner ?? (invoice ? isDropshippingPartnerInvoice(invoice) : false),
      partnerOrderNumber: seed?.partnerOrderNumber ?? invoice?.partnerOrderNumber ?? '',
      endRecipientName: seed?.endRecipientName ?? invoice?.endRecipientName ?? '',
      endRecipientAddress: seed?.endRecipientAddress ?? invoice?.endRecipientAddress ?? '',
      shipmentCarrier: seed?.shipmentCarrier ?? invoice?.shipmentCarrier ?? '',
      shipmentContact: seed?.shipmentContact ?? invoice?.shipmentContact ?? emptyShipmentContact,
      shipmentWeightKg: seed?.shipmentWeightKg ?? null,
      status: (seed?.status || invoice?.status || 'DRAFT') as UpdateInvoiceInput['status'],
      issueDate: seed?.issueDate || toDateInput(invoice?.issueDate),
      dueDate: seed ? seed.dueDate || null : toDateInput(invoice?.dueDate) || null,
      notes: seed?.notes ?? invoice?.notes ?? '',
      discount: seed?.discount ?? Number(invoice?.discount ?? 0),
      shipping: seed?.shipping ?? Number(invoice?.shipping ?? 0),
      taxRate: seed?.taxRate ?? Number(invoice?.taxRate ?? 0),
      shippingMethod: seed?.shippingMethod ?? invoice?.shippingMethod ?? null,
      shippingTerms: seed?.shippingTerms ?? invoice?.shippingTerms ?? null,
      shippingFromCountry: seed?.shippingFromCountry ?? invoice?.shippingFromCountry ?? '',
      shippingToCountry: seed?.shippingToCountry ?? invoice?.shippingToCountry ?? '',
    },
  });

  const currency = invoiceCurrency;
  const discount = isEdit
    ? Number(editForm.watch('discount') ?? 0)
    : Number(createForm.watch('discount') ?? 0);
  const editShipping = isEdit ? Number(editForm.watch('shipping') ?? 0) : shipping;
  const editTaxRate = isEdit ? Number(editForm.watch('taxRate') ?? 0) : taxRate;

  const suggestedNumber = props.mode === 'create' ? props.suggestedNumber : undefined;
  const createValues = createForm.watch();
  const customerSearchTerms = customerSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchingCustomers = selectableCustomers.filter((customer) => {
    const searchable = [customer.name, customer.email, customer.phone, customer.alternatePhone, customer.dropshipperNumber]
      .filter(Boolean).join(' ').toLowerCase();
    const phoneDigits = [customer.phone, customer.alternatePhone].map((phone) => (phone ?? '').replace(/\D/g, ''));
    return customerSearchTerms.every((term) =>
      searchable.includes(term) || (/^\+?[\d().-]+$/.test(term) && /\d/.test(term) &&
        phoneDigits.some((phone) => phone.includes(term.replace(/\D/g, '')))),
    );
  });
  // Keep the saved selection available even when the search matches a different customer.
  const matchingCustomerIds = new Set(matchingCustomers.map((customer) => customer.id));
  const visibleCustomers = selectableCustomers.filter((customer) =>
    customer.id === createValues.customerId || matchingCustomerIds.has(customer.id),
  );
  const editValues = editForm.watch();
  const draftContent = isEdit
    ? formDraftContent({
        customerId: invoice?.customerId ?? '',
        dropshippingPartner: editValues.dropshippingPartner ?? false,
        partnerOrderNumber: editValues.partnerOrderNumber ?? '',
        endRecipientName: editValues.endRecipientName ?? '',
        endRecipientAddress: editValues.endRecipientAddress ?? '',
        shipmentCarrier: editValues.shipmentCarrier ?? '',
        shipmentContact: editValues.dropshippingPartner ? editValues.shipmentContact ?? null : null,
        shipmentWeightKg: editValues.shipmentWeightKg ?? null,
        number: editValues.number ?? '',
        issueDate: editValues.issueDate ?? '',
        dueDate: editValues.dueDate ?? '',
        notes: editValues.notes ?? '',
        discount: editValues.discount,
        shipping: editValues.shipping,
        taxRate: editValues.taxRate,
        shippingMethod: editValues.shippingMethod ?? null,
        shippingTerms: editValues.shippingTerms ?? null,
        shippingFromCountry: editValues.shippingFromCountry ?? '',
        shippingToCountry: editValues.shippingToCountry ?? '',
        status: editValues.status ?? '',
        currency: invoiceCurrency,
        currencyTouched: currencyTouched.current,
        items: items.map(draftLineFromInput),
      })
    : formDraftContent({
        customerId: createValues.customerId ?? '',
        dropshippingPartner: createValues.dropshippingPartner ?? false,
        partnerOrderNumber: createValues.partnerOrderNumber ?? '',
        endRecipientName: createValues.endRecipientName ?? '',
        endRecipientAddress: createValues.endRecipientAddress ?? '',
        shipmentCarrier: createValues.shipmentCarrier ?? '',
        shipmentContact: createValues.dropshippingPartner ? createValues.shipmentContact ?? null : null,
        shipmentWeightKg: createValues.shipmentWeightKg ?? null,
        shipmentTrackingCode: createValues.shipmentTrackingCode ?? '',
        number: createValues.number ?? '',
        issueDate: createValues.issueDate ?? '',
        dueDate: createValues.dueDate ?? '',
        notes: createValues.notes ?? '',
        discount: createValues.discount,
        shipping,
        taxRate,
        shippingMethod: createValues.shippingMethod ?? null,
        shippingTerms: createValues.shippingTerms ?? null,
        shippingFromCountry: createValues.shippingFromCountry ?? '',
        shippingToCountry: createValues.shippingToCountry ?? '',
        currency: invoiceCurrency,
        currencyTouched: currencyTouched.current,
        items: items.map(draftLineFromInput),
      });
  const draftContentRef = useRef(draftContent);
  draftContentRef.current = draftContent;
  usePublishFormDraft(props.draft, draftContent);

  useEffect(() => {
    if (props.mode !== 'create') return;
    const current = createForm.getValues('number');
    if (!online) {
      if (!current || isProvisionalInvoiceNumber(current)) {
        createForm.setValue('number', PROVISIONAL_INVOICE_NUMBER);
        draftRef.current.adoptBaseline({ number: PROVISIONAL_INVOICE_NUMBER });
      }
      return;
    }
    if ((!current || isProvisionalInvoiceNumber(current)) && suggestedNumber) {
      createForm.setValue('number', suggestedNumber);
      draftRef.current.adoptBaseline({ number: suggestedNumber });
    }
  }, [props.mode, online, suggestedNumber, createForm]);

  async function handleCreateSubmit(data: CreateInvoiceFormValues) {
    if (props.mode !== 'create') return;
    setSubmitting(true);
    setError('');
    try {
      const sanitizedItems = items.map((item) => ({
        ...item,
        quantity: Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1,
        unitPrice: Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0,
        taxRate: Number.isFinite(item.taxRate) ? item.taxRate : 0,
      }));

      const submittedDraft = draftContentRef.current;
      const created = await props.onSubmit({
        ...data,
        currency: invoiceCurrency,
        items: sanitizedItems,
        discount: Number.isFinite(data.discount) ? Math.max(0, data.discount!) : 0,
        shipping: Number.isFinite(shipping) ? Math.max(0, shipping) : 0,
        taxRate: Number.isFinite(taxRate) ? Math.max(0, Math.min(100, taxRate)) : 0,
        shippingMethod: data.shippingMethod ?? null,
        shippingTerms: data.shippingTerms ?? null,
        shippingFromCountry: data.shippingFromCountry?.trim() || null,
        shippingToCountry: data.shippingToCountry?.trim() || null,
        dueDate: data.dueDate || null,
        notes: data.notes || null,
      });
      try {
        await props.draft.markExplicitSave(submittedDraft);
      } catch {
        setError(
          'The invoice was saved, but the on-device draft could not be cleared. Discard the draft before leaving so it is not applied again.',
        );
        return;
      }
      await props.onSaved?.();
      if (created.offlinePending) {
        router.push(invoicePath);
        return;
      }
      router.push(`${invoicePath}/${created.id}?new=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invoice');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditSubmit(data: UpdateInvoiceInput) {
    if (props.mode !== 'edit') return;
    const submittedDraft = draftContentRef.current;
    const original = buildInvoiceBaseline(props, '', false);
    const issueDateChanged = data.issueDate !== undefined && data.issueDate !== original.issueDate;
    const dateOnly = issueDateChanged && formDraftFingerprint({
      ...submittedDraft,
      issueDate: original.issueDate,
      currencyTouched: original.currencyTouched,
    }) === formDraftFingerprint({
      ...original,
      shipmentContact: original.dropshippingPartner
        ? original.shipmentContact ?? emptyShipmentContact
        : null,
    });
    if (!dateOnly && (!items.length || !items.some((item) => item.name.trim() || item.description.trim()))) {
      setError('Add at least one line item with a name');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const sanitizedItems = items.map((item) => ({
        ...item,
        quantity: Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1,
        unitPrice: Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0,
        taxRate: Number.isFinite(item.taxRate) ? item.taxRate : 0,
      }));

      await props.onSubmit(dateOnly ? { issueDate: data.issueDate } : {
        ...data,
        issueDate: issueDateChanged ? data.issueDate : undefined,
        currency: invoiceCurrency,
        dueDate: data.dueDate || null,
        notes: data.notes || null,
        shipping: Number.isFinite(Number(data.shipping)) ? Math.max(0, Number(data.shipping)) : 0,
        taxRate: Number.isFinite(Number(data.taxRate))
          ? Math.max(0, Math.min(100, Number(data.taxRate)))
          : 0,
        items: sanitizedItems,
      });
      try {
        await props.draft.markExplicitSave(submittedDraft);
      } catch {
        setError(
          'The invoice was saved, but the on-device draft could not be cleared. Discard the draft before leaving so it is not applied again.',
        );
        return;
      }
      await props.onSaved?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update invoice');
    } finally {
      setSubmitting(false);
    }
  }

  if (isEdit) {
    return (
      <form onSubmit={editForm.handleSubmit(handleEditSubmit)} className="space-y-6">
        {simple ? null : (
          <DropshipInvoiceFields
            checked={editForm.watch('dropshippingPartner') === true}
            checkbox={editForm.register('dropshippingPartner')}
            orderNumber={editForm.register('partnerOrderNumber')}
            recipient={editForm.register('endRecipientName')}
            address={editForm.register('endRecipientAddress')}
            carrier={editForm.register('shipmentCarrier')}
            carrierValue={editForm.watch('shipmentCarrier')}
            contact={{phone: editForm.register('shipmentContact.phone'), addressLine2: editForm.register('shipmentContact.addressLine2'), city: editForm.register('shipmentContact.city'), region: editForm.register('shipmentContact.region'), postcode: editForm.register('shipmentContact.postcode'), country: editForm.register('shipmentContact.country')}}
            weight={editForm.register('shipmentWeightKg', { setValueAs: (value) => value === '' ? null : Number(value) })}
          />
        )}
        <Card id="edit-line-items" className="scroll-mt-20 border-[#E40046]/40">
          <CardHeader>
            <CardTitle>Line items</CardTitle>
            <CardDescription>
              Change quantity or price, or add another item — then click Save changes at the bottom.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LineItemsEditor
              items={items}
              onChange={setItems}
              currency={currency}
              products={props.products}
              discount={discount}
              shipping={editShipping}
              onShippingChange={(value) => editForm.setValue('shipping', value)}
              taxRate={editTaxRate}
              onTaxRateChange={(value) => editForm.setValue('taxRate', value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Invoice details</CardTitle>
            <CardDescription>
              Number, status, currency, invoice date, due date, discount, and notes
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-number">Invoice number</Label>
              <Input id="edit-number" {...editForm.register('number')} />
              {editForm.formState.errors.number && (
                <p className="text-sm text-destructive">{editForm.formState.errors.number.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <select id="status" className={selectClassName} {...editForm.register('status')}>
                {INVOICE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                For half payments use Record payment above. Marking Paid here records the remaining balance.
                Changing the status does not delete payments. Remove a payment from the list above.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-issueDate">Invoice date</Label>
              <Input id="edit-issueDate" type="date" required {...editForm.register('issueDate')} />
              {editForm.formState.errors.issueDate && (
                <p className="text-sm text-destructive">{editForm.formState.errors.issueDate.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="dueDate">Due date</Label>
              <Input id="dueDate" type="date" {...editForm.register('dueDate')} />
            </div>
            <div className="sm:col-span-2">
              <CurrencySelect
                id="edit-currency"
                value={invoiceCurrency}
                onChange={(value) => {
                  currencyTouched.current = true;
                  setInvoiceCurrency(value);
                }}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="discount">Discount</Label>
              <Input
                id="discount"
                type="number"
                min="0"
                step="any"
                {...editForm.register('discount', { valueAsNumber: true })}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <textarea id="notes" className={textareaClassName} {...editForm.register('notes')} />
            </div>
          </CardContent>
        </Card>

        {simple ? null : (
          <Card>
            <CardHeader>
              <CardTitle>Shipping details</CardTitle>
              <CardDescription>Method, terms, and route — shown on the invoice PDF</CardDescription>
            </CardHeader>
            <CardContent>
              <ShippingFields
                idPrefix="edit-shipping"
                method={editForm.watch('shippingMethod')}
                terms={editForm.watch('shippingTerms')}
                fromCountry={editForm.watch('shippingFromCountry')}
                toCountry={editForm.watch('shippingToCountry')}
                onMethodChange={(value) => editForm.setValue('shippingMethod', value ?? null)}
                onTermsChange={(value) => editForm.setValue('shippingTerms', value ?? null)}
                onFromCountryChange={(value) => editForm.setValue('shippingFromCountry', value)}
                onToCountryChange={(value) => editForm.setValue('shippingToCountry', value)}
              />
            </CardContent>
          </Card>
        )}

        {/* Simple mode sets VAT once, in the totals under the line items. */}
        {simple ? null : (
          <Card className="border-[#E40046]/30">
            <CardHeader>
              <CardTitle>VAT</CardTitle>
              <CardDescription>Optional — switch on and set the percentage</CardDescription>
            </CardHeader>
            <CardContent>
              <VatFields
                idPrefix="edit-vat"
                taxRate={editTaxRate}
                onTaxRateChange={(value) => editForm.setValue('taxRate', value)}
              />
            </CardContent>
          </Card>
        )}

        <DraftStatus kind="invoice" draft={props.draft} />

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button type="submit" disabled={submitting} loading={submitting} size="lg" className="bg-[#E40046] text-white hover:bg-[#c4003c]">
            {submitting ? 'Saving...' : 'Save changes'}
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href={invoicePath}>Back to invoices</Link>
          </Button>
        </div>
      </form>
    );
  }

  function selectCustomer(customer: Customer | undefined, id: string) {
    setCustomerSearch('');
    createForm.setValue('customerId', id, { shouldDirty: true, shouldValidate: true });
    createForm.setValue('dropshippingPartner', isDropshipperInvoicePath(invoicePath) || customer?.isDropshipper === true);
    for (const field of ['partnerOrderNumber', 'endRecipientName', 'endRecipientAddress', 'shipmentCarrier'] as const) {
      createForm.setValue(field, '');
    }
    createForm.setValue('shipmentWeightKg', null);
    createForm.setValue('shipmentContact', emptyShipmentContact);
    createForm.setValue('shipmentTrackingCode', '');
    if (customer?.currency && !currencyTouched.current) {
      setInvoiceCurrency(customer.currency);
      createForm.setValue('currency', customer.currency);
    }
  }

  async function saveCustomer(data: CreateCustomerInput) {
    if (props.mode !== 'create' || !props.onCreateCustomer || customerSaving) return;
    setCustomerSaving(true);
    setCustomerError('');
    try {
      const customer = await props.onCreateCustomer(data);
      setInlineCustomers((previous) => [...previous, customer]);
      selectCustomer(customer, customer.id);
      setCustomerDialogOpen(false);
    } catch (err) {
      setCustomerError(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setCustomerSaving(false);
    }
  }

  async function saveSimpleCustomer(data: CreateCustomerInput) {
    if (props.mode !== 'create' || !props.onCreateCustomer) return;
    const customer = await props.onCreateCustomer(data);
    setInlineCustomers((previous) => [...previous, customer]);
    selectCustomer(customer, customer.id);
    setCustomerDialogOpen(false);
  }

  return (
    <>
    <form
      onSubmit={createForm.handleSubmit(
        (data) => {
          if (!items.length || !items.some((item) => item.name.trim() || item.description.trim())) {
            setError('Add at least one line item with a name');
            return;
          }
          return handleCreateSubmit(data);
        },
        (formErrors) => {
          const first = Object.values(formErrors)[0];
          const message =
            first && typeof first === 'object' && 'message' in first
              ? String(first.message)
              : 'Please check the form and try again';
          setError(message);
        },
      )}
      className="space-y-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>New invoice</CardTitle>
          <CardDescription>Create an invoice for a customer</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="space-y-2">
            <Label htmlFor="number">Invoice number</Label>
            <Input
              id="number"
              placeholder="e.g. INV-00001"
              disabled={!online}
              {...createForm.register('number')}
            />
            {createForm.formState.errors.number && (
              <p className="text-sm text-destructive">{createForm.formState.errors.number.message}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {online
                ? 'You can change this to any number you like'
                : 'You are offline. This invoice is saved on this phone and shows as Pending sync. SoloFlow assigns the real number when it syncs.'}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="customerId">Customer *</Label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="customerSearch"
                type="search"
                aria-label="Search customers"
                aria-controls="customerId"
                placeholder="Search customers..."
                autoComplete="off"
                spellCheck={false}
                className="h-10 pl-9 text-base sm:text-sm"
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    if (customerSearchTerms.length && matchingCustomers.length === 1) {
                      const customer = matchingCustomers[0];
                      if (customer.id !== createValues.customerId) selectCustomer(customer, customer.id);
                      else setCustomerSearch('');
                    }
                  }
                }}
              />
            </div>
            <select
              id="customerId"
              className={selectClassName}
              {...createForm.register('customerId')}
              value={createForm.watch('customerId') ?? ''}
              onChange={(event) => {
                if (event.target.value === '__add_customer__') {
                  event.target.value = createForm.getValues('customerId') ?? '';
                  setCustomerError('');
                  setCustomerDialogOpen(true);
                  return;
                }
                selectCustomer(selectableCustomers.find((customer) => customer.id === event.target.value), event.target.value);
              }}
            >
              <option value="">Select customer</option>
              {props.onCreateCustomer && <option value="__add_customer__" disabled={!online}>+ Add customer</option>}
              {createForm.watch('customerId') &&
              !selectableCustomers.some((customer) => customer.id === createForm.watch('customerId')) ? (
                <option value={createForm.watch('customerId')}>Saved customer</option>
              ) : null}
              {visibleCustomers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                </option>
              ))}
            </select>
            {customerSearchTerms.length > 0 && matchingCustomers.length === 0 && (
              <p role="status" className="text-xs text-muted-foreground">No matching customers. Try another search.</p>
            )}
            {createForm.formState.errors.customerId && (
              <p className="text-sm text-destructive">
                {createForm.formState.errors.customerId.message}
              </p>
            )}
            {props.catalogTruncated ? (
              <p className="text-xs text-muted-foreground">
                Showing the first 2,000 customers and products. Use search if someone is missing.
              </p>
            ) : null}
          </div>

          {simple ? null : (
            <DropshipInvoiceFields
              checked={createForm.watch('dropshippingPartner') === true}
              checkbox={createForm.register('dropshippingPartner')}
              orderNumber={createForm.register('partnerOrderNumber')}
              recipient={createForm.register('endRecipientName')}
              address={createForm.register('endRecipientAddress')}
              carrier={createForm.register('shipmentCarrier')}
              carrierValue={createForm.watch('shipmentCarrier')}
              contact={{phone: createForm.register('shipmentContact.phone'), addressLine2: createForm.register('shipmentContact.addressLine2'), city: createForm.register('shipmentContact.city'), region: createForm.register('shipmentContact.region'), postcode: createForm.register('shipmentContact.postcode'), country: createForm.register('shipmentContact.country')}}
              weight={createForm.register('shipmentWeightKg', { setValueAs: (value) => value === '' ? null : Number(value) })}
              tracking={createForm.register('shipmentTrackingCode')}
            />
          )}

          <CurrencySelect
            id="currency"
            value={invoiceCurrency}
            onChange={(value) => {
              currencyTouched.current = true;
              setInvoiceCurrency(value);
              createForm.setValue('currency', value);
            }}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="issueDate">Issue date</Label>
              <Input id="issueDate" type="date" {...createForm.register('issueDate')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dueDate">Due date</Label>
              <Input id="dueDate" type="date" {...createForm.register('dueDate')} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="discount">Discount</Label>
            <Input
              id="discount"
              type="number"
              min="0"
              step="any"
              {...createForm.register('discount', { valueAsNumber: true })}
            />
          </div>
        </CardContent>
      </Card>

      {simple ? null : (
        <Card>
          <CardHeader>
            <CardTitle>Shipping details</CardTitle>
            <CardDescription>Air, ship, or local delivery — plus terms and country route</CardDescription>
          </CardHeader>
          <CardContent>
            <ShippingFields
              method={createForm.watch('shippingMethod')}
              terms={createForm.watch('shippingTerms')}
              fromCountry={createForm.watch('shippingFromCountry')}
              toCountry={createForm.watch('shippingToCountry')}
              onMethodChange={(value) => createForm.setValue('shippingMethod', value ?? null)}
              onTermsChange={(value) => createForm.setValue('shippingTerms', value ?? null)}
              onFromCountryChange={(value) => createForm.setValue('shippingFromCountry', value)}
              onToCountryChange={(value) => createForm.setValue('shippingToCountry', value)}
            />
          </CardContent>
        </Card>
      )}

      {/* Simple mode sets VAT once, in the totals under the line items. */}
      {simple ? null : (
        <Card className="border-[#E40046]/30">
          <CardHeader>
            <CardTitle>VAT</CardTitle>
            <CardDescription>Optional — switch on and set the percentage</CardDescription>
          </CardHeader>
          <CardContent>
            <VatFields taxRate={taxRate} onTaxRateChange={setTaxRate} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Line items</CardTitle>
        </CardHeader>
        <CardContent>
          <LineItemsEditor
            items={items}
            onChange={setItems}
            currency={currency}
            products={props.products}
            discount={discount}
            shipping={shipping}
            onShippingChange={setShipping}
            taxRate={taxRate}
            onTaxRateChange={setTaxRate}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <textarea id="notes" className={textareaClassName} {...createForm.register('notes')} />
          </div>
        </CardContent>
      </Card>

      <DraftStatus kind="invoice" draft={props.draft} />

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" disabled={submitting} loading={submitting}>
          {submitting ? 'Creating...' : 'Create invoice'}
        </Button>
        <Button type="button" variant="outline" asChild>
          <Link href={invoicePath}>Cancel</Link>
        </Button>
      </div>
    </form>
    {customerDialogOpen && (
      <dialog ref={customerDialogRef} aria-label="Add customer" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50" onCancel={(event) => { event.preventDefault(); if (!customerSaving) setCustomerDialogOpen(false); }}>
        {simple ? (
          <SimpleCustomerForm currency={businessCurrency} onSave={saveSimpleCustomer} onCancel={() => setCustomerDialogOpen(false)} />
        ) : (
          <CustomerForm idPrefix="inline-customer-" businessCurrency={businessCurrency} suggestDropshipperNumber={props.suggestDropshipperNumber} loading={customerSaving} errorMessage={customerError} onSubmit={(data) => void saveCustomer(data)} onCancel={() => setCustomerDialogOpen(false)} />
        )}
      </dialog>
    )}
    </>
  );
}
