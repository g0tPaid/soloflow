import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { WhatsAppSettings } from './whatsapp-settings';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

const triggers = [{ id: 'customer_welcome', label: 'Customer welcome' }, { id: 'shipped', label: 'Shipped' }];
const config = {
  enabled: { customer_welcome: false, shipped: false },
  templates: {
    customer_welcome: { name: 'soloflow_customer_welcome', language: 'en', params: ['customer_name'] },
    shipped: { name: 'soloflow_order_shipped', language: 'en', params: ['customer_name'] },
  },
};
let rows: unknown[] = [];

beforeEach(() => {
  apiFetch.mockReset();
  rows = [{ id: 'm1', trigger: 'customer_welcome', status: 'PENDING_CONFIRMATION', attempts: 0, lastError: null, recipient: '+971*******67', customerName: 'Amira', createdAt: '' }];
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (url.endsWith('/settings') && !opts?.method) return { config, triggers, paramSources: ['customer_name'] };
    if (url.endsWith('/settings')) return { config: JSON.parse((opts as { body: string }).body) };
    if (url.endsWith('/outbox')) return { data: rows };
    return { id: 'm1', status: 'SENT' };
  });
});

describe('WhatsAppSettings', () => {
  it('shows every trigger OFF by default', async () => {
    render(<WhatsAppSettings token="t" organizationId="o" />);
    const box = await screen.findByLabelText('Customer welcome');
    expect(box).not.toBeChecked();
    expect(screen.getByLabelText('Shipped')).not.toBeChecked();
  });

  it('saves a toggle and edited template name', async () => {
    render(<WhatsAppSettings token="t" organizationId="o" />);
    fireEvent.click(await screen.findByLabelText('Shipped'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Template' })[1]);
    const name = screen.getByLabelText('Shipped template name');
    fireEvent.change(name, { target: { value: 'my_ship' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved.'));
    const put = apiFetch.mock.calls.find((c) => c[1]?.method === 'PUT')!;
    const body = JSON.parse(put[1].body);
    expect(body.enabled.shipped).toBe(true);
    expect(body.enabled.customer_welcome).toBe(false);
    expect(body.templates.shipped.name).toBe('my_ship');
  });

  it('sends a pending message only when the Send button is pressed', async () => {
    render(<WhatsAppSettings token="t" organizationId="o" />);
    await screen.findByText(/Needs your OK/);
    expect(apiFetch.mock.calls.some((c) => String(c[0]).includes('/confirm'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(apiFetch.mock.calls.some((c) => String(c[0]).endsWith('/outbox/m1/confirm'))).toBe(true));
  });
});
