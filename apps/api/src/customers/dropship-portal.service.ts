import { issueSamsungWallet, samsungWalletEnabled } from './samsung-wallet';
import { issueMemberWallet, walletPublishingEnabled, syncMemberWallet } from './google-wallet';
import { telegramEnabled, telegramPortal } from '../telegram-notifications';
import { BadRequestException, Injectable, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@flowbooks/database';
import { hashPortalToken, newPortalLink, tokenForNonce, shortCodeForHash, hashPrefixForShortCode } from './dropship-portal-token';
import { DROPSHIPPING_PARTNER_INVOICE_FIELD, FULFILLMENT_STATUS_VALUES, INTERNATIONAL_TRACKING_STATUS, customerTierFromFields } from '@flowbooks/shared';
import { mergeImportedShipments, parsePartnerShipments, type ImportedShipment } from './dropship-shipment-import';
import { PrismaService } from '../prisma/prisma.service';
import { createPortalInvoiceToken, portalInvoiceClaims, verifyPortalInvoiceToken } from './portal-invoice-token';

function partnerInvoices(organizationId: string, customerId: string, includeInactive = false): Prisma.InvoiceWhereInput {
  return {
    organizationId, customerId, vendorId: null,
    AND: [{ OR: [
      { customFields: { path: [DROPSHIPPING_PARTNER_INVOICE_FIELD], equals: true } },
      // Older partner orders may predate the explicit invoice flag.
      { partnerOrderNumber: { not: null } },
    ] }],
    status: includeInactive ? { not: 'DRAFT' } : { notIn: ['DRAFT', 'CANCELLED', 'VOID'] },
  };
}

const shippedStages = FULFILLMENT_STATUS_VALUES.slice(FULFILLMENT_STATUS_VALUES.indexOf(INTERNATIONAL_TRACKING_STATUS));
const shippedFilter: Prisma.InvoiceWhereInput = {
  OR: [
    { fulfillmentStatus: { not: null, in: shippedStages } },
    { fulfillmentStatus: { equals: 'SHIPPED_TO_CHINA_CENTER', not: null }, shippingMethod: { equals: 'LOCAL', not: null }, localTrackingNumber: { not: null } },
  ],
};
@Injectable()
export class DropshipPortalService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireManager(organizationId: string, userId: string) {
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true },
    });
    if (member?.role !== 'OWNER' && member?.role !== 'ADMIN') {
      throw new ForbiddenException('Only organization admins can manage private links');
    }
  }

  async issue(organizationId: string, userId: string, customerId: string) {
    await this.requireManager(organizationId, userId);
    const { token, tokenHash, linkNonce } = newPortalLink();
    await this.prisma.$transaction(async (tx) => {
      // Lock the active customer row until link creation finishes, so deactivation
      // or a customer-type change is serialized with link creation.
      const customer = await tx.customer.updateMany({
        where: { id: customerId, organizationId, isActive: true },
        data: { updatedAt: new Date() },
      });
      if (!customer.count) throw new NotFoundException('Active customer not found');
      await tx.dropshipPortal.upsert({
        where: { customerId },
        create: { customerId, tokenHash, linkNonce },
        update: { tokenHash, linkNonce, createdAt: new Date() },
      });
    });
    return { token, shortCode: shortCodeForHash(tokenHash) };
  }

  async current(organizationId: string, userId: string, customerId: string) {
    await this.requireManager(organizationId, userId);
    const portal = await this.prisma.dropshipPortal.findFirst({
      where: { customerId, customer: { organizationId, isActive: true } },
      select: { linkNonce: true, tokenHash: true },
    });
    const token = portal?.linkNonce ? tokenForNonce(portal.linkNonce) : null;
    const valid = token && hashPortalToken(token) === portal?.tokenHash ? token : null;
    return { token: valid, shortCode: valid ? shortCodeForHash(hashPortalToken(valid)) : null };
  }

  async stock(organizationId: string, userId: string, customerId: string) {
    await this.requireManager(organizationId, userId);
    return this.stockRows(organizationId, customerId);
  }

  async setStock(organizationId: string, userId: string, customerId: string, productId: unknown, allocated: unknown, imageUrl?: unknown) {
    await this.requireManager(organizationId, userId);
    if (typeof productId !== 'string' || typeof allocated !== 'number' || !Number.isFinite(allocated) ||
      allocated < 0 || allocated > 99_999_999 || !/^\d+(?:\.\d{1,4})?$/.test(String(allocated))) {
      throw new BadRequestException('Choose a product and enter a valid stock quantity.');
    }
    if (imageUrl !== undefined && imageUrl !== null && (typeof imageUrl !== 'string' || imageUrl.length > 550_000 ||
      !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(imageUrl))) {
      throw new BadRequestException('Upload a PNG, JPEG, WebP, or GIF photo under 400 KB.');
    }
    const photo = imageUrl as string | null | undefined;
    const [customer, product] = await Promise.all([
      this.prisma.customer.findFirst({ where: { id: customerId, organizationId, isActive: true, isDropshipper: true }, select: { id: true } }),
      this.prisma.product.findFirst({ where: { id: productId, organizationId }, select: { id: true } }),
    ]);
    if (!customer || !product) throw new NotFoundException('Dropshipper or product not found.');
    await this.prisma.dropshipStock.upsert({
      where: { customerId_productId: { customerId, productId } },
      create: { customerId, productId, allocated, imageUrl: photo },
      update: { allocated, imageUrl: photo },
    });
    return this.stockRows(organizationId, customerId);
  }

  private async stockRows(organizationId: string, customerId: string, tokenHash?: string, light = false) {
    const customer = { organizationId, isActive: true, isDropshipper: true,
      ...(tokenHash ? { dropshipPortal: { tokenHash } } : {}) };
    const [stock, shipped] = await Promise.all([
      this.prisma.dropshipStock.findMany({
        where: { customerId, customer, product: { organizationId } },
        select: { allocated: true, imageUrl: !light, product: { select: { id: true, name: true, sku: true, imageUrl: !light } } },
        orderBy: { product: { name: 'asc' } },
      }),
      this.prisma.invoiceItem.groupBy({
        by: ['productId'], where: { productId: { not: null }, invoice: { ...partnerInvoices(organizationId, customerId), ...shippedFilter, customer } },
        _sum: { quantity: true },
      }),
    ]);
    const quantities = new Map(shipped.map((row) => [row.productId, row._sum.quantity]));
    return stock.map(({ product, allocated, imageUrl }) => {
      const quantity = quantities.get(product.id) ?? 0;
      return { ...product, imageUrl: light ? null : imageUrl ?? product.imageUrl, allocated: allocated.toString(), shipped: String(quantity), remaining: allocated.minus(quantity).toString() };
    });
  }

  async importShipments(organizationId: string, userId: string, customerId: string, csv: unknown) {
    await this.requireManager(organizationId, userId);
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.customer.updateMany({
        where: { id: customerId, organizationId, isActive: true, isDropshipper: true },
        data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new NotFoundException('Active dropshipper not found.');
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: customerId }, select: { dropshipperNumber: true, dropshipperPrefix: true },
      });
      if (!customer.dropshipperNumber) throw new BadRequestException('Save this customer’s dropshipper number first.');
      const batch = parsePartnerShipments(csv, customer.dropshipperNumber, customer.dropshipperPrefix);
      const existing = await tx.dropshipImportedShipment.findUnique({ where: { customerId } });
      const current = (existing?.rows ?? []) as ImportedShipment[];
      const merged = mergeImportedShipments(current, batch);
      if (merged.length > 2000) throw new BadRequestException('This partner has reached 2,000 imported shipments.');
      await tx.dropshipImportedShipment.upsert({
        where: { customerId }, create: { customerId, rows: merged }, update: { rows: merged },
      });
      return { rows: batch.length, added: merged.length - current.length, total: merged.length };
    });
  }

  async revoke(organizationId: string, userId: string, customerId: string) {
    await this.requireManager(organizationId, userId);
    await this.prisma.dropshipPortal.deleteMany({ where: { customerId, customer: { organizationId } } });
    return { revoked: true };
  }

  async resolveTokenHash(token: unknown) {
    if (typeof token !== 'string') throw new NotFoundException();
    let tokenHash: string;
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) {
      tokenHash = hashPortalToken(token);
    } else {
      const prefix = hashPrefixForShortCode(token);
      if (!prefix) throw new NotFoundException();
      const matches = await this.prisma.dropshipPortal.findMany({
        where: { tokenHash: { startsWith: prefix }, customer: { isActive: true } },
        select: { tokenHash: true },
        take: 2,
      });
      // Never resolve an ambiguous alias; the full digest is rechecked below.
      if (matches.length !== 1) throw new NotFoundException();
      tokenHash = matches[0].tokenHash;
    }
    return tokenHash;
  }

  async profile(token: unknown, operation: unknown, input?: unknown) {
    if (operation !== 'read' && operation !== 'save' && operation !== 'save-contact') throw new BadRequestException('Invalid profile operation');
    const tokenHash = await this.resolveTokenHash(token);
    const portal = await this.prisma.dropshipPortal.findFirst({
      where: { tokenHash, customer: { isActive: true } },
      select: { customer: { select: { id: true, organizationId: true, name: true, phone: true, alternatePhone: true, address: true } } },
    });
    if (!portal) throw new NotFoundException();
    const customer = portal.customer;
    const keys = ['line1', 'line2', 'city', 'state', 'postalCode', 'country'] as const;
    const existing = customer.address && typeof customer.address === 'object' && !Array.isArray(customer.address) ? customer.address : {};
    const address: Record<string, string> = {};
    for (const key of keys) address[key] = typeof existing[key] === 'string' ? existing[key] as string : '';
    const contact = { name: customer.name, phone: customer.phone ?? null, alternatePhone: customer.alternatePhone ?? null };
    if (operation === 'save-contact') {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid contact details');
      const fields = input as Record<string, unknown>;
      if (Object.keys(fields).some(key => key !== 'name' && key !== 'alternatePhone')) throw new BadRequestException('Invalid contact field');
      if (typeof fields.name !== 'string' || !fields.name.trim() || fields.name.length > 150 || /[\u0000-\u001f\u007f]/.test(fields.name)) throw new BadRequestException('Enter a valid customer name');
      if (typeof fields.alternatePhone !== 'string' || fields.alternatePhone.length > 40 || /[\u0000-\u001f\u007f]/.test(fields.alternatePhone)) throw new BadRequestException('Invalid additional phone');
      const name = fields.name.trim();
      const alternatePhone = fields.alternatePhone.replace(/[ ()-]/g, '') || null;
      if (alternatePhone && !/^\+[1-9]\d{6,14}$/.test(alternatePhone)) throw new BadRequestException('Use the international country code for the additional phone');
      const saved = await this.prisma.customer.updateMany({
        where: { id: customer.id, organizationId: customer.organizationId, isActive: true, dropshipPortal: { tokenHash } },
        data: { name, alternatePhone },
      });
      if (saved.count !== 1) throw new NotFoundException();
      await syncMemberWallet(this.prisma,customer.organizationId,customer.id).catch(()=>undefined);
      return { ...contact, name, alternatePhone, address };
    }
    if (operation === 'save') {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid address');
      const fields = input as Record<string, unknown>;
      if (Object.keys(fields).some(key => !keys.some(allowed => allowed === key))) throw new BadRequestException('Invalid address field');
      for (const key of keys) {
        const value = fields[key];
        if (typeof value !== 'string' || value.length > (key === 'postalCode' ? 40 : 250) || /[\u0000-\u001f\u007f]/.test(value)) throw new BadRequestException('Invalid address field');
        address[key] = value.trim();
      }
      if (!address.line1 || !address.country) throw new BadRequestException('Address line 1 and country are required');
      const saved = await this.prisma.customer.updateMany({
        where: { id: customer.id, organizationId: customer.organizationId, isActive: true, dropshipPortal: { tokenHash } },
        data: { address: { ...existing, ...address } as Prisma.InputJsonObject },
      });
      if (saved.count !== 1) throw new NotFoundException();
    }
    return { ...contact, address };
  }

  async wallet(token:unknown, operation:unknown) {
    if(operation!=='status'&&operation!=='save'&&operation!=='save-samsung')throw new BadRequestException('Invalid Wallet operation');
    const tokenHash=await this.resolveTokenHash(token);
    const portal=await this.prisma.dropshipPortal.findFirst({where:{tokenHash,customer:{isActive:true}},select:{customer:{select:{id:true,organizationId:true}}}});
    if(!portal)throw new NotFoundException();
    const c=portal.customer;
    if(operation==='status')return {enabled:walletPublishingEnabled(c.organizationId),samsung:samsungWalletEnabled(c.organizationId,c.id)};
    if(operation==='save-samsung')return issueSamsungWallet(this.prisma,c.organizationId,c.id);
    return issueMemberWallet(this.prisma,c.organizationId,c.id);
  }

  async telegram(token: unknown, operation: unknown) {
    return telegramPortal(this.prisma, await this.resolveTokenHash(token), operation);
  }

  async paidReceipt(token: unknown, number: unknown) {
    if (typeof number !== 'string' || !number.trim() || number.length > 250) throw new NotFoundException();
    const tokenHash = await this.resolveTokenHash(token);
    const portal = await this.prisma.dropshipPortal.findFirst({
      where: { tokenHash, customer: { isActive: true } },
      select: { customer: { select: { id: true, organizationId: true } } },
    });
    if (!portal) throw new NotFoundException();
    const invoice = await this.prisma.invoice.findFirst({
      where: { number, status: 'PAID', vendorId: null, customerId: portal.customer.id,
        organizationId: portal.customer.organizationId, customer: { isActive: true, dropshipPortal: { tokenHash } } },
      select: {
        id: true, organizationId: true, customerId: true, number: true, status: true,
        issueDate: true, createdAt: true, updatedAt: true, currency: true, subtotal: true,
        shipping: true, discount: true, taxAmount: true, taxRate: true, total: true, amountPaid: true,
        customer: { select: { id: true, name: true, taxId: true, address: true, email: true, phone: true } },
        items: { orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, description: true, quantity: true, unitPrice: true, amount: true, taxRate: true } },
        payments: { orderBy: { paidAt: 'asc' }, select: { id: true, invoiceId: true, amount: true, paidAt: true, method: true, createdAt: true, voidedAt: true } },
        organization: { select: { id: true, name: true, slug: true, logo: true, settings: { select: { branding: true, currency: true, timezone: true } } } },
      },
    });
    if (!invoice) throw new NotFoundException();
    const { organization, ...receiptInvoice } = invoice;
    const settings = organization.settings;
    const raw = settings?.branding;
    const branding = raw && typeof raw === 'object' && !Array.isArray(raw)
      ? Object.fromEntries(['tagline', 'address', 'phone', 'email', 'website', 'trn', 'invoiceSignature', 'showInvoiceLogo'].map(key => [key, raw[key]]))
      : {};
    return { invoice: receiptInvoice, org: { ...organization, settings: settings ? { currency: settings.currency, timezone: settings.timezone, branding } : undefined } };
  }

  async invoiceDownload(token: unknown, number: unknown) {
    if (typeof number !== 'string' || !number.trim() || number.length > 250) throw new NotFoundException();
    const tokenHash = await this.resolveTokenHash(token);
    return this.invoiceDocument(tokenHash, number);
  }

  async officialInvoice(token: unknown) {
    const claims = portalInvoiceClaims(token);
    if (!claims) throw new NotFoundException();
    const record = await this.prisma.invoice.findFirst({
      where: { id: claims.id, vendorId: null, customer: { isActive: true } },
      select: { number: true, customer: { select: { dropshipPortal: { select: { tokenHash: true } } } } },
    });
    const tokenHash = record?.customer?.dropshipPortal?.tokenHash;
    if (!record || !tokenHash || !verifyPortalInvoiceToken(token, tokenHash)) throw new NotFoundException();
    return this.invoiceDocument(tokenHash, record.number, claims.id);
  }

  private async invoiceDocument(tokenHash: string, number: string, invoiceId?: string) {
    const portal = await this.prisma.dropshipPortal.findFirst({
      where: { tokenHash, customer: { isActive: true } },
      select: { customer: { select: { id: true, organizationId: true } } },
    });
    if (!portal) throw new NotFoundException();
    const invoice = await this.prisma.invoice.findFirst({
      where: { number, ...(invoiceId ? { id: invoiceId } : {}), vendorId: null, customerId: portal.customer.id,
        organizationId: portal.customer.organizationId, customer: { isActive: true, dropshipPortal: { tokenHash } } },
      select: {
        id: true, organizationId: true, customerId: true, number: true, status: true,
        issueDate: true, dueDate: true, createdAt: true, updatedAt: true, currency: true,
        subtotal: true, shipping: true, discount: true, taxAmount: true, taxRate: true, total: true, amountPaid: true,
        shippingMethod: true, shippingTerms: true, shippingFromCountry: true, shippingToCountry: true,
        partnerOrderNumber: true, endRecipientName: true, endRecipientAddress: true, shipmentContact: true,
        shipmentCarrier: true, shipmentWeightKg: true, internationalTrackingNumber: true,
        customer: { select: { id: true, name: true, taxId: true, address: true, isDropshipper: true, dropshipperNumber: true, dropshipperPrefix: true } },
        items: { orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, description: true, quantity: true, unitPrice: true, amount: true, taxRate: true, imageUrl: true } },
        organization: { select: { id: true, name: true, slug: true, logo: true, settings: { select: { branding: true, currency: true, timezone: true } } } },
      },
    });
    if (!invoice) throw new NotFoundException();
    const { organization, shipmentContact, ...document } = invoice;
    const settings = organization.settings;
    const raw = settings?.branding;
    const branding = raw && typeof raw === 'object' && !Array.isArray(raw)
      ? Object.fromEntries(['tagline', 'address', 'phone', 'email', 'website', 'trn', 'invoiceSignature', 'showInvoiceLogo', 'invoiceAccent', 'invoiceOffer1', 'invoiceOffer2', 'invoiceOffer3', 'invoiceOffer4', 'invoiceBanner'].map(key => [key, raw[key]]))
      : {};
    const contact = shipmentContact && typeof shipmentContact === 'object' && !Array.isArray(shipmentContact)
      ? Object.fromEntries(['addressLine2', 'city', 'region', 'postcode', 'country', 'phone'].filter(key => typeof shipmentContact[key] === 'string').map(key => [key, shipmentContact[key]]))
      : null;
    // Do not expose supplier costs, internal notes, or arbitrary custom fields.
    const notes = ['DRAFT', 'CANCELLED', 'VOID'].includes(document.status) ? 'Invoice status: ' + document.status : undefined;
    return { officialToken: invoiceId ? undefined : createPortalInvoiceToken(document.id, tokenHash), invoice: { ...document, shipmentContact: contact, notes }, org: { ...organization, settings: settings ? { currency: settings.currency, timezone: settings.timezone, branding } : undefined } };
  }

  async decideQc(token: unknown, number: unknown, revision: unknown, decision: unknown, reason: unknown) {
    if (typeof number !== 'string' || !number.trim() || number.length > 250 ||
        typeof revision !== 'string' || !/^[0-9a-f-]{36}$/.test(revision) ||
        (decision !== 'APPROVED' && decision !== 'ISSUE')) throw new BadRequestException('Invalid QC decision.');
    const message = typeof reason === 'string' ? reason.trim() : '';
    if (decision === 'ISSUE' && (!message || message.length > 1000)) throw new BadRequestException('Describe the issue in 1–1000 characters.');
    const tokenHash = await this.resolveTokenHash(token);
    const portal = await this.prisma.dropshipPortal.findFirst({ where: { tokenHash, customer: { isActive: true } }, select: { customer: { select: { id: true, organizationId: true } } } });
    if (!portal) throw new NotFoundException();
    const result = await this.prisma.invoice.updateMany({
      where: { organizationId: portal.customer.organizationId, customerId: portal.customer.id, vendorId: null, number,
        customer: { isActive: true, dropshipPortal: { tokenHash } }, status: 'PAID', fulfillmentStatus: 'QC_COMPLETED',
        qcApprovalState: 'PENDING', qcApprovalRevision: revision, qcPhotos: { some: {} } },
      data: { qcApprovalState: decision, qcApprovalReason: decision === 'ISSUE' ? message : null, qcApprovalDecidedAt: new Date() },
    });
    if (!result.count) throw new BadRequestException('This approval request is no longer active. Refresh your dashboard.');
    return { state: decision };
  }

  async qcPhoto(token: unknown, photoId: unknown) {
    if (typeof photoId !== 'string' || !/^[a-z0-9]{20,40}$/.test(photoId)) throw new NotFoundException();
    const tokenHash = await this.resolveTokenHash(token);
    const photo = await this.prisma.invoiceQcPhoto.findFirst({
      where: { id: photoId, invoice: { vendorId: null, customer: { isActive: true, dropshipPortal: { tokenHash } } } },
      select: { dataUrl: true },
    });
    if (!photo) throw new NotFoundException();
    return photo;
  }

  async packagePhoto(token: unknown, photoId: unknown) {
    if (typeof photoId !== 'string' || !/^[a-z0-9]{20,40}$/.test(photoId)) throw new NotFoundException();
    const tokenHash = await this.resolveTokenHash(token);
    const photo=await this.prisma.invoicePackagePhoto.findFirst({where:{id:photoId,invoice:{vendorId:null,status:{notIn:['DRAFT','CANCELLED','VOID']},customer:{isActive:true,dropshipPortal:{tokenHash}}}},select:{dataUrl:true}});
    if(!photo)throw new NotFoundException();
    return photo;
  }

  async shipments(token: unknown, offset: number, scope: 'all' | 'shipped' = 'shipped', complete = false, light = false) {
    const tokenHash = await this.resolveTokenHash(token);
    const portal = await this.prisma.dropshipPortal.findFirst({
      where: { tokenHash, customer: { isActive: true } },
      select: { customer: { select: { id: true, name: true, address: true, customFields: true, organizationId: true, isDropshipper: true, dropshipperNumber: true, dropshipperPrefix: true, organization: { select: { settings: { select: { branding: true } } } } } } },
    });
    if (!portal) throw new NotFoundException();
    const { customer } = portal;
    const customerTier = customerTierFromFields(customer.customFields);
    const anchorId = process.env.STAFF_SHIPMENT_SYNC_CUSTOMER_ID;
    const pageSize = 20;
    // Independent reads run concurrently after validating the bearer token.
    const [anchor, stock, imported, invoices, quotes, customerWallet] = await Promise.all([
      customer.isDropshipper && anchorId ? this.prisma.customer.findFirst({
        where: { id: anchorId, organizationId: customer.organizationId }, select: { id: true },
      }) : Promise.resolve(null),
      customer.isDropshipper ? this.stockRows(customer.organizationId, customer.id, tokenHash, light) : Promise.resolve([]),
      customer.isDropshipper ? this.prisma.dropshipImportedShipment.findFirst({
        where: { customerId: customer.id, customer: { organizationId: customer.organizationId, isActive: true, isDropshipper: true, dropshipPortal: { tokenHash } } },
        select: { rows: true },
      }) : Promise.resolve(null),
      this.prisma.invoice.findMany({
      where: {
        // The complete private customer portal shows all sales invoices, including drafts, for
        // this customer, including orders awaiting payment before partner tagging.
        ...(customer.isDropshipper && !(complete && scope === 'all')
          ? partnerInvoices(customer.organizationId, customer.id)
          : { organizationId: customer.organizationId, customerId: customer.id, vendorId: null,
              ...(complete && scope === 'all' ? {} : { status: { notIn: ['DRAFT', 'CANCELLED', 'VOID'] as ('DRAFT' | 'CANCELLED' | 'VOID')[] } }) }),
        ...(scope === 'shipped' ? shippedFilter : {}),
        customer: { isActive: true, isDropshipper: customer.isDropshipper, dropshipPortal: { tokenHash } },
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      ...(complete ? {} : { skip: offset, take: pageSize + 1 }),
      select: {
        number: true, issueDate: true, createdAt: true, status: true, partnerOrderNumber: true, endRecipientName: true,
        endRecipientAddress: true, shipmentContact: true, shipmentCarrier: true, currency: true, subtotal: true,
        shipping: true, shipmentWeightKg: true, taxAmount: true, discount: true, total: true, amountPaid: true, shippingToCountry: true,
        shippingMethod: true, fulfillmentStatus: true, internationalTrackingNumber: true, localTrackingNumber: true,
        payments: { where: { voidedAt: null }, orderBy: { paidAt: 'asc' }, select: { amount: true, method: true, paidAt: true } },
        qcApprovalState: true, qcApprovalRevision: true, qcApprovalReason: true, qcApprovalDecidedAt: true,
        qcPhotos: { select: { id: true }, orderBy: { position: 'asc' } },
        packagePhoto: { select: { id: true } },
        fulfillmentEvents: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { createdAt: true, status: true, action: true },
        },
        items: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true, productId: true, name: true, description: true, imageUrl: !light,
            quantity: true, unitPrice: true, amount: true,
            product: { select: { organizationId: true, imageUrl: !light } },
          },
        },
      },
      }),
      complete && scope === 'all' ? this.prisma.quote.findMany({
        where: {
          organizationId: customer.organizationId, customerId: customer.id,
          portalVisible: true, deletedAt: null,
          // Include saved draft quotations in the complete customer dashboard.
          status: { in: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONVERTED'] },
          customer: { isActive: true, dropshipPortal: { tokenHash } },
        },
        orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: {
          number: true, issueDate: true, validUntil: true, status: true, currency: true,
          subtotal: true, shipping: true, discount: true, taxAmount: true, total: true,
          items: { orderBy: { sortOrder: 'asc' }, select: {
            name: true, description: true, quantity: true, unitPrice: true, amount: true,
            imageUrl: !light, product: { select: { organizationId: true, imageUrl: !light } },
          } },
        },
      }) : Promise.resolve([]),
      this.prisma.customerWallet.findUnique({
        where: { customerId: customer.id },
        select: {
          balance: true,
          currency: true,
          transactions: {
            where: { type: { in: ['WELCOME_GIFT', 'INVOICE_PAYMENT', 'INVOICE_REFUND'] } },
            orderBy: { createdAt: 'asc' },
            select: { type: true, amount: true, currency: true, description: true, createdAt: true },
          },
        },
      }),
    ]);
    const branding = customer.organization?.settings?.branding;
    const portalAnnouncement = branding && typeof branding === 'object' && !Array.isArray(branding) && branding.portalAnnouncementEnabled === true && typeof branding.portalAnnouncement === 'string' ? branding.portalAnnouncement.trim().slice(0, 500) : '';
    const rawAnnouncementSpeed = branding && typeof branding === 'object' && !Array.isArray(branding) ? branding.portalAnnouncementSpeed : undefined;
    const portalAnnouncementSpeed = typeof rawAnnouncementSpeed === 'number' && Number.isInteger(rawAnnouncementSpeed) && rawAnnouncementSpeed >= 1 && rawAnnouncementSpeed <= 10 ? rawAnnouncementSpeed : 5;
    const welcomeGift = customerWallet?.transactions.find(t => t.type === 'WELCOME_GIFT');
    const sourcingEnabled = Boolean(anchor);
    const stockByProduct = new Map(stock.map((row) => [row.id, row]));
    return {
      ...(light ? { imagesDeferred: invoices.some(invoice => invoice.items.length > 0) || quotes.length > 0 || stock.length > 0 } : {}),
      partner: customer.name,
      customerUpdatesAvailable: true,
      customerCabinetAvailable: true,
      ...(portalAnnouncement ? { portalAnnouncement, portalAnnouncementSpeed } : {}),
      portalPaymentsEnabled: customer.organizationId === 'cmrem7stc0002o30ltqmas7oh',
      customerTier,
      ...(customerWallet ? { customerWallet: {
        balance: customerWallet.balance.toFixed(2),
        currency: customerWallet.currency,
        welcomeGift: welcomeGift ? {
          amount: welcomeGift.amount.toFixed(2), currency: welcomeGift.currency, description: welcomeGift.description, createdAt: welcomeGift.createdAt.toISOString(),
        } : null,
        history: customerWallet.transactions.filter(t => t.type === 'INVOICE_PAYMENT' || t.type === 'INVOICE_REFUND').slice(-50).reverse().map(t => ({
          type: t.type, amount: t.amount.toFixed(2), currency: t.currency, description: t.description, createdAt: t.createdAt.toISOString(),
        })),
      } } : {}),
      customerCountry: customer.address && typeof customer.address === 'object' && !Array.isArray(customer.address) && typeof customer.address.country === 'string' ? customer.address.country.trim() || null : null,
      sourceCustomer: customer.isDropshipper ? { id: customer.id, number: customer.dropshipperNumber, prefix: customer.dropshipperPrefix, sourcingEnabled } : undefined,
      importedShipments: imported?.rows ?? [],
      stock,
      ...(complete && scope === 'all' ? { quotes: quotes.map(quote => ({
        ...quote, items: quote.items.map(({ product, ...item }) => ({
          ...item, imageUrl: light ? null : item.imageUrl || (product?.organizationId === customer.organizationId ? product.imageUrl : null) || null,
        })),
      })) } : {}),
      hasMore: !complete && invoices.length > pageSize,
      shipments: (complete ? invoices : invoices.slice(0, pageSize)).map(({ fulfillmentEvents, shipmentContact, items, ...invoice }) => ({
        ...invoice,
        packagePhoto: !['DRAFT','CANCELLED','VOID'].includes(invoice.status)?invoice.packagePhoto:null,
        endRecipientName: invoice.endRecipientName || (!customer.isDropshipper ? customer.name : null),
        awaiting: !shippedStages.some((stage) => stage === invoice.fulfillmentStatus) &&
          !(invoice.fulfillmentStatus === 'SHIPPED_TO_CHINA_CENTER' &&
            invoice.shippingMethod === 'LOCAL' && invoice.localTrackingNumber !== null),
        items: items.map(({ productId, product, ...item }) => ({
          ...item,
          imageUrl: light ? null : item.imageUrl || (productId ? stockByProduct.get(productId)?.imageUrl : null) ||
            (product?.organizationId === customer.organizationId ? product.imageUrl : null),
        })),
        shipmentContact: shipmentContact && typeof shipmentContact === 'object' && !Array.isArray(shipmentContact)
          ? Object.fromEntries(['addressLine2', 'city', 'region', 'postcode', 'country'].map((key) => [key, shipmentContact[key]]))
          : null,
        shipmentUpdatedAt: fulfillmentEvents[0]?.createdAt ?? null,
        shippedAt: fulfillmentEvents.find(({ status, action }) => action === 'ON' && status === (invoice.shippingMethod === 'LOCAL'
          ? 'SHIPPED_TO_CHINA_CENTER' : 'SHIPPED_INTERNATIONAL'))?.createdAt ?? null,
      })),
    };
  }
}
