import { convertCurrencyMaybe, normalizeCostCurrency, parseFxRates, roundMoney, type CreateExpenseInput } from '@flowbooks/shared';

/** Splits a bill the same way the server does, so the preview matches what is saved. */
export function splitExpenseAmount(amount: number, vatRate: number, includesVat: boolean) {
  const typed = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const net = roundMoney(includesVat ? typed / (1 + vatRate / 100) : typed);
  const vat = roundMoney(net * (vatRate / 100));
  return { net, vat, total: roundMoney(net + vat) };
}

export type SimpleExpense = {
  vendorId: string;
  number: string;
  issueDate: string;
  description: string;
  notes: string;
  currency: string;
  net: number;
  vatRate: number;
};

export function toExpenseInput(
  expense: SimpleExpense,
  settings?: { costCurrency?: string | null; fxRates?: unknown; fxEnabled?: boolean } | null,
): CreateExpenseInput {
  const description = expense.description.trim();
  const notes = expense.notes.trim();
  return {
    vendorId: expense.vendorId,
    number: expense.number.trim(),
    issueDate: expense.issueDate,
    currency: expense.currency,
    ...(notes ? { notes } : {}),
    shipping: 0,
    shippingCostCny: 0,
    inputTaxRate: expense.vatRate,
    items: [
      {
        name: description,
        description,
        quantity: 1,
        // The sale price: anything above zero would be counted as income.
        unitPrice: 0,
        // The server takes costs in the company's cost currency and converts them back.
        unitCostCny: convertCurrencyMaybe(
          expense.net,
          expense.currency,
          normalizeCostCurrency(settings?.costCurrency),
          parseFxRates(settings?.fxRates),
          settings?.fxEnabled !== false,
        ),
      },
    ],
  };
}
