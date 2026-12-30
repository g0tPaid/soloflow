import { createHmac, timingSafeEqual } from 'node:crypto';
import { raw, type Request, type Response } from 'express';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { perfumeReplies } from './perfume-reply';
import { phoneIdPattern, userIdPattern, readWhatsAppMessageIdentity } from './whatsapp-inbound-identity';
import { processQcReplies } from './invoices/qc-notification';
import { newPortalLink, shortCodeForHash } from './customers/dropship-portal-token';
import { readAdsReference, type AdsReference } from './admin/ads-reference';
import { findAdsClickCampaign } from './admin/google-ads-reporting';
import { adsClickDigest, reconcileAdsClicks } from './admin/ads-reconcile';

// Shared or unknown calling codes are left blank for staff confirmation.
const callingCodes = new Map('971:AE 966:SA 974:QA 968:OM 973:BH 965:KW 86:CN 91:IN 92:PK 880:BD 94:LK 977:NP 44:GB 33:FR 49:DE 39:IT 34:ES 351:PT 31:NL 32:BE 43:AT 41:CH 45:DK 46:SE 47:NO 358:FI 48:PL 420:CZ 421:SK 36:HU 40:RO 359:BG 30:GR 353:IE 354:IS 352:LU 370:LT 371:LV 372:EE 380:UA 375:BY 90:TR 20:EG 27:ZA 234:NG 254:KE 233:GH 212:MA 213:DZ 216:TN 218:LY 251:ET 255:TZ 256:UG 260:ZM 263:ZW 237:CM 225:CI 221:SN 249:SD 211:SS 962:JO 961:LB 964:IQ 98:IR 972:IL 970:PS 967:YE 963:SY 93:AF 60:MY 65:SG 62:ID 63:PH 66:TH 84:VN 855:KH 856:LA 95:MM 673:BN 81:JP 82:KR 852:HK 853:MO 886:TW 976:MN 61:AU 64:NZ 679:FJ 675:PG 52:MX 55:BR 54:AR 56:CL 57:CO 51:PE 58:VE 593:EC 591:BO 595:PY 598:UY 502:GT 503:SV 504:HN 505:NI 506:CR 507:PA 53:CU 509:HT 994:AZ 995:GE 374:AM 998:UZ 996:KG 992:TJ 993:TM 960:MV 975:BT 264:NA 267:BW 230:MU 248:SC 250:RW 257:BI 258:MZ 244:AO 243:CD 242:CG 241:GA 236:CF 235:TD 227:NE 226:BF 223:ML 224:GN 220:GM 232:SL 231:LR 229:BJ 228:TG 222:MR 252:SO 253:DJ 291:ER 261:MG 265:MW 266:LS 268:SZ 355:AL 387:BA 381:RS 382:ME 389:MK 385:HR 386:SI 373:MD 356:MT 357:CY 376:AD 377:MC 378:SM 423:LI 383:XK'.split(' ').map(pair => pair.split(':') as [string, string]));
export function countryForWhatsApp(number: string): string | undefined {
  for (const length of [3, 2, 1]) {
    const country = callingCodes.get(number.slice(0, length));
    if (country) return country;
  }
}
type Inbound = { number?: string; userId?: string; username?: string; name: string; adsReference?: AdsReference; metaReferral?: MetaReferral };
// Meta attaches this only to the first message sent after tapping its ad or post.
type MetaReferral = { type: 'ad' | 'post'; id: string; headline: string };
export function inboundContacts(payload: any, now = Date.now()): Inbound[] {
  if (payload?.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) return [];
  const contacts = new Map<string, Inbound>();
  for (const entry of payload.entry) {
    if (entry?.id !== '2104063216771250' || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== '664437216763700' ||
          !Array.isArray(value.messages)) continue;
      const profiles = Array.isArray(value.contacts) ? value.contacts : [];
      for (const message of value.messages) {
        const { number, userId: rawId } = readWhatsAppMessageIdentity(message);
        const age = now / 1000 - Number(message?.timestamp);
        if ((!number && !rawId) || typeof message?.id !== 'string' || !message.id || message.id.length > 250 ||
            !Number.isFinite(age) || age < -300 || age > 23 * 3600 ||
            !['text','image','video','audio','document','sticker','location','contacts','interactive','button'].includes(message.type)) continue;
        // A first ad message can arrive without a profile or with only one
        // identifier. Use the signed message's own sender to create a new lead.
        // Never borrow an unmatched profile or associate conflicting identities.
        const contact = profiles.find((item: any) => item &&
          ((rawId && item.user_id === rawId) || (number && item.wa_id === number)) &&
          (!rawId || !item.user_id || item.user_id === rawId) && (!number || !item.wa_id || item.wa_id === number));
        if (!contact && profiles.some((item: any) => item &&
          ((number && typeof item.wa_id === 'string' && phoneIdPattern.test(item.wa_id)) ||
           (rawId && typeof item.user_id === 'string' && userIdPattern.test(item.user_id))))) {
          console.warn('WhatsApp onboarding skipped: contact identity mismatch');
          continue;
        }
        if (!contact) console.log('WhatsApp onboarding using signed sender without matching profile');
        const userId = rawId || (typeof contact?.user_id === 'string' && userIdPattern.test(contact.user_id) ? contact.user_id : undefined);
        const clean = (v: unknown) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) : '';
        const name = clean(contact?.profile?.name) || clean(contact?.username ?? contact?.profile?.username) || 'WhatsApp customer';
        const username = clean(contact?.username ?? contact?.profile?.username);
        const key = userId || number!;
        if (contacts.has(key)) continue;
        const adsReference = message.type === 'text' ? readAdsReference(message.text?.body) : null;
        const referral = message.referral;
        const metaReferral: MetaReferral | undefined = (referral?.source_type === 'ad' || referral?.source_type === 'post') &&
          typeof referral.source_id === 'string' && /^[0-9_]{1,60}$/.test(referral.source_id)
          ? { type: referral.source_type, id: referral.source_id, headline: clean(referral.headline) } : undefined;
        contacts.set(key, { ...(number ? { number } : {}), ...(userId ? { userId } : {}), ...(username ? { username } : {}), name, ...(adsReference ? { adsReference } : {}), ...(metaReferral ? { metaReferral } : {}) });
      }
    }
  }
  return [...contacts.values()];
}
export async function onboardContact(prisma: PrismaService, organizationId: string, contact: Inbound) {
  if ((!contact.number || !phoneIdPattern.test(contact.number)) && (!contact.userId || !userIdPattern.test(contact.userId))) return null;
  const result = await prisma.$transaction(async tx => {
    // Lock both identifiers in a consistent order, including when a phone is later shared.
    const locks = [contact.number && 'phone:' + contact.number, contact.userId && 'bsuid:' + contact.userId].filter((v): v is string => Boolean(v)).sort();
    for (const lock of locks) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':' + lock}, 0))::text AS locked`;
    const number = contact.number || '';
    const userId = contact.userId || '';
    const matches = await tx.$queryRaw<{ id: string; phone: string | null; customFields: any }[]>`
      SELECT id, phone, "customFields" FROM customers WHERE "organizationId" = ${organizationId}
      AND ((${number} <> '' AND regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') IN (${number}, ${'00' + number}))
        OR (${userId} <> '' AND "customFields"->'whatsappIdentity'->>'userId' = ${userId}
          AND "customFields"->'whatsappIdentity'->>'businessAccountId' = '2104063216771250'))
      ORDER BY id LIMIT 2`;
    if (matches.length) {
      // Never send an existing customer's bearer link to an unverified chat.
      // Associate only an unambiguous provider-confirmed phone and BSUID pair.
      if (matches.length === 1 && contact.number && contact.userId) {
        const prior = matches[0].customFields?.whatsappIdentity;
        if (!prior?.userId || (prior.userId === contact.userId && !matches[0].phone)) await tx.customer.update({ where: { id: matches[0].id }, data: {
          ...(!matches[0].phone ? { phone: '+' + contact.number } : {}),
          customFields: { ...(matches[0].customFields || {}), whatsappIdentity: {
            businessAccountId: '2104063216771250', userId: contact.userId, ...(contact.username ? { username: contact.username } : {}) } }
        } });
      }
      console.log('WhatsApp onboarding skipped: existing customer'); return null;
    }
    const organization = await tx.organization.findUnique({
      where: { id: organizationId }, select: { settings: { select: { currency: true, branding: true } } },
    });
    if (!organization) throw new Error('Onboarding organization missing');
    const branding = organization.settings?.branding;
    if (!branding || typeof branding !== 'object' || Array.isArray(branding) || branding.whatsappAutoOnboarding === false) { console.log('WhatsApp onboarding skipped: company preference disabled or unavailable'); return null; }
    const country = contact.number ? countryForWhatsApp(contact.number) : undefined;
    const { tokenHash, linkNonce } = newPortalLink();
    let clickDigest: string | undefined;
    if (contact.adsReference && process.env.ADS_ATTRIBUTION_KEY && organizationId === process.env.GOOGLE_ADS_ORGANIZATION_ID) {
      const digest = adsClickDigest(contact.adsReference.g, process.env.ADS_ATTRIBUTION_KEY);
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId + ':ads:' + digest}, 0))::text AS locked`;
      const used = await tx.$queryRaw<{id: string}[]>`SELECT id FROM audit_logs WHERE "organizationId" = ${organizationId} AND action = 'ads.attribution.captured' AND metadata->>'clickDigest' = ${digest} LIMIT 1`;
      if (!used.length) clickDigest = digest;
    }
    const leadSource = contact.metaReferral ? {
      leadSource: contact.metaReferral.type === 'ad' ? 'META_ADS' : 'SOCIAL_POST', leadSourceBy: 'AUTO',
      ...(contact.metaReferral.type === 'ad' ? { leadAd: { id: contact.metaReferral.id, headline: contact.metaReferral.headline } } : {}),
    } : clickDigest ? { leadSource: 'GOOGLE_ADS', leadSourceBy: 'AUTO' } : {};
    const customer = await tx.customer.create({ data: {
      organizationId, name: contact.name, phone: contact.number ? '+' + contact.number : null,
      currency: organization.settings?.currency || 'USD', isDropshipper: false,
      address: country ? { country } : {},
      customFields: { customerTier: 'SILVER', source: 'WHATSAPP', leadStatus: 'NEW', ...leadSource, countryInferredFromPhone: Boolean(country), ...(contact.userId ? { whatsappIdentity: { businessAccountId: '2104063216771250', userId: contact.userId, ...(contact.username ? { username: contact.username } : {}) } } : {}) },
      dropshipPortal: { create: { tokenHash, linkNonce } },
    } });
    if (clickDigest) await tx.auditLog.create({data:{organizationId, action:'ads.attribution.captured', entityType:'customer', entityId:customer.id, metadata:{clickDigest, capturedAt:new Date(contact.adsReference!.t * 1000).toISOString()}}});
    return { to: contact.number || contact.userId!, name: contact.name, customerId: customer.id, url: 'https://sourcing.center/c/' + shortCodeForHash(tokenHash), clickDigest };
  });
  if (!result) return null;
  const { clickDigest, ...reply } = result;
  if (clickDigest && contact.adsReference) {
    // Never delay onboarding or store the raw Google click ID.
    void (async () => {
      const verified = await findAdsClickCampaign(contact.adsReference!.g, contact.adsReference!.t);
      const data = { state: verified ? 'VERIFIED' : 'UNMATCHED', clickDigest, capturedAt: new Date(contact.adsReference!.t * 1000).toISOString(), ...verified };
      await prisma.auditLog.create({data:{organizationId, action:'ads.attribution.result', entityType:'customer', entityId:reply.customerId, metadata:data}});
      // Google lists clicks hours later, so use this moment to retry earlier leads.
      await reconcileAdsClicks(prisma, organizationId);
    })().catch(() => console.warn('Ads attribution verification unavailable'));
  }
  return reply;
}
export async function mashreqPaymentReplies(prisma: PrismaService, event: any, now = Date.now()) {
  const organizationId = 'cmrem7stc0002o30ltqmas7oh';
  const replies: Array<{ id: string; to: string; text: string }> = [];
  if (event?.object !== 'whatsapp_business_account' || !Array.isArray(event.entry)) return replies;
  const holder = process.env.PORTAL_MASHREQ_HOLDER?.trim();
  const account = process.env.PORTAL_MASHREQ_ACCOUNT?.trim();
  const iban = process.env.PORTAL_MASHREQ_IBAN?.trim();
  const swift = process.env.PORTAL_MASHREQ_SWIFT?.trim();
  const phoneMatches = (saved: string | null, sender: string) => {
    const digits = saved?.replace(/\D/g, '');
    return digits === sender || digits === '00' + sender;
  };
  for (const entry of event.entry) {
    if (entry?.id !== '2104063216771250' || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== '664437216763700' ||
          !Array.isArray(value.messages)) continue;
      for (const message of value.messages) {
        const age = now / 1000 - Number(message?.timestamp);
        if (message?.type !== 'text' || typeof message.text?.body !== 'string' ||
            typeof message.id !== 'string' || !message.id || message.id.length > 250 ||
            typeof message.from !== 'string' || !/^[1-9]\d{6,14}$/.test(message.from) ||
            !Number.isFinite(age) || age < -300 || age > 23 * 3600) continue;
        const request = /^Please send me the (Mashreq bank|Bank of China) details for invoice ([^\r\n]{1,250})$/i.exec(message.text.body.trim());
        if (!request) continue;
        const boc = request[1].toLowerCase() === 'bank of china';
        if (!boc && (!holder || !account || !iban || !swift)) continue;
        const invoice = await prisma.invoice.findUnique({
          where: { organizationId_number: { organizationId, number: request[2].trim() } },
          select: { number: true, status: true, total: true, amountPaid: true, currency: true,
            customer: { select: { organizationId: true, phone: true, alternatePhone: true } } },
        });
        const customer = invoice?.customer;
        const verified = invoice && customer?.organizationId === organizationId &&
          (phoneMatches(customer.phone, message.from) || phoneMatches(customer.alternatePhone, message.from)) &&
          ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE'].includes(invoice.status) &&
          invoice.total.greaterThan(invoice.amountPaid);
        let text: string;
        if (!boc) {
          text = verified && invoice
            ? ['Mashreq Bank transfer details for invoice ' + invoice.number, 'Account holder: ' + holder,
              'Account number: ' + account, 'IBAN: ' + iban, 'SWIFT/BIC: ' + swift,
              'Please include your invoice number as the transfer reference.'].join('\n')
            : 'We couldn’t verify this Mashreq payment request. Please contact our team here for help.';
        } else {
          text = 'We couldn’t verify this Bank of China payment request or RMB bank details are unavailable. Please contact our team here for help.';
          if (verified && invoice) {
            const currency = invoice.currency.trim().toUpperCase();
            const bankHolder = process.env.PORTAL_BOC_HOLDER?.trim();
            const bankAccount = process.env.PORTAL_BOC_ACCOUNT?.trim();
            const bankSwift = process.env.PORTAL_BOC_SWIFT?.trim();
            const branch = process.env.PORTAL_BOC_BRANCH?.trim();
            const routing = process.env.PORTAL_BOC_CNY_ROUTING?.trim();
            if (bankHolder && bankAccount && bankSwift) {
              text = ['Bank of China transfer details for invoice ' + invoice.number,
                'Account currency: CNY (RMB)', 'Account holder: ' + bankHolder,
                'Account number: ' + bankAccount, 'SWIFT/BIC: ' + bankSwift,
                ...(branch ? ['Branch: ' + branch] : []), ...(routing ? ['CNY bank code: ' + routing] : []),
                ...(currency !== 'CNY' ? ['Your invoice is in ' + currency + '. Please confirm the exact RMB amount with our team before transferring. Do not send the invoice amount as RMB.'] : []),
                'Please include your invoice number as the transfer reference.'].join('\n');
            }
          }
        }
        replies.push({ id: message.id, to: message.from, text });
      }
    }
  }
  return replies;
}

