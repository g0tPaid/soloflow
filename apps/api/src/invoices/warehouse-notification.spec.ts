import { sendWarehouseNotification, warehouseNotificationStatus } from './warehouse-notification';

describe('warehouse WhatsApp notification', () => {
  const oldEnv = { ...process.env };
  const oldFetch = global.fetch;
  const invoice = { id: 'inv', number: 'INV-1', status: 'PAID', total: 10, amountPaid: 10, fulfillmentStatus: 'WAREHOUSE_RECEIVED', customer: { id: 'customer', name: 'Buyer', phone: '+12025550123', isActive: true, dropshipPortal: { customerId: 'customer', tokenHash: 'a'.repeat(64) } } };
  const prisma = {
    organizationMember: { findUnique: jest.fn() },
    invoice: { findFirst: jest.fn() },
    auditLog: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  beforeEach(() => {
    jest.resetAllMocks();
    process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID = 'org';
    process.env.WHATSAPP_WELCOME_API_URL = 'https://gateway.example/send';
    process.env.WHATSAPP_WELCOME_API_KEY = 'test-only';
    global.fetch = jest.fn();
    prisma.organizationMember.findUnique.mockResolvedValue({ role: 'ADMIN' });
    prisma.invoice.findFirst.mockResolvedValue(invoice);
    prisma.auditLog.findFirst.mockResolvedValue(null);
    prisma.auditLog.create.mockResolvedValue({ id: 'log' });
    prisma.auditLog.update.mockResolvedValue({});
    prisma.$transaction.mockImplementation(cb => cb(prisma));
  });
  afterEach(() => { process.env = { ...oldEnv }; global.fetch = oldFetch; });
  it('requires reached warehouse, verified payment and consent', async () => {
    prisma.invoice.findFirst.mockResolvedValue({ ...invoice, fulfillmentStatus: null });
    expect((await warehouseNotificationStatus(prisma as never,'org','user','inv')).eligible).toBe(false);
    await expect(sendWarehouseNotification(prisma as never,'org','user','inv',true,invoice.customer.phone)).rejects.toThrow();
    await expect(sendWarehouseNotification(prisma as never,'org','user','inv',false,invoice.customer.phone)).rejects.toThrow();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('rejects different recipient and previously attempted notifications', async () => {
    await expect(sendWarehouseNotification(prisma as never,'org','user','inv',true,'+12025550124')).rejects.toThrow();
    prisma.auditLog.findFirst.mockResolvedValue({ metadata: { state: 'accepted' }, createdAt: new Date() });
    await expect(sendWarehouseNotification(prisma as never,'org','user','inv',true,invoice.customer.phone)).rejects.toThrow();
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('records template not ready without claiming delivery', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(new Response(JSON.stringify({ state:'template_not_ready' }), { status: 409 }));
    expect(await sendWarehouseNotification(prisma as never,'org','user','inv',true,invoice.customer.phone)).toEqual({state:'template_not_ready'});
    expect(prisma.auditLog.update).toHaveBeenCalledWith({where:{id:'log'},data:{metadata:{state:'template_not_ready'}}});
  });
});
