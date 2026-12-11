import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FulfillmentControls } from '@/components/invoices/fulfillment-controls';
import type { FulfillmentStatus } from '@flowbooks/shared';

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { accessToken: 'test-token' } }) }));

function renderControls(status: FulfillmentStatus | null, layout: 'full' | 'compact' = 'full', qcPhotoCount=0) {
  const onStatusChange = vi.fn();
  const onTrackingSave = vi.fn();
  render(
    <FulfillmentControls
      idPrefix="inv1"
      status={status}
      invoiceStatus="PAID"
      qcPhotoCount={qcPhotoCount}
      localTrackingNumber={status === 'CUSTOMER_RECEIVED' ? 'SF1' : null}
      internationalTrackingNumber={status === 'CUSTOMER_RECEIVED' ? 'INT9' : null}
      layout={layout}
      onStatusChange={onStatusChange}
      onTrackingSave={onTrackingSave}
    />,
  );
  return { onStatusChange, onTrackingSave };
}

describe('FulfillmentControls', () => {
  it('shows the persisted photo count and remaining capacity',()=>{
    renderControls('QC_COMPLETED','full',35);
    fireEvent.click(screen.getByRole('button',{name:/Upload QC photos.*35\/100/}));
    expect(screen.getByText('35 of 100 photos already uploaded')).toBeInTheDocument();
    expect(screen.getByText('New QC photos (0/65)')).toBeInTheDocument();
  });

  it.each([null, 'LOCAL_ORDERING_COMPLETED', 'QC_COMPLETED', 'CUSTOMER_RECEIVED'] as const)('allows independent photo uploads at stage %s', (status) => {
    const { onStatusChange } = renderControls(status);
    fireEvent.click(screen.getByRole('button', { name: /Upload QC photos/ }));
    expect(screen.getByRole('dialog', { name: 'Upload QC photos' })).toBeInTheDocument();
    expect(screen.getByText(/New QC photos \(0\/100\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete without photos' })).not.toBeInTheDocument();
    expect(onStatusChange).not.toHaveBeenCalled();
  });

  it('marks payment complete and moves to local ordering, then marks a stage completed', () => {
    const { onStatusChange } = renderControls(null);
    expect(screen.getByText('1. Payment completed')).toBeInTheDocument();
    expect(screen.getByText('2. Local ordering in progress')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Local ordering in progress — In progress' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'QC completed — Completed' }));
    expect(screen.getByRole('dialog', { name: 'Complete QC' })).toBeInTheDocument();
    expect(onStatusChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Complete without photos' }));
    expect(onStatusChange).toHaveBeenCalledWith('QC_COMPLETED');
  });

  it('marks an earlier stage in progress and can select a later completed stage', () => {
    const { onStatusChange } = renderControls('LOCAL_ORDERING_COMPLETED');
    fireEvent.click(screen.getByRole('button', { name: 'Local ordering in progress — In progress' }));
    expect(onStatusChange).toHaveBeenCalledWith(null);
    fireEvent.click(
      screen.getByRole('button', { name: 'Shipped to China shipping center — Completed' }),
    );
    expect(onStatusChange).toHaveBeenCalledWith('SHIPPED_TO_CHINA_CENTER');
  });

  it('marks warehouse arrival complete before quality check', () => {
    const { onStatusChange } = renderControls('LOCAL_ORDERING_COMPLETED');
    expect(screen.getByText('3. Awaiting warehouse arrival')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reached warehouse — Completed' }));
    expect(onStatusChange).toHaveBeenCalledWith('WAREHOUSE_RECEIVED');
  });

  it('shows fulfillment history with on and off timestamps', () => {
    render(
      <FulfillmentControls
        idPrefix="inv1"
        status="QC_COMPLETED"
        history={[
          {
            id: 'b',
            status: 'QC_COMPLETED',
            action: 'ON',
            createdAt: '2026-09-23T12:05:00.000Z',
          },
          {
            id: 'a',
            status: 'LOCAL_ORDERING_COMPLETED',
            action: 'OFF',
            createdAt: '2026-09-23T12:05:00.000Z',
          },
        ]}
        timeZone="UTC"
        onStatusChange={vi.fn()}
        onTrackingSave={vi.fn()}
      />,
    );
    expect(screen.getByText(/Last shipment update:/)).toHaveTextContent(/23 Sept? 2026|23 Sep 2026/);
    expect(screen.getByRole('group', { name: 'Fulfillment status' })).toHaveClass('xl:grid-cols-4');
    const description = screen.getByText('Goods received at our warehouse');
    expect(description.closest('details')).not.toHaveAttribute('open');
    expect(description).toBeInTheDocument();
    expect(screen.getByText('Product inspection and QC photos')).toBeInTheDocument();
    expect(screen.getByText(/Last recorded: completed/)).toHaveTextContent(/23 Sept? 2026|23 Sep 2026/);
    expect(screen.getByText(/Last recorded: cleared/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Shipment update history/));
    expect(screen.getByText(/4\. QC completed turned on/)).toHaveTextContent(/UTC/);
    expect(screen.getByText(/2\. Local ordering completed turned off/)).toBeInTheDocument();
  });

  it('marks the current stage and keeps tracking locked until shipping starts', () => {
    renderControls('QC_COMPLETED');
    expect(screen.getByRole('button', { name: 'QC completed — Completed' })).toBeDisabled();
    expect(screen.getByLabelText('China / domestic tracking')).toBeDisabled();
    expect(screen.getByLabelText('International tracking')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save tracking' })).not.toBeInTheDocument();
  });

  it('saves a China tracking number once the order reaches the shipping center', () => {
    const { onTrackingSave } = renderControls('SHIPPED_TO_CHINA_CENTER');
    const local = screen.getByLabelText('China / domestic tracking');
    expect(local).toBeEnabled();
    expect(screen.getByLabelText('International tracking')).toBeDisabled();

    fireEvent.change(local, { target: { value: '  SF123  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tracking' }));
    expect(onTrackingSave).toHaveBeenCalledWith({ localTrackingNumber: 'SF123' });
  });

  it('keeps both tracking numbers editable after the order goes out internationally', () => {
    const { onTrackingSave } = renderControls('CUSTOMER_RECEIVED');
    expect(screen.getByLabelText('China / domestic tracking')).toBeEnabled();
    expect(screen.getByLabelText('International tracking')).toHaveValue('INT9');

    fireEvent.change(screen.getByLabelText('International tracking'), {
      target: { value: 'INT-NEW' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save tracking' }));
    expect(onTrackingSave).toHaveBeenCalledWith({
      localTrackingNumber: 'SF1',
      internationalTrackingNumber: 'INT-NEW',
    });
  });

  it('shows only a compact summary until expanded and supports marking the current stage done', () => {
    const onStatusChange=vi.fn();
    render(<FulfillmentControls idPrefix="compact" status={null} invoiceStatus="PAID" layout="compact" collapseByDefault onStatusChange={onStatusChange} onTrackingSave={vi.fn()}/>);
    expect(screen.queryByText('3. Warehouse arrival · pending')).not.toBeInTheDocument();
    expect(screen.queryByRole('group',{name:'Fulfillment status'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Local ordering completed — Completed'}));
    expect(onStatusChange).toHaveBeenCalledWith('LOCAL_ORDERING_COMPLETED');
    fireEvent.click(screen.getByRole('button',{name:/Update steps/}));
    expect(screen.getByRole('group',{name:'Fulfillment status'})).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:/Hide steps/}));
    expect(screen.queryByRole('group',{name:'Fulfillment status'})).not.toBeInTheDocument();
  });

  it('hides tracking fields on the compact list until shipping applies', () => {
    renderControls('QC_COMPLETED', 'compact');
    expect(screen.queryByLabelText('China / domestic tracking')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('International tracking')).not.toBeInTheDocument();
  });
});