export function registerWhatsAppOnboarding(app: INestApplication) {
  const prisma = app.get(PrismaService);
  app.use('/api/v1/whatsapp/qc', raw({type:'application/json',limit:'1mb',inflate:false}),async(req:Request,res:Response)=>{
    res.set('Cache-Control','private,no-store');
    if(req.method!=='POST'){res.sendStatus(405);return}
    const key=process.env.WHATSAPP_WELCOME_API_KEY,org=process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID,signature=req.get('x-soloflow-qc-signature');
    if(!key||!org||!signature||!Buffer.isBuffer(req.body)){res.sendStatus(403);return}
    const expected='sha256='+createHmac('sha256',key).update('soloflow-qc-v1:').update(req.body).digest('hex');
    const a=Buffer.from(signature),b=Buffer.from(expected);
    if(a.length!==b.length||!timingSafeEqual(a,b)){res.sendStatus(403);return}
    try{const event=JSON.parse(req.body.toString('utf8'));const replies=event?.object==='whatsapp_business_account'?await processQcReplies(prisma,org,event):[];res.json({replies})}catch{console.warn('WhatsApp QC decision processing failed');res.sendStatus(503)}
  });
  app.use('/api/v1/whatsapp/onboarding', raw({ type: 'application/json', limit: '1mb', inflate: false }), async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') { res.sendStatus(405); return; }
    const key = process.env.WHATSAPP_WELCOME_API_KEY;
    const signature = req.get('x-soloflow-onboarding-signature');
    if (!key || !signature || !Buffer.isBuffer(req.body)) { res.sendStatus(403); return; }
    const expected = 'sha256=' + createHmac('sha256', key).update('soloflow-onboarding-v1:').update(req.body).digest('hex');
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) { res.sendStatus(403); return; }
    try {
      const event = JSON.parse(req.body.toString('utf8'));
      // The gateway sends every entry of paymentReplies as a plain text message.
      const perfume = perfumeReplies(event);
      console.log('WhatsApp perfume replies prepared: ' + perfume.length);
      const paymentReplies = [...await mashreqPaymentReplies(prisma, event), ...perfume];
      if (process.env.WHATSAPP_AUTO_ONBOARDING !== 'true') { res.json({ replies: [], paymentReplies }); return; }
      const contacts = inboundContacts(event);
      console.log('WhatsApp onboarding eligible contacts: ' + contacts.length);
      if (!contacts.length) { res.json({ replies: [], paymentReplies }); return; }
      // A deployment administrator can bind this dedicated, signed WhatsApp
      // integration to exactly one company. Never accept an ID from a webhook.
      // Without an explicit binding retain the restrictive platform-owner discovery.
      const pinnedOrganizationId = process.env.WHATSAPP_ONBOARDING_ORGANIZATION_ID?.trim();
      const ownerEmails = (process.env.SUPER_ADMIN_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
      const enabled = await prisma.organizationSettings.findMany({
        where: pinnedOrganizationId ? {
          organizationId: pinnedOrganizationId,
          organization: { members: { some: { role: 'OWNER', user: { suspendedAt: null } } } },
        } : {
          organization: { members: { some: { role: 'OWNER', user: { isSuperAdmin: true, suspendedAt: null, email: { in: ownerEmails, mode: 'insensitive' } } } } },
        },
        select: { organizationId: true }, take: 2,
      });
      if (enabled.length !== 1) {
        console.warn('WhatsApp onboarding paused: ' + (enabled.length > 1 ? 'multiple eligible organizations' : 'no eligible organization'));
        res.json({ replies: [], paymentReplies }); return;
      }
      const organizationId = enabled[0].organizationId;
      const replies = [];
      for (const contact of contacts) {
        const result = await onboardContact(prisma, organizationId, contact);
        // The Arabic perfume link is independent of the one-time customer welcome.
        if (result) replies.push(result);
      }
      console.log('WhatsApp onboarding welcome replies prepared: ' + replies.length);
      res.json({ replies, paymentReplies });
    } catch {
      console.warn('WhatsApp auto-onboarding processing failed');
      res.sendStatus(503);
    }
  });
}
