import { ForbiddenException } from '@nestjs/common';
import type { PrismaClient } from '@flowbooks/database';
import { hashPortalToken, hashPrefixForShortCode } from '../customers/dropship-portal-token';
import type { VerifiedCustomerSubject } from './customer-order-reader';

export type LinkedCustomer = VerifiedCustomerSubject & { portalHash: string };

// Use only inside a first-party authorization/consent page. Never expose
// portal bearer links or their hashes to an MCP tool or to ChatGPT.
export class CustomerLinkIdentity {
  constructor(private readonly prisma: Pick<PrismaClient, 'dropshipPortal'>, private readonly organizationId: string) {}

  private denied(): never {
    throw new ForbiddenException('Unable to verify customer account.');
  }

  async verifyPortalCredential(credential: unknown): Promise<LinkedCustomer> {
    if (!this.organizationId || typeof credential !== 'string') this.denied();
    const value = credential.trim();
    const prefix = hashPrefixForShortCode(value);
    if (!prefix && !/^[A-Za-z0-9_-]{43}$/.test(value)) this.denied();
    const rows = await this.prisma.dropshipPortal.findMany({
      where: {
        tokenHash: prefix ? { startsWith: prefix } : hashPortalToken(value),
        customer: { organizationId: this.organizationId, isActive: true },
      },
      select: { tokenHash: true, customer: { select: { id: true, organizationId: true } } },
      take: 2,
    });
    if (rows.length !== 1) this.denied();
    return { customerId: rows[0].customer.id, organizationId: rows[0].customer.organizationId, portalHash: rows[0].tokenHash };
  }

  // Revalidate on every authenticated request, not just when linking.
  // Rotating or revoking the private portal link invalidates the connection.
  async revalidate(link: LinkedCustomer): Promise<VerifiedCustomerSubject> {
    if (!link || !this.organizationId || link.organizationId !== this.organizationId ||
        !link.customerId || !/^[a-f0-9]{64}$/.test(link.portalHash)) this.denied();
    const record = await this.prisma.dropshipPortal.findFirst({
      where: { customerId: link.customerId, tokenHash: link.portalHash,
        customer: { organizationId: this.organizationId, isActive: true } },
      select: { customerId: true },
    });
    if (!record) this.denied();
    return { organizationId: this.organizationId, customerId: record.customerId };
  }
}
