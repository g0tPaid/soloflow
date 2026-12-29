import { notifyTelegramInvoice, telegramInvoiceStatus, sendTelegramInvoiceManually } from '../telegram-notifications';
import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import { CreateInvoiceDto, CreatePaymentDto, UpdateInvoiceDto } from './dto/invoice.dto';

import { FulfillmentStatus, InvoiceStatus, PaymentMethod, Prisma, QuoteStatus, StockMovementType } from '@flowbooks/database';
import {
  DROPSHIPPING_PARTNER_INVOICE_FIELD,
  FULFILLMENT_STATUS_VALUES,
  fulfillmentPressEvents,
  fulfillmentRank,
  fulfillmentTrackingError,
  invoiceBalanceDue,
  invoiceListFilterCriteria,
  isInvoiceListFilter,
  isProvisionalInvoiceNumber,
  normalizeTrackingNumber,
  readStatusBeforeCancel,
  statusAfterOrderReopen,
  statusAfterPayment,
  toMoneyNumber,
} from '@flowbooks/shared';

import { normalizePagination } from '../common/pagination';
import { salesInvoiceWhere } from './sales-invoice-where';
import { warehouseNotificationStatus, sendWarehouseNotification } from './warehouse-notification';
import { qcNotificationStatus, sendQcNotification } from './qc-notification';

const fulfillmentEventsInclude = {
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
};

const invoiceDetailInclude = {
  items: { include: { product: true as const }, orderBy: { sortOrder: 'asc' as const } },
  customer: true,
  payments: { orderBy: { paidAt: 'asc' as const } },
  fulfillmentEvents: fulfillmentEventsInclude,
  _count: { select: { qcPhotos: true } },
};

/** List columns only. clientRequestId is omitted so a missing production column cannot 500 the page. */
const invoiceListSelect = {
  id: true,
  organizationId: true,
  customerId: true,
  vendorId: true,
  number: true,
  status: true,
  issueDate: true,
  dueDate: true,
  currency: true,
  subtotal: true,
  taxAmount: true,
  taxRate: true,
  inputTaxRate: true,
  inputTaxAmount: true,
  shipping: true,
  shippingCost: true,
  shippingCostCny: true,
  discount: true,
  total: true,
  amountPaid: true,
  totalCost: true,
  shippingMethod: true,
  shippingTerms: true,
  shippingFromCountry: true,
  shippingToCountry: true,
  fulfillmentStatus: true,
  qcApprovalState: true,
  qcApprovalReason: true,
  qcApprovalDecidedAt: true,
  localTrackingNumber: true,
  internationalTrackingNumber: true,
  notes: true,
  customFields: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, phone: true, email: true, isDropshipper: true, dropshipperNumber: true, dropshipperPrefix: true } },
} satisfies Prisma.InvoiceSelect;

const invoiceListSelectWithEvents = {
  ...invoiceListSelect,
  fulfillmentEvents: {
    select: { id: true, status: true, action: true, createdAt: true },
    ...fulfillmentEventsInclude,
  },
} satisfies Prisma.InvoiceSelect;

function invoiceReadInclude(ordered: boolean): Prisma.InvoiceInclude {
  if (!ordered) {
    return {
      customer: true,
      items: true,
      payments: true,
      fulfillmentEvents: true,
      _count: { select: { qcPhotos: true } },
    };
  }
  return {
    customer: true,
    items: { orderBy: { sortOrder: 'asc' } },
    payments: { orderBy: { paidAt: 'asc' } },
    fulfillmentEvents: fulfillmentEventsInclude,
    _count: { select: { qcPhotos: true } },
  };
}

const ORDER_CANCELLED_ACTION = 'invoice.order_cancelled';
const ORDER_REOPENED_ACTION = 'invoice.order_reopened';
const PAYMENT_VOIDED_ACTION = 'invoice.payment_voided';

import { InventoryService } from '../inventory/inventory.service';



@Injectable()

export class InvoicesService {

  constructor(
    private prisma: PrismaService,
    private inventoryService: InventoryService,
  ) {}



  warehouseNotificationStatus(orgId: string, userId: string, id: string) { return warehouseNotificationStatus(this.prisma, orgId, userId, id); }

  sendWarehouseNotification(orgId: string, userId: string, id: string, consent: unknown, phone: unknown) { return sendWarehouseNotification(this.prisma, orgId, userId, id, consent, phone); }

  qcNotificationStatus(orgId: string, userId: string, id: string) { return qcNotificationStatus(this.prisma, orgId, userId, id); }
  sendQcNotification(orgId: string, userId: string, id: string, consent: unknown, phone: unknown) { return sendQcNotification(this.prisma, orgId, userId, id, consent, phone); }

