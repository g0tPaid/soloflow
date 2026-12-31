'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState, type FormEvent } from 'react';
import { useSession } from 'next-auth/react';
import { useQueryClient } from '@tanstack/react-query';
import { CURRENCIES } from '@flowbooks/shared';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ImageUploadField } from '@/components/shared/image-upload-field';
import { useSimpleMode } from '@/components/simple/simple-mode';
import { resolveImageSrc } from '@/lib/organization-branding';
import { formatCurrency } from '@/lib/utils';
import {
  calcInvoiceTotals,
  calcLineTotal,
  type LineItemInput,
} from '@/lib/line-items';
import { api, type Product } from '@/lib/api';
import { useOrganizationId } from '@/hooks/use-organization';
import { cn } from '@/lib/utils';

type ProductOption = Pick<Product, 'id' | 'name' | 'description' | 'unitPrice' | 'imageUrl'>;

interface LineItemsEditorProps {
  items: LineItemInput[];
  onChange: (items: LineItemInput[]) => void;
  currency: string;
  products?: ProductOption[];
  readOnly?: boolean;
  discount?: number;
  shipping?: number;
  onShippingChange?: (value: number) => void;
  /** Invoice VAT percent (5 = 5%). 0 = off. */
  taxRate?: number;
  onTaxRateChange?: (value: number) => void;
}

const VAT_PRESETS = [5, 10, 15, 20] as const;

const emptyLine = (): LineItemInput => ({
  name: '',
  description: '',
  quantity: 1,
  unitPrice: 0,
  taxRate: 0,
});

const selectClassName = cn(
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
);

