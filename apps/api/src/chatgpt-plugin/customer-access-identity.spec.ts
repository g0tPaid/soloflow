import type { PrismaClient } from '@flowbooks/database';
import { CustomerAccessIdentity } from './customer-access-identity';
import { ReviewerDemo } from './reviewer-demo';
import { hashPortalToken } from '../customers/dropship-portal-token';

describe('CustomerAccessIdentity', () => {
  const secret = 'test-binding-secret-'.repeat(3);
  const credentialA = 'a'.repeat(43), credentialB = 'b'.repeat(43);
  const hashA = hashPortalToken(credentialA), hashB = hashPortalToken(credentialB);
  const findMany = jest.fn(), findFirst = jest.fn(), customerFind = jest.fn();
  const db = { dropshipPortal: { findMany, findFirst }, customer: { findFirst: customerFind } } as unknown as PrismaClient;
  const make = () => new CustomerAccessIdentity(db, 'org-a', { mode: 'public' }, secret);
  beforeEach(() => {
    jest.resetAllMocks();
    findMany.mockImplementation(async ({where}) => where.tokenHash === hashA
      ? [{tokenHash: hashA, customer: {id:'a',organizationId:'org-a'}}]
      : where.tokenHash === hashB ? [{tokenHash:hashB,customer:{id:'b',organizationId:'org-a'}}] : []);
    findFirst.mockImplementation(async ({where}) => where.customerId==='a' && where.tokenHash===hashA || where.customerId==='b' && where.tokenHash===hashB
      ? {customerId:where.customerId} : null);
    customerFind.mockImplementation(async ({where}) => ({email:where.id+'@example.com'}));
  });

  it('binds each eligible customer to a distinct subject and current saved email', async () => {
    const identity = make();
    const a = await identity.verifyPortalCredential(credentialA);
    const b = await identity.verifyPortalCredential(credentialB);
    expect(a.emailBinding).not.toBe(b.emailBinding);
    expect(a.emailBinding).toMatch(/^[a-f0-9]{64}$/);
    expect(await identity.revalidate(a)).toEqual({customerId:'a',organizationId:'org-a'});
    expect(await identity.revalidate(b)).toEqual({customerId:'b',organizationId:'org-a'});
    expect(customerFind).toHaveBeenCalledWith({where:{id:'a',organizationId:'org-a',isActive:true,dropshipPortal:{tokenHash:hashA}},select:{email:true}});
    expect(identity.allowsSubject({customerId:'a',organizationId:'org-b'})).toBe(false);
  });

  it('revokes existing authorization when the stored email or portal changes', async () => {
    const identity = make();
    const link = await identity.verifyPortalCredential(credentialA);
    customerFind.mockResolvedValueOnce({email:'new@example.com'});
    await expect(identity.revalidate(link)).rejects.toThrow('Account unavailable');
    findFirst.mockResolvedValueOnce(null);
    await expect(identity.revalidate(link)).rejects.toThrow('Unable to verify');
  });

  it('requires a valid saved email and a current email-bound grant', async () => {
    const identity = make();
    customerFind.mockResolvedValueOnce({email:null});
    await expect(identity.verifyPortalCredential(credentialA)).rejects.toThrow('Account unavailable');
    await expect(identity.revalidate({customerId:'a',organizationId:'org-a',portalHash:hashA})).rejects.toThrow('Account unavailable');
  });

  it('keeps single-customer mode restricted when public access is not enabled', async () => {
    const identity = new CustomerAccessIdentity(db,'org-a',{mode:'test',customerId:'a',email:'a@example.com'},secret);
    await expect(identity.verifyPortalCredential(credentialA)).resolves.toMatchObject({customerId:'a'});
    await expect(identity.verifyPortalCredential(credentialB)).rejects.toThrow('Account unavailable');
    expect(identity.allowsSubject({customerId:'b',organizationId:'org-a'})).toBe(false);
  });

  it('preserves the fictional reviewer namespace without consulting customer records', async () => {
    const password='demo-password-'.repeat(3);
    const demo=new ReviewerDemo(password,secret);
    const identity=new CustomerAccessIdentity(db,'org-a',{mode:'public'},secret,demo);
    const linked=demo.authenticate('sc-reviewer',password);
    expect(await identity.revalidate(linked)).toEqual(demo.revalidate(linked));
    expect(customerFind).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
    await expect(make().revalidate(linked)).rejects.toThrow('Account unavailable');
  });
});
