import { BadRequestException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma } from '@flowbooks/database';
import { PrismaService } from '../prisma/prisma.service';
import { newPortalLink, shortCodeForHash, tokenForNonce, hashPortalToken } from '../customers/dropship-portal-token';
import { normalizeWhatsAppNumber } from './phone';
import { WHATSAPP_TRANSPORT, type WhatsAppTransport } from './transport';
import {
  normalizeConfig, validateConfigInput, WHATSAPP_TRIGGERS,
  type WhatsAppConfig, type WhatsAppParamSource, type WhatsAppTrigger,
} from './whatsapp.types';

export const MAX_ATTEMPTS = 5;
const STALE_SENDING_MS = 5 * 60_000;
const NOT_CONFIGURED_DELAY_MS = 5 * 60_000;

/** 30s, 2m, 8m, 32m between automatic retries, with up to 20% jitter. Only for "provably not sent" failures. */
export function retryDelayMs(attempt: number, random = Math.random()): number {
  const base = 30_000 * 4 ** Math.max(0, attempt - 1);
  return Math.min(base, 6 * 3_600_000) * (1 + random * 0.2);
}

export function privateLinkUrl(shortCode: string): string {
  return 'https://sourcing.center/c/' + shortCode;
}

/** WhatsApp body parameters cannot contain newlines/tabs or long runs of spaces. */
export function cleanParam(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 1000) || '-';
}

export interface EnqueueInput {
  customerId: string;
  /** Unique per business event, e.g. `invoice:<id>:created`. */
  dedupeKey: string;
  context?: Partial<Record<WhatsAppParamSource, string>>;
}

export const OUTBOX_PUBLIC_SELECT = {
  id: true, trigger: true, status: true, attempts: true, nextAttemptAt: true, lastError: true,
  templateName: true, language: true, context: true, createdAt: true, sentAt: true, recipient: true,
} as const;

function maskRecipient(to: string) {
  return '+' + to.slice(0, 3) + '*'.repeat(Math.max(0, to.length - 5)) + to.slice(-2);
}

