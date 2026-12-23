import { convertCurrency, parseFxRates, roundMoney } from '@flowbooks/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SimplePartyForm } from '@/components/simple/simple-customer-form';
import { SimpleExpenseForm } from '@/components/simple/simple-expense-form';
import type { Vendor } from '@/lib/api';
import { splitExpenseAmount, toExpenseInput } from '@/lib/simple-expense';

const base = { vendorId: 'v1', number: ' B-1 ', issueDate: '2026-12-01', description: 'Boxes', notes: '', currency: 'AED', net: 1234.56, vatRate: 5 };

describe('simple expenses', () => {
  it('splits an amount with VAT included or on top', () => {
    expect(splitExpenseAmount(105, 5, true)).toEqual({ net: 100, vat: 5, total: 105 });
    expect(splitExpenseAmount(100, 5, false)).toEqual({ net: 100, vat: 5, total: 105 });
    expect(splitExpenseAmount(100, 0, true)).toEqual({ net: 100, vat: 0, total: 100 });
    expect(splitExpenseAmount(Number('abc'), 5, true).total).toBe(0);
  });

  it('never records income, and survives a different cost currency', () => {
    const [item] = toExpenseInput(base, { costCurrency: 'CNY' }).items;
    expect(item.unitPrice).toBe(0);
    expect(roundMoney(convertCurrency(item.unitCostCny, 'CNY', 'AED', parseFxRates(undefined)))).toBe(1234.56);
    expect(toExpenseInput(base, { costCurrency: 'CNY', fxEnabled: false }).items[0].unitCostCny).toBe(1234.56);
    expect(toExpenseInput(base, { costCurrency: 'AED' })).toMatchObject({ number: 'B-1', inputTaxRate: 5 });
  });

  it('adds a vendor with a TRN while entering an expense, then saves with VAT', async () => {
    const onCreateVendor = vi.fn(async (data: { name: string; taxId: string | null }) => ({ id: 'v9', ...data }) as Vendor);
    const onSubmit = vi.fn(async (_data: unknown) => undefined);
    render(<SimpleExpenseForm vendors={[]} currency="AED" onCreateVendor={onCreateVendor} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add vendor' }));
    fireEvent.change(screen.getByLabelText('Vendor name *'), { target: { value: 'Box Co' } });
    fireEvent.change(screen.getByLabelText('TRN (if VAT registered)'), { target: { value: '100 1234 5670 0003' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save vendor' }));
    expect(await screen.findByText('TRN 100123456700003')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '5% VAT' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByLabelText('Bill number *'), { target: { value: 'B-1' } });
    fireEvent.change(screen.getByLabelText('What was it for? *'), { target: { value: 'Boxes' } });
    fireEvent.change(screen.getByLabelText('Amount (AED) *'), { target: { value: '105' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v9', net: 100, vatRate: 5 })));
  });

  it('defaults to no VAT for a vendor without a TRN and warns if VAT is chosen', () => {
    render(<SimpleExpenseForm vendors={[{ id: 'v1', name: 'Kiosk' }]} currency="AED" onCreateVendor={vi.fn()} onSubmit={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Vendor *'), { target: { value: 'v1' } });
    expect(screen.getByRole('button', { name: 'No VAT' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: '5% VAT' }));
    expect(screen.getByText(/will not be deducted/)).toBeInTheDocument();
  });

  it('keeps hidden address details when editing', async () => {
    const onSave = vi.fn(async (_data: unknown) => undefined);
    render(<SimplePartyForm kind="vendor" currency="AED" initial={{ id: 'v1', name: 'Box Co', address: { line1: 'Old', country: 'UAE' } }} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save vendor' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ name: 'Box Co', phone: null, email: null, taxId: null, address: { country: 'UAE' } }));
  });
});
