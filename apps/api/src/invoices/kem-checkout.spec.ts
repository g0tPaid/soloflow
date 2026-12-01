import { kemAmount,safeKemUrl,getKemQuote } from './kem-checkout';
import { createPortalInvoiceToken } from '../customers/portal-invoice-token';
import { createPublicInvoiceToken } from './public-invoice-token';
import type { PrismaService } from '../prisma/prisma.service';
describe('Kem checkout',()=>{
  it('converts supported currencies using displayed fixed merchant rates',()=>{
    expect(kemAmount('AED',367.25)?.amount).toBe('100.000000');
    expect(kemAmount('USD',25)?.amount).toBe('25.000000');
    expect(kemAmount('USDT',25)?.amount).toBe('25.000000');
    expect(kemAmount('EUR',92,0.92)?.amount).toBe('100.000000');
    expect(kemAmount('EUR',92,0.92)?.rate).toContain('merchant configured');
    expect(kemAmount('EUR',92)).toBeNull();
    expect(kemAmount('EUR',92,0)).toBeNull();
    expect(kemAmount('EUR',92,NaN)).toBeNull();
    expect(kemAmount('GBP',25)).toBeNull();
    expect(kemAmount('USD',0)).toBeNull();
  });
  it('only permits Kem hosted checkout URLs',()=>{
    expect(safeKemUrl('https://dashboard.business.kemapp.io/pay/pay_123')).toBeTruthy();
    expect(safeKemUrl('https://dashboard.business.kemapp.io.evil.com/pay/pay_123')).toBeNull();
    expect(safeKemUrl('https://dashboard.business.kemapp.io/login')).toBeNull();
  });
});
describe('Kem invoice capability validation',()=>{
  const org='kem-test-org';
  const invoiceId='test-invoice';
  const portalHash='test-portal-hash';
  const bill={number:'INV-1',currency:'USD',status:'SENT',total:25,amountPaid:0,customerId:'customer-1',vendorId:null};
  const envKeys=['JWT_SECRET','KEM_ORGANIZATION_ID','KEM_API_SECRET'] as const;
  let saved: (string|undefined)[];
  beforeEach(()=>{
    saved=envKeys.map(k=>process.env[k]);
    process.env.JWT_SECRET='test-only-kem-signing-key';
    process.env.KEM_ORGANIZATION_ID=org;
    process.env.KEM_API_SECRET='sk_live_test_placeholder';
  });
  afterEach(()=>{
    envKeys.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];});
  });
  function mockPortal(hash:string|null){
    const findFirst=jest.fn().mockResolvedValueOnce({id:invoiceId,customerId:'customer-1',customer:{dropshipPortal:hash?{tokenHash:hash}:null}}).mockResolvedValueOnce(bill);
    return {findFirst,prisma:{invoice:{findFirst}} as unknown as PrismaService};
  }
  it('accepts a signed active portal invoice with a scoped current balance lookup',async()=>{
    const {findFirst,prisma}=mockPortal(portalHash);
    await expect(getKemQuote(prisma,createPortalInvoiceToken(invoiceId,portalHash))).resolves.toMatchObject({amount:'25.000000',balance:'25.00'});
    expect(findFirst.mock.calls[0][0].where).toMatchObject({id:invoiceId,organizationId:org,vendorId:null,customer:{isActive:true}});
    expect(findFirst.mock.calls[1][0].where).toMatchObject({id:invoiceId,organizationId:org,customerId:'customer-1',customer:{isActive:true,dropshipPortal:{tokenHash:portalHash}}});
  });
  it('rejects revoked or rotated private links before quoting',async()=>{
    for(const hash of [null,'rotated-hash']){
      const {findFirst,prisma}=mockPortal(hash);
      await expect(getKemQuote(prisma,createPortalInvoiceToken(invoiceId,portalHash))).rejects.toMatchObject({status:404});
      expect(findFirst).toHaveBeenCalledTimes(1);
    }
  });
  it('rejects a missing organization-scoped portal invoice',async()=>{
    const findFirst=jest.fn().mockResolvedValue(null);
    await expect(getKemQuote({invoice:{findFirst}} as unknown as PrismaService,createPortalInvoiceToken(invoiceId,portalHash))).rejects.toMatchObject({status:404});
  });
  it('quotes the outstanding EUR balance using only the merchant configured rate',async()=>{
    const findFirst=jest.fn().mockResolvedValue({...bill,currency:'EUR',total:100,amountPaid:8});
    const findUnique=jest.fn().mockResolvedValue({fxRates:{EUR:0.92}});
    const prisma={invoice:{findFirst},organizationSettings:{findUnique}} as unknown as PrismaService;
    const token=createPublicInvoiceToken(org,invoiceId);
    await expect(getKemQuote(prisma,token)).resolves.toMatchObject({currency:'EUR',balance:'92.00',amount:'100.000000'});
    expect(findUnique).toHaveBeenCalledWith({where:{organizationId:org},select:{fxRates:true}});
    findUnique.mockResolvedValue({fxRates:{EUR:0}});
    await expect(getKemQuote(prisma,token)).rejects.toMatchObject({status:503});
  });
  it('reports the exact reason without allowing payment for a draft',async()=>{
    const findFirst=jest.fn().mockResolvedValue({...bill,currency:'EUR',status:'DRAFT'});
    const prisma={invoice:{findFirst}} as unknown as PrismaService;
    await expect(getKemQuote(prisma,createPublicInvoiceToken(org,invoiceId))).rejects.toMatchObject({response:{code:'KEM_DRAFT'}});
    findFirst.mockResolvedValue({...bill,total:25,amountPaid:25});
    await expect(getKemQuote(prisma,createPublicInvoiceToken(org,invoiceId))).rejects.toMatchObject({response:{code:'KEM_NO_BALANCE'}});
  });
  it('preserves regular signed invoice support and rejects other merchants',async()=>{
    const findFirst=jest.fn().mockResolvedValue(bill);
    const prisma={invoice:{findFirst}} as unknown as PrismaService;
    await expect(getKemQuote(prisma,createPublicInvoiceToken(org,invoiceId))).resolves.toMatchObject({amount:'25.000000'});
    await expect(getKemQuote(prisma,createPublicInvoiceToken('other-org',invoiceId))).rejects.toMatchObject({status:404});
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});
