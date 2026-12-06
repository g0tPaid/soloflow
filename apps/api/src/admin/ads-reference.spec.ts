import { createCipheriv, randomBytes } from 'node:crypto';
import { readAdsReference } from './ads-reference';

const key = 'aa'.repeat(32);
const now = 1_800_000_000;
function reference(t: number, g = 'synthetic_click_id') {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key,'hex'), iv);
  cipher.setAAD(Buffer.from('sourcing-center-ad-ref-v1'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({g,t})),cipher.final()]);
  return '[SC-Ads:' + Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url') + ']';
}
describe('Ads references', () => {
  it('accepts server-generated references', () => expect(readAdsReference(reference(now),key,now)).toEqual({g:'synthetic_click_id',t:now}));
  it('rejects invalid, expired and wrong-key references', () => {
    expect(readAdsReference(reference(now-8*86400),key,now)).toBeNull();
    expect(readAdsReference(reference(now), 'bb'.repeat(32),now)).toBeNull();
    expect(readAdsReference(reference(now,'bad click'),key,now)).toBeNull();
    expect(readAdsReference('ordinary WhatsApp message',key,now)).toBeNull();
  });
});
