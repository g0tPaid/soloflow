import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PrismaService } from './prisma/prisma.service';
import { telegramEnabled } from './telegram-notifications';
import { shortCodeForHash } from './customers/dropship-portal-token';

export function verifiedTelegramUser(raw: unknown, botToken: string, now = Date.now()): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8192 || !botToken) return null;
  try {
    const params = new URLSearchParams(raw);
    const entries = Array.from(params.entries());
    if (new Set(entries.map(([key]) => key)).size !== entries.length) return null;
    const hash = params.get('hash') || '';
    if (!/^[a-f0-9]{64}$/.test(hash)) return null;
    const auth = params.get('auth_date') || '';
    if (!/^\d{1,12}$/.test(auth)) return null;
    const age = Math.floor(now / 1000) - Number(auth);
    if (age < -30 || age > 300) return null;
    const check = entries.filter(([key]) => key !== 'hash')
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, value]) => key + '=' + value).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(check).digest();
    if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || user.is_bot === true) return null;
    return String(user.id);
  } catch { return null; }
}

export async function miniAppDashboard(prisma: PrismaService, initData: unknown) {
  if (!telegramEnabled()) return { status: 503, body: { state: 'unavailable' } };
  const chatId = verifiedTelegramUser(initData, process.env.TELEGRAM_BOT_TOKEN!);
  if (!chatId) return { status: 401, body: { state: 'unauthorized' } };
  const organizationId = process.env.TELEGRAM_ORGANIZATION_ID!;
  const bindings = await prisma.auditLog.findMany({
    where: { organizationId, entityType: 'customer', action: 'customer.telegram_binding',
      AND: [{ metadata: { path: ['chatId'], equals: chatId } }, { metadata: { path: ['active'], equals: true } }] },
    select: { entityId: true, metadata: true }, take: 2,
  });
  if (bindings.length !== 1) return { status: 200, body: { state: 'unlinked' } };
  const binding = bindings[0];
  const data = binding.metadata;
  if (!binding.entityId || !data || typeof data !== 'object' || Array.isArray(data) || typeof data.portalHash !== 'string' || !/^[a-f0-9]{64}$/.test(data.portalHash)) {
    return { status: 200, body: { state: 'unlinked' } };
  }
  const portal = await prisma.dropshipPortal.findFirst({
    where: { customerId: binding.entityId, tokenHash: data.portalHash, customer: { organizationId, isActive: true } },
    select: { tokenHash: true },
  });
  if (!portal) return { status: 200, body: { state: 'unlinked' } };
  return { status: 200, body: { state: 'connected', path: '/c/' + shortCodeForHash(portal.tokenHash) } };
}
