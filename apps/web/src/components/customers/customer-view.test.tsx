import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { CustomerView } from '@/components/customers/customer-view';
import * as apiModule from '@/lib/api';
import type { Customer, Invoice } from '@/lib/api';

vi.mock('@/lib/compress-image', () => ({compressImageFile: vi.fn().mockResolvedValue('data:image/jpeg;base64,/9j/AA==')}));

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { accessToken: 'test-token' } }) }));

vi.mock('@/components/customers/customer-balance-wallet', () => ({
  CustomerBalanceWallet: ({ customerId }: { customerId: string }) => (
    <div data-testid="customer-wallet-balance">Wallet for {customerId}</div>
  ),
}));
vi.mock('@/components/customers/customer-nda-panel', () => ({ CustomerNdaPanel: () => null }));
vi.mock('@/components/customers/dropship-portal-controls', () => ({ DropshipPortalControls: () => null }));

function renderCustomerView(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const customer: Customer = {
  id: 'cus_1',
  name: 'Acme Corp',
  email: 'billing@acme.com',
  phone: '+971500000',
  taxId: 'TRN-9',
  currency: 'AED',
  address: { line1: '1 Harbour', city: 'Dubai', country: 'UAE' },
};

const invoice = {
  id: 'inv_1',
  number: 'INV-1042',
  status: 'SENT',
  total: 120,
  currency: 'AED',
  issueDate: '2026-10-01T00:00:00.000Z',
} as Invoice;

describe('CustomerView', () => {
  it('shows saved pictures and only applies removal and new photos when Save changes is pressed', async () => {
    const photo={id:'c123456789012345678901234',dataUrl:'data:image/jpeg;base64,/9j/AA=='};
    let saved=[photo];
    const fetchMock=vi.spyOn(apiModule,'apiFetch').mockImplementation(async (endpoint,options)=>{
      if(endpoint.includes('/qc-photos')&&options?.method==='PATCH'){saved=[];return {saved:true,qcPhotoCount:0} as never}
      if(endpoint.includes('/qc-photos'))return {photos:saved,qcPhotoCount:saved.length} as never;
      return {} as never;
    });
    try {
      renderCustomerView(<CustomerView customer={customer} portalOrganizationId="org_1" invoices={[{...invoice,qcPhotoCount:1}]} />);
      fireEvent.click(screen.getByRole('button',{name:/Upload QC photos.*1\/100/}));
      await screen.findByAltText('Saved QC photo 1');
      fireEvent.click(screen.getByRole('button',{name:'Remove'}));
      expect(fetchMock.mock.calls.filter(([,options])=>options?.method==='PATCH')).toHaveLength(0);
      fireEvent.click(screen.getByRole('button',{name:'Save changes'}));
      await waitFor(()=>expect(fetchMock).toHaveBeenCalledWith('/invoices/inv_1/qc-photos',expect.objectContaining({method:'PATCH',body:JSON.stringify({removeIds:[photo.id],photos:[]})})));
      await screen.findByText('Changes saved. Customer gallery updates automatically.');
    } finally {fetchMock.mockRestore()}
  });

  it('shows the dropshipping recipient, order and multiple priced products in the invoice list', () => {
    const order = {
      ...invoice,
      partnerOrderNumber: 'SHOP-2001',
      endRecipientName: 'Example Recipient',
      endRecipientAddress: '42 Example Street',
      subtotal: 120, discount: 0, shipping: 0, taxAmount: 0,
      items: [
        { id: 'item1', name: 'Running shoes', description: 'Blue / EU 42', quantity: 2, unitPrice: 45, amount: 90, taxRate: 0, imageUrl: '/example-shoes.png' },
        { id: 'item2', name: 'T-shirt', description: 'Black / M', quantity: 1, unitPrice: 30, amount: 30, taxRate: 0 },
      ],
    } as Invoice;
    renderCustomerView(<CustomerView customer={{...customer, isDropshipper: true}} invoices={[order]} />);
    const summary = screen.getByRole('region', {name: 'Order details for INV-1042'});
    expect(summary).toHaveTextContent('Example Recipient');
    expect(summary).toHaveTextContent('SHOP-2001');
    expect(summary).toHaveTextContent('42 Example Street');
    expect(summary).toHaveTextContent('Running shoes');
    expect(summary).toHaveTextContent('Blue / EU 42');
    expect(summary).toHaveTextContent('2 ×');
    expect(summary).toHaveTextContent('45');
    expect(summary).toHaveTextContent('90');
    expect(summary).toHaveTextContent('T-shirt');
    expect(summary.querySelector('img')).toHaveAttribute('loading', 'lazy');
    expect(screen.getByRole('link', {name:'INV-1042'})).toBeInTheDocument();
  });

  it('shows separate cancel actions and preserves converted quotes and cancelled invoices', () => {
    const cancel = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      renderCustomerView(<CustomerView customer={customer} invoices={[invoice, {...invoice,id:'inv_2',number:'INV-2',status:'CANCELLED'}]} quotes={[
        {id:'q1',number:'QUO-1',status:'DRAFT',total:10,currency:'AED',issueDate:invoice.issueDate},
        {id:'q2',number:'QUO-2',status:'CONVERTED',total:10,currency:'AED',issueDate:invoice.issueDate}
      ]} onCancelRecord={cancel}/>);
      fireEvent.click(screen.getByRole('button',{name:'Cancel invoice INV-1042'}));
      fireEvent.click(screen.getByRole('button',{name:'Cancel quote QUO-1'}));
      expect(cancel).toHaveBeenNthCalledWith(1,'invoice','inv_1');
      expect(cancel).toHaveBeenNthCalledWith(2,'quote','q1');
      expect(screen.queryByRole('button',{name:'Cancel invoice INV-2'})).not.toBeInTheDocument();
      expect(screen.queryByRole('button',{name:'Cancel quote QUO-2'})).not.toBeInTheDocument();
    } finally { confirm.mockRestore(); }
  });

  it('shows the wallet in every customer tier profile when an organization is selected', () => {
    for (const tier of ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM']) {
      const view = renderCustomerView(
        <CustomerView
          customer={{ ...customer, customFields: { customerTier: tier } }}
          portalOrganizationId="org_1"
          invoices={[]}
        />,
      );
      expect(screen.getByTestId('customer-wallet-balance')).toHaveTextContent('cus_1');
      view.unmount();
    }

    renderCustomerView(
      <CustomerView
        customer={{ ...customer, customFields: { customerTier: 'SILVER' } }}
        invoices={[]}
      />,
    );
    expect(screen.queryByTestId('customer-wallet-balance')).not.toBeInTheDocument();
  });

  it('shows contact details and invoices, with edit on a separate screen', () => {
    renderCustomerView(<CustomerView customer={customer} invoices={[invoice]} />);

    expect(screen.getByRole('heading', { name: 'Acme Corp' })).toBeInTheDocument();
    expect(screen.getByText('billing@acme.com')).toBeInTheDocument();
    expect(screen.getByText('+971500000')).toBeInTheDocument();
    expect(screen.getByText('TRN-9')).toBeInTheDocument();
    expect(screen.getByText(/1 Harbour/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'INV-1042' })).toHaveAttribute('href', '/invoices/inv_1');
    expect(screen.getByText('sent')).toBeInTheDocument();

    const edit = screen.getByRole('link', { name: 'Edit' });
    expect(edit).toHaveAttribute('href', '/customers/cus_1/edit');
    expect(edit.getAttribute('href')).not.toBe('/customers/cus_1');
  });
});
