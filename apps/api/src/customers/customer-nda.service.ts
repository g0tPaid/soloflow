import { BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@flowbooks/database';
import { PrismaService } from '../prisma/prisma.service';
import { DropshipPortalService } from './dropship-portal.service';
import { newPortalLink, shortCodeForHash } from './dropship-portal-token';
import { createCustomerNdaPdf, type CustomerNdaSnapshot } from './customer-nda-pdf';

const CONSENT_TEXT = 'I accept this agreement and consent to electronic signing. I understand that my electronic signature will be attached to this agreement and recorded with the signing time and available audit information.';
const SIGNING_DAYS = 30;
const CustomerNdaStatus = {
  DRAFT: 'DRAFT',
  PENDING: 'PENDING',
  SIGNED: 'SIGNED',
  CANCELLED: 'CANCELLED',
} as const;

const clauses = [
  ['1. PURPOSE', 'The parties wish to discuss or work together on product sourcing, supplier identification, product development, manufacturing, OEM/ODM, packaging, quality control, logistics, purchasing and related commercial activities (the Purpose). Either party may disclose confidential information to the other.'],
  ['2. CONFIDENTIAL INFORMATION', 'Confidential Information includes non-public information disclosed in writing, electronically, visually, orally or otherwise, including product ideas, designs, drawings, specifications, samples, prototypes, photographs, videos, pricing, quotations, supplier or factory information, manufacturing methods, business plans, customer information, technical information, intellectual property and source files, or information reasonably understood to be confidential.'],
  ['3. EXCLUSIONS', 'Confidential Information excludes information the receiving party can demonstrate was publicly available without breach, already lawfully known before disclosure, independently developed without using Confidential Information, or lawfully received from a third party without a confidentiality duty.'],
  ['4. CONFIDENTIALITY OBLIGATIONS', 'Each receiving party shall use Confidential Information only for the Purpose; protect it with reasonable care and at least the care used for its own comparable information; disclose it only to personnel, professional advisers, contractors or providers with a legitimate need to know who are subject to confidentiality obligations; and otherwise obtain the disclosing party\'s prior written consent.'],
  ['5. CUSTOMER PRODUCT AND INTELLECTUAL PROPERTY', 'Original product concepts, designs, drawings, specifications, brand materials, artwork, formulas, prototypes and other intellectual property provided by the Customer shall be treated as Confidential Information and used only for the agreed Purpose. No ownership of pre-existing intellectual property transfers under this Agreement.'],
  ['6. SUPPLIER AND FACTORY INFORMATION', 'Supplier, factory, manufacturer and sourcing information shared by Sourcing Center shall be treated as Confidential Information. The Customer shall not knowingly use it outside the agreed commercial relationship or disclose it to unrelated third parties without prior written consent, except as required by law.'],
  ['7. REQUIRED DISCLOSURE', 'A party required by law, court order or governmental authority to disclose Confidential Information may disclose only what is legally required and, where permitted, shall give reasonable prior notice so protective measures may be sought.'],
  ['8. RETURN OR DESTRUCTION', 'Upon written request, the receiving party shall reasonably return or destroy Confidential Information, except secure automatic backups or records retained under law or for legitimate compliance. Retained information remains confidential.'],
  ['9. TERM', 'This Agreement begins on the Effective Date and continues for two (2) years unless terminated earlier by written agreement. Confidentiality obligations continue for three (3) years after the last disclosure, except trade secrets remain protected while they qualify as trade secrets under applicable law.'],
  ['10. NO OBLIGATION OR WARRANTY', 'Neither party is required to enter a purchase, manufacturing, sourcing, distribution or other transaction. Confidential Information is provided without warranty unless otherwise expressly agreed in writing.'],
  ['11. REMEDIES', 'Unauthorized disclosure or misuse may cause harm not adequately compensated by damages alone. The disclosing party may seek remedies available under applicable law, including injunctive or equitable relief where appropriate.'],
  ['12. GENERAL', 'This Agreement is the parties\' understanding on confidentiality for the Purpose and may be amended only in writing signed by both parties. Assignment requires written consent except to a successor in a merger, reorganization or sale of substantially all relevant assets. If a provision is unenforceable, remaining provisions continue.'],
  ['13. GOVERNING LAW AND JURISDICTION', 'This Agreement is governed by the laws of the People\'s Republic of China, without regard to conflict-of-law principles. The parties shall first seek an amicable resolution; otherwise disputes shall be submitted to a competent court having jurisdiction in Xiamen, Fujian, China, unless otherwise agreed in writing.'],
] as const;

type EventMeta = Record<string, string | number | boolean | null>;

@Injectable()
export class CustomerNdaService {
  constructor(private readonly prisma: PrismaService, private readonly portals: DropshipPortalService) {}

  private async requireAdmin(organizationId: string, userId: string) {
    const member = await this.prisma.organizationMember.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true },
    });
    if (member?.role !== 'OWNER' && member?.role !== 'ADMIN') {
      throw new ForbiddenException('Only organization admins can manage NDAs.');
    }
  }

  private async event(organizationId: string, ndaId: string, action: string, actorType: string, actorId?: string | null, metadata: EventMeta = {}) {
    return this.prisma.customerNdaEvent.create({
      data: { organizationId, ndaId, action, actorType, actorId: actorId ?? null, metadata: metadata as Prisma.InputJsonObject },
    });
  }

  private formatAddress(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
    const address = value as Record<string, unknown>;
    return ['line1', 'line2', 'city', 'state', 'postalCode', 'country']
      .map(key => typeof address[key] === 'string' ? (address[key] as string).trim() : '')
      .filter(Boolean).join(', ');
  }

  private companyAddress(value: unknown): string {
    return this.formatAddress(value);
  }

  private async ensurePortal(customerId: string) {
    const current = await this.prisma.dropshipPortal.findUnique({ where: { customerId }, select: { tokenHash: true } });
    if (current?.tokenHash) return current.tokenHash;
    const link = newPortalLink();
    const saved = await this.prisma.dropshipPortal.upsert({
      where: { customerId },
      create: { customerId, tokenHash: link.tokenHash, linkNonce: link.linkNonce },
      update: { tokenHash: link.tokenHash, linkNonce: link.linkNonce, createdAt: new Date() },
      select: { tokenHash: true },
    });
    return saved.tokenHash;
  }

  private serialize(record: any) {
    return {
      id: record.id,
      number: record.number,
      status: record.status,
      customerId: record.customerId,
      customer: record.customer ? { id: record.customer.id, name: record.customer.name, phone: record.customer.phone, email: record.customer.email } : undefined,
      createdAt: record.createdAt,
      sentAt: record.sentAt,
      lastSentAt: record.lastSentAt,
      signedAt: record.signedAt,
      expiresAt: record.expiresAt,
      cancelledAt: record.cancelledAt,
      sentCount: record.sentCount,
      signerName: record.signerName,
      signerEmail: record.signerEmail,
      signerPhone: record.signerPhone,
      signedPdfSha256: record.signedPdfSha256,
      events: (record.events ?? []).map((item: any) => ({
        id: item.id, action: item.action, actorType: item.actorType, actorId: item.actorId,
        metadata: item.metadata, createdAt: item.createdAt,
      })),
    };
  }

  async listAll(organizationId: string, userId: string) {
    await this.requireAdmin(organizationId, userId);
    const records = await this.prisma.customerNda.findMany({
      where: { organizationId },
      include: {
        customer: { select: { id: true, name: true, phone: true, email: true } },
        events: { orderBy: { createdAt: 'desc' }, take: 30 },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 500,
    });
    return records.map(record => this.serialize(record));
  }

  async listForCustomer(organizationId: string, userId: string, customerId: string) {
    await this.requireAdmin(organizationId, userId);
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, organizationId }, select: { id: true } });
    if (!customer) throw new NotFoundException('Customer not found.');
    const records = await this.prisma.customerNda.findMany({
      where: { organizationId, customerId },
      include: { events: { orderBy: { createdAt: 'desc' }, take: 50 } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return records.map(record => this.serialize(record));
  }

  async create(organizationId: string, userId: string, customerId: string) {
    await this.requireAdmin(organizationId, userId);
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, isActive: true },
      select: { id: true, name: true, email: true, phone: true, address: true, customFields: true },
    });
    if (!customer) throw new NotFoundException('Active customer not found.');
    const active = await this.prisma.customerNda.findFirst({
      where: { organizationId, customerId, status: { in: [CustomerNdaStatus.DRAFT, CustomerNdaStatus.PENDING] } },
      select: { id: true, number: true, status: true },
    });
    if (active) throw new ConflictException('This customer already has an NDA that has not been signed or cancelled.');

    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, settings: { select: { branding: true } } },
    });
    if (!organization) throw new NotFoundException('Organization not found.');
    await this.ensurePortal(customerId);

    const customerAddress = this.formatAddress(customer.address);
    if (!customerAddress) throw new BadRequestException('Add the customer full address to their profile before creating an NDA.');
    const custom = customer.customFields && typeof customer.customFields === 'object' && !Array.isArray(customer.customFields)
      ? customer.customFields as Record<string, unknown> : {};
    const companyName = [custom.companyName, custom.company, custom.businessName].find(value => typeof value === 'string' && value.trim()) as string | undefined;
    const branding = organization.settings?.branding && typeof organization.settings.branding === 'object' && !Array.isArray(organization.settings.branding)
      ? organization.settings.branding as Record<string, unknown> : {};
    const number = 'NDA-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + randomBytes(3).toString('hex').toUpperCase();
    const snapshot: CustomerNdaSnapshot = {
      number,
      createdAt: new Date().toISOString(),
      effectiveDate: 'Upon the Customer electronic signature',
      company: {
        legalName: 'Xiamen Ajmal Seven Color Trading Co Ltd',
        tradingName: 'Sourcing Center / sourcing.center',
        representative: 'AJMAL ABDUL JABBAR AHAMED',
        title: 'Managing Director',
        address: this.companyAddress(branding.address),
        email: typeof branding.email === 'string' ? branding.email : undefined,
        phone: typeof branding.phone === 'string' ? branding.phone : undefined,
        website: typeof branding.website === 'string' ? branding.website : 'https://sourcing.center',
      },
      customer: {
        name: customer.name,
        company: companyName,
        email: customer.email ?? undefined,
        phone: customer.phone ?? undefined,
        address: customerAddress,
      },
      clauses: clauses.map(([title, body]) => ({ title, body })),
    };
    const record = await this.prisma.customerNda.create({
      data: { organizationId, customerId, number, createdById: userId, snapshot: snapshot as unknown as Prisma.InputJsonObject },
    });
    await this.event(organizationId, record.id, 'CREATED', 'ADMIN', userId, { number });
    return this.serialize({ ...record, events: [] });
  }

  // Only the verified WhatsApp gateway may report delivery receipts.
  async recordWhatsappStatuses(authorization: string | undefined, input: unknown) {
    const secret = process.env.WHATSAPP_WELCOME_API_KEY;
    const expected = Buffer.from('Bearer ' + (secret ?? ''));
    const supplied = Buffer.from(authorization ?? '');
    if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new ForbiddenException();
    }
    if (!Array.isArray(input) || input.length > 100) throw new BadRequestException('Invalid delivery receipts.');
    for (const receipt of input) {
      if (!receipt || typeof receipt !== 'object' || typeof receipt.id !== 'string' ||
          !/^wamid\.[A-Za-z0-9_+\/=.-]{1,500}$/.test(receipt.id) ||
          !['sent', 'delivered', 'read', 'failed'].includes(receipt.status)) continue;
      const messageId: string = receipt.id;
      const status: string = receipt.status;
      const action = 'WHATSAPP_' + status.toUpperCase();
      const sent = await this.prisma.customerNdaEvent.findFirst({
        where: { action: { in: ['SENT', 'RESENT'] }, metadata: { path: ['messageId'], equals: messageId } },
        select: { ndaId: true, organizationId: true },
      });
      // Opaque callback data allows receipts arriving before the send response to be recorded.
      const callback = typeof receipt.callback === 'string' ? /^nda:([a-z0-9]{20,40}):([a-f0-9]{32})$/.exec(receipt.callback) : null;
      const nda = sent ?? (callback ? await this.prisma.customerNda.findUnique({
        where: { id: callback[1] }, select: { id: true, organizationId: true },
      }).then(row => row ? { ndaId: row.id, organizationId: row.organizationId } : null) : null);
      if (!nda || (callback && callback[1] !== nda.ndaId)) continue;
      const seconds = Number(receipt.timestamp);
      const timestamp = Number.isFinite(seconds) && seconds > 0 && seconds < 4102444800
        ? new Date(seconds * 1000).toISOString() : null;
      const errorCode = Number.isSafeInteger(receipt.errorCode) ? receipt.errorCode : null;
      const reason = typeof receipt.reason === 'string' ? receipt.reason.replace(/[\r\n\t]/g, ' ').slice(0, 160) : null;
      const id = 'wa_' + createHash('sha256').update(messageId + ':' + status).digest('hex');
      const metadata: EventMeta = { messageId, status, timestamp, errorCode, reason, attempt: callback?.[2] ?? null };
      await this.prisma.customerNdaEvent.upsert({
        where: { id }, update: {},
        create: { id, organizationId: nda.organizationId, ndaId: nda.ndaId, actorType: 'WHATSAPP', action, metadata: metadata as Prisma.InputJsonObject },
      });
    }
    return { ok: true };
  }

  private async gateway(payload: Record<string, unknown>) {
    const url = process.env.WHATSAPP_WELCOME_API_URL;
    const key = process.env.WHATSAPP_WELCOME_API_KEY;
    if (!url || !key) return { state: 'not_configured' };
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json().catch(() => ({})) as { accepted?: boolean; message_id?: string; state?: string };
      if (response.ok && result.accepted && result.message_id) return { state: 'accepted', messageId: result.message_id };
      if (result.state) return { state: result.state };
      return { state: response.status >= 500 ? 'unknown' : 'rejected' };
    } catch {
      return { state: 'unknown' };
    }
  }

  async send(organizationId: string, userId: string, customerId: string, ndaId: string, consent: unknown, resend = false) {
    await this.requireAdmin(organizationId, userId);
    if (consent !== true) throw new BadRequestException('Confirm that the customer has opted in to WhatsApp notifications.');
    const nda = await this.prisma.customerNda.findFirst({
      where: { id: ndaId, organizationId, customerId },
      include: { customer: { select: { id: true, name: true, phone: true, isActive: true } } },
    });
    if (!nda || !nda.customer.isActive) throw new NotFoundException('NDA or active customer not found.');
    if (nda.status === CustomerNdaStatus.SIGNED || nda.status === CustomerNdaStatus.CANCELLED) {
      throw new ConflictException('A signed or cancelled NDA cannot be sent.');
    }
    if (resend && nda.status !== CustomerNdaStatus.PENDING) throw new ConflictException('Only a pending NDA can be resent.');
    const phone = (nda.customer.phone ?? '').replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new BadRequestException('Save the customer phone with its international + country code first.');
    const portalHash = await this.ensurePortal(customerId);
    const code = shortCodeForHash(portalHash);
    const readiness = await this.gateway({ type: 'nda_signature_request', action: 'check' });
    if (readiness.state !== 'ready') {
      await this.event(organizationId, ndaId, 'TEMPLATE_NOT_READY', 'ADMIN', userId, { state: readiness.state });
      return { state: readiness.state };
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const oldHash = nda.tokenHash;
    const expiresAt = new Date(Date.now() + SIGNING_DAYS * 24 * 60 * 60 * 1000);
    const claimed = await this.prisma.customerNda.updateMany({
      where: { id: ndaId, organizationId, customerId, status: nda.status, tokenHash: nda.tokenHash },
      data: { tokenHash, expiresAt },
    });
    if (!claimed.count) throw new ConflictException('The NDA changed before the notification could be sent. Refresh and try again.');
    const path = code + '/nda/' + rawToken;
    const attempt = randomBytes(16).toString('hex');
    const result = await this.gateway({
      callback: 'nda:' + ndaId + ':' + attempt,
      type: 'nda_signature_request',
      action: 'send',
      to: phone.slice(1),
      name: nda.customer.name.replace(/\s+/g, ' ').trim().slice(0, 150),
      path,
    });

    if (result.state === 'accepted' || result.state === 'unknown') {
      const now = new Date();
      const activated = await this.prisma.customerNda.updateMany({
        where: { id: ndaId, organizationId, customerId, tokenHash, status: { in: [CustomerNdaStatus.DRAFT, CustomerNdaStatus.PENDING] } },
        data: {
          status: CustomerNdaStatus.PENDING,
          sentAt: nda.sentAt ?? now,
          lastSentAt: now,
          sentCount: { increment: 1 },
        },
      });
      if (!activated.count) {
        await this.event(organizationId, ndaId, 'SEND_REVOKED_BEFORE_CONFIRMATION', 'ADMIN', userId, { recipientSuffix: phone.slice(-4) });
        return { state: 'cancelled' };
      }
      await this.event(organizationId, ndaId, result.state === 'accepted' ? (resend ? 'RESENT' : 'SENT') : 'SEND_UNCONFIRMED', 'ADMIN', userId, {
        messageId: result.state === 'accepted' ? result.messageId ?? null : null,
        attempt,
        recipientSuffix: phone.slice(-4),
        expiresAt: expiresAt.toISOString(),
        consentConfirmed: true,
      });
      return { state: result.state, signingUrl: 'https://sourcing.center/c/' + path };
    }

    await this.prisma.customerNda.updateMany({
      where: { id: ndaId, organizationId, customerId, tokenHash, status: { in: [CustomerNdaStatus.DRAFT, CustomerNdaStatus.PENDING] } },
      data: { tokenHash: oldHash },
    });
    await this.event(organizationId, ndaId, 'SEND_FAILED', 'ADMIN', userId, { state: result.state, recipientSuffix: phone.slice(-4) });
    return { state: result.state };
  }

  async cancel(organizationId: string, userId: string, customerId: string, ndaId: string) {
    await this.requireAdmin(organizationId, userId);
    const result = await this.prisma.customerNda.updateMany({
      where: { id: ndaId, organizationId, customerId, status: { in: [CustomerNdaStatus.DRAFT, CustomerNdaStatus.PENDING] } },
      data: { status: CustomerNdaStatus.CANCELLED, tokenHash: null, cancelledAt: new Date() },
    });
    if (!result.count) throw new ConflictException('Only an unsigned NDA can be cancelled.');
    await this.event(organizationId, ndaId, 'CANCELLED', 'ADMIN', userId);
    return { cancelled: true };
  }

  async downloadAdmin(organizationId: string, userId: string, customerId: string, ndaId: string) {
    await this.requireAdmin(organizationId, userId);
    const nda = await this.prisma.customerNda.findFirst({ where: { id: ndaId, organizationId, customerId } });
    if (!nda) throw new NotFoundException('NDA not found.');
    await this.event(organizationId, ndaId, 'DOWNLOADED_BY_ADMIN', 'ADMIN', userId);
    const pdf = nda.signedPdf ? Buffer.from(nda.signedPdf) : createCustomerNdaPdf(nda.snapshot as unknown as CustomerNdaSnapshot);
    if (nda.status === CustomerNdaStatus.SIGNED && nda.signedPdfSha256 && createHash('sha256').update(pdf).digest('hex') !== nda.signedPdfSha256) {
      throw new InternalServerErrorException('Signed NDA integrity check failed.');
    }
    return { filename: nda.number + (nda.status === CustomerNdaStatus.SIGNED ? '-signed' : '-draft') + '.pdf', pdf };
  }

  private async resolvePublic(portalToken: unknown, ndaToken: unknown) {
    if (typeof ndaToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ndaToken)) throw new NotFoundException();
    const tokenHash = createHash('sha256').update(ndaToken).digest('hex');
    const nda = await this.prisma.customerNda.findFirst({ where: { tokenHash } });
    if (!nda || nda.status === CustomerNdaStatus.CANCELLED || nda.status === CustomerNdaStatus.DRAFT) throw new NotFoundException();
    if (nda.status === CustomerNdaStatus.PENDING) {
      const portalHash = await this.portals.resolveTokenHash(portalToken);
      const portal = await this.prisma.dropshipPortal.findFirst({
        where: { tokenHash: portalHash, customer: { isActive: true } },
        select: { customerId: true },
      });
      if (!portal || portal.customerId !== nda.customerId || !nda.expiresAt || nda.expiresAt.getTime() <= Date.now()) throw new NotFoundException();
    }
    // Once signed, the high-entropy NDA token remains sufficient to retrieve the immutable signed copy,
    // even if the customer's general private-link token is later rotated.
    return { nda, tokenHash };
  }

  async readPublic(portalToken: unknown, ndaToken: unknown, clientIp?: string, userAgent?: string) {
    const { nda } = await this.resolvePublic(portalToken, ndaToken);
    await this.event(nda.organizationId, nda.id, 'VIEWED', 'CUSTOMER', null, {
      clientIp: (clientIp ?? '').slice(0, 80),
      userAgent: (userAgent ?? '').slice(0, 300),
    });
    return {
      id: nda.id,
      number: nda.number,
      status: nda.status,
      snapshot: nda.snapshot,
      signedAt: nda.signedAt,
      signerName: nda.signerName,
      canDownload: nda.status === CustomerNdaStatus.SIGNED && !!nda.signedPdf,
    };
  }

  async signPublic(portalToken: unknown, ndaToken: unknown, signatureData: unknown, consent: unknown, clientIp?: string, userAgent?: string) {
    if (consent !== true) throw new BadRequestException('You must accept electronic signing before signing.');
    if (typeof signatureData !== 'string' || signatureData.length > 220_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(signatureData)) {
      throw new BadRequestException('Please draw your signature before completing the agreement.');
    }
    const signatureBytes = Buffer.from(signatureData.slice('data:image/jpeg;base64,'.length), 'base64');
    if (signatureBytes.length < 100 || signatureBytes.length > 160_000 ||
      signatureBytes[0] !== 0xff || signatureBytes[1] !== 0xd8 ||
      signatureBytes[signatureBytes.length - 2] !== 0xff || signatureBytes[signatureBytes.length - 1] !== 0xd9) {
      throw new BadRequestException('The signature image is invalid. Please sign again.');
    }
    const { nda, tokenHash } = await this.resolvePublic(portalToken, ndaToken);
    if (nda.status === CustomerNdaStatus.SIGNED) return { state: 'already_signed', signedAt: nda.signedAt };
    if (nda.status !== CustomerNdaStatus.PENDING) throw new ConflictException('This NDA is no longer awaiting signature.');
    const signedAt = new Date();
    const snapshot = nda.snapshot as unknown as CustomerNdaSnapshot;
    const pdf = createCustomerNdaPdf(snapshot, signatureData, signedAt, CONSENT_TEXT, { ip: clientIp, userAgent });
    const pdfHash = createHash('sha256').update(pdf).digest('hex');
    await this.prisma.$transaction(async tx => {
      const updated = await tx.customerNda.updateMany({
        where: { id: nda.id, tokenHash, status: CustomerNdaStatus.PENDING, expiresAt: { gt: signedAt } },
        data: {
          status: CustomerNdaStatus.SIGNED,
          customerSignature: signatureData,
          consentText: CONSENT_TEXT,
          consentAt: signedAt,
          signerName: snapshot.customer.name,
          signerEmail: snapshot.customer.email ?? null,
          signerPhone: snapshot.customer.phone ?? null,
          signedAt,
          signedIp: (clientIp ?? '').slice(0, 80) || null,
          signedUserAgent: (userAgent ?? '').slice(0, 300) || null,
          signedPdf: new Uint8Array(pdf),
          signedPdfSha256: pdfHash,
        },
      });
      if (!updated.count) throw new ConflictException('This NDA was already signed, expired or cancelled.');
      await tx.customerNdaEvent.create({
        data: {
          organizationId: nda.organizationId,
          ndaId: nda.id,
          action: 'SIGNED',
          actorType: 'CUSTOMER',
          metadata: {
            consentText: CONSENT_TEXT,
            signerName: snapshot.customer.name,
            signerEmail: snapshot.customer.email ?? null,
            signerPhone: snapshot.customer.phone ?? null,
            clientIp: (clientIp ?? '').slice(0, 80),
            userAgent: (userAgent ?? '').slice(0, 300),
            verificationMethod: 'customer_private_link',
            signedPdfSha256: pdfHash,
          },
        },
      });
    });
    return { state: 'signed', signedAt, pdfSha256: pdfHash };
  }

  async downloadPublic(portalToken: unknown, ndaToken: unknown, clientIp?: string, userAgent?: string) {
    const { nda } = await this.resolvePublic(portalToken, ndaToken);
    if (nda.status !== CustomerNdaStatus.SIGNED || !nda.signedPdf) throw new NotFoundException();
    const pdf = Buffer.from(nda.signedPdf);
    if (nda.signedPdfSha256 && createHash('sha256').update(pdf).digest('hex') !== nda.signedPdfSha256) {
      throw new InternalServerErrorException('Signed NDA integrity check failed.');
    }
    await this.event(nda.organizationId, nda.id, 'DOWNLOADED_BY_CUSTOMER', 'CUSTOMER', null, {
      clientIp: (clientIp ?? '').slice(0, 80),
      userAgent: (userAgent ?? '').slice(0, 300),
    });
    return { filename: nda.number + '-signed.pdf', pdf };
  }
}
