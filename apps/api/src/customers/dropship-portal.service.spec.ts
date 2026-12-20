import { createHash } from 'node:crypto';
import { Prisma } from '@flowbooks/database';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DropshipPortalService } from './dropship-portal.service';
import type { PrismaService } from '../prisma/prisma.service';

describe('DropshipPortalService', () => {
  const token = 'x'.repeat(43);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const prisma = {
    organizationMember: { findUnique: jest.fn() },
    customer: { updateMany: jest.fn(), findFirst: jest.fn() },
    dropshipPortal: { upsert: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
    invoice: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    quote: { findMany: jest.fn() },
    invoiceItem: { groupBy: jest.fn() },
    dropshipStock: { findMany: jest.fn() },
    dropshipImportedShipment: { findFirst: jest.fn() },
    customerWallet: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new DropshipPortalService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.quote.findMany.mockResolvedValue([]);
    prisma.customerWallet.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation((callback) => callback(prisma));
  });

  it('requires admin access and replaces the stored digest instead of persisting the share token', async () => {
    prisma.organizationMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
    await expect(service.issue('org', 'member', 'partner')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.dropshipPortal.upsert).not.toHaveBeenCalled();

    prisma.organizationMember.findUnique.mockResolvedValue({ role: 'OWNER' });
    prisma.customer.updateMany.mockResolvedValue({ count: 1 });
    const issued = await service.issue('org', 'owner', 'partner');
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = createHash('sha256').update(issued.token).digest('hex');
    expect(issued.shortCode).toBe(Buffer.from(digest.slice(0, 32), 'hex').toString('base64url'));
    expect(prisma.dropshipPortal.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { customerId: 'partner' },
      create: expect.objectContaining({ customerId: 'partner', tokenHash: digest }),
      update: expect.objectContaining({ tokenHash: digest }),
    }));
    expect(prisma.customer.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org', id: 'partner', isActive: true },
    }));
  });

  it('reads only the private-link owner name and address, including empty addresses', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({customer:{id:'buyer',organizationId:'org',name:'Buyer',address:{country:'UAE',internal:'hidden'}}});
    await expect(service.profile(token,'read')).resolves.toEqual({name:'Buyer',phone:null,alternatePhone:null,address:{line1:'',line2:'',city:'',state:'',postalCode:'',country:'UAE'}});
    expect(prisma.customer.updateMany).not.toHaveBeenCalled();
    expect(prisma.dropshipPortal.findFirst).toHaveBeenCalledWith(expect.objectContaining({where:{tokenHash,customer:{isActive:true}}}));
  });

  it('updates only the token owner billing address and rejects invalid or revoked updates', async () => {
    const address = {line1:'  123 Street  ',line2:'',city:'Dubai',state:'',postalCode:'',country:'UAE'};
    prisma.dropshipPortal.findFirst.mockResolvedValue({customer:{id:'buyer',organizationId:'org',name:'Buyer',address:{}}});
    prisma.customer.updateMany.mockResolvedValue({count:1});
    await expect(service.profile(token,'save',address)).resolves.toEqual({name:'Buyer',phone:null,alternatePhone:null,address:{...address,line1:'123 Street'}});
    expect(prisma.customer.updateMany).toHaveBeenCalledWith({where:{id:'buyer',organizationId:'org',isActive:true,dropshipPortal:{tokenHash}},data:{address:{...address,line1:'123 Street'}}});
    await expect(service.profile(token,'save',{...address,customerId:'other'})).rejects.toThrow('Invalid address field');
    await expect(service.profile(token,'save',{...address,line1:''})).rejects.toThrow('required');
    prisma.customer.updateMany.mockResolvedValue({count:0});
    await expect(service.profile(token,'save',address)).rejects.toBeInstanceOf(NotFoundException);
    prisma.dropshipPortal.findFirst.mockResolvedValue(null);
    await expect(service.profile(token,'read')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates only the private-link owner contact without requiring an address or changing primary phone', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({customer:{id:'buyer',organizationId:'org',name:'Buyer',phone:'+971500000001',alternatePhone:null,address:{}}});
    prisma.customer.updateMany.mockResolvedValue({count:1});
    await expect(service.profile(token,'save-contact',{name:' New Buyer ',alternatePhone:'+971 50 000 0002'})).resolves.toMatchObject({name:'New Buyer',phone:'+971500000001',alternatePhone:'+971500000002'});
    expect(prisma.customer.updateMany).toHaveBeenCalledWith({where:{id:'buyer',organizationId:'org',isActive:true,dropshipPortal:{tokenHash}},data:{name:'New Buyer',alternatePhone:'+971500000002'}});
    await expect(service.profile(token,'save-contact',{name:'Buyer',alternatePhone:'123'})).rejects.toThrow('international country code');
    await expect(service.profile(token,'save-contact',{name:'Buyer',alternatePhone:'',phone:'other'})).rejects.toThrow('Invalid contact field');
    await expect(service.profile(token,'save-contact',{name:' ',alternatePhone:''})).rejects.toThrow('valid customer name');
    await expect(service.profile(token,'save-contact',{name:'Buyer',alternatePhone:''})).resolves.toMatchObject({alternatePhone:null});
  });

  it('accepts only the current QC revision for the token owner', async () => {
    const revision = '12345678-1234-4123-8123-123456789abc';
    prisma.dropshipPortal.findFirst.mockResolvedValue({customer:{id:'buyer',organizationId:'org'}});
    prisma.invoice.updateMany.mockResolvedValue({count:1});
    await expect(service.decideQc(token,'INV-1',revision,'APPROVED','')).resolves.toEqual({state:'APPROVED'});
    expect(prisma.invoice.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({organizationId:'org',customerId:'buyer',vendorId:null,number:'INV-1',qcApprovalState:'PENDING',qcApprovalRevision:revision,customer:{isActive:true,dropshipPortal:{tokenHash}}})}));
    prisma.invoice.updateMany.mockResolvedValue({count:0});
    await expect(service.decideQc(token,'INV-1',revision,'ISSUE','Wrong colour')).rejects.toThrow('no longer active');
    await expect(service.decideQc(token,'INV-1',revision,'ISSUE','')).rejects.toThrow('Describe the issue');
  });

  it('never loads shipment records for invalid, unknown, or revoked links', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue(null);
    await expect(service.shipments('bad-token', 0)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.shipments(token, 0)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.invoice.findMany).not.toHaveBeenCalled();
    expect(prisma.quote.findMany).not.toHaveBeenCalled();
  });

  it('scopes invoice downloads to the active customer and tenant, without supplier costs', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({ customer: { id: 'buyer', organizationId: 'org' } });
    prisma.invoice.findFirst.mockResolvedValue(null);
    await expect(service.invoiceDownload(token, 'INV-OTHER')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.invoice.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { number: 'INV-OTHER', vendorId: null, customerId: 'buyer', organizationId: 'org', customer: { isActive: true, dropshipPortal: { tokenHash } } },
    }));
    const select = prisma.invoice.findFirst.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('totalCost');
    expect(select).not.toHaveProperty('notes');
    expect(select.items.select).not.toHaveProperty('unitCost');
    prisma.dropshipPortal.findFirst.mockResolvedValue(null);
    await expect(service.invoiceDownload(token, 'INV-OTHER')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.invoice.findFirst).toHaveBeenCalledTimes(1);
  });

  it("returns the authenticated Silver customer wallet and one-time welcome gift to the private link", async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({
      customer: { id: 'buyer', organizationId: 'org', name: 'Buyer', customFields: { customerTier: 'SILVER' }, isDropshipper: false },
    });
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.customerWallet.findUnique.mockResolvedValue({
      balance: new Prisma.Decimal('2.00'),
      currency: 'USD',
      transactions: [{
        type: 'WELCOME_GIFT',
        amount: new Prisma.Decimal('5.00'),
        currency: 'USD',
        description: 'Sourcing Center welcome gift',
        createdAt: new Date('2026-12-07T10:00:00.000Z'),
      }, { type: 'INVOICE_PAYMENT', amount: new Prisma.Decimal('3.00'), currency: 'USD', description: 'Payment for invoice INV-1', createdAt: new Date('2026-12-07T11:00:00.000Z') }],
    });

    const result = await service.shipments(token, 0, 'all', true);
    expect(result).toMatchObject({
      customerTier: 'SILVER',
      customerWallet: {
        balance: '2.00',
        currency: 'USD',
        history: [{ type: 'INVOICE_PAYMENT', amount: '3.00', currency: 'USD', description: 'Payment for invoice INV-1' }],
        welcomeGift: {
          amount: '5.00',
          currency: 'USD',
          description: 'Sourcing Center welcome gift',
        },
      },
    });
    expect(prisma.customerWallet.findUnique).toHaveBeenCalledWith({
      where: { customerId: 'buyer' },
      select: {
        balance: true,
        currency: true,
        transactions: {
          where: { type: { in: ['WELCOME_GIFT', 'INVOICE_PAYMENT', 'INVOICE_REFUND'] } },
          orderBy: { createdAt: 'asc' },
          select: { type: true, amount: true, currency: true, description: true, createdAt: true },
        },
      },
    });
  });

  it('does not expose a wallet when an older customer has no wallet row', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({
      customer: { id: 'buyer', organizationId: 'org', name: 'Buyer', customFields: { customerTier: 'GOLD' }, isDropshipper: false },
    });
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.customerWallet.findUnique.mockResolvedValue(null);

    const result = await service.shipments(token, 0, 'all', true);
    expect(result).not.toHaveProperty('customerWallet');
    expect(prisma.customerWallet.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { customerId: 'buyer' } }));
  });

  it('returns only enabled announcement text from the authenticated customer organization', async () => {
    const branding = {portalAnnouncementEnabled:true,portalAnnouncement:'  New offers • December news  ',portalAnnouncementSpeed:8,accountNumber:'private'};
    prisma.dropshipPortal.findFirst.mockResolvedValue({customer:{id:'buyer',organizationId:'org',name:'Buyer',isDropshipper:false,organization:{settings:{branding}}}});
    prisma.invoice.findMany.mockResolvedValue([]);
    const result = await service.shipments(token,0,'all',true);
    expect(result.portalAnnouncement).toBe('New offers • December news');
    expect(result.portalAnnouncementSpeed).toBe(8);
    branding.portalAnnouncementSpeed=99;
    expect((await service.shipments(token,0,'all',true)).portalAnnouncementSpeed).toBe(5);
    expect(result).not.toHaveProperty('organization');
    expect(JSON.stringify(result)).not.toContain('accountNumber');
    branding.portalAnnouncementEnabled=false;
    expect(await service.shipments(token,0,'all',true)).not.toHaveProperty('portalAnnouncement');
    branding.portalAnnouncementEnabled=true;
    branding.portalAnnouncement='  ';
    expect(await service.shipments(token,0,'all',true)).not.toHaveProperty('portalAnnouncement');
  });

  it('returns saved and issued quotes for the active customer in complete mode', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({ customer: { id: 'buyer', organizationId: 'org', name: 'Buyer', isDropshipper: false } });
    prisma.invoice.findMany.mockResolvedValue([]);
    const quote = { number: 'QUO-1', status: 'SENT', total: '10', items: [] };
    const draft = { ...quote, number: 'QUO-2', status: 'DRAFT' };
    prisma.quote.findMany.mockResolvedValue([draft, quote]);
    const result = await service.shipments(token, 0, 'all', true);
    expect(result.quotes).toEqual([draft, quote]);
    expect(prisma.quote.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org', customerId: 'buyer', portalVisible: true, deletedAt: null,
        status: { in: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONVERTED'] },
        customer: { isActive: true, dropshipPortal: { tokenHash } } },
      select: expect.objectContaining({ items: expect.anything(), total: true }),
    }));
    expect(prisma.quote.findMany.mock.calls[0][0].where).toMatchObject({portalVisible:true,deletedAt:null});
    expect(prisma.quote.findMany.mock.calls[0][0].select).not.toHaveProperty('customFields');
    expect(prisma.quote.findMany.mock.calls[0][0].select).not.toHaveProperty('notes');
  });

  it('returns quote item photos, scoped catalog fallback, and defers photos for light requests', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({ customer: { id: 'buyer', organizationId: 'org', name: 'Buyer', isDropshipper: false } });
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.quote.findMany.mockResolvedValue([{ number: 'QUO-1', items: [
      { name: 'First', imageUrl: '/uploads/quote.jpg', product: { organizationId: 'org', imageUrl: '/uploads/catalog.jpg' } },
      { name: 'Second', imageUrl: null, product: { organizationId: 'org', imageUrl: '/uploads/catalog.jpg' } },
      { name: 'Third', imageUrl: null, product: { organizationId: 'other', imageUrl: '/uploads/private.jpg' } },
    ] }]);
    const full = await service.shipments(token, 0, 'all', true);
    expect(full.quotes?.[0].items).toEqual([
      { name: 'First', imageUrl: '/uploads/quote.jpg' },
      { name: 'Second', imageUrl: '/uploads/catalog.jpg' },
      { name: 'Third', imageUrl: null },
    ]);
    const light = await service.shipments(token, 0, 'all', true, true);
    expect(light.imagesDeferred).toBe(true);
    expect(light.quotes?.[0].items.map(item => item.imageUrl)).toEqual([null, null, null]);
    expect(prisma.quote.findMany.mock.calls[1][0].select.items.select.imageUrl).toBe(false);
  });

  it('resolves a 128-bit short code to the same full digest and rejects collisions and revocation', async () => {
    const shortCode = Buffer.from(tokenHash.slice(0, 32), 'hex').toString('base64url');
    prisma.dropshipPortal.findMany.mockResolvedValue([{ tokenHash }]);
    prisma.dropshipPortal.findFirst.mockResolvedValue({ customer: { id: 'regular', organizationId: 'org', name: 'Buyer', isDropshipper: false } });
    prisma.invoice.findMany.mockResolvedValue([]);
    const result = await service.shipments(shortCode, 0, 'all', true);
    expect(result.partner).toBe('Buyer');
    expect(prisma.dropshipPortal.findMany).toHaveBeenCalledWith({ where: { tokenHash: { startsWith: tokenHash.slice(0, 32) }, customer: { isActive: true } }, select: { tokenHash: true }, take: 2 });
    expect(prisma.invoice.findMany.mock.calls[0][0].where.customer.dropshipPortal).toEqual({ tokenHash });
    prisma.dropshipPortal.findMany.mockResolvedValue([]);
    await expect(service.shipments(shortCode, 0)).rejects.toBeInstanceOf(NotFoundException);
    prisma.dropshipPortal.findMany.mockResolvedValue([{ tokenHash }, { tokenHash }]);
    await expect(service.shipments(shortCode, 0)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.invoice.findMany).toHaveBeenCalledTimes(1);
  });

  it('selects only flagged and shipped customer invoices with partner-facing amounts', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({
      customer: { id: 'partner', organizationId: 'org', name: 'Partner', address: { country: 'UAE' }, customFields: { customerTier: 'GOLD', internalNote: 'private' }, isDropshipper: true, dropshipperNumber: '0042', dropshipperPrefix: 'A' },
    });
    prisma.invoice.findMany.mockResolvedValue([]);
    prisma.invoiceItem.groupBy.mockResolvedValue([]);
    prisma.dropshipStock.findMany.mockResolvedValue([]);
    await expect(service.shipments(token, 20)).resolves.toEqual({ partner: 'Partner', customerUpdatesAvailable: true, customerCabinetAvailable: true, portalPaymentsEnabled: false, customerTier: 'GOLD', customerCountry: 'UAE', sourceCustomer: { id: 'partner', number: '0042', prefix: 'A', sourcingEnabled: false }, hasMore: false, shipments: [], stock: [], importedShipments: [] });
    const query = prisma.invoice.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({
      organizationId: 'org',
      customerId: 'partner',
      vendorId: null,
      status: { notIn: ['DRAFT', 'CANCELLED', 'VOID'] },
      customer: { isActive: true, isDropshipper: true, dropshipPortal: { tokenHash } },
      AND: [{ OR: [
        { customFields: { path: ['dropshippingPartner'], equals: true } },
        { partnerOrderNumber: { not: null } },
      ] }],
    });
    await service.shipments(token, 0, 'all');
    const allQuery = prisma.invoice.findMany.mock.calls[1][0];
    expect(allQuery.where).not.toHaveProperty('OR');
    expect(allQuery.where.status).toEqual({ notIn: ['DRAFT', 'CANCELLED', 'VOID'] });
    expect(allQuery.where.customer).toEqual(query.where.customer);
    expect(query.where.OR[0].fulfillmentStatus.in).toContain('SHIPPED_INTERNATIONAL');
    expect(query.skip).toBe(20);
    expect(query.take).toBe(21);
    expect(query.select).not.toHaveProperty('shippingCost');
    expect(query.select.items.select).not.toHaveProperty('unitCost');
  });
  it('returns all 45 orders in complete mode while preserving the authenticated customer scope', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({
      customer: { id: 'partner', organizationId: 'org', name: 'Partner', isDropshipper: true, dropshipperNumber: '0042', dropshipperPrefix: 'A' },
    });
    prisma.invoiceItem.groupBy.mockResolvedValue([]);
    prisma.dropshipStock.findMany.mockResolvedValue([]);
    prisma.dropshipImportedShipment.findFirst.mockResolvedValue(null);
    prisma.invoice.findMany.mockResolvedValue(Array.from({ length: 45 }, (_, index) => ({
      number: 'INV-' + index, status: index === 44 ? 'CANCELLED' : index === 1 ? 'DRAFT' : 'SENT',
      fulfillmentStatus: index === 0 ? 'QC_COMPLETED' : null,
      fulfillmentEvents: [], items: [], shipmentContact: null,
    })));
    const result = await service.shipments(token, 0, 'all', true);
    expect(result.shipments).toHaveLength(45);
    expect(result.hasMore).toBe(false);
    expect(result.shipments[0].fulfillmentStatus).toBe('QC_COMPLETED');
    expect(result.shipments[44].status).toBe('CANCELLED');
    expect(result.shipments[1].status).toBe('DRAFT');
    const query = prisma.invoice.findMany.mock.calls[0][0];
    expect(query).not.toHaveProperty('take');
    expect(query).not.toHaveProperty('skip');
    expect(query.where).not.toHaveProperty('status');
    // Complete customer links include issued orders before partner tagging.
    expect(query.where).not.toHaveProperty('AND');
    expect(query.where).not.toHaveProperty('OR');
    expect(query.where).toMatchObject({
      organizationId: 'org', customerId: 'partner', vendorId: null,
      customer: { isActive: true, isDropshipper: true, dropshipPortal: { tokenHash } },
    });
  });

  it('omits image columns for the fast first render and retains the complete customer order list', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({ customer: { id: 'regular', organizationId: 'org', name: 'Buyer', isDropshipper: false } });
    prisma.invoice.findMany.mockResolvedValue([{ number: 'INV-1', status: 'PAID', fulfillmentEvents: [], shipmentContact: null,
      items: [{ id: 'item', name: 'Product', imageUrl: 'data:image/png;base64,AAAA', productId: null, product: null }] }]);
    const result = await service.shipments(token, 0, 'all', true, true);
    expect(result.imagesDeferred).toBe(true);
    expect(result.shipments[0].items[0].imageUrl).toBeNull();
    expect(prisma.invoice.findMany.mock.calls[0][0].select.items.select.imageUrl).toBe(false);
    expect(prisma.invoice.findMany.mock.calls[0][0].select.items.select.product.select.imageUrl).toBe(false);
  });

  it('shows every regular customer sales order but never loads partner-only stock or imported history', async () => {
    prisma.dropshipPortal.findFirst.mockResolvedValue({
      customer: { id: 'regular', organizationId: 'org', name: 'Regular Buyer', isDropshipper: false, dropshipperNumber: '0042' },
    });
    prisma.invoice.findMany.mockResolvedValue([
      { number: 'INV-REG-1', status: 'PAID', fulfillmentStatus: 'SHIPPED_INTERNATIONAL', endRecipientName: null,
        fulfillmentEvents: [], items: [], shipmentContact: null },
      { number: 'INV-REG-2', status: 'DRAFT', fulfillmentStatus: null, endRecipientName: null,
        fulfillmentEvents: [], items: [], shipmentContact: null },
    ]);
    const result = await service.shipments(token, 0, 'all', true);
    expect(result.shipments.map(s => s.number)).toEqual(['INV-REG-1', 'INV-REG-2']);
    expect(result.shipments[1].status).toBe('DRAFT');
    expect(result.shipments[0].endRecipientName).toBe('Regular Buyer');
    expect(result.stock).toEqual([]);
    expect(result.importedShipments).toEqual([]);
    expect(result.sourceCustomer).toBeUndefined();
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
    expect(prisma.dropshipStock.findMany).not.toHaveBeenCalled();
    expect(prisma.dropshipImportedShipment.findFirst).not.toHaveBeenCalled();
    const query = prisma.invoice.findMany.mock.calls[0][0];
    expect(query.where).toMatchObject({
      organizationId: 'org', customerId: 'regular', vendorId: null,
      customer: { isActive: true, isDropshipper: false, dropshipPortal: { tokenHash } },
    });
    expect(query.where).not.toHaveProperty('AND');
    expect(query.where).not.toHaveProperty('status');
    expect(query).not.toHaveProperty('take');
    expect(query.select).not.toHaveProperty('shippingCost');
    expect(query.select.items.select).not.toHaveProperty('unitCost');
  });

  it('cannot issue a link for a customer outside the organization or inactive customer', async () => {
    prisma.organizationMember.findUnique.mockResolvedValue({ role: 'ADMIN' });
    prisma.customer.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.issue('org', 'admin', 'different-org-customer')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.dropshipPortal.upsert).not.toHaveBeenCalled();
  });

  it('deducts this partner’s shipped units from the allocated stock for the selected product', async () => {
    prisma.organizationMember.findUnique.mockResolvedValue({ role: 'ADMIN' });
    prisma.dropshipStock.findMany.mockResolvedValue([{
      allocated: new Prisma.Decimal('20'),
      product: { id: 'product-1', name: 'T-shirt', sku: 'TS', imageUrl: null },
    }]);
    prisma.invoiceItem.groupBy.mockResolvedValue([{ productId: 'product-1', _sum: { quantity: new Prisma.Decimal('6') } }]);
    await expect(service.stock('org', 'admin', 'partner')).resolves.toEqual([
      { id: 'product-1', name: 'T-shirt', sku: 'TS', imageUrl: null, allocated: '20', shipped: '6', remaining: '14' },
    ]);
    const query = prisma.invoiceItem.groupBy.mock.calls[0][0];
    expect(query.where.invoice).toMatchObject({ organizationId: 'org', customerId: 'partner' });
  });
});
