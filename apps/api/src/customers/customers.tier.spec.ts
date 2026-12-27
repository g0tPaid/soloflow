import { CustomersService } from './customers.service';
import { notifyTelegramTierUpgrade } from '../telegram-notifications';
import { sendMembershipWhatsApp } from './whatsapp-membership';
jest.mock('./whatsapp-membership',()=>({...jest.requireActual('./whatsapp-membership'),sendMembershipWhatsApp:jest.fn()}));
jest.mock('../telegram-notifications',()=>({notifyTelegramTierUpgrade:jest.fn()}));
import type { PrismaService } from '../prisma/prisma.service';

describe('customer tier persistence', () => {
  const tx = { $queryRaw: jest.fn(), customer: { update: jest.fn() }, auditLog: { create: jest.fn() } };
  const prisma = { customer: { create: jest.fn(), findFirst: jest.fn() }, $transaction: jest.fn() };
  const service = new CustomersService(prisma as unknown as PrismaService);
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.customer.findFirst.mockResolvedValue({ id: 'customer' });
    tx.$queryRaw.mockResolvedValue([{ isDropshipper: false, dropshipperNumber: null, customFields: { customerTier: 'BRONZE', existing: 'keep' } }]);
    prisma.$transaction.mockImplementation(callback => callback(tx));
  });
  it('defaults omitted and null tiers to Silver when creating a customer', async () => {
    for (const dto of [{ name: 'Customer' }, { name: 'Customer', customerTier: null }]) {
      await service.create('org', dto);
      expect(prisma.customer.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ customFields: { customerTier: 'SILVER' } }) });
    }
  });
  it('stores the chosen tier when creating a customer', async () => {
    await service.create('org', { name: 'Customer', customerTier: 'GOLD' });
    expect(prisma.customer.create).toHaveBeenCalledWith({ data: expect.objectContaining({ customFields: { customerTier: 'GOLD' } }) });
  });
  it('changes or resets the tier without overwriting other custom fields', async () => {
    await service.update('org', 'customer', { customerTier: 'PLATINUM' });
    expect(tx.customer.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ customFields: { customerTier: 'PLATINUM', existing: 'keep' } }) }));
    await service.update('org', 'customer', { customerTier: null });
    expect(tx.customer.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ customFields: { customerTier: 'SILVER', existing: 'keep' } }) }));
  });
  it('leaves customer tier unchanged for unrelated edits', async () => {
    await service.update('org', 'customer', { name: 'Renamed' });
    expect(tx.customer.update.mock.calls[0][0].data).not.toHaveProperty('customFields');
  });
  it('saves or clears the lead source without touching the tier or notifying anyone', async () => {
    await service.update('org', 'customer', { leadSource: 'REFERRAL' });
    expect(tx.customer.update.mock.calls[0][0].data).toMatchObject({ customFields: { customerTier: 'BRONZE', existing: 'keep', leadSource: 'REFERRAL', leadSourceBy: 'STAFF' } });
    expect(tx.customer.update.mock.calls[0][0].data).not.toHaveProperty('leadSource');
    await service.update('org', 'customer', { leadSource: null });
    expect(tx.customer.update.mock.calls[1][0].data.customFields).toMatchObject({ leadSource: null, customerTier: 'BRONZE' });
    expect(sendMembershipWhatsApp).not.toHaveBeenCalled();
    expect(notifyTelegramTierUpgrade).not.toHaveBeenCalled();
  });
  it('notifies after a genuine upward change, not a downgrade or unrelated edit', async () => {
    await service.update('org', 'customer', { customerTier: 'GOLD' });
    expect(notifyTelegramTierUpgrade).toHaveBeenCalledWith(prisma,'org','customer','BRONZE','GOLD',expect.any(String));
    tx.$queryRaw.mockResolvedValue([{isDropshipper:false,dropshipperNumber:null,customFields:{customerTier:'GOLD'}}]);
    await service.update('org','customer',{customerTier:'SILVER'});
    await service.update('org','customer',{customerTier:'GOLD'});
    await service.update('org','customer',{name:'New name'});
    expect(notifyTelegramTierUpgrade).toHaveBeenCalledTimes(1);
    expect(sendMembershipWhatsApp).toHaveBeenCalledTimes(1);
    expect(sendMembershipWhatsApp).toHaveBeenCalledWith(prisma,'org','customer',{eventKey:expect.any(String)});
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:'customer.membership_upgrade',metadata:expect.objectContaining({from:'BRONZE',to:'GOLD'})})}));
  });
});