  async listStaffDropshippers(organizationId: string) {
    return this.prisma.customer.findMany({
      where: { organizationId, isDropshipper: true, isActive: true },
      select: { id: true, name: true, dropshipperNumber: true, dropshipperPrefix: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async listStaffDropshipperOrders(organizationId: string, customerId: string, page?: number, search?: string) {
    if (typeof customerId !== 'string' || !customerId.trim()) throw new BadRequestException('Select a dropshipper');
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, isDropshipper: true, isActive: true },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Dropshipper not found');
    const pageNum = Math.max(1, Math.min(1000000, Math.floor(Number(page) || 1)));
    const limit = 20;
    const q = typeof search === 'string' ? search.trim().slice(0, 160) : '';
    const contains = { contains: q, mode: 'insensitive' as const };
    const where: Prisma.InvoiceWhereInput = {
      organizationId, customerId: customer.id, vendorId: null,
      customer: { organizationId, isDropshipper: true, isActive: true },
      ...(q ? { OR: [
        { number: contains }, { partnerOrderNumber: contains }, { endRecipientName: contains },
        { endRecipientAddress: contains }, { internationalTrackingNumber: contains },
        { items: { some: { OR: [{ name: contains }, { description: contains }] } } },
      ] } : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where, skip: (pageNum - 1) * limit, take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true, number: true, issueDate: true, status: true, fulfillmentStatus: true,
          partnerOrderNumber: true, endRecipientName: true, endRecipientAddress: true,
          shipmentContact: true, shipmentCarrier: true, shipmentWeightKg: true,
          shippingMethod: true, shippingToCountry: true, localTrackingNumber: true, internationalTrackingNumber: true,
          currency: true, total: true, amountPaid: true,
          items: { orderBy: { sortOrder: 'asc' }, select: {
            id: true, name: true, description: true, quantity: true, imageUrl: true, unitPrice: true, amount: true,
            product: { select: { organizationId: true, imageUrl: true, sku: true } },
          } },
        },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return {
      data: data.map(order => ({ ...order, items: order.items.map(({ product, ...item }) => ({
        ...item, imageUrl: item.imageUrl || (product?.organizationId === organizationId ? product.imageUrl : null),
        sku: product?.organizationId === organizationId ? product.sku : null,
      })) })),
      pagination: { page: pageNum, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async findAll(
    organizationId: string,
    page?: number,
    limit?: number,
    fulfillmentStatus?: string,
    sort?: string,
    listFilter?: string,
    customerId?: string,
    dropshippingPartner = false,
  ) {

    const { page: pageNum, limit: limitNum, skip } = normalizePagination(page, limit);
    const where: Prisma.InvoiceWhereInput = salesInvoiceWhere(organizationId);
    if (dropshippingPartner) {
      where.customFields = { path: [DROPSHIPPING_PARTNER_INVOICE_FIELD], equals: true };
    }

    if (fulfillmentStatus === 'NONE') {
      where.fulfillmentStatus = null;
    } else if (fulfillmentStatus) {
      if (!(FULFILLMENT_STATUS_VALUES as readonly string[]).includes(fulfillmentStatus)) {
        throw new BadRequestException('Unknown fulfillment status');
      }
      where.fulfillmentStatus = fulfillmentStatus as FulfillmentStatus;
    }

    if (listFilter) {
      if (!isInvoiceListFilter(listFilter)) {
        throw new BadRequestException('Unknown invoice filter');
      }
      const criteria = invoiceListFilterCriteria(listFilter);
      if (criteria.paymentStatuses) {
        where.status = { in: [...criteria.paymentStatuses] as InvoiceStatus[] };
      } else if (criteria.excludePaymentStatuses?.length) {
        where.status = { notIn: [...criteria.excludePaymentStatuses] as InvoiceStatus[] };
      }
      if (criteria.fulfillmentStatuses) {
        where.fulfillmentStatus = { in: [...criteria.fulfillmentStatuses] };
      }
    }

    const customer = customerId?.trim();
    if (customer) where.customerId = customer;

    if (sort && sort !== 'newest' && sort !== 'fulfillment') {
      throw new BadRequestException('Unknown invoice sort');
    }

    const orderBy: Prisma.InvoiceOrderByWithRelationInput[] =
      sort === 'fulfillment'
        ? [{ fulfillmentStatus: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }]
        : [{ createdAt: 'desc' }];

    const [data, total] = await Promise.all([
      this.loadInvoiceList(where, skip, limitNum, orderBy),
      this.prisma.invoice.count({ where }),
    ]);

    return {

      data,

      pagination: {

        page: pageNum,

        limit: limitNum,

        total,

        totalPages: Math.ceil(total / limitNum),

      },

    };

  }



  /** Explicit correction: preserve payment rows and return internal wallet credits; no external refund is initiated. */
  async markAsUnpaid(organizationId: string, id: string, expectedPaid: unknown, userId?: string) {
    if (typeof expectedPaid !== 'number' || !Number.isFinite(expectedPaid) || expectedPaid < 0) {
      throw new BadRequestException('Confirm the current paid amount before marking unpaid.');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, organizationId, customerId: { not: null }, vendorId: null },
        include: invoiceDetailInclude,
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.CANCELLED) {
        throw new BadRequestException('A cancelled or void invoice cannot be marked unpaid.');
      }
      const paid = this.ledgerPaid(invoice);
      if (Math.abs(paid - expectedPaid) > 0.005) {
        throw new BadRequestException('The recorded payments changed. Refresh the invoice and try again.');
      }
      if (invoice.status !== InvoiceStatus.PAID && invoice.status !== InvoiceStatus.PARTIAL && paid <= 0.005) {
        return { invoice, previousStatus: invoice.status };
      }
      const active = invoice.payments.filter(payment => !payment.voidedAt);
      const walletPayments = active.filter(payment => payment.method === PaymentMethod.WALLET);
      if (walletPayments.length) {
        await this.requireWalletPaymentAdmin(tx, organizationId, userId);
        for (const payment of walletPayments) await this.refundWalletPayment(tx, invoice, payment);
      }
      const corrected = await tx.invoice.update({
        where: { id },
        data: { amountPaid: 0, status: InvoiceStatus.SENT },
        include: invoiceDetailInclude,
      });
      await tx.payment.updateMany({
        where: { invoiceId: id, organizationId, voidedAt: null },
        data: { voidedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          organizationId, action: 'invoice.marked_unpaid', entityType: 'invoice', entityId: id,
          metadata: {
            previousStatus: invoice.status, nextStatus: InvoiceStatus.SENT,
            previousAmountPaid: paid, nextAmountPaid: 0,
            voidedPaymentIds: active.map(payment => payment.id),
          },
        },
      });
      return { invoice: await tx.invoice.findFirstOrThrow({
        where: { id: corrected.id, organizationId }, include: invoiceDetailInclude,
      }), previousStatus: invoice.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.previousStatus !== result.invoice.status) {
      await this.syncSaleStock(organizationId, result.previousStatus, result.invoice);
    }
    return result.invoice;
  }

  telegramInvoiceStatus(orgId:string,userId:string,id:string){return telegramInvoiceStatus(this.prisma,orgId,userId,id);}
  sendTelegramInvoice(orgId:string,userId:string,id:string){return sendTelegramInvoiceManually(this.prisma,orgId,userId,id);}

  async markAsSent(organizationId: string, id: string) {
    // Atomic, tenant-scoped transition; never overwrite paid or cancelled invoices.
    const result = await this.prisma.invoice.updateMany({
      where: {
        id, organizationId, status: InvoiceStatus.DRAFT,
        customerId: { not: null }, vendorId: null,
        amountPaid: 0, payments: { none: { voidedAt: null } },
      },
      data: { status: InvoiceStatus.SENT },
    });
    if (!result.count) {
      const invoice = await this.prisma.invoice.findFirst({
        where: { id, organizationId, customerId: { not: null }, vendorId: null },
        select: { status: true },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status !== InvoiceStatus.SENT) {
        throw new BadRequestException('Only an unpaid draft customer invoice can be marked as sent.');
      }
    }
    await notifyTelegramInvoice(this.prisma,organizationId,id,'invoice');
    return { status: InvoiceStatus.SENT };
  }

  async deleteInvoice(organizationId: string, id: string) {
    const result = await this.prisma.invoice.deleteMany({
      where: {
        id,
        organizationId,
        status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.SENT, InvoiceStatus.VIEWED, InvoiceStatus.OVERDUE] },
        amountPaid: 0,
        fulfillmentStatus: null,
        localTrackingNumber: null,
        internationalTrackingNumber: null,
        payments: { none: {} },
        fulfillmentEvents: { none: {} },
      },
    });
    if (!result.count) {
      throw new BadRequestException('Only unpaid invoices without payment or fulfillment history can be deleted.');
    }
    return { deleted: true };
  }

  async findOne(organizationId: string, id: string) {
    const invoice = await this.readInvoice(organizationId, id);
    if (!invoice) throw new NotFoundException('Invoice not found');
    return this.attachProducts(invoice);
  }

  private loadInvoiceList(
    where: Prisma.InvoiceWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.InvoiceOrderByWithRelationInput[],
  ) {
    const query = (withEvents: boolean) =>
      this.prisma.invoice.findMany({
        where,
        skip,
        take,
        orderBy,
        select: {
          ...(withEvents ? invoiceListSelectWithEvents : invoiceListSelect),
          // The customer detail screen needs shipment and line-item information.
          // The general invoice list gets only a bounded product preview.
          _count: { select: { items: true, qcPhotos: true } },
          ...(typeof where.customerId === 'string' ? {
            partnerOrderNumber: true,
            endRecipientName: true,
            endRecipientAddress: true,
            shipmentContact: true,
            items: {
              orderBy: { sortOrder: 'asc' as const },
              select: {
                id: true, name: true, description: true, imageUrl: true,
                quantity: true, unitPrice: true, amount: true, taxRate: true,
                product: { select: { imageUrl: true } },
              },
            },
          } as const : {
            partnerOrderNumber: true,
            endRecipientName: true,
            endRecipientAddress: true,
            shipmentContact: true,
            // A bounded preview is separate from complete invoice items, so it
            // cannot overwrite a full invoice in the offline cache.
            items: {
              take: 2,
              orderBy: { sortOrder: 'asc' as const },
              select: {
                id: true, name: true, description: true, imageUrl: true,
                quantity: true, unitPrice: true, amount: true, taxRate: true,
                product: { select: { imageUrl: true } },
              },
            },
          } as const),
        },
      });

    return this.withSchemaRepair(
      () => query(true),
      () => query(false),
    ).then(rows => rows.map(row => {
      const { _count, items: rawItems, ...invoice } = row;
      // Photos are stored inline and copied onto each line. Send one copy, not two:
      // the product photo is only a fallback for lines without their own.
      const items = rawItems?.map((item) =>
        item.imageUrl && item.product ? { ...item, product: { ...item.product, imageUrl: null } } : item,
      );
      if (typeof where.customerId === 'string') return { ...invoice, items, qcPhotoCount: _count.qcPhotos };
      return {
        ...invoice,
        productPreview: items ?? [],
        productCount: _count?.items ?? items?.length ?? 0,
        qcPhotoCount: _count.qcPhotos,
      };
    }));
  }

  private readInvoice(organizationId: string, id: string) {
    const where = { id, organizationId };
    const query = (ordered: boolean) =>
      this.prisma.invoice.findFirst({
        where,
        include: invoiceReadInclude(ordered),
      });

    return this.withSchemaRepair(
      () => query(true),
      () => query(false),
    );
  }

  /**
   * Run the primary query, repair schema and retry, then use the fallback query.
   * List fallback drops fulfillmentEvents. Detail fallback drops orderBy.
   */
  private async withSchemaRepair<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
    try {
      return await primary();
    } catch {
      await this.tryRepairSchema();
      try {
        return await primary();
      } catch {
        return fallback();
      }
    }
  }

  private async tryRepairSchema() {
    if (typeof this.prisma.ensureRequiredSchema !== 'function') return;
    await this.prisma.ensureRequiredSchema();
  }

  private async attachProducts<T extends { items: Array<{ productId: string | null }> }>(invoice: T) {
    const productIds = [
      ...new Set(invoice.items.map((item) => item.productId).filter((id): id is string => !!id)),
    ];
    const products =
      productIds.length > 0
        ? await this.prisma.product.findMany({ where: { id: { in: productIds } } })
        : [];
    const byId = new Map(products.map((product) => [product.id, product]));
    return {
      ...invoice,
      items: invoice.items.map((item) => ({
        ...item,
        product: item.productId ? (byId.get(item.productId) ?? null) : null,
      })),
    };
  }

  async getNextNumber(organizationId: string) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const prefix = settings?.invoicePrefix || 'INV';
    const next = settings?.invoiceNextNum || 1;
    return { number: `${prefix}-${String(next).padStart(5, '0')}` };
  }

  private async assertUniqueNumber(organizationId: string, number: string, excludeId?: string) {
    const trimmed = number.trim();
    if (!trimmed) throw new BadRequestException('Invoice number is required');
    const existing = await this.prisma.invoice.findFirst({
      where: {
        organizationId,
        number: trimmed,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
    if (existing) {
      throw new BadRequestException(`Invoice number "${trimmed}" is already in use`);
    }
    return trimmed;
  }

  private findByClientRequestId(organizationId: string, clientRequestId: string) {
    return this.prisma.invoice.findFirst({
      where: { organizationId, clientRequestId },
      include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
    });
  }

  async create(organizationId: string, dto: CreateInvoiceDto) {
    const clientRequestId = dto.clientRequestId?.trim() || null;
    const tracking = dto.dropshippingPartner ? normalizeTrackingNumber(dto.shipmentTrackingCode) : null;
    const initialFulfillment = dto.shippingMethod === 'LOCAL'
      ? FulfillmentStatus.SHIPPED_TO_CHINA_CENTER : FulfillmentStatus.SHIPPED_INTERNATIONAL;
    if (clientRequestId) {
      const replay = await this.findByClientRequestId(organizationId, clientRequestId);
      if (replay) { await notifyTelegramInvoice(this.prisma,organizationId,replay.id,'invoice'); return replay; }
    }

    const settings = await this.prisma.organizationSettings.findUnique({

      where: { organizationId },

    });

    const requestedNumber = dto.number?.trim();
    const number =
      requestedNumber && !isProvisionalInvoiceNumber(requestedNumber)
        ? await this.assertUniqueNumber(organizationId, requestedNumber)
        : `${settings?.invoicePrefix || 'INV'}-${String(settings?.invoiceNextNum || 1).padStart(5, '0')}`;



    const { subtotal, shipping, taxAmount, taxRate, total } = this.calculateTotals(
      dto.items,
      dto.discount || 0,
      dto.shipping || 0,
      dto.taxRate || 0,
    );

    const productIds = [
      ...new Set(dto.items.map((item) => item.productId).filter((id): id is string => !!id)),
    ];
    const productImages = new Map<string, string | null>();
    if (productIds.length > 0) {
      const products = await this.prisma.product.findMany({
        where: { organizationId, id: { in: productIds } },
        select: { id: true, imageUrl: true },
      });
      for (const product of products) {
        productImages.set(product.id, product.imageUrl);
      }
    }



    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.create({
          data: {
            organizationId,
            customerId: dto.customerId,
            clientRequestId,
            number,
            status: InvoiceStatus.SENT,
            amountPaid: 0,
            issueDate: dto.issueDate ? new Date(dto.issueDate) : new Date(),
            dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
            currency: dto.currency || settings?.currency || 'INR',
            notes: dto.notes,
            ...(dto.dropshippingPartner ? { customFields: { [DROPSHIPPING_PARTNER_INVOICE_FIELD]: true } } : {}),
            discount: dto.discount || 0,
            shipping,
            shippingMethod: dto.shippingMethod ?? null,
            shippingTerms: dto.shippingTerms ?? null,
            shippingFromCountry: dto.shippingFromCountry?.trim() || null,
            shippingToCountry: dto.shippingToCountry?.trim() || null,
            partnerOrderNumber: dto.partnerOrderNumber?.trim() || null,
            endRecipientName: dto.endRecipientName?.trim() || null,
            endRecipientAddress: dto.endRecipientAddress?.trim() || null,
            shipmentCarrier: dto.shipmentCarrier?.trim() || null,
            shipmentWeightKg: dto.shipmentWeightKg ?? null,
            ...(dto.shipmentContact ? { shipmentContact: { ...dto.shipmentContact } } : {}),
            ...(tracking ? {
              fulfillmentStatus: initialFulfillment,
              ...(dto.shippingMethod === 'LOCAL' ? { localTrackingNumber: tracking } : { internationalTrackingNumber: tracking }),
              fulfillmentEvents: { create: { organizationId, status: initialFulfillment, action: 'ON' } },
            } : {}),
            subtotal,
            taxRate,
            taxAmount,
            total,
            items: {
              create: dto.items.map((item, index) => {
                const name = item.name?.trim() || null;
                const description = item.description?.trim() || name || 'Item';

                return {
                  productId: item.productId || null,
                  name,
                  description,
                  imageUrl:
                    item.imageUrl ||
                    (item.productId ? productImages.get(item.productId) ?? null : null),
                  quantity: item.quantity,
                  unitPrice: item.unitPrice,
                  taxRate: 0,
                  amount: item.quantity * item.unitPrice,
                  sortOrder: index,
                };
              }),
            },
          },
          include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
        });



      await tx.organizationSettings.upsert({
        where: { organizationId },
        create: {
          organizationId,
          currency: dto.currency || 'INR',
          invoiceNextNum: 2,
        },
        update: {
          invoiceNextNum: (settings?.invoiceNextNum || 1) + 1,
        },
      });

      return invoice;
      });
      await notifyTelegramInvoice(this.prisma,organizationId,created.id,'invoice');
      return created;
    } catch (error) {
      if (clientRequestId) {
        const replay = await this.findByClientRequestId(organizationId, clientRequestId);
        if (replay) return replay;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (clientRequestId && isUniqueTarget(error, 'clientRequestId')) {
        throw new BadRequestException('Invoice sync is already in progress. Retry in a moment.');
      }
      throw new BadRequestException(
        message.includes('Unique constraint')
          ? 'Invoice number already exists. Use a different number.'
          : `Could not create invoice: ${message}`,
      );
    }
  }



  private validateQcPhotos(photos: string[]) {
    if (!Array.isArray(photos) || photos.length < 1 || photos.length > 25 ||
        photos.some(photo => typeof photo !== 'string' || photo.length > 550_000 ||
          !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo) ||
          !Buffer.from(photo.slice('data:image/jpeg;base64,'.length), 'base64').subarray(0, 3).equals(Buffer.from([255, 216, 255])))) {
      throw new BadRequestException('Choose up to 25 valid QC images per upload.');
    }
  }


  // Called under an invoice row lock. Persist the rows directly and verify the
  // committed transaction's photo count; do not rely on a generic invoice PATCH.
  private async persistQcPhotos(tx: Prisma.TransactionClient, id: string, photos: string[]) {
    const unique = [...new Set(photos)];
    const duplicates = await tx.invoiceQcPhoto.findMany({ where: { invoiceId: id, dataUrl: { in: unique } }, select: { dataUrl: true } });
    const known = new Set(duplicates.map(row => row.dataUrl));
    const fresh = unique.filter(photo => !known.has(photo));
    const existing = await tx.invoiceQcPhoto.aggregate({ where: { invoiceId: id }, _count: { _all: true }, _max: { position: true } });
    if (existing._count._all + fresh.length > 100) throw new BadRequestException('An invoice can have up to 100 QC photos. ' + Math.max(0, 100 - existing._count._all) + ' slots remain.');
    const start = (existing._max.position ?? -1) + 1;
    if (fresh.length) {
      const created = await tx.invoiceQcPhoto.createMany({ data: fresh.map((dataUrl, position) => ({ invoiceId: id, dataUrl, position: start + position })) });
      if (created.count !== fresh.length) throw new BadRequestException('QC photos could not be saved. Please retry.');
    }
    const count = await tx.invoiceQcPhoto.count({ where: { invoiceId: id } });
    if (count !== existing._count._all + fresh.length || count < unique.length) throw new BadRequestException('QC photo storage could not be confirmed. Please retry.');
    return { count, added: fresh.length };
  }

  async removeShipmentPhoto(organizationId: string, id: string) {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRawUnsafe('SELECT id FROM invoices WHERE id = $1 AND "organizationId" = $2 FOR UPDATE', id, organizationId);
      const invoice = await tx.invoice.findFirst({where:{id,organizationId,vendorId:null,customerId:{not:null}},select:{id:true,status:true,shipmentWeightKg:true}});
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status===InvoiceStatus.CANCELLED || invoice.status===InvoiceStatus.VOID || invoice.status===InvoiceStatus.DRAFT) throw new BadRequestException('Choose an active customer invoice.');
      await tx.invoicePackagePhoto.deleteMany({where:{invoiceId:id,invoice:{organizationId,vendorId:null,customerId:{not:null}}}});
      await tx.invoice.update({where:{id},data:{updatedAt:new Date()}});
      return {removed:true,photo:null,weight:invoice.shipmentWeightKg};
    });
  }

