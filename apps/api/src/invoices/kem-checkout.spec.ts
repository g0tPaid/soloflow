import { kemAmount,safeKemUrl } from './kem-checkout';
describe('Kem checkout',()=>{
  it('converts supported currencies using displayed fixed merchant rates',()=>{
    expect(kemAmount('AED',367.25)?.amount).toBe('100.000000');
    expect(kemAmount('USD',25)?.amount).toBe('25.000000');
    expect(kemAmount('USDT',25)?.amount).toBe('25.000000');
    expect(kemAmount('GBP',25)).toBeNull();
    expect(kemAmount('USD',0)).toBeNull();
  });
  it('only permits Kem hosted checkout URLs',()=>{
    expect(safeKemUrl('https://dashboard.business.kemapp.io/pay/pay_123')).toBeTruthy();
    expect(safeKemUrl('https://dashboard.business.kemapp.io.evil.com/pay/pay_123')).toBeNull();
    expect(safeKemUrl('https://dashboard.business.kemapp.io/login')).toBeNull();
  });
});