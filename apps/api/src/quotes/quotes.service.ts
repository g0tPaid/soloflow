import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateQuoteDto, UpdateQuoteDto } from './dto/quote.dto';
import { InvoiceStatus, Prisma, QuoteStatus } from '@flowbooks/database';
import { normalizePagination } from '../common/pagination';
import { canonicalJson, quoteForPdfHistory, quotePdfOrganization, quotePdfRelations, quotePdfSnapshot } from './quote-pdf-snapshot';

@Injectable()
export class QuotesService {
  constructor(private prisma: PrismaService) {}

  async findAll(organizationId: string, page?: number, limit?: number) {
    const { page: pageNum, limit: limitNum, skip } = normalizePagination(page, limit);
    const [data, total] = await Promise.all([
      this.prisma.quote.findMany({
        where: { organizationId, deletedAt: null },
        skip,
        take: limitNum,
        orderBy: { createdAt: 'desc' },
        include: { customer: { select: { id: true, name: true } } },
      }),
      this.prisma.quote.count({ where: { organizationId, deletedAt: null } }),
    ]);

    return {
      data,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum) || 1,
      },
    };
  }

  async findOne(organizationId: string, id: string) {
    const quote = await this.prisma.quote.findFirst({
      where: { id, organizationId, deletedAt: null },
      include: quotePdfRelations,
    });
    if (!quote) throw new NotFoundException('Quote not found');
    return quote;
  }

  async setPortalVisibility(organizationId: string, id: string, visible: boolean) {
    if (typeof visible !== 'boolean') throw new BadRequestException('Visible must be a boolean.');
    const result = await this.prisma.quote.updateMany({
      where: { id, organizationId, deletedAt: null },
      data: { portalVisible: visible },
    });
    if (result.count !== 1) throw new NotFoundException('Quote not found');
    return { portalVisible: visible };
  }

  /** Remove from active records without losing quote history or linked invoices. */
  async deleteQuote(organizationId: string, id: string) {
    const result = await this.prisma.quote.updateMany({
      where: { id, organizationId, deletedAt: null },
      data: { deletedAt: new Date(), portalVisible: false },
    });
    if (result.count !== 1) throw new NotFoundException('Quote not found');
    return { deleted: true };
  }

  async listPdfVersions(organizationId: string, id: string) {
    const quote = await this.prisma.quote.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { updatedAt: true },
    });
    if (!quote) throw new NotFoundException('Quote not found');
    const versions = await this.prisma.quotePdfVersion.findMany({
      where: { quoteId: id },
      select: { version: true, savedAt: true },
      orderBy: { version: 'desc' },
    });
    return versions.length ? versions : [{ version: 1, savedAt: quote.updatedAt }];
  }

  async getPdfVersion(organizationId: string, id: string, version: number) {
    if (!Number.isSafeInteger(version) || version < 1 || version > 2147483647) {
      throw new NotFoundException('Quote PDF version not found');
    }
    const lookup = () => this.prisma.quotePdfVersion.findFirst({
      where: { quoteId: id, version, quote: { organizationId, deletedAt: null } },
      select: { snapshot: true },
    });
    const saved = await lookup();
    if (saved) return saved.snapshot;
    if (version !== 1) throw new NotFoundException('Quote PDF version not found');

    const quote = await this.findOne(organizationId, id);
    // Recheck in case the first edit saved the baseline while we read the quote.
    const baseline = await lookup();
    if (baseline) return baseline.snapshot;
    return quotePdfSnapshot(quote, await quotePdfOrganization(this.prisma, organizationId));
  }

  async getNextNumber(organizationId: string) {
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const prefix = settings?.quotePrefix || 'QUO';
    const next = settings?.quoteNextNum || 1;
    return { number: `${prefix}-${String(next).padStart(5, '0')}` };
  }

  private async assertUniqueNumber(organizationId: string, number: string, excludeId?: string) {
    const trimmed = number.trim();
    if (!trimmed) throw new BadRequestException('Quote number is required');
    const existing = await this.prisma.quote.findFirst({
      where: {
        organizationId,
        number: trimmed,
        ...(excludeId ? { NOT: { id: excludeId } } : {}),
      },
    });
    if (existing) {
      throw new BadRequestException(`Quote number "${trimmed}" is already in use`);
    }
    return trimmed;
  }

  async create(organizationId: string, dto: CreateQuoteDto, userId?: string) {
    if(dto.rfqId){
      const member=userId?await this.prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId,userId}},select:{role:true}}):null;
      if(member?.role!=='OWNER'&&member?.role!=='ADMIN')throw new BadRequestException('Only organization admins can prepare quote requests.');
    }
    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });

    const number = dto.number?.trim()
      ? await this.assertUniqueNumber(organizationId, dto.number)
      : `${settings?.quotePrefix || 'QUO'}-${String(settings?.quoteNextNum || 1).padStart(5, '0')}`;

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
      return await this.prisma.$transaction(async (tx) => {
        if(dto.rfqId){
          await tx.$queryRawUnsafe('SELECT id FROM portal_quote_requests WHERE id = $1 AND "organizationId" = $2 FOR UPDATE',dto.rfqId,organizationId);
          const request=await tx.portalQuoteRequest.findFirst({where:{id:dto.rfqId,organizationId,customerId:dto.customerId,quoteId:null,status:{not:'CLOSED'}},select:{id:true}});
          if(!request)throw new BadRequestException('Quote request is unavailable or already linked.');
        }
        const quote = await tx.quote.create({
          data: {
            organizationId,
            customerId: dto.customerId,
            number,
            issueDate: dto.issueDate ? new Date(dto.issueDate) : new Date(),
            validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
            currency: dto.currency || settings?.currency || 'INR',
            notes: dto.notes,
            portalVisible: dto.rfqId ? false : dto.portalVisible ?? true,
            discount: dto.discount || 0,
            shipping,
            shippingMethod: dto.shippingMethod ?? null,
            shippingTerms: dto.shippingTerms ?? null,
            shippingFromCountry: dto.shippingFromCountry?.trim() || null,
            shippingToCountry: dto.shippingToCountry?.trim() || null,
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
            quoteNextNum: 2,
          },
          update: {
            quoteNextNum: (settings?.quoteNextNum || 1) + 1,
          },
        });

        const organization = await quotePdfOrganization(tx, organizationId);
        await tx.quotePdfVersion.create({
          data: { quoteId: quote.id, version: 1, savedAt: quote.createdAt, snapshot: quotePdfSnapshot(quote, organization) },
        });
        if(dto.rfqId)await tx.portalQuoteRequest.update({where:{id:dto.rfqId},data:{quoteId:quote.id,status:'QUOTE_PREPARED'}});
        return quote;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new BadRequestException(
        message.includes('Unique constraint')
          ? 'Quote number already exists. Use a different number.'
          : `Could not create quote: ${message}`,
      );
    }
  }

  async update(organizationId: string, id: string, dto: UpdateQuoteDto) {
    const existing = await this.findOne(organizationId, id);
    const wasConverted = existing.status === QuoteStatus.CONVERTED;
    const hasQuoteEdits = Object.entries(dto).some(([key, value]) => key !== 'status' && value !== undefined);
    if (wasConverted && !hasQuoteEdits) {
      throw new BadRequestException('Save edits to this quote before creating another invoice.');
    }

    const discount = dto.discount !== undefined ? dto.discount : Number(existing.discount);
    const shipping = dto.shipping !== undefined ? dto.shipping : Number(existing.shipping);
    const taxRate = dto.taxRate !== undefined ? dto.taxRate : Number(existing.taxRate ?? 0);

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

    const updateData: Prisma.QuoteUpdateInput = {
      subtotal,
      taxRate,
      taxAmount,
      total,
    };

    if (dto.currency) updateData.currency = dto.currency.trim().toUpperCase();
    if (wasConverted && (!dto.status || dto.status === QuoteStatus.CONVERTED)) {
      updateData.status = QuoteStatus.DRAFT;
    } else if (dto.status && dto.status !== QuoteStatus.CONVERTED) {
      updateData.status = dto.status as QuoteStatus;
    }
    if (dto.validUntil !== undefined) {
      updateData.validUntil = dto.validUntil ? new Date(dto.validUntil) : null;
    }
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

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.quote.update({
          where: { id, organizationId, deletedAt: null, updatedAt: existing.updatedAt },
          data: updateData,
          include: quotePdfRelations,
        });
        if (!hasQuoteEdits) return updated;

        const latest = await tx.quotePdfVersion.findFirst({
          where: { quoteId: id },
          orderBy: { version: 'desc' },
        });
        const organization = await quotePdfOrganization(tx, organizationId);
        const priorQuote = latest?.snapshot && typeof latest.snapshot === 'object' && !Array.isArray(latest.snapshot)
          ? latest.snapshot.quote
          : quoteForPdfHistory(existing);
        if (!latest) {
          await tx.quotePdfVersion.create({
            data: { quoteId: id, version: 1, savedAt: existing.updatedAt, snapshot: quotePdfSnapshot(existing, organization) },
          });
        }
        const previous = JSON.stringify(priorQuote, canonicalJson);
        const next = JSON.stringify(quoteForPdfHistory(updated), canonicalJson);
        if (previous !== next) {
          await tx.quotePdfVersion.create({
            data: { quoteId: id, version: (latest?.version ?? 1) + 1, savedAt: updated.updatedAt, snapshot: quotePdfSnapshot(updated, organization) },
          });
        }
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new ConflictException('This quote changed while you were editing it. Reload the quote and try again.');
      }
      throw error;
    }
  }

  /** Create a draft invoice from this quote and mark the quote CONVERTED. */
  async convertToInvoice(organizationId: string, id: string) {
    const quote = await this.findOne(organizationId, id);
    if (quote.status === QuoteStatus.CANCELLED) {
      throw new BadRequestException('A cancelled quote cannot be converted into an invoice.');
    }
    if (quote.status === QuoteStatus.CONVERTED) {
      throw new BadRequestException('Save edits to this quote before creating another invoice.');
    }
    if (quote.items.length === 0) {
      throw new BadRequestException('Quote has no line items');
    }

    const settings = await this.prisma.organizationSettings.findUnique({
      where: { organizationId },
    });
    const invoiceNumber = `${settings?.invoicePrefix || 'INV'}-${String(settings?.invoiceNextNum || 1).padStart(5, '0')}`;

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.quote.updateMany({
        where: { id, organizationId, deletedAt: null, updatedAt: quote.updatedAt, status: { not: QuoteStatus.CONVERTED } },
        data: { status: QuoteStatus.CONVERTED },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('This quote changed or was already invoiced. Reload it and try again.');
      }

      const invoice = await tx.invoice.create({
        data: {
          organizationId,
          customerId: quote.customerId,
          number: invoiceNumber,
          status: InvoiceStatus.DRAFT,
          issueDate: new Date(),
          dueDate: quote.validUntil,
          currency: quote.currency,
          notes: quote.notes
            ? `${quote.notes}\n\nConverted from quote ${quote.number}`
            : `Converted from quote ${quote.number}`,
          discount: quote.discount,
          shipping: quote.shipping,
          shippingMethod: quote.shippingMethod,
          shippingTerms: quote.shippingTerms,
          shippingFromCountry: quote.shippingFromCountry,
          shippingToCountry: quote.shippingToCountry,
          subtotal: quote.subtotal,
          taxRate: quote.taxRate,
          taxAmount: quote.taxAmount,
          total: quote.total,
          items: {
            create: quote.items.map((item, index) => ({
              productId: item.productId,
              name: item.name,
              description: item.description,
              imageUrl: item.imageUrl,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              taxRate: item.taxRate,
              amount: item.amount,
              sortOrder: index,
            })),
          },
        },
        include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
      });

      await tx.organizationSettings.upsert({
        where: { organizationId },
        create: {
          organizationId,
          currency: quote.currency || 'INR',
          invoiceNextNum: 2,
        },
        update: {
          invoiceNextNum: (settings?.invoiceNextNum || 1) + 1,
        },
      });

      const updatedQuote = await tx.quote.update({
        where: { id },
        data: {
          status: QuoteStatus.CONVERTED,
          convertedInvoiceId: invoice.id,
        },
        include: { items: { include: { product: true }, orderBy: { sortOrder: 'asc' } }, customer: true },
      });

      return { quote: updatedQuote, invoice };
    });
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
    const taxAmount = taxRate > 0 ? Math.round(net * (taxRate / 100) * 100) / 100 : 0;
    const total = Math.max(0, net + taxAmount);
    return { subtotal, shipping, taxRate, taxAmount, total };
  }
}
