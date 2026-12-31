import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render as renderBare, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LineItemsEditor } from '@/components/invoices/line-items-editor';
import { InvoiceForm } from '@/components/invoices/invoice-form';
import { QuoteForm } from '@/components/quotes/quote-form';
import { SIMPLE_SECTIONS } from '@/components/simple/simple-shell';
import { SimpleModeProvider } from '@/components/simple/simple-mode';
import { invoicePathForRoute } from '@/lib/invoice-version';
import type { Customer } from '@/lib/api';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => '/simple/invoices/new',
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));

function render(ui: React.ReactElement) {
  return renderBare(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
  });
}

const customer = { id: 'cus_1', name: 'Ada', currency: 'AED' } as Customer;

describe('simple invoicing mode', () => {
  beforeEach(() => push.mockClear());

  it('keeps invoice links inside /simple and leaves other routes alone', () => {
    expect(invoicePathForRoute('/simple/invoices/new')).toBe('/simple/invoices');
    expect(invoicePathForRoute('/invoices/new')).toBe('/invoices');
    expect(invoicePathForRoute('/invoices-v5/new')).toBe('/invoices-v5');
  });

  it('hides shipping and dropshipping only in simple mode', () => {
    const form = <InvoiceForm mode="create" customers={[customer]} products={[]} onSubmit={async () => ({ id: 'x' })} />;
    const full = render(form);
    expect(screen.getByText('Shipping details')).toBeInTheDocument();
    expect(screen.getByText('Shipping')).toBeInTheDocument();
    expect(screen.getByText('This is a dropshipper invoice')).toBeInTheDocument();
    full.unmount();
    render(<SimpleModeProvider>{form}</SimpleModeProvider>);
    expect(screen.queryByText('Shipping details')).not.toBeInTheDocument();
    expect(screen.queryByText('Shipping')).not.toBeInTheDocument();
    expect(screen.queryByText('This is a dropshipper invoice')).not.toBeInTheDocument();
  });

  it('still shows a shipping charge that is already on the invoice', () => {
    const items = [{ name: 'Repair', description: '', quantity: 1, unitPrice: 10, taxRate: 0 }];
    render(
      <SimpleModeProvider>
        <LineItemsEditor items={items} onChange={vi.fn()} currency="AED" shipping={25} onShippingChange={vi.fn()} />
      </SimpleModeProvider>,
    );
    expect(screen.getByText('Shipping')).toBeInTheDocument();
  });

  it('offers only invoices, quotes, receipts, expenses and customers', () => {
    expect(SIMPLE_SECTIONS.map(({ label }) => label)).toEqual(['Invoices', 'Quotes', 'Receipts', 'Expenses', 'Customers']);
  });

  it('opens /simple from its own home-screen icon', () => {
    const manifest = JSON.parse(readFileSync('public/simple.webmanifest', 'utf8'));
    expect(manifest).toMatchObject({ id: '/simple', start_url: '/simple', scope: '/' });
  });

  it('creates an invoice with the preselected VAT and opens it in /simple', async () => {
    const onSubmit = vi.fn(async (_data: unknown) => ({ id: 'inv_1' }));
    render(
      <SimpleModeProvider>
        <InvoiceForm mode="create" customers={[customer]} products={[]} defaultCurrency="AED" suggestedNumber="INV-1" defaultTaxRate={5} onSubmit={onSubmit} />
      </SimpleModeProvider>,
    );
    fireEvent.change(screen.getByLabelText('Customer *'), { target: { value: 'cus_1' } });
    fireEvent.change(screen.getByPlaceholderText('Product or service name'), { target: { value: 'Repair' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create invoice' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/simple/invoices/inv_1?new=1'));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ customerId: 'cus_1', taxRate: 5, currency: 'AED' });
  });

  it('adds a customer from a quote, and rejects a malformed TRN', async () => {
    const onCreateCustomer = vi.fn(async (_data: unknown) => ({ id: 'cus_2', name: 'Noor' }) as Customer);
    render(
      <SimpleModeProvider>
        <QuoteForm mode="create" customers={[customer]} products={[]} defaultCurrency="AED" onCreateCustomer={onCreateCustomer} onSubmit={async () => ({ id: 'q' })} />
      </SimpleModeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '+ Add customer' }));
    fireEvent.change(screen.getByLabelText('Customer name *'), { target: { value: 'Noor' } });
    fireEvent.change(screen.getByLabelText('TRN (if VAT registered)'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save customer' }));
    expect(await screen.findByText(/TRN has 15 digits/)).toBeInTheDocument();
    expect(onCreateCustomer).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('TRN (if VAT registered)'), { target: { value: '100123456700003' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save customer' }));
    await waitFor(() => expect(onCreateCustomer).toHaveBeenCalledWith(expect.objectContaining({ name: 'Noor', taxId: '100123456700003', currency: 'AED' })));
  });
});
