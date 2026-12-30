/** Answers the Abu Dhabi / Al Ain perfume ad with the Arabic page where buyers choose their order. */

import { readWhatsAppMessageIdentity } from './whatsapp-inbound-identity';

export const perfumePageUrl = 'https://sourcing.center/ar/perfume';

export const perfumeReplyText = [
  'أهلًا بكِ في Sourcing Center 🌸',
  '',
  'اختاري ما تريدين طلبه من هنا:',
  perfumePageUrl,
  '',
  'اختاري المنتجات والكمية، ثم اضغطي «أرسلي الطلب عبر واتساب»، ونرد عليكِ بالسعر في هذه المحادثة.',
  '',
  'يمكنكِ أيضًا إرسال صورة أي زجاجة تعجبك.',
].join('\n');

/** Drops vowel marks and merges alef forms, so small spelling differences still match. */
const normalize = (value: unknown) =>
  typeof value === 'string'
    ? value.normalize('NFC').replace(/[\u064b-\u0652\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim()
    : '';

// The ready-made message behind sourcing.center/perfume-uae and the ad. Matched whole, so normal chats never trigger it.
const readyMessage = /^(?:السلام عليكم[،,.!?؟]?\s*)?اريد زجاجات (?:ال)?عطور[.!؟]?$/;
const adHeadline = /زجاجات (?:ال)?عطور/;

export function perfumeReplies(event: any, now = Date.now()) {
  const replies: Array<{ id: string; to: string; text: string }> = [];
  if (event?.object !== 'whatsapp_business_account' || !Array.isArray(event.entry)) return replies;
  const answered = new Set<string>();
  for (const entry of event.entry) {
    if (entry?.id !== '2104063216771250' || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== '664437216763700' ||
          !Array.isArray(value.messages)) continue;
      for (const message of value.messages) {
        const age = now / 1000 - Number(message?.timestamp);
        const { number, userId } = readWhatsAppMessageIdentity(message);
        const to = number || userId;
        if (typeof message?.id !== 'string' || !message.id || message.id.length > 250 || !to ||
            !Number.isFinite(age) || age < -300 || age > 23 * 3600) continue;
        const ready = message.type === 'text' && readyMessage.test(normalize(message.text?.body));
        // Meta adds this only to the first message after a tap on the ad, whatever the buyer typed.
        const fromAd = message.referral?.source_type === 'ad' &&
          (adHeadline.test(normalize(message.referral.headline)) || adHeadline.test(normalize(message.referral.body)));
        if ((!ready && !fromAd) || answered.has(to)) continue;
        answered.add(to);
        replies.push({ id: message.id, to, text: perfumeReplyText });
      }
    }
  }
  return replies;
}
