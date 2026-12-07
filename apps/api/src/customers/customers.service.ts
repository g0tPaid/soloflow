import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, InvoiceStatus } from '@flowbooks/database';
import { BALANCE_EXCLUDED_STATUSES, balanceGroupsFromSums, CUSTOMER_TIERS, customerTierFromFields } from '@flowbooks/shared';
import { randomUUID } from 'node:crypto';
import { walletDemo, syncMemberWallet } from './google-wallet';
import { notifyTelegramTierUpgrade } from '../telegram-notifications';
import { authorizeMembershipWhatsApp, membershipConsentAction, membershipEventAction, membershipPhone, membershipPhoneDigest, sendMembershipWhatsApp } from './whatsapp-membership';
import { newPortalLink, shortCodeForHash } from './dropship-portal-token';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto, UpdateCustomerDto } from './dto/customer.dto';
import { normalizePagination } from '../common/pagination';
import { salesInvoiceWhere } from '../invoices/sales-invoice-where';

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}
  private readonly logger = new Logger(CustomersService.name);

  async findAll(organizationId: string, page?: number, limit?: number) {
    const { page: pageNum, limit: limitNum, skip } = normalizePagination(page, limit);
    const [data, total] = await Promise.all([
      this.prisma.customer.findMany({
        where: { organizationId, isActive: true },
        skip,
        take: limitNum,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.customer.count({ where: { organizationId, isActive: true } }),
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

  private async requireWalletAdmin(organizationId: string, userId: string) {
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true, user: { select: { suspendedAt: true } } },
    });
    if (!member || member.user.suspendedAt || (member.role !== 'OWNER' && member.role !== 'ADMIN')) {
      throw new ForbiddenException('Only organization owners and admins can manage customer wallet balances.');
    }
  }

  async getWallet(organizationId: string, userId: string, customerId: string) {
    await this.requireWalletAdmin(organizationId, userId);
    const customer = await this.findOne(organizationId, customerId);
    if (customerTierFromFields(customer.customFields) !== 'PLATINUM') {
      throw new BadRequestException('Wallet balance is available only for Platinum customers.');
    }
    const wallet = await this.prisma.customerWallet.findUnique({ where: { customerId } });
    return wallet ?? { customerId, balance: '0.00', currency: 'USD', createdAt: null, updatedAt: null };
  }

  async updateWallet(
    organizationId: string,
    userId: string,
    customerId: string,
    dto: { balance: number; currency: string },
  ) {
    await this.requireWalletAdmin(organizationId, userId);
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ customFields: Prisma.JsonValue }[]>`
        SELECT "customFields" FROM "customers"
        WHERE "id" = ${customerId} AND "organizationId" = ${organizationId}
        FOR UPDATE
      `;
      const customer = rows[0];
      if (!customer) throw new NotFoundException('Customer not found');
      if (customerTierFromFields(customer.customFields) !== 'PLATINUM') {
        throw new BadRequestException('Wallet balance is available only for Platinum customers.');
      }

      const existing = await tx.customerWallet.findUnique({ where: { customerId } });
      const balance = new Prisma.Decimal(dto.balance);
      const wallet = await tx.customerWallet.upsert({
        where: { customerId },
        create: { customerId, balance, currency: dto.currency },
        update: { balance, currency: dto.currency },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          userId,
          entityType: 'customer',
          entityId: customerId,
          action: 'customer.wallet_balance_updated',
          metadata: {
            previousBalance: existing?.balance.toString() ?? '0.00',
            previousCurrency: existing?.currency ?? 'USD',
            balance: balance.toFixed(2),
            currency: dto.currency,
          },
        },
      });
      return wallet;
    });
  }
  /**
   * Everything this customer still owes, grouped by currency, plus their quotes.
   * Cancelled, void, and draft invoices are not money due. Quotes are listed
   * separately and are not added into the balance.
   */
  async activity(organizationId: string, id: string) {
    await this.findOne(organizationId, id);
    const invoiceWhere = {
      ...salesInvoiceWhere(organizationId),
      customerId: id,
      status: { notIn: [...BALANCE_EXCLUDED_STATUSES] as InvoiceStatus[] },
    };
    const [groups, quotes, quoteCount] = await Promise.all([
      this.prisma.invoice.groupBy({
        by: ['currency'],
        where: invoiceWhere,
        _sum: { total: true, amountPaid: true },
        _count: { _all: true },
      }),
      this.prisma.quote.findMany({
        where: { organizationId, customerId: id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          number: true,
          status: true,
          total: true,
          currency: true,
          validUntil: true,
          issueDate: true,
        },
      }),
      this.prisma.quote.count({ where: { organizationId, customerId: id, deletedAt: null } }),
    ]);

    return {
      balances: balanceGroupsFromSums(
        groups.map((group) => ({
          currency: group.currency,
          total: group._sum.total,
          amountPaid: group._sum.amountPaid,
          count: group._count._all,
        })),
      ),
      quotes,
      quoteCount,
    };
  }

  async findOne(organizationId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async suggestDropshipperNumber(organizationId: string) {
    const assigned = await this.prisma.customer.findMany({
      where: { organizationId, dropshipperNumber: { not: null } },
      select: { dropshipperNumber: true },
    });
    const numbers = new Set(assigned.map((customer) => customer.dropshipperNumber));
    for (let index = 1; index <= 10000; index++) {
      const candidate = String(index % 10000).padStart(4, '0');
      if (!numbers.has(candidate)) return { number: candidate };
    }
    return { number: null };
  }

  private requireDropshipperNumber(number: string | null | undefined) {
    if (!number || !/^[0-9]{4}$/.test(number)) {
      throw new BadRequestException('Enter a four-digit dropshipper number.');
    }
  }

  private rethrowCustomerError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('That dropshipper number is already in use in your organization.');
    }
    throw error;
  }

  async create(organizationId: string, dto: CreateCustomerDto) {
    const { dropshipperNumber, dropshipperPrefix, customerTier, sendWhatsAppWelcome, ...fields } = dto;
    const phone = (dto.phone ?? '').replace(/[\s()-]/g, '');
    if (sendWhatsAppWelcome && !/^\+[1-9]\d{6,14}$/.test(phone)) {
      throw new BadRequestException('Enter the customer phone with an international + country code to send WhatsApp.');
    }
    if (dto.isDropshipper) this.requireDropshipperNumber(dropshipperNumber);
    const { linkNonce, tokenHash } = newPortalLink();
    try {
      const customer = await this.prisma.customer.create({
        data: {
          ...fields,
          customFields: { customerTier: customerTier ?? 'SILVER' },
          organizationId,
          address: dto.address || {},
          isDropshipper: dto.isDropshipper === true,
          dropshipPortal: { create: { linkNonce, tokenHash } },
          dropshipperNumber: dto.isDropshipper ? dropshipperNumber : null,
          dropshipperPrefix: dto.isDropshipper ? dropshipperPrefix?.toUpperCase() || null : null,
        },
      });
      if (!sendWhatsAppWelcome) return customer;
      const whatsappWelcomeStatus = await this.sendWelcome(customer, phone.slice(1), tokenHash);
      return { ...customer, whatsappWelcomeStatus };
    } catch (error) {
      this.rethrowCustomerError(error);
    }
  }

  async sendExistingWelcome(organizationId: string, userId: string, id: string, consent: unknown) {
    if (consent !== true) throw new BadRequestException('Confirm the customer has agreed to receive WhatsApp messages.');
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true },
    });
    if (member?.role !== 'OWNER' && member?.role !== 'ADMIN') throw new ForbiddenException('Only organization admins can send welcome messages.');
    const customer = await this.prisma.$transaction(async tx => {
      const locked = await tx.customer.updateMany({
        where: { id, organizationId, isActive: true }, data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new NotFoundException('Active customer not found');
      const customer = await tx.customer.findUniqueOrThrow({ where: { id }, include: { dropshipPortal: true } });
      const phone = (customer.phone ?? '').replace(/[\s()-]/g, '');
      if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new BadRequestException('Save the customer phone with its international + country code first.');
      let tokenHash = customer.dropshipPortal?.tokenHash;
      if (!tokenHash) {
        const link = newPortalLink();
        await tx.dropshipPortal.create({ data: { customerId: id, tokenHash: link.tokenHash, linkNonce: link.linkNonce } });
        tokenHash = link.tokenHash;
      }
      return { customer, phone, tokenHash };
    });
    const status = await this.sendWelcome(customer.customer, customer.phone.slice(1), customer.tokenHash);
    return { status };
  }

  private async sendWelcome(customer: { id: string; name: string; dropshipperNumber: string | null; dropshipperPrefix: string | null }, to: string, tokenHash: string): Promise<'accepted' | 'failed'> {
    try {
      const url = process.env.WHATSAPP_WELCOME_API_URL;
      const key = process.env.WHATSAPP_WELCOME_API_KEY;
      if (!url || !key) throw new Error('Welcome API not configured');
      const customerId = customer.dropshipperNumber ? (customer.dropshipperPrefix ?? '') + customer.dropshipperNumber : customer.id;
      const shortCode = shortCodeForHash(tokenHash);
      const values = [customer.name.replace(/\s+/g, ' ').trim(), customerId];
      const imageUrl = 'https://sourcing.center/whatsapp-welcome.jpg';
      // Keep the already approved text template available if the public media is unavailable.
      const imageReady = await fetch(imageUrl, { method: 'HEAD', signal: AbortSignal.timeout(3500) })
        .then(response => response.ok && (response.headers.get('content-type') ?? '').startsWith('image/jpeg'))
        .catch(() => false);
      const body = { type: 'body', parameters: (imageReady ? values : [...values, 'https://sourcing.center/c/' + shortCode]).map(text => ({ type: 'text', text })) };
      const components = imageReady ? [
        { type: 'header', parameters: [{ type: 'image', image: { link: imageUrl } }] },
        body,
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: shortCode }] },
      ] : [body];
      const response = await fetch(url, {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to, type: 'template', name: imageReady ? 'soloflow_customer_welcome_v2' : 'soloflow_customer_welcome', language: 'en', components }),
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json() as { accepted?: boolean; message_id?: string; code?: number; subcode?: number };
      if (!response.ok || !result.accepted || !result.message_id) {
        this.logger.warn('WhatsApp welcome API response: HTTP ' + response.status + ', Meta code ' + (result.code ?? 'none') + ', subcode ' + (result.subcode ?? 'none'));
        throw new Error('Welcome API rejected or did not confirm acceptance');
      }
      this.logger.log('WhatsApp welcome accepted for customer ' + customer.id);
      return 'accepted';
    } catch {
      this.logger.warn('WhatsApp welcome not confirmed for customer ' + customer.id + '; no automatic retry');
      return 'failed';
    }
  }

  async update(organizationId: string, id: string, dto: UpdateCustomerDto, userId?: string) {
    await this.findOne(organizationId, id);
    const { dropshipperNumber, dropshipperPrefix, customerTier, sendWhatsAppWelcome: _sendWhatsAppWelcome, whatsappMembershipConsent, ...fields } = dto;
    if (whatsappMembershipConsent !== undefined) {
      if (!userId) throw new ForbiddenException('Only organization admins can manage membership WhatsApp notifications.');
      await authorizeMembershipWhatsApp(this.prisma, organizationId, userId);
    }
    try {
      const saved = await this.prisma.$transaction(async (tx) => {
        const result = await tx.$queryRaw<{
          isDropshipper: boolean;
          dropshipperNumber: string | null;
          customFields: Prisma.JsonValue;
        }[]>`SELECT "isDropshipper", "dropshipperNumber", "customFields" FROM "customers"
          WHERE "id" = ${id} AND "organizationId" = ${organizationId} FOR UPDATE`;
        const existing = result[0];
        if (!existing) throw new NotFoundException('Customer not found');
        const isDropshipper = dto.isDropshipper ?? existing.isDropshipper;
        const number = dropshipperNumber ?? existing.dropshipperNumber;
        if (isDropshipper) this.requireDropshipperNumber(number);
        const customFields: Prisma.JsonObject = existing.customFields && typeof existing.customFields === 'object' && !Array.isArray(existing.customFields)
          ? { ...existing.customFields } : {};
        if (customerTier !== undefined) {
          customFields.customerTier = customerTier ?? 'SILVER';
        }
        const customer = await tx.customer.update({
          where: { id },
          data: {
            ...fields,
            ...(customerTier !== undefined ? { customFields: customFields as Prisma.InputJsonObject } : {}),
            isDropshipper,
            dropshipperNumber: isDropshipper ? number : undefined,
            dropshipperPrefix: isDropshipper && dropshipperPrefix !== undefined
              ? dropshipperPrefix?.toUpperCase() || null : undefined,
          },
        });
        // A classification change changes the visible order scope; revoke the old link.
        // Normal customer edits (including an unchanged false checkbox) retain the existing link.
        if (existing.isDropshipper && !isDropshipper) await tx.dropshipPortal.deleteMany({ where: { customerId: id } });
        if (isDropshipper && !existing.isDropshipper) {
          const { linkNonce, tokenHash } = newPortalLink();
          await tx.dropshipPortal.upsert({ where: { customerId: id }, create: { customerId: id, linkNonce, tokenHash }, update: { linkNonce, tokenHash, createdAt: new Date() } });
        }
        const from = customerTierFromFields(existing.customFields);
        const to = customerTierFromFields(customFields);
        const upgrade = CUSTOMER_TIERS.indexOf(to) > CUSTOMER_TIERS.indexOf(from) ? {from,to,eventKey:randomUUID()} : null;
        if (whatsappMembershipConsent !== undefined) {
          const phone = membershipPhone(customer.phone);
          if (whatsappMembershipConsent && !/^\+[1-9]\d{6,14}$/.test(phone)) throw new BadRequestException('Save a valid international phone number before confirming WhatsApp opt-in.');
          await tx.auditLog.create({data:{organizationId,userId,entityType:'customer',entityId:id,action:membershipConsentAction,metadata:{granted:whatsappMembershipConsent,phoneDigest:membershipPhoneDigest(phone)}}});
        }
        if (upgrade) await tx.auditLog.create({data:{organizationId,userId,entityType:'customer',entityId:id,action:membershipEventAction,metadata:upgrade}});
        return {customer,upgrade};
      });
      // Wallet failures never block customer updates or WhatsApp workflows.
      if(customerTier!==undefined||dto.name!==undefined||dropshipperNumber!==undefined) {
        await syncMemberWallet(this.prisma,organizationId,id).catch(()=>this.logger.warn('Google Wallet membership sync not confirmed for '+id));
      }
      if(saved.upgrade) {
        const [,whatsapp] = await Promise.allSettled([
          notifyTelegramTierUpgrade(this.prisma,organizationId,id,saved.upgrade.from,saved.upgrade.to,saved.upgrade.eventKey),
          sendMembershipWhatsApp(this.prisma,organizationId,id,{eventKey:saved.upgrade.eventKey}),
        ]);
        return {...saved.customer,whatsappMembershipStatus:whatsapp.status==='fulfilled'?whatsapp.value?.state:'unknown'};
      }
      return saved.customer;
    } catch (error) {
      this.rethrowCustomerError(error);
    }
  }

  async demoWallet(organizationId:string,userId:string,tier:unknown) {
    const member=await this.prisma.organizationMember.findUnique({where:{organizationId_userId:{organizationId,userId}},select:{role:true,user:{select:{suspendedAt:true}}}});
    if(!member||member.user.suspendedAt||!['OWNER','ADMIN'].includes(member.role))throw new ForbiddenException('Only organization administrators can create Wallet test passes.');
    return walletDemo(organizationId,userId,tier);
  }

  async sendMembershipUpgrade(organizationId:string,userId:string,id:string,consent:unknown,expectedPhone:unknown) {
    return sendMembershipWhatsApp(this.prisma,organizationId,id,{userId,consent,expectedPhone});
  }

  async remove(organizationId: string, id: string) {
    await this.findOne(organizationId, id);
    const customer=await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.update({ where: { id }, data: { isActive: false } });
      await tx.dropshipPortal.deleteMany({ where: { customerId: id } });
      return customer;
    });
    await syncMemberWallet(this.prisma,organizationId,id).catch(()=>this.logger.warn('Google Wallet membership deactivation not confirmed for '+id));
    return customer;
  }
}
