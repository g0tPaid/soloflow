import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { LineItemsEditor } from '@/components/invoices/line-items-editor';
import type { LineItemInput } from '@/lib/line-items';

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { accessToken: 'test-token' } }) }));
vi.mock('@/hooks/use-organization', () => ({ useOrganizationId: () => ({ organizationId: 'org-1' }) }));
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, api: { ...actual.api, products: { ...actual.api.products, create: vi.fn() } } };
});

function line(name: string): LineItemInput {
  return { name, description: '', quantity: 1, unitPrice: 10, taxRate: 0 };
}

function EditorHarness({ initial }: { initial: LineItemInput[] }) {
  const [items, setItems] = useState(initial);
  return <LineItemsEditor items={items} onChange={setItems} currency="USD" />;
}

function renderEditor(initial: LineItemInput[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <EditorHarness initial={initial} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

function itemNames() {
  return screen
    .getAllByPlaceholderText('Product or service name')
    .map((input) => (input as HTMLInputElement).value);
}

describe('LineItemsEditor reorder', () => {
  it('moves items up and down and updates the name order', () => {
    renderEditor([line('Alpha'), line('Bravo'), line('Charlie')]);

    expect(itemNames()).toEqual(['Alpha', 'Bravo', 'Charlie']);
    expect(screen.getByRole('button', { name: 'Move item 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move item 3 down' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Move item 2 up' }));
    expect(itemNames()).toEqual(['Bravo', 'Alpha', 'Charlie']);

    fireEvent.click(screen.getByRole('button', { name: 'Move item 1 down' }));
    expect(itemNames()).toEqual(['Alpha', 'Bravo', 'Charlie']);
  });

  it('keeps a second description line from Shift+Enter', () => {
    renderEditor([line('Widget')]);

    const description = screen.getByPlaceholderText(
      'Extra details (optional). Enter or Shift+Enter for a new line',
    );
    expect(description.tagName).toBe('TEXTAREA');

    fireEvent.keyDown(description, { key: 'Enter', shiftKey: true });
    fireEvent.change(description, { target: { value: 'Line one\nLine two' } });

    expect(description).toHaveValue('Line one\nLine two');
  });


  it('creates a product from the line item editor, saves it to the catalog and fills the current line', async () => {
    vi.mocked(api.products.create).mockResolvedValue({
      id: 'product-new',
      name: 'New sample product',
      description: 'Customer sample specification',
      sku: 'SAMPLE-01',
      imageUrl: 'https://example.com/sample.jpg',
      unitPrice: 42,
      taxRate: 0,
      currency: 'USD',
      isActive: true,
    });

    renderEditor([line('')]);

    fireEvent.click(screen.getByRole('button', { name: /add product/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Product name *'), {
      target: { value: 'New sample product' },
    });
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Unit price'), {
      target: { value: '42' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Product' }));

    await waitFor(() => {
      expect(api.products.create).toHaveBeenCalledWith(
        'test-token',
        'org-1',
        expect.objectContaining({
          name: 'New sample product',
          unitPrice: 42,
          currency: 'USD',
        }),
      );
      expect(itemNames()).toEqual(['New sample product']);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).toContainHTML('New sample product');
  });

  it('hides move buttons when there is only one line', () => {
    renderEditor([line('Only')]);
    expect(screen.queryByRole('button', { name: /Move item/ })).not.toBeInTheDocument();
  });
});
