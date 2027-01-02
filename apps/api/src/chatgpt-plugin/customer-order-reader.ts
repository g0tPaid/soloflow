import { ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { Prisma } from '@flowbooks/database';
import type { PrismaClient } from '@flowbooks/database';

// Internal data boundary only. The future OAuth resource server must derive
// this identity from a validated access token, never from MCP tool arguments.
export type VerifiedCustomerSubject = Readonly<{ organizationId: string; customerId: string }>;

export const orderStatusSelect = {
  number: true, issueDate: true, status: true, fulfillmentStatus: true,
  shipmentCarrier: true, internationalTrackingNumber: true,
  shippingMethod: true, updatedAt: true,
  fulfillmentEvents: {
    orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
    take: 1, select: { createdAt: true, status: true },
  },
} satisfies Prisma.InvoiceSelect;

export class CustomerOrderReader {
  constructor(private readonly prisma: Pick<PrismaClient, 'invoice'>, private readonly allowedOrganizationId: string) {}

  private scope(subject: VerifiedCustomerSubject) {
    if (!subject?.customerId || !subject.organizationId || !this.allowedOrganizationId ||
        subject.organizationId !== this.allowedOrganizationId) {
      throw new ForbiddenException('Customer authorization required.');
    }
    return {
      organizationId: subject.organizationId, customerId: subject.customerId, vendorId: null,
      customer: { organizationId: subject.organizationId, isActive: true },
      status: { notIn: ['DRAFT', 'VOID'] as ('DRAFT' | 'VOID')[] },
    };
  }

  async list(subject: VerifiedCustomerSubject, offset = 0) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new BadRequestException('Invalid offset.');
    const rows = await this.prisma.invoice.findMany({
      where: this.scope(subject), select: orderStatusSelect,
      orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], skip: offset, take: 21,
    });
    return { orders: rows.slice(0, 20), nextOffset: rows.length > 20 ? offset + 20 : null };
  }

  async get(subject: VerifiedCustomerSubject, orderNumber: string) {
    if (typeof orderNumber !== 'string' || !orderNumber.trim() || orderNumber.length > 128) throw new BadRequestException('Invalid order number.');
    const order = await this.prisma.invoice.findFirst({
      where: { ...this.scope(subject), number: orderNumber.trim() }, select: orderStatusSelect,
    });
    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }
}
