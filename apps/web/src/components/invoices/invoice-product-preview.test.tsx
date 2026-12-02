import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Invoice } from '@/lib/api';
import { InvoiceProductPreview } from './invoice-product-preview';

describe('InvoiceProductPreview', () => {
  it('shows saved product details, image and prices, and links to the remaining products', () => {
    const invoice = {
      number: 'INV-1', currency: 'EUR', productCount: 3, productPreview: [
        { id: 'a', name: 'Shoes', description: 'Blue / 42', quantity: 2, unitPrice: 10, amount: 20, taxRate: 0, imageUrl: '/shoes.png' },
        { id: 'b', name: 'Shirt', description: 'Black', quantity: 1, unitPrice: 5, amount: 5, taxRate: 0, product: { imageUrl: '/shirt.png' } },
      ],
    } as Invoice;
    render(<InvoiceProductPreview invoice={invoice} href="/invoices/1" />);
    expect(screen.getByRole('region', { name: 'Products for INV-1' })).toHaveTextContent('Products (3)');
    expect(screen.getByText('Blue / 42')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Shoes' })).toHaveAttribute('loading', 'lazy');
    expect(screen.getByRole('img', { name: 'Shirt' }).getAttribute('src')).toContain('/shirt.png');
    expect(screen.getByText(/2 ×/)).toHaveTextContent(/10/);
    expect(screen.getByRole('link', { name: '+1 more' })).toHaveAttribute('href', '/invoices/1');
  });
  it('shows dropshipping identity and order details even without product images', () => {
    const invoice = { number:'INV-3', currency:'EUR', customer:{id:'c1',name:'Partner',isDropshipper:true,dropshipperNumber:'0042',dropshipperPrefix:'A',phone:'+1234567890'}, partnerOrderNumber:'SHOP-123',endRecipientName:'Recipient',endRecipientAddress:'Example address' } as Invoice;
    render(<InvoiceProductPreview invoice={invoice} href="/invoices/3" />);
    const details=screen.getByRole('region',{name:'Dropshipping order for INV-3'});
    expect(details).toHaveTextContent('Partner');
    expect(details).toHaveTextContent('A-0042');
    expect(details).toHaveTextContent('SHOP-123');
    expect(details).toHaveTextContent('Recipient');
    expect(details).toHaveTextContent('Example address');
  });
  it('does not render an empty strip', () => {
    const { container } = render(<InvoiceProductPreview invoice={{number:'INV-2',currency:'USD'} as Invoice} href="/invoices/2" />);
    expect(container).toBeEmptyDOMElement();
  });
});
