import { createDecipheriv } from 'node:crypto';

const maxAge = 7 * 24 * 60 * 60;
export type AdsReference = { g: string; t: number };

export function readAdsReference(text: unknown, key = process.env.ADS_ATTRIBUTION_KEY, now = Math.floor(Date.now()/1000)): AdsReference | null {
  if (typeof text !== 'string' || !key || !/^[a-f0-9]{64}$/.test(key)) return null;
  const match = /\[SC-Ads:([A-Za-z0-9_-]{45,400})\]/.exec(text);
  if (!match) return null;
  try {
    const wire = Buffer.from(match[1], 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), wire.subarray(0,12));
    decipher.setAAD(Buffer.from('sourcing-center-ad-ref-v1'));
    decipher.setAuthTag(wire.subarray(12,28));
    const payload = JSON.parse(Buffer.concat([decipher.update(wire.subarray(28)),decipher.final()]).toString('utf8')) as AdsReference;
    if (typeof payload.g !== 'string' || !/^[A-Za-z0-9_-]{8,180}$/.test(payload.g) || !Number.isInteger(payload.t) || payload.t < now-maxAge || payload.t > now+300) return null;
    return payload;
  } catch { return null; }
}