export function LineItemsEditor({
  items,
  onChange,
  currency,
  products,
  readOnly = false,
  discount = 0,
  shipping = 0,
  onShippingChange,
  taxRate = 0,
  onTaxRateChange,
}: LineItemsEditorProps) {
  const { data: session } = useSession();
  const { organizationId } = useOrganizationId();
  const queryClient = useQueryClient();
  const [catalogProducts, setCatalogProducts] = useState<ProductOption[]>(products ?? []);
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [productDialogLineIndex, setProductDialogLineIndex] = useState<number | null>(null);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [productError, setProductError] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [newProductDescription, setNewProductDescription] = useState('');
  const [newProductSku, setNewProductSku] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('0');
  const [newProductCurrency, setNewProductCurrency] = useState(currency);
  const [newProductImageUrl, setNewProductImageUrl] = useState<string | undefined>();

  useEffect(() => {
    setCatalogProducts((previous) => {
      const merged = new Map<string, ProductOption>((products ?? []).map((product): [string, ProductOption] => [product.id, product]));
      previous.forEach((product) => {
        if (!merged.has(product.id)) merged.set(product.id, product);
      });
      return [...merged.values()];
    });
  }, [products]);

  function resetProductDialog() {
    setProductDialogLineIndex(null);
    setProductError('');
    setNewProductName('');
    setNewProductDescription('');
    setNewProductSku('');
    setNewProductPrice('0');
    setNewProductCurrency(currency);
    setNewProductImageUrl(undefined);
  }

  function openProductDialog(index: number) {
    resetProductDialog();
    setProductDialogLineIndex(index);
    setProductDialogOpen(true);
  }

  function update(index: number, patch: Partial<LineItemInput>) {
    const next = items.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChange(next);
  }

  function addLine() {
    onChange([...items, emptyLine()]);
  }

  function removeLine(index: number) {
    onChange(items.filter((_, i) => i !== index));
  }

  function moveLine(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    onChange(next);
  }

  function pickProduct(index: number, productId: string) {
    const product = products?.find((p) => p.id === productId);
    if (!product) return;
    update(index, {
      productId: product.id,
      name: product.name,
      description: '',
      unitPrice: Number(product.unitPrice),
      taxRate: 0,
      imageUrl: product.imageUrl ?? undefined,
    });
  }

  async function saveNewProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingProduct) return;
    if (!session?.accessToken || !organizationId) {
      setProductError('Your session or business is unavailable. Please sign in again and retry.');
      return;
    }
    const name = newProductName.trim();
    const unitPrice = Number(newProductPrice);
    if (!name) {
      setProductError('Enter a product name.');
      return;
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setProductError('Enter a valid unit price.');
      return;
    }

    setCreatingProduct(true);
    setProductError('');
    try {
      const created = await api.products.create(session.accessToken, organizationId, {
        name,
        description: newProductDescription.trim() || null,
        sku: newProductSku.trim() || null,
        imageUrl: newProductImageUrl ?? null,
        unitPrice,
        currency: newProductCurrency,
        taxRate: 0,
      });
      const option: ProductOption = {
        id: created.id,
        name: created.name,
        description: created.description ?? null,
        unitPrice: created.unitPrice,
        imageUrl: created.imageUrl ?? null,
      };
      setCatalogProducts((previous) => [
        ...previous.filter((product) => product.id !== option.id),
        option,
      ]);
      if (productDialogLineIndex !== null && productDialogLineIndex < items.length) {
        update(productDialogLineIndex, {
          productId: created.id,
          name: created.name,
          description: created.description ?? '',
          unitPrice: Number(created.unitPrice),
          taxRate: 0,
          imageUrl: created.imageUrl ?? undefined,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['products', organizationId] });
      setProductDialogOpen(false);
      resetProductDialog();
    } catch (error) {
      setProductError(error instanceof Error ? error.message : 'Could not save this product.');
    } finally {
      setCreatingProduct(false);
    }
  }

  const totals = calcInvoiceTotals(items, discount, shipping, taxRate);

  if (readOnly) {
    return (
      <div className="space-y-3">
        {items.map((row, index) => (
          <div
            key={index}
            className="flex flex-col gap-1 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="font-medium">{row.name || row.description}</p>
              {row.name && row.description ? (
                <p className="whitespace-pre-wrap text-muted-foreground">{row.description}</p>
              ) : null}
              <p className="text-muted-foreground">
                {row.quantity} × {formatCurrency(row.unitPrice, currency)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {row.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveImageSrc(row.imageUrl)}
                  alt=""
                  className="h-12 w-12 rounded-md border object-cover"
                />
              )}
              <p className="font-medium">{formatCurrency(calcLineTotal(row), currency)}</p>
            </div>
          </div>
        ))}
        <InvoiceTotalsSummary
          currency={currency}
          discount={discount}
          onShippingChange={onShippingChange}
          onTaxRateChange={onTaxRateChange}
          {...totals}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {items.map((row, index) => (
        <div key={index} className="space-y-3 rounded-lg border bg-muted/20 p-4">
          <ImageUploadField
            label="Line item photo"
            value={row.imageUrl}
            onChange={(url) => update(index, { imageUrl: url })}
          />

          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="space-y-2">
              <Label>From catalog</Label>
              <select
                className={selectClassName}
                defaultValue=""
                disabled={catalogProducts.length === 0}
                onChange={(e) => {
                  if (e.target.value) pickProduct(index, e.target.value);
                  e.target.value = '';
                }}
              >
                <option value="">{catalogProducts.length ? 'Pick a product…' : 'No products in catalog yet'}</option>
                {catalogProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              className="bg-[#E40046] text-white hover:bg-[#c4003c]"
              onClick={() => openProductDialog(index)}
            >
              <Plus className="h-4 w-4" />
              Add Product
            </Button>
          </div>

          <div className="space-y-2">
            <Label>Item name</Label>
            <Input
              value={row.name}
              onChange={(e) => update(index, { name: e.target.value })}
              placeholder="Product or service name"
              required
            />
          </div>
          <div className="space-y-2">
            <Label>Description</Label>
            <textarea
              value={row.description}
              rows={2}
              onChange={(e) => update(index, { description: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.stopPropagation();
              }}
              placeholder="Extra details (optional). Enter or Shift+Enter for a new line"
              className={cn(
                'flex min-h-[64px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm',
                'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                'whitespace-pre-wrap',
              )}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Qty</Label>
              <Input
                type="number"
                min="0"
                step="any"
                value={row.quantity}
                onChange={(e) => update(index, { quantity: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-2">
              <Label>Unit price</Label>
              <Input
                type="number"
                min="0"
                step="any"
                value={row.unitPrice}
                onChange={(e) => update(index, { unitPrice: Number(e.target.value) })}
              />
            </div>
            <div className="flex flex-col justify-end space-y-2">
              <Label>Line total</Label>
              <p className="flex h-9 items-center text-sm font-medium">
                {formatCurrency(calcLineTotal(row), currency)}
              </p>
            </div>
          </div>

          {items.length > 1 && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Move item ${index + 1} up`}
                  disabled={index === 0}
                  onClick={() => moveLine(index, -1)}
                >
                  <ChevronUp className="h-4 w-4" />
                  Up
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Move item ${index + 1} down`}
                  disabled={index === items.length - 1}
                  onClick={() => moveLine(index, 1)}
                >
                  <ChevronDown className="h-4 w-4" />
                  Down
                </Button>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => removeLine(index)}>
                <Trash2 className="h-4 w-4" />
                Remove
              </Button>
            </div>
          )}
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" onClick={addLine}>
        <Plus className="h-4 w-4" />
        Add line
      </Button>

      <InvoiceTotalsSummary
        currency={currency}
        discount={discount}
        onShippingChange={onShippingChange}
        onTaxRateChange={onTaxRateChange}
        {...totals}
      />

      <Dialog.Root
        open={productDialogOpen}
        onOpenChange={(open) => {
          if (creatingProduct && !open) return;
          setProductDialogOpen(open);
          if (!open) resetProductDialog();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border bg-background p-5 shadow-2xl focus:outline-none sm:p-6">
            <div className="mb-5 space-y-1">
              <Dialog.Title className="text-lg font-semibold">Add product to catalog</Dialog.Title>
              <Dialog.Description className="text-sm text-muted-foreground">
                Save this product once and add it to the current line item.
              </Dialog.Description>
            </div>
            <form onSubmit={saveNewProduct} className="space-y-4">
              <ImageUploadField
                label="Product photo"
                value={newProductImageUrl}
                onChange={setNewProductImageUrl}
              />
              <div className="space-y-2">
                <Label htmlFor="line-item-new-product-name">Product name *</Label>
                <Input
                  id="line-item-new-product-name"
                  value={newProductName}
                  onChange={(event) => setNewProductName(event.target.value)}
                  placeholder="Enter product name"
                  required
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="line-item-new-product-description">Description</Label>
                <textarea
                  id="line-item-new-product-description"
                  value={newProductDescription}
                  onChange={(event) => setNewProductDescription(event.target.value)}
                  rows={3}
                  placeholder="Product specifications or details"
                  className="flex min-h-[76px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="line-item-new-product-sku">SKU</Label>
                  <Input
                    id="line-item-new-product-sku"
                    value={newProductSku}
                    onChange={(event) => setNewProductSku(event.target.value)}
                    placeholder="Optional"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="line-item-new-product-currency">Currency</Label>
                  <select
                    id="line-item-new-product-currency"
                    className={selectClassName}
                    value={newProductCurrency}
                    onChange={(event) => setNewProductCurrency(event.target.value)}
                  >
                    {!CURRENCIES.some((entry) => entry.code === newProductCurrency) && (
                      <option value={newProductCurrency}>{newProductCurrency}</option>
                    )}
                    {CURRENCIES.map((entry) => (
                      <option key={entry.code} value={entry.code}>{entry.symbol} {entry.code}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="line-item-new-product-price">Unit price</Label>
                  <Input
                    id="line-item-new-product-price"
                    type="number"
                    min="0"
                    step="any"
                    value={newProductPrice}
                    onChange={(event) => setNewProductPrice(event.target.value)}
                    required
                  />
                </div>
              </div>
              {productError ? <p role="alert" className="text-sm text-destructive">{productError}</p> : null}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Dialog.Close asChild>
                  <Button type="button" variant="outline" disabled={creatingProduct}>Cancel</Button>
                </Dialog.Close>
                <Button
                  type="submit"
                  loading={creatingProduct}
                  className="bg-[#E40046] text-white hover:bg-[#c4003c]"
                >
                  {creatingProduct ? 'Saving product...' : 'Save Product'}
                </Button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function InvoiceTotalsSummary({
  subtotal,
  shipping,
  taxRate,
  taxAmount,
  total,
  discount,
  currency,
  onShippingChange,
  onTaxRateChange,
}: {
  subtotal: number;
  shipping: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  discount: number;
  currency: string;
  onShippingChange?: (value: number) => void;
  onTaxRateChange?: (value: number) => void;
}) {
  const vatOn = taxRate > 0;
  const simple = useSimpleMode();
  // The simple app has no shipping, but a charge added in the full app must stay visible in its total.
  const [hadShipping] = useState(shipping > 0);
  const showShipping = !simple || hadShipping;

  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-4 text-sm">
      {showShipping ? (
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">Shipping</span>
        {onShippingChange ? (
          <Input
            type="number"
            min="0"
            step="any"
            value={shipping}
            onChange={(e) => onShippingChange(Number(e.target.value) || 0)}
            className="h-9 w-28 text-right"
          />
        ) : (
          <span>{formatCurrency(shipping, currency)}</span>
        )}
      </div>
      ) : null}

      {onTaxRateChange ? (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={vatOn}
              onChange={(e) => onTaxRateChange(e.target.checked ? (taxRate > 0 ? taxRate : 5) : 0)}
              className="size-4 rounded border-input"
            />
            <span className="font-medium">Add VAT</span>
          </label>
          {vatOn ? (
            <div className="space-y-2 pl-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Rate</span>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={taxRate}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    onTaxRateChange(Number.isFinite(next) ? Math.max(0, Math.min(100, next)) : 0);
                  }}
                  className="h-9 w-20 text-right"
                />
                <span className="text-muted-foreground">%</span>
                <div className="flex flex-wrap gap-1">
                  {VAT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onTaxRateChange(preset)}
                      className={cn(
                        'rounded border px-2 py-1 text-xs font-medium transition',
                        taxRate === preset
                          ? 'border-red-600 bg-red-50 text-red-700'
                          : 'border-input text-muted-foreground hover:border-red-200',
                      )}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>VAT ({taxRate}%)</span>
                <span>{formatCurrency(taxAmount, currency)}</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : taxAmount > 0 ? (
        <div className="flex justify-between">
          <span className="text-muted-foreground">VAT ({taxRate}%)</span>
          <span>{formatCurrency(taxAmount, currency)}</span>
        </div>
      ) : null}

      <div className="flex justify-between">
        <span className="text-muted-foreground">Subtotal</span>
        <span>{formatCurrency(subtotal, currency)}</span>
      </div>
      {discount > 0 && (
        <div className="flex justify-between">
          <span className="text-muted-foreground">Discount</span>
          <span>-{formatCurrency(discount, currency)}</span>
        </div>
      )}
      <div className="flex justify-between border-t pt-2 text-base font-semibold">
        <span>Total</span>
        <span>{formatCurrency(total, currency)}</span>
      </div>
    </div>
  );
}