  async getShipmentPhoto(organizationId: string, id: string) {
    const invoice = await this.prisma.invoice.findFirst({where:{id,organizationId,vendorId:null,customerId:{not:null}},select:{packagePhoto:{select:{dataUrl:true}},shipmentWeightKg:true}});
    if (!invoice) throw new NotFoundException('Invoice not found');
    return {photo:invoice.packagePhoto?.dataUrl??null,weight:invoice.shipmentWeightKg};
  }

  async saveShipmentPhoto(organizationId: string, id: string, body: unknown) {
    if (!body || typeof body !== 'object') throw new BadRequestException('Choose a shipment photo.');
    const {photo}=body as {photo?:unknown};
    if (typeof photo !== 'string' || photo.length>550000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo) || !Buffer.from(photo.slice('data:image/jpeg;base64,'.length),'base64').subarray(0,3).equals(Buffer.from([255,216,255]))) throw new BadRequestException('Choose a valid shipment photo.');
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRawUnsafe('SELECT id FROM invoices WHERE id = $1 AND "organizationId" = $2 FOR UPDATE',id,organizationId);
      const invoice=await tx.invoice.findFirst({where:{id,organizationId,vendorId:null,customerId:{not:null}},select:{id:true,status:true}});
      if(!invoice)throw new NotFoundException('Invoice not found');
      if(invoice.status===InvoiceStatus.CANCELLED||invoice.status===InvoiceStatus.VOID||invoice.status===InvoiceStatus.DRAFT)throw new BadRequestException('Choose an active customer invoice.');
      // A shipment photo is evidence only, not a payment or fulfillment action.
      const saved=await tx.invoice.update({where:{id},data:{updatedAt:new Date(),packagePhoto:{upsert:{create:{dataUrl:photo},update:{dataUrl:photo}}}},select:{packagePhoto:{select:{dataUrl:true}},shipmentWeightKg:true}});
      if(saved.packagePhoto?.dataUrl!==photo)throw new BadRequestException('Shipment photo could not be saved.');
      return {saved:true,photo:saved.packagePhoto.dataUrl,weight:saved.shipmentWeightKg};
    });
  }

  async listQcPhotos(organizationId: string, id: string, page: unknown) {
    const index = typeof page === 'string' && /^\d{1,3}$/.test(page) ? Math.max(1, Number(page)) : 1;
    const invoice = await this.prisma.invoice.findFirst({ where: { id, organizationId, vendorId: null, customerId: { not: null } }, select: { id: true, _count: { select: { qcPhotos: true } } } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    const photos = await this.prisma.invoiceQcPhoto.findMany({
      where: { invoiceId: id, invoice: { organizationId, vendorId: null, customerId: { not: null } } },
      orderBy: [{ position: 'asc' }, { id: 'asc' }], skip: (index - 1) * 12, take: 12,
      select: { id: true, dataUrl: true },
    });
    return { photos, qcPhotoCount: invoice._count.qcPhotos };
  }

  async editQcPhotos(organizationId: string, id: string, body: unknown, userId: string) {
    if (!body || typeof body !== 'object') throw new BadRequestException('Invalid QC photo changes.');
    const { removeIds, photos } = body as {removeIds?: unknown; photos?: unknown};
    if (!Array.isArray(removeIds) || removeIds.length > 100 || removeIds.some(x => typeof x !== 'string' || !/^[a-z0-9]{20,40}$/.test(x)) || !Array.isArray(photos) || (!removeIds.length && !photos.length)) throw new BadRequestException('Invalid QC photo changes.');
    if (photos.length) this.validateQcPhotos(photos);
    const ids = [...new Set<string>(removeIds)];
    return this.prisma.$transaction(async tx => {
      await tx.$queryRawUnsafe('SELECT id FROM invoices WHERE id = $1 AND "organizationId" = $2 FOR UPDATE', id, organizationId);
      const current = await tx.invoice.findFirst({ where: { id, organizationId, vendorId: null, customerId: { not: null } }, select: { id: true, status: true, fulfillmentStatus: true, qcApprovalState: true } });
      if (!current) throw new NotFoundException('Invoice not found');
      if (current.status === InvoiceStatus.CANCELLED || current.status === InvoiceStatus.VOID) throw new BadRequestException('QC changes require an active invoice.');
      const removed = ids.length ? await tx.invoiceQcPhoto.deleteMany({ where: { id: { in: ids }, invoiceId: id, invoice: { organizationId } } }) : {count:0};
      const saved = photos.length ? await this.persistQcPhotos(tx, id, photos) : {count:await tx.invoiceQcPhoto.count({where:{invoiceId:id}}),added:0};
      const data: Prisma.InvoiceUpdateInput = { updatedAt: new Date() };
      if ((removed.count || saved.added) && current.qcApprovalState && fulfillmentRank(current.fulfillmentStatus) <= fulfillmentRank('QC_COMPLETED')) {
        data.qcApprovalState = 'PENDING';
        data.qcApprovalRevision = randomUUID();
        data.qcApprovalReason = null;
        data.qcApprovalDecidedAt = null;
      }
      const updated = await tx.invoice.update({ where: { id }, data, select: { _count: { select: { qcPhotos: true } } } });
      if (updated._count.qcPhotos !== saved.count) throw new BadRequestException('QC photo count could not be confirmed.');
      if (removed.count) await tx.auditLog.create({ data: { organizationId, action: 'invoice.qc_photos_removed', entityType: 'invoice', entityId: id, metadata: { photoIds: ids, removedCount: removed.count, userId, remainingPhotos: saved.count } } });
      return { saved: true, qcPhotoCount: saved.count, added: saved.added, removed: removed.count };
    }, { timeout: 30000 });
  }

  async uploadQcPhotos(organizationId: string, id: string, photos: unknown) {
    if (!Array.isArray(photos)) throw new BadRequestException('Select QC photos to upload.');
    this.validateQcPhotos(photos);
    return this.prisma.$transaction(async tx => {
      await tx.$queryRawUnsafe('SELECT id FROM invoices WHERE id = $1 AND "organizationId" = $2 FOR UPDATE', id, organizationId);
      const current = await tx.invoice.findFirst({ where: { id, organizationId }, select: { vendorId: true, customerId: true, status: true, fulfillmentStatus: true, qcApprovalState: true } });
      if (!current || current.vendorId || !current.customerId || current.status === InvoiceStatus.CANCELLED || current.status === InvoiceStatus.VOID) throw new BadRequestException('QC upload requires an active customer invoice.');
      const saved = await this.persistQcPhotos(tx, id, photos);
      const data: Prisma.InvoiceUpdateInput = { updatedAt: new Date() };
      if (saved.added && current.qcApprovalState && fulfillmentRank(current.fulfillmentStatus) <= fulfillmentRank('QC_COMPLETED')) {
        data.qcApprovalState = 'PENDING';
        data.qcApprovalRevision = randomUUID();
        data.qcApprovalReason = null;
        data.qcApprovalDecidedAt = null;
      }
      const invoice = await tx.invoice.update({ where: { id }, data, include: invoiceDetailInclude });
      if (invoice._count.qcPhotos !== saved.count) throw new BadRequestException('QC photo count could not be confirmed.');
      return { ...invoice, qcPhotoCount: saved.count, qcUploadSaved: true, qcPhotosAdded: saved.added };
    }, { timeout: 30000 });
  }

  async update(organizationId: string, id: string, dto: UpdateInvoiceDto, userId?: string) {

    // Legacy clients can use the same verified storage path.
    if (dto.qcPhotos !== undefined && Object.entries(dto).every(([key, value]) => key === 'qcPhotos' || value === undefined)) {
      return this.uploadQcPhotos(organizationId, id, dto.qcPhotos);
    }
    const existing = await this.findOne(organizationId, id);

    // An issue-date correction is independent of payments, totals, and fulfillment.
    const issueDate = dto.issueDate === undefined ? undefined : new Date(dto.issueDate);
    if (issueDate !== undefined && (
      typeof dto.issueDate !== 'string' || !Number.isFinite(issueDate.getTime()) ||
      issueDate.toISOString().slice(0, 10) !== dto.issueDate
    )) {
      throw new BadRequestException('Enter a valid invoice date in YYYY-MM-DD format.');
    }
    if (issueDate !== undefined && Object.entries(dto).every(([key, value]) => key === 'issueDate' || value === undefined)) {
      return this.prisma.invoice.update({
        where: { id },
        data: { issueDate },
        include: invoiceDetailInclude,
      });
    }

    const discount = dto.discount !== undefined ? dto.discount : Number(existing.discount);

    const shipping = dto.shipping !== undefined ? dto.shipping : Number(existing.shipping);

    const taxRate =
      dto.taxRate !== undefined ? dto.taxRate : Number(existing.taxRate ?? 0);

    const lineItemsForTotals = dto.items?.length
      ? dto.items.map((item) => ({
          quantity: item.quantity,
          unitPrice: item.unitPrice,
        }))
      : existing.items.map((item) => ({
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
        }));

    const { subtotal, taxAmount, total } = this.calculateTotals(
      lineItemsForTotals,
      discount,
      shipping,
      taxRate,
    );

    const alreadyPaid = this.ledgerPaid(existing);
    if (alreadyPaid > total + 0.005) {
      throw new BadRequestException(
        'Invoice total cannot be less than the amount already paid. If a recorded payment was incorrect, use Edit receipt → Edit payment first. Otherwise retain the actual payment and handle any overpayment separately.',
      );
    }

    const nextStatusFromLedger =
      alreadyPaid > 0.005 ? statusAfterPayment(total, alreadyPaid) : null;
    const markingPaid =
      dto.status === InvoiceStatus.PAID && existing.status !== InvoiceStatus.PAID;
    const livePayments = (existing.payments ?? []).filter((payment) => !payment.voidedAt);
    if (livePayments.some(payment => payment.method === PaymentMethod.WALLET) && ((dto.currency && dto.currency.trim().toUpperCase() !== existing.currency) || dto.status === InvoiceStatus.VOID)) {
      throw new BadRequestException('Remove wallet payments before changing invoice currency or voiding this invoice.');
    }
    const statusFightsLedger =
      Boolean(dto.status) &&
      dto.status !== existing.status &&
      dto.status !== InvoiceStatus.PAID &&
      dto.status !== InvoiceStatus.CANCELLED &&
      dto.status !== InvoiceStatus.VOID &&
      (livePayments.length > 0 || alreadyPaid > 0.005) &&
      dto.status !== nextStatusFromLedger;

    const updateData: Prisma.InvoiceUpdateInput = {
      subtotal,
      taxRate,
      taxAmount,
      total,
    };

    if (!markingPaid && Math.abs(alreadyPaid - toMoneyNumber(existing.amountPaid)) > 0.005) {
      updateData.amountPaid = alreadyPaid;
    }

    if (statusFightsLedger) {
      throw new BadRequestException(
        'Payments are still on this invoice. Remove the mistaken payment instead of changing the status.',
      );
    }

    if (dto.status && !markingPaid) {
      updateData.status = dto.status === existing.status && nextStatusFromLedger && existing.status !== InvoiceStatus.CANCELLED && existing.status !== InvoiceStatus.VOID ? nextStatusFromLedger : dto.status as InvoiceStatus;
    } else if (!dto.status && nextStatusFromLedger) {
      updateData.status = nextStatusFromLedger;
    }

    if (typeof dto.dropshippingPartner === 'boolean') {
      const customFields = existing.customFields;
      const current = customFields && typeof customFields === 'object' && !Array.isArray(customFields)
        ? customFields as Prisma.InputJsonObject
        : {};
      updateData.customFields = {
        ...current,
        [DROPSHIPPING_PARTNER_INVOICE_FIELD]: dto.dropshippingPartner,
      };
    }
    for (const field of ['partnerOrderNumber', 'endRecipientName', 'endRecipientAddress', 'shipmentCarrier'] as const) {
      if (dto[field] !== undefined) updateData[field] = dto[field]?.trim() || null;
    }

    if (dto.shipmentContact) updateData.shipmentContact = { ...dto.shipmentContact };
    if (dto.shipmentWeightKg !== undefined) updateData.shipmentWeightKg = dto.shipmentWeightKg;

    if (dto.currency) updateData.currency = dto.currency.trim().toUpperCase();

    if (issueDate !== undefined) updateData.issueDate = issueDate;

    if (dto.dueDate !== undefined) updateData.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;

    if (dto.notes !== undefined) updateData.notes = dto.notes;

    if (dto.discount !== undefined) updateData.discount = dto.discount;

    if (dto.shipping !== undefined) updateData.shipping = dto.shipping;

    if (dto.taxRate !== undefined) updateData.taxRate = dto.taxRate;

    if (dto.shippingMethod !== undefined) updateData.shippingMethod = dto.shippingMethod;

    if (dto.shippingTerms !== undefined) updateData.shippingTerms = dto.shippingTerms;

    if (dto.shippingFromCountry !== undefined) {
      updateData.shippingFromCountry = dto.shippingFromCountry?.trim() || null;
    }

    if (dto.shippingToCountry !== undefined) {
      updateData.shippingToCountry = dto.shippingToCountry?.trim() || null;
    }

    const nextFulfillmentStatus =
      dto.fulfillmentStatus !== undefined ? dto.fulfillmentStatus : existing.fulfillmentStatus;
    const trackingError = fulfillmentTrackingError({
      status: nextFulfillmentStatus,
      localTrackingNumber: dto.localTrackingNumber,
      internationalTrackingNumber: dto.internationalTrackingNumber,
    });
    if (trackingError) throw new BadRequestException(trackingError);

    const approvalRequired = Boolean(existing.qcApprovalState) || dto.requireQcApproval === true;
    const qcRank = fulfillmentRank('QC_COMPLETED');
    const beforeShipment = fulfillmentRank(existing.fulfillmentStatus) <= qcRank;
    if (dto.requireQcApproval !== undefined && dto.fulfillmentStatus !== 'QC_COMPLETED') {
      throw new BadRequestException('Request approval when completing QC.');
    }
    if (dto.requireQcApproval === true && (!beforeShipment || existing.status !== InvoiceStatus.PAID || invoiceBalanceDue(existing) > 0.005)) {
      throw new BadRequestException('QC approval requires a paid order that has not shipped.');
    }
    if (approvalRequired && beforeShipment) {
      const advancing = fulfillmentRank(nextFulfillmentStatus) > qcRank;
      if (advancing && (existing.qcApprovalState !== 'APPROVED' || dto.items?.length || dto.qcPhotos !== undefined)) {
        throw new BadRequestException('Customer QC approval required before shipment.');
      }
      const reset = dto.fulfillmentStatus === 'QC_COMPLETED' || (dto.fulfillmentStatus !== undefined && fulfillmentRank(dto.fulfillmentStatus) < qcRank) || dto.items?.length;
      if (reset) {
        if (dto.fulfillmentStatus === 'QC_COMPLETED' && !dto.qcPhotos?.length && !(await this.prisma.invoiceQcPhoto.count({ where: { invoiceId: id } }))) {
          throw new BadRequestException('Upload QC photos before requesting customer approval.');
        }
        updateData.qcApprovalState = 'PENDING';
        updateData.qcApprovalRevision = randomUUID();
        updateData.qcApprovalReason = null;
        updateData.qcApprovalDecidedAt = null;
      }
      if (dto.items?.length && (dto.fulfillmentStatus !== 'QC_COMPLETED' || !dto.qcPhotos?.length)) {
        throw new BadRequestException('For an approval-required order, update products together with a new QC photo set.');
      }
    }
    if (existing.qcApprovalState && !beforeShipment && (dto.qcPhotos !== undefined || dto.requireQcApproval === true || dto.fulfillmentStatus === 'QC_COMPLETED')) {
      throw new BadRequestException('An already shipped order cannot request a new QC approval.');
    }
    if (dto.packagePhoto !== undefined) {
      const photo = dto.packagePhoto;
      if (dto.fulfillmentStatus !== 'SHIPPED_INTERNATIONAL' || existing.vendorId || !existing.customerId ||
          existing.status !== InvoiceStatus.PAID || invoiceBalanceDue(existing) > 0.005 ||
          typeof dto.shipmentWeightKg !== 'number' || !Number.isFinite(dto.shipmentWeightKg) || dto.shipmentWeightKg <= 0 || dto.shipmentWeightKg > 9999999 ||
          typeof photo !== 'string' || photo.length > 550000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo) ||
          !Buffer.from(photo.slice('data:image/jpeg;base64,'.length),'base64').subarray(0,3).equals(Buffer.from([255,216,255]))) {
        throw new BadRequestException('Choose a valid package photo and positive weight when marking international shipping.');
      }
      if (fulfillmentRank(existing.fulfillmentStatus) > fulfillmentRank('SHIPPED_INTERNATIONAL')) throw new BadRequestException('This order has already been delivered.');
      updateData.packagePhoto = {upsert:{create:{dataUrl:photo},update:{dataUrl:photo}}};
    }

    if (dto.qcPhotos !== undefined) {
      if (dto.fulfillmentStatus !== 'QC_COMPLETED') throw new BadRequestException('Upload photos separately or when completing QC.');
      this.validateQcPhotos(dto.qcPhotos);
    }

    const saveInvoice = () => {
      if (dto.qcPhotos === undefined) return this.prisma.invoice.update({ where: { id }, data: updateData, include: invoiceDetailInclude });
      return this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
        const current = await tx.invoice.findFirst({ where: { id, organizationId }, select: { vendorId: true, customerId: true, status: true, fulfillmentStatus: true } });
        if (!current || current.vendorId || !current.customerId || current.status === InvoiceStatus.CANCELLED || current.status === InvoiceStatus.VOID || fulfillmentRank(current.fulfillmentStatus) > fulfillmentRank('QC_COMPLETED')) throw new BadRequestException('Upload photos separately without changing the current order stage.');
        const saved = await this.persistQcPhotos(tx, id, dto.qcPhotos!);
        const invoice = await tx.invoice.update({ where: { id }, data: updateData, include: invoiceDetailInclude });
        if (invoice._count.qcPhotos !== saved.count) throw new BadRequestException('QC photo count could not be confirmed.');
        return invoice;
      }, { timeout: 30000 });
    };

    if (dto.fulfillmentStatus !== undefined) {
      updateData.fulfillmentStatus = dto.fulfillmentStatus;
      const presses = fulfillmentPressEvents(existing.fulfillmentStatus, dto.fulfillmentStatus);
      if (presses.length > 0) {
        updateData.fulfillmentEvents = {
          create: presses.map((press) => ({
            organization: { connect: { id: organizationId } },
            status: press.status,
            action: press.action,
          })),
        };
      }
    }
    if (dto.localTrackingNumber !== undefined) {
      updateData.localTrackingNumber = normalizeTrackingNumber(dto.localTrackingNumber);
    }
    if (dto.internationalTrackingNumber !== undefined) {
      updateData.internationalTrackingNumber = normalizeTrackingNumber(dto.internationalTrackingNumber);
    }

    if (dto.number !== undefined) {
      updateData.number = await this.assertUniqueNumber(organizationId, dto.number, id);
    }

    if (dto.items?.length) {
      const productIds = [
        ...new Set(dto.items.map((item) => item.productId).filter((pid): pid is string => !!pid)),
      ];
      const productImages = new Map<string, string | null>();
      if (productIds.length > 0) {
        const products = await this.prisma.product.findMany({
          where: { organizationId, id: { in: productIds } },
          select: { id: true, imageUrl: true },
        });
        for (const product of products) {
          productImages.set(product.id, product.imageUrl);
        }
      }

      updateData.items = {
        deleteMany: {},
        create: dto.items.map((item, index) => {
          const name = item.name?.trim() || null;
          const description = item.description?.trim() || name || 'Item';

          return {
            productId: item.productId || null,
            name,
            description,
            imageUrl:
              item.imageUrl ||
              (item.productId ? productImages.get(item.productId) ?? null : null),
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRate: 0,
            amount: item.quantity * item.unitPrice,
            sortOrder: index,
          };
        }),
      };
    }



    const crossedWarehouse = dto.fulfillmentStatus !== undefined && fulfillmentRank(existing.fulfillmentStatus) < fulfillmentRank('WAREHOUSE_RECEIVED') && fulfillmentRank(dto.fulfillmentStatus) >= fulfillmentRank('WAREHOUSE_RECEIVED') && fulfillmentRank(dto.fulfillmentStatus) <= fulfillmentRank('QC_COMPLETED');
    const notifyTelegram = async () => {
      if(crossedWarehouse) await notifyTelegramInvoice(this.prisma,organizationId,id,'warehouse');
      if(dto.fulfillmentStatus==='QC_COMPLETED'&&(existing.fulfillmentStatus!=='QC_COMPLETED'||dto.qcPhotos!==undefined||dto.requireQcApproval===true)) await notifyTelegramInvoice(this.prisma,organizationId,id,'qc');
      if((dto.fulfillmentStatus==='SHIPPED_TO_CHINA_CENTER'||dto.fulfillmentStatus==='SHIPPED_INTERNATIONAL')&&existing.fulfillmentStatus!==dto.fulfillmentStatus) await notifyTelegramInvoice(this.prisma,organizationId,id,dto.fulfillmentStatus==='SHIPPED_TO_CHINA_CENTER'?'shipped_local':'shipped_international');
    };
    const notifyWarehouse = async () => {
      if (!userId || !crossedWarehouse || dto.skipWarehouseNotification === true || process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID !== organizationId) return;
      try { const result = await sendWarehouseNotification(this.prisma,organizationId,userId,id,Boolean(dto.warehouseConsentPhone),dto.warehouseConsentPhone,true); console.log('Warehouse auto notification: '+result.state); }
      catch { console.warn('Warehouse arrival saved; WhatsApp notification not confirmed. Use invoice notification status to review.'); }
    };
    if (markingPaid) {
      await saveInvoice();
      const remaining = invoiceBalanceDue({ total, amountPaid: alreadyPaid });
      if (remaining > 0.005) {
        const paidInvoice = await this.recordPayment(organizationId, id, { amount: remaining, method: 'CASH' });
        await notifyWarehouse();
        await notifyTelegram();
        return paidInvoice;
      }
      const updated = await this.prisma.invoice.update({
        where: { id },
        data: { status: InvoiceStatus.PAID },
        include: invoiceDetailInclude,
      });
      await this.syncSaleStock(organizationId, existing.status, updated);
      await notifyWarehouse();
        await notifyTelegram();
      return updated;
    }

    const updated = await saveInvoice();

    if (updated.status !== existing.status) {
      await this.syncSaleStock(organizationId, existing.status, updated);
    }

    await notifyWarehouse();
        await notifyTelegram();
    return updated;
  }

  async cancelOrder(organizationId: string, id: string) {
    const existing = await this.findOne(organizationId, id);
    if (existing.status === InvoiceStatus.VOID) {
      throw new BadRequestException('A void invoice cannot be cancelled this way');
    }
    if (existing.status === InvoiceStatus.CANCELLED) return existing;

    const customFields = {
      ...customFieldsObject(existing.customFields),
      statusBeforeCancel: existing.status,
    };
    const updated = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.update({
        where: { id },
        data: { status: InvoiceStatus.CANCELLED, customFields },
        include: invoiceDetailInclude,
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          action: ORDER_CANCELLED_ACTION,
          entityType: 'invoice',
          entityId: id,
          metadata: { previousStatus: existing.status },
        },
      });
      return invoice;
    });
    await this.syncSaleStock(organizationId, existing.status, updated);
    return updated;
  }

  async reopenOrder(organizationId: string, id: string) {
    const existing = await this.findOne(organizationId, id);
    if (existing.status !== InvoiceStatus.CANCELLED) {
      throw new BadRequestException('Only a cancelled order can be reopened');
    }

    const lastCancel = await this.prisma.auditLog.findFirst({
      where: {
        organizationId,
        entityType: 'invoice',
        entityId: id,
        action: ORDER_CANCELLED_ACTION,
      },
      orderBy: { createdAt: 'desc' },
    });
    const previousStatus =
      readStatusBeforeCancel(existing.customFields) ??
      previousStatusFromAudit(lastCancel?.metadata);
    const restored = statusAfterOrderReopen(existing, previousStatus) as InvoiceStatus;
    const customFields = customFieldsObject(existing.customFields);
    delete customFields.statusBeforeCancel;

    const updated = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.update({
        where: { id },
        data: { status: restored, customFields },
        include: invoiceDetailInclude,
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          action: ORDER_REOPENED_ACTION,
          entityType: 'invoice',
          entityId: id,
          metadata: { restoredStatus: restored, previousStatus: previousStatus ?? null },
        },
      });
      return invoice;
    });
    await this.syncSaleStock(organizationId, existing.status, updated);
    return updated;
  }

  async recordPayment(organizationId: string, id: string, dto: CreatePaymentDto, userId?: string) {
    if (dto.walletAmount !== undefined) return this.recordWalletPayment(organizationId, id, dto, userId);
    const invoice = await this.findOne(organizationId, id);
    if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException('Cannot record a payment on a void or cancelled invoice');
    }

    const amount = toMoneyNumber(dto.amount);
    if (amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than 0');
    }

    const alreadyPaid = this.ledgerPaid(invoice);
    const remaining = invoiceBalanceDue({ total: invoice.total, amountPaid: alreadyPaid });
    if (remaining <= 0.005) {
      throw new BadRequestException('This invoice is already paid in full');
    }
    if (amount > remaining + 0.01) {
      throw new BadRequestException(
        `Payment exceeds the remaining balance of ${remaining.toFixed(2)}`,
      );
    }

    const applied = Math.min(amount, remaining);
    const nextPaid = toMoneyNumber(alreadyPaid + applied);
    const nextStatus = statusAfterPayment(toMoneyNumber(invoice.total), nextPaid);
    const previousStatus = invoice.status;

    const updated = await this.prisma.$transaction(async (tx) => {
      // Do not overwrite a payment saved since the invoice was read.
      const reserved = await tx.invoice.updateMany({ where: { id, organizationId, amountPaid: invoice.amountPaid, total: invoice.total, status: previousStatus, currency: invoice.currency }, data: { amountPaid: nextPaid, status: nextStatus } });
      if (reserved.count !== 1) throw new BadRequestException('Invoice payments changed. Refresh and try again.');
      await tx.payment.create({
        data: {
          organizationId,
          invoiceId: id,
          amount: applied,
          paidAt: this.parsePaidAt(dto.paidAt),
          method: (dto.method as PaymentMethod | undefined) || PaymentMethod.CASH,
          note: dto.note?.trim() || null,
        },
      });
      return tx.invoice.update({
        where: { id },
        data: { amountPaid: nextPaid, status: nextStatus },
        include: {
          items: { include: { product: true }, orderBy: { sortOrder: 'asc' } },
          customer: true,
          payments: { orderBy: { paidAt: 'asc' } },
        },
      });
    });

    if (updated.status !== previousStatus) {
      await this.syncSaleStock(organizationId, previousStatus, updated);
    }

    if(updated.status===InvoiceStatus.PAID&&invoice.status!==InvoiceStatus.PAID) await notifyTelegramInvoice(this.prisma,organizationId,id,'paid');
    return updated;
  }

  private async requireWalletPaymentAdmin(tx: Prisma.TransactionClient, organizationId: string, userId?: string) {
    if (!userId) throw new ForbiddenException('Only organization owners and admins can use customer wallet funds.');
    const member = await tx.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true, user: { select: { suspendedAt: true } } },
    });
    if (!member || member.user.suspendedAt || !['OWNER', 'ADMIN'].includes(member.role)) {
      throw new ForbiddenException('Only organization owners and admins can use customer wallet funds.');
    }
  }

  private async recordWalletPayment(organizationId: string, id: string, dto: CreatePaymentDto, userId?: string) {
    const amount = toMoneyNumber(dto.amount);
    const walletAmount = toMoneyNumber(dto.walletAmount);
    const requestId = dto.walletRequestId;
    if (!Number.isFinite(dto.walletAmount) || walletAmount <= 0 || walletAmount > amount ||
        !requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      throw new BadRequestException('Enter a positive wallet amount no greater than the total payment.');
    }
    const external = toMoneyNumber(amount - walletAmount);
    const result = await this.prisma.$transaction(async tx => {
      await this.requireWalletPaymentAdmin(tx, organizationId, userId);
      const invoice = await tx.invoice.findFirst({ where: { id, organizationId, vendorId: null, customerId: { not: null } }, include: invoiceDetailInclude });
      if (!invoice || !invoice.customerId) throw new NotFoundException('Customer invoice not found');
      const customerId = invoice.customerId;
      // Coordinate with manual wallet balance changes in CustomersService.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "customers" WHERE "id" = ${customerId} AND "organizationId" = ${organizationId} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Customer not found');
      const key = 'invoice-payment:' + id + ':' + requestId;
      // A retry after a lost response must not create another wallet debit or external payment.
      const prior = await tx.customerWalletTransaction.findUnique({ where: { customerId_idempotencyKey: { customerId, idempotencyKey: key } } });
      if (prior) return { invoice, previousStatus: invoice.status, replay: true };
      if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.CANCELLED || invoice.status === InvoiceStatus.DRAFT) {
        throw new BadRequestException('Issue the invoice before using wallet funds; cancelled or void invoices cannot receive payments.');
      }
      const paid = this.ledgerPaid(invoice);
      const due = invoiceBalanceDue({ total: invoice.total, amountPaid: paid });
      if (amount <= 0 || amount > due + 0.005) throw new BadRequestException('Payment exceeds the current invoice balance.');
      const nextPaid = toMoneyNumber(paid + amount);
      const nextStatus = statusAfterPayment(toMoneyNumber(invoice.total), nextPaid);
      const reserved = await tx.invoice.updateMany({
        where: { id, organizationId, customerId, currency: invoice.currency, status: invoice.status, total: invoice.total, amountPaid: invoice.amountPaid },
        data: { amountPaid: nextPaid, status: nextStatus },
      });
      if (reserved.count !== 1) throw new BadRequestException('Invoice payments changed. Refresh and try again.');
      // The guarded decrement is atomic even if another invoice uses the same wallet.
      const debited = await tx.customerWallet.updateMany({
        where: { customerId, currency: invoice.currency, balance: { gte: walletAmount } },
        data: { balance: { decrement: walletAmount } },
      });
      if (debited.count !== 1) throw new BadRequestException('Insufficient wallet balance or wallet currency does not match the invoice.');
      const paidAt = this.parsePaidAt(dto.paidAt);
      const walletPayment = await tx.payment.create({
        data: { organizationId, invoiceId: id, amount: walletAmount, paidAt, method: PaymentMethod.WALLET, note: 'From customer wallet' },
      });
      if (external > 0) {
        await tx.payment.create({ data: { organizationId, invoiceId: id, amount: external, paidAt, method: dto.method ?? PaymentMethod.CASH, note: dto.note?.trim() || null } });
      }
      await tx.customerWalletTransaction.create({
        data: { customerId, type: 'INVOICE_PAYMENT', amount: walletAmount, currency: invoice.currency, description: 'Payment for invoice ' + invoice.number, idempotencyKey: key },
      });
      await tx.auditLog.create({ data: { organizationId, userId, action: 'invoice.wallet_payment_recorded', entityType: 'invoice', entityId: id,
        metadata: { walletPaymentId: walletPayment.id, walletAmount, externalAmount: external, currency: invoice.currency, requestId } } });
      const saved = await tx.invoice.findFirstOrThrow({ where: { id, organizationId }, include: invoiceDetailInclude });
      return { invoice: saved, previousStatus: invoice.status, replay: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!result.replay && result.invoice.status !== result.previousStatus) {
      await this.syncSaleStock(organizationId, result.previousStatus, result.invoice);
      if (result.invoice.status === InvoiceStatus.PAID) await notifyTelegramInvoice(this.prisma, organizationId, id, 'paid');
    }
    return result.invoice;
  }

  private async refundWalletPayment(tx: Prisma.TransactionClient, invoice: { customerId: string | null; currency: string; number: string }, payment: { id: string; amount: Prisma.Decimal }) {
    if (!invoice.customerId) throw new BadRequestException('Wallet customer is missing.');
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "customers" WHERE "id" = ${invoice.customerId} FOR UPDATE`;
    if (!locked.length) throw new NotFoundException('Customer not found');
    const restored = await tx.customerWallet.updateMany({
      where: { customerId: invoice.customerId, currency: invoice.currency },
      data: { balance: { increment: payment.amount } },
    });
    if (restored.count !== 1) throw new BadRequestException('Wallet currency changed. Restore the original currency before removing this wallet payment.');
    await tx.customerWalletTransaction.create({ data: {
      customerId: invoice.customerId, type: 'INVOICE_REFUND', amount: payment.amount, currency: invoice.currency,
      description: 'Payment reversed for invoice ' + invoice.number, idempotencyKey: 'invoice-refund:' + payment.id,
    } });
  }

  /** Prefer the live payment rows. A stored amountPaid can still include a voided row. */
  private ledgerPaid(invoice: { amountPaid?: unknown; payments?: Array<{ amount: unknown; voidedAt?: Date | null }> | null }) {
    const rows = invoice.payments ?? [];
    if (rows.length > 0) return this.sumActivePayments(rows);
    return toMoneyNumber(invoice.amountPaid as number);
  }

  private sumActivePayments(payments: Array<{ amount: unknown; voidedAt?: Date | null }>) {
    return toMoneyNumber(
      payments
        .filter((payment) => !payment.voidedAt)
        .reduce((sum, payment) => sum + toMoneyNumber(payment.amount as number), 0),
    );
  }

  private statusForLedger(current: InvoiceStatus, total: number, nextPaid: number): InvoiceStatus {
    if (current === InvoiceStatus.CANCELLED || current === InvoiceStatus.VOID) return current;
    if (nextPaid <= 0.005) {
      if (current === InvoiceStatus.PAID || current === InvoiceStatus.PARTIAL) return InvoiceStatus.SENT;
      return current;
    }
    return statusAfterPayment(total, nextPaid) as InvoiceStatus;
  }

  /**
   * Keep the payment row and mark it voided. amountPaid and status are
   * recomputed from the payments that are still active. Other payments stay.
   */
  async correctPayment(organizationId: string, invoiceId: string, paymentId: string, dto: CreatePaymentDto) {
    if (dto.walletAmount !== undefined) throw new BadRequestException('Remove the incorrect payment, then record a new wallet payment.');
    const amount = toMoneyNumber(dto.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Payment amount must be greater than zero.');
    const result = await this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId }, include: invoiceDetailInclude });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === InvoiceStatus.VOID || invoice.status === InvoiceStatus.CANCELLED) throw new BadRequestException('Cannot correct payments on a cancelled or void invoice.');
      const payment = invoice.payments.find(p => p.id === paymentId && p.organizationId === organizationId && !p.voidedAt);
      if (!payment) throw new BadRequestException('This payment is no longer active. Refresh the receipt.');
      if (payment.method === PaymentMethod.WALLET) throw new BadRequestException('Remove this wallet payment to refund the wallet, then record the corrected payment.');
      const otherPaid = this.sumActivePayments(invoice.payments.filter(p => p.id !== paymentId));
      const nextPaid = toMoneyNumber(otherPaid + amount);
      if (nextPaid > toMoneyNumber(invoice.total) + 0.005) throw new BadRequestException('Corrected payments cannot exceed the current invoice total. Edit the invoice first if increasing its price.');
      const nextStatus = this.statusForLedger(invoice.status, toMoneyNumber(invoice.total), nextPaid);
      const removed = await tx.payment.updateMany({ where: { id: paymentId, organizationId, invoiceId, voidedAt: null }, data: { voidedAt: new Date() } });
      if (removed.count !== 1) throw new BadRequestException('This payment was already changed. Refresh the receipt.');
      const replacement = await tx.payment.create({ data: { organizationId, invoiceId, amount, paidAt: dto.paidAt ? this.parsePaidAt(dto.paidAt) : payment.paidAt, method: dto.method ?? payment.method, note: dto.note === undefined ? payment.note : dto.note?.trim() || null } });
      const saved = await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: nextPaid, status: nextStatus }, include: invoiceDetailInclude });
      await tx.auditLog.create({ data: { organizationId, action: 'invoice.payment_corrected', entityType: 'invoice', entityId: invoiceId, metadata: { previousPaymentId: paymentId, replacementPaymentId: replacement.id, previousAmount: toMoneyNumber(payment.amount), correctedAmount: amount, previousStatus: invoice.status, nextStatus } } });
      return { saved, previousStatus: invoice.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.saved.status !== result.previousStatus) await this.syncSaleStock(organizationId, result.previousStatus, result.saved);
    return result.saved;
  }

  async voidPayment(organizationId: string, invoiceId: string, paymentId: string, userId?: string) {
    const invoice = await this.findOne(organizationId, invoiceId);
    if (invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException('A void invoice cannot change payments this way');
    }

    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, invoiceId, organizationId },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.voidedAt) return invoice;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (payment.method === PaymentMethod.WALLET) {
        await this.requireWalletPaymentAdmin(tx, organizationId, userId);
        const removed = await tx.payment.updateMany({ where: { id: payment.id, invoiceId, organizationId, voidedAt: null }, data: { voidedAt: new Date() } });
        if (removed.count !== 1) throw new BadRequestException('Payment was already removed. Refresh the receipt.');
        await this.refundWalletPayment(tx, invoice, payment);
      } else {
        await tx.payment.update({ where: { id: payment.id }, data: { voidedAt: new Date() } });
      }
      const remaining = await tx.payment.findMany({
        where: { invoiceId, organizationId, voidedAt: null },
      });
      const nextPaid = this.sumActivePayments(remaining);
      const nextStatus = this.statusForLedger(invoice.status, toMoneyNumber(invoice.total), nextPaid);
      const saved = await tx.invoice.update({
        where: { id: invoiceId },
        data: { amountPaid: nextPaid, status: nextStatus },
        include: invoiceDetailInclude,
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          action: PAYMENT_VOIDED_ACTION,
          entityType: 'invoice',
          entityId: invoiceId,
          metadata: {
            paymentId: payment.id,
            amount: toMoneyNumber(payment.amount),
            method: payment.method,
            previousAmountPaid: toMoneyNumber(invoice.amountPaid),
            nextAmountPaid: nextPaid,
            previousStatus: invoice.status,
            nextStatus,
          },
        },
      });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (updated.status !== invoice.status) {
      await this.syncSaleStock(organizationId, invoice.status, updated);
    }
    return updated;
  }

  /**
   * Move a customer invoice into Quotes: create/reopen a draft quote, restore
   * stock if the invoice was Paid, then delete the invoice so it leaves
   * invoices, reports, receipts, and dashboard totals.
   */
  async convertToQuote(organizationId: string, id: string) {
    const invoice = await this.findOne(organizationId, id);
    if (!invoice.customerId) {
      throw new BadRequestException('Only customer invoices can be converted to a quote');
    }
    if (invoice.payments?.some(payment => payment.method === PaymentMethod.WALLET)) throw new BadRequestException('Invoices with wallet payment history cannot be converted to quotes.');
    if (invoice.items.length === 0) {
      throw new BadRequestException('Invoice has no line items');
    }

    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });

    const noteSuffix = `Converted from invoice ${invoice.number}`;
    const quoteNotes = invoice.notes
      ? `${invoice.notes}\n\n${noteSuffix}`
      : noteSuffix;

    const quoteItemCreates = invoice.items.map((item, index) => ({
      productId: item.productId,
      name: item.name,
      description: item.description,
      imageUrl: item.imageUrl,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      taxRate: item.taxRate,
      amount: item.amount,
      sortOrder: index,
    }));

    const quote = await this.prisma.$transaction(async (tx) => {
      // Undo sale stock if this invoice had already been marked Paid.
      if (invoice.status === InvoiceStatus.PAID && invoice.customerId) {
        for (const item of invoice.items) {
          if (!item.productId) continue;
          const product = await tx.product.findFirst({
            where: {
              id: item.productId,
              organizationId,
              isActive: true,
              trackInventory: true,
            },
          });
          if (!product) continue;
          const change = Number(item.quantity);
          if (!change) continue;
          const nextQty = Number(product.quantityOnHand) + change;
          await tx.product.update({
            where: { id: product.id },
            data: { quantityOnHand: nextQty },
          });
          await tx.stockMovement.create({
            data: {
              organizationId,
              productId: product.id,
              type: StockMovementType.RETURN,
              quantityChange: change,
              quantityAfter: nextQty,
              note: `Stock restored (invoice ${invoice.number} converted to quote)`,
              referenceType: 'invoice',
              referenceId: invoice.id,
            },
          });
        }
      }

      const sourceQuotes = await tx.quote.findMany({
        where: { organizationId, convertedInvoiceId: invoice.id },
        orderBy: { createdAt: 'asc' },
      });

      let resultQuote;

      if (sourceQuotes.length === 1) {
        const sourceId = sourceQuotes[0].id;
        await tx.quoteItem.deleteMany({ where: { quoteId: sourceId } });
        resultQuote = await tx.quote.update({
          where: { id: sourceId },
          data: {
            status: QuoteStatus.DRAFT,
            convertedInvoiceId: null,
            issueDate: invoice.issueDate,
            validUntil: invoice.dueDate,
            currency: invoice.currency,
            notes: quoteNotes,
            discount: invoice.discount,
            shipping: invoice.shipping,
            shippingMethod: invoice.shippingMethod,
            shippingTerms: invoice.shippingTerms,
            shippingFromCountry: invoice.shippingFromCountry,
            shippingToCountry: invoice.shippingToCountry,
            subtotal: invoice.subtotal,
            taxRate: invoice.taxRate,
            taxAmount: invoice.taxAmount,
            total: invoice.total,
            items: { create: quoteItemCreates },
          },
          include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
        });
      } else {
        if (sourceQuotes.length > 1) {
          await tx.quote.updateMany({
            where: { organizationId, convertedInvoiceId: invoice.id },
            data: { status: QuoteStatus.CANCELLED, convertedInvoiceId: null },
          });
        }

        const quoteNumber = `${settings?.quotePrefix || 'QUO'}-${String(settings?.quoteNextNum || 1).padStart(5, '0')}`;
        resultQuote = await tx.quote.create({
          data: {
            organizationId,
            customerId: invoice.customerId!,
            number: quoteNumber,
            status: QuoteStatus.DRAFT,
            issueDate: new Date(),
            validUntil: invoice.dueDate,
            currency: invoice.currency,
            notes: quoteNotes,
            discount: invoice.discount,
            shipping: invoice.shipping,
            shippingMethod: invoice.shippingMethod,
            shippingTerms: invoice.shippingTerms,
            shippingFromCountry: invoice.shippingFromCountry,
            shippingToCountry: invoice.shippingToCountry,
            subtotal: invoice.subtotal,
            taxRate: invoice.taxRate,
            taxAmount: invoice.taxAmount,
            total: invoice.total,
            items: { create: quoteItemCreates },
          },
          include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
        });

        await tx.organizationSettings.upsert({
          where: { organizationId },
          create: {
            organizationId,
            currency: invoice.currency || 'INR',
            quoteNextNum: 2,
          },
          update: {
            quoteNextNum: (settings?.quoteNextNum || 1) + 1,
          },
        });
      }

      // Remove invoice so lists, VAT reports, dashboard, and receipts exclude it.
      await tx.invoice.delete({ where: { id: invoice.id } });

      return resultQuote;
    });

    return { quote };
  }

  private parsePaidAt(value?: string) {
    if (!value) return new Date();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Date(`${value}T12:00:00`);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return new Date();
    return parsed;
  }

  private async syncSaleStock(
    organizationId: string,
    previousStatus: InvoiceStatus,
    invoice: {
      id: string;
      status: InvoiceStatus;
      customerId: string | null;
      items: { productId: string | null; quantity: Prisma.Decimal | number }[];
    },
  ) {
    await this.inventoryService.syncInvoiceSaleStock(
      organizationId,
      {
        id: invoice.id,
        status: invoice.status,
        customerId: invoice.customerId,
        items: invoice.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      },
      previousStatus,
    );
  }

  private calculateTotals(
    items: { quantity: number; unitPrice: number }[],
    discount: number,
    shipping: number,
    taxRatePercent = 0,
  ) {
    const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const taxRate = Math.max(0, Math.min(100, Number(taxRatePercent) || 0));
    const net = Math.max(0, subtotal + shipping - discount);
    const taxAmount =
      taxRate > 0 ? Math.round(net * (taxRate / 100) * 100) / 100 : 0;
    const total = Math.max(0, net + taxAmount);
    return { subtotal, shipping, taxRate, taxAmount, total };
  }
}

function customFieldsObject(value: Prisma.JsonValue | null | undefined): Record<string, Prisma.InputJsonValue> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return { ...(value as Record<string, Prisma.InputJsonValue>) };
}

function previousStatusFromAudit(metadata: Prisma.JsonValue | null | undefined): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const value = (metadata as { previousStatus?: unknown }).previousStatus;
  return typeof value === 'string' && value.trim() ? value : null;
}

function isUniqueTarget(error: unknown, field: string): boolean {
  if (!error || typeof error !== 'object') return false;
  if ((error as { code?: string }).code !== 'P2002') return false;
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  if (Array.isArray(target)) return target.some((item) => String(item).includes(field));
  if (typeof target === 'string') return target.includes(field);
  return false;
}


