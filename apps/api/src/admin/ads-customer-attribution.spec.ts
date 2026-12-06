import { adsCustomerAttribution } from './ads-customer-attribution';
import type { PrismaService } from '../prisma/prisma.service';

describe('Customer attribution cohort', () => {
  it('counts verified unique customers and payments but excludes pending references', async () => {
    const day = new Date(Date.now()-86400000).toISOString().slice(0,10);
    const capturedAt=day+'T12:00:00Z';
    const prisma = {
      organizationSettings:{findUnique:jest.fn().mockResolvedValue({fxEnabled:false})},
      auditLog:{findMany:jest.fn().mockResolvedValue([
        {entityId:'one',action:'ads.attribution.captured',metadata:{capturedAt}},
        {entityId:'one',action:'ads.attribution.result',metadata:{state:'VERIFIED',clickDate:day,campaignId:'123',campaignName:'Campaign A'}},
        {entityId:'two',action:'ads.attribution.captured',metadata:{capturedAt}},
      ])},
      customer:{findMany:jest.fn().mockResolvedValue([
        {id:'one',invoices:[{status:'PAID',currency:'CNY',total:100,amountPaid:100,totalCost:60},{status:'PARTIAL',currency:'CNY',total:150,amountPaid:20,totalCost:50}]},
        {id:'two',invoices:[{status:'PAID',currency:'CNY',total:900,amountPaid:900,totalCost:0}]}
      ])},
    } as unknown as PrismaService;
    const result = await adsCustomerAttribution(prisma,'org',30,'CNY','UTC');
    expect(result.totals).toMatchObject({leads:1,payingCustomers:1,paidOrders:1,sales:100,recordedCost:60,partialCollections:20});
    expect(result.unverified).toBe(1);
    expect(result.campaigns).toHaveLength(1);
  });
});
