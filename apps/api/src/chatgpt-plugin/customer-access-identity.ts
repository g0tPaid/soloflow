import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@flowbooks/database';
import { CustomerLinkIdentity, type LinkedCustomer } from './customer-link-identity';
import { demoNamespace, type ReviewerDemo } from './reviewer-demo';
import type { VerifiedCustomerSubject } from './customer-order-reader';

type Options = { mode: 'public' } | { mode: 'test'; customerId: string; email: string };
type BoundCustomer = LinkedCustomer & { emailBinding: string };
const denied = () => new Error('Account unavailable.');

// Only verified, active customers of the configured organization are eligible.
// The HMAC also invalidates existing authorization if the email changes.
export class CustomerAccessIdentity extends CustomerLinkIdentity {
  constructor(private readonly db: Pick<PrismaClient, 'customer' | 'dropshipPortal'>,
    private readonly orgId: string, private readonly options: Options,
    private readonly bindingSecret: string, private readonly demo?: ReviewerDemo) {
    super(db, orgId);
    if (!orgId || bindingSecret.length < 32 || (options.mode === 'test' && (!options.customerId || !options.email))) throw denied();
  }

  allowsSubject(subject: VerifiedCustomerSubject) {
    return !!subject?.customerId && subject.organizationId === this.orgId &&
      (this.options.mode === 'public' || subject.customerId === this.options.customerId);
  }

  private async emailBinding(link: LinkedCustomer) {
    if (!this.allowsSubject(link)) throw denied();
    const customer = await this.db.customer.findFirst({
      where: { id: link.customerId, organizationId: this.orgId, isActive: true,
        dropshipPortal: { tokenHash: link.portalHash } },
      select: { email: true },
    });
    const email = customer?.email?.trim();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        (this.options.mode === 'test' && email.toLowerCase() !== this.options.email.toLowerCase())) throw denied();
    return createHmac('sha256', this.bindingSecret).update(JSON.stringify(['customer-email-v1', this.orgId, link.customerId, link.portalHash, email])).digest('hex');
  }

  override async verifyPortalCredential(credential: unknown): Promise<BoundCustomer> {
    const link = await super.verifyPortalCredential(credential);
    return { ...link, emailBinding: await this.emailBinding(link) };
  }

  override async revalidate(link: LinkedCustomer): Promise<VerifiedCustomerSubject> {
    if (!link) throw denied();
    if (demoNamespace(link)) {
      if (!this.demo) throw denied();
      return this.demo.revalidate(link);
    }
    const subject = await super.revalidate(link);
    const stored = (link as Partial<BoundCustomer>).emailBinding;
    if (typeof stored !== 'string' || !/^[a-f0-9]{64}$/.test(stored)) throw denied();
    const current = await this.emailBinding(link);
    if (!timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(current, 'hex'))) throw denied();
    return subject;
  }
}