@Injectable()
export class WhatsAppAutomationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('WhatsAppAutomation');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(WHATSAPP_TRANSPORT) private readonly transport?: WhatsAppTransport,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.WHATSAPP_WORKER === 'false') return;
    this.timer = setInterval(() => { void this.tick().catch(() => this.logger.warn('worker tick failed')); }, 15_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ---- settings -----------------------------------------------------------

  async getConfig(organizationId: string): Promise<WhatsAppConfig> {
    const row = await this.prisma.whatsAppSettings.findUnique({ where: { organizationId } });
    return normalizeConfig(row?.config);
  }

  async saveConfig(organizationId: string, input: unknown): Promise<WhatsAppConfig> {
    const error = validateConfigInput(input);
    if (error) throw new BadRequestException(error);
    const current = await this.getConfig(organizationId);
    const raw = input as { enabled?: Record<string, boolean>; templates?: Record<string, object> };
    const merged = normalizeConfig({
      enabled: { ...current.enabled, ...raw.enabled },
      templates: Object.fromEntries(WHATSAPP_TRIGGERS.map((t) => [t, { ...current.templates[t], ...(raw.templates?.[t] ?? {}) }])),
    });
    await this.prisma.whatsAppSettings.upsert({
      where: { organizationId },
      create: { organizationId, config: merged as unknown as Prisma.InputJsonValue },
      update: { config: merged as unknown as Prisma.InputJsonValue },
    });
    return merged;
  }

  // ---- enqueue (called after a business event has been committed) ---------

  /**
   * Never throws: automation must not break customers, invoices or payments.
   * Returns the outbox id, or null when nothing was queued.
   */
  async enqueue(organizationId: string, trigger: WhatsAppTrigger, input: EnqueueInput): Promise<string | null> {
    try {
      const config = await this.getConfig(organizationId);
      if (!config.enabled[trigger]) return null;
      const customer = await this.prisma.customer.findFirst({
        where: { id: input.customerId, organizationId, isActive: true },
      });
      if (!customer) return null;
      const fields = customer.customFields && typeof customer.customFields === 'object' && !Array.isArray(customer.customFields)
        ? (customer.customFields as Record<string, unknown>) : {};
      if (fields.whatsappOptIn !== true) return null;
      const to = normalizeWhatsAppNumber(customer.phone);
      if (!to) return null;
      const template = config.templates[trigger];
      const customerId = customer.dropshipperNumber
        ? `${customer.dropshipperPrefix ?? ''}${customer.dropshipperNumber}` : customer.id;
      const context: Record<string, string> = {
        customer_name: customer.name, customer_id: customerId, ...input.context,
      };
      const row = await this.prisma.whatsAppOutbox.create({
        data: {
          organizationId, customerId: customer.id, trigger, dedupeKey: input.dedupeKey, recipient: to,
          templateName: template.name, language: template.language,
          params: template.params, context,
          status: 'PENDING_CONFIRMATION',
        },
        select: { id: true },
      });
      return row.id;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        this.logger.warn(`enqueue failed for ${trigger}`); // no payload, recipient or link in logs
      }
      return null;
    }
  }

  // ---- operator actions ---------------------------------------------------

  async list(organizationId: string) {
    const rows = await this.prisma.whatsAppOutbox.findMany({
      where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 30, select: OUTBOX_PUBLIC_SELECT,
    });
    return rows.map(({ recipient, context, ...rest }) => ({
      ...rest,
      recipient: maskRecipient(recipient),
      customerName: (context as { customer_name?: string } | null)?.customer_name ?? null,
    }));
  }

  /** Manual send confirmation: moves a pending message to the send queue and attempts it once now. */
  async confirm(organizationId: string, id: string) {
    const moved = await this.prisma.whatsAppOutbox.updateMany({
      where: { id, organizationId, status: 'PENDING_CONFIRMATION' },
      data: { status: 'QUEUED', nextAttemptAt: new Date(), lastError: null },
    });
    if (!moved.count) await this.requireExisting(organizationId, id);
    await this.processOne(id);
    return this.status(organizationId, id);
  }

  async cancel(organizationId: string, id: string) {
    const res = await this.prisma.whatsAppOutbox.updateMany({
      where: { id, organizationId, status: { in: ['PENDING_CONFIRMATION', 'QUEUED', 'FAILED', 'AMBIGUOUS'] } },
      data: { status: 'CANCELLED', nextAttemptAt: null },
    });
    if (!res.count) await this.requireExisting(organizationId, id);
    return this.status(organizationId, id);
  }

  /** Re-send a failed or ambiguous message. Ambiguous ones need the operator to accept the duplicate risk. */
  async retry(organizationId: string, id: string, acknowledgeDuplicateRisk: boolean) {
    const row = await this.requireExisting(organizationId, id);
    if (row.status === 'AMBIGUOUS' && !acknowledgeDuplicateRisk) {
      throw new BadRequestException('The earlier attempt may have been delivered. Check the customer chat, then confirm the resend.');
    }
    if (row.status !== 'AMBIGUOUS' && row.status !== 'FAILED') throw new BadRequestException('This message cannot be retried.');
    await this.prisma.whatsAppOutbox.updateMany({
      where: { id, organizationId, status: row.status },
      data: { status: 'QUEUED', attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
    await this.processOne(id);
    return this.status(organizationId, id);
  }

  private async requireExisting(organizationId: string, id: string) {
    const row = await this.prisma.whatsAppOutbox.findFirst({ where: { id, organizationId }, select: { id: true, status: true } });
    if (!row) throw new NotFoundException('Message not found');
    return row;
  }

  private async status(organizationId: string, id: string) {
    const row = await this.prisma.whatsAppOutbox.findFirst({ where: { id, organizationId }, select: { id: true, status: true, attempts: true, lastError: true } });
    if (!row) throw new NotFoundException('Message not found');
    return row;
  }

  // ---- worker -------------------------------------------------------------

  async tick(now = new Date()) {
    // A crash while SENDING means we cannot know whether it went out: never auto-resend.
    await this.prisma.whatsAppOutbox.updateMany({
      where: { status: 'SENDING', lockedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
      data: { status: 'AMBIGUOUS', lastError: 'interrupted' },
    });
    const due = await this.prisma.whatsAppOutbox.findMany({
      where: { status: 'QUEUED', nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: 'asc' }, take: 10, select: { id: true },
    });
    for (const { id } of due) await this.processOne(id, now);
  }

  async processOne(id: string, now = new Date()) {
    if (!this.transport) return;
    // Atomic claim: only one worker can move QUEUED to SENDING.
    const claim = await this.prisma.whatsAppOutbox.updateMany({
      where: { id, status: 'QUEUED', nextAttemptAt: { lte: now } },
      data: { status: 'SENDING', lockedAt: now, attempts: { increment: 1 } },
    });
    if (!claim.count) return;
    const row = await this.prisma.whatsAppOutbox.findUnique({ where: { id } });
    if (!row) return;
    const finish = (data: Prisma.WhatsAppOutboxUpdateManyMutationInput) =>
      this.prisma.whatsAppOutbox.updateMany({ where: { id, status: 'SENDING' }, data: { lockedAt: null, ...data } });

    if (!this.transport.configured) {
      // Not an attempt: give the claim back.
      await finish({ status: 'QUEUED', attempts: row.attempts - 1, nextAttemptAt: new Date(now.getTime() + NOT_CONFIGURED_DELAY_MS), lastError: 'not_configured' });
      return;
    }

    const params = row.params as WhatsAppParamSource[];
    const context = row.context as Record<string, string>;
    let link: string | null = null;
    if (params.includes('private_link')) {
      link = await this.resolveLink(row.organizationId, row.customerId);
      if (!link) { await finish({ status: 'FAILED', lastError: 'private_link_unavailable' }); return; }
    }
    const values = params.map((p) => cleanParam(p === 'private_link' ? link! : context[p] ?? '-'));
    const result = await this.transport.send({
      to: row.recipient, type: 'template', name: row.templateName, language: row.language,
      components: values.length ? [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }] : [],
    });
    this.logger.log(`outbox ${row.id} ${row.trigger} attempt ${row.attempts} -> ${result.outcome} (${result.code})`);

    if (result.outcome === 'sent') {
      await finish({ status: 'SENT', sentAt: new Date(), providerMessageId: result.providerMessageId ?? null, lastError: null, nextAttemptAt: null });
    } else if (result.outcome === 'rejected') {
      await finish({ status: 'FAILED', lastError: result.code, nextAttemptAt: null });
    } else if (result.outcome === 'not_sent') {
      if (row.attempts >= MAX_ATTEMPTS) await finish({ status: 'FAILED', lastError: result.code, nextAttemptAt: null });
      else await finish({ status: 'QUEUED', lastError: result.code, nextAttemptAt: new Date(now.getTime() + retryDelayMs(row.attempts)) });
    } else {
      await finish({ status: 'AMBIGUOUS', lastError: result.code, nextAttemptAt: null });
    }
  }

  /**
   * The customer's existing private link, created on first use. Links whose original token can no
   * longer be reconstructed are never silently replaced (that would break a link already shared).
   */
  async resolveLink(organizationId: string, customerId: string): Promise<string | null> {
    const customer = await this.prisma.customer.findFirst({ where: { id: customerId, organizationId, isActive: true }, select: { id: true } });
    if (!customer) return null;
    let portal = await this.prisma.dropshipPortal.findUnique({ where: { customerId }, select: { linkNonce: true, tokenHash: true } });
    if (!portal) {
      const fresh = newPortalLink();
      try {
        await this.prisma.dropshipPortal.create({ data: { customerId, linkNonce: fresh.linkNonce, tokenHash: fresh.tokenHash } });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) return null;
      }
      portal = await this.prisma.dropshipPortal.findUnique({ where: { customerId }, select: { linkNonce: true, tokenHash: true } });
    }
    if (!portal?.linkNonce) return null;
    const token = tokenForNonce(portal.linkNonce);
    const hash = hashPortalToken(token);
    if (hash !== portal.tokenHash) return null;
    return privateLinkUrl(shortCodeForHash(hash));
  }
}
