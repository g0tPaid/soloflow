import { createHmac, timingSafeEqual } from 'node:crypto';
import { raw, type Request, type Response } from 'express';
import type { INestApplication } from '@nestjs/common';
import Redis from 'ioredis';

const path = '/api/v1/whatsapp/webhook';
const phoneId = '664437216763700';
const accountId = '2104063216771250';
const testRecipient = '971589061969';

function equal(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function registerWhatsAppWebhook(app: INestApplication): void {
  let redis: Redis | undefined;
  app.use(path, (req: Request, res: Response, next: import('express').NextFunction) => {
    if (req.method !== 'GET') return next();
    const token = process.env.WHATSAPP_VERIFY_TOKEN;
    const supplied = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (token && typeof supplied === 'string' && typeof challenge === 'string' &&
        req.query['hub.mode'] === 'subscribe' && equal(token, supplied)) {
      res.set('Cache-Control', 'no-store').type('text/plain').status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  });
  app.use(path, raw({ type: 'application/json', limit: '1mb', inflate: false }), async (req: Request, res: Response) => {
    if (req.method !== 'POST') { res.sendStatus(405); return; }
    const secret = process.env.WHATSAPP_APP_SECRET;
    const signature = req.get('x-hub-signature-256');
    if (!secret || !signature || !Buffer.isBuffer(req.body) ||
        !equal(signature, 'sha256=' + createHmac('sha256', secret).update(req.body).digest('hex'))) {
      res.sendStatus(401); return;
    }
    try {
      const payload = JSON.parse(req.body.toString('utf8'));
      if (payload.object !== 'whatsapp_business_account') { res.sendStatus(200); return; }
      if (process.env.WHATSAPP_TEST_REPLIES !== 'true') { res.sendStatus(200); return; }
      const token = process.env.WHATSAPP_ACCESS_TOKEN;
      if (!token || !process.env.REDIS_URL) { res.sendStatus(503); return; }
      for (const entry of payload.entry ?? []) {
        if (entry.id !== accountId) continue;
        for (const change of entry.changes ?? []) {
          const value = change.value;
          if (change.field !== 'messages' || value?.metadata?.phone_number_id !== phoneId) continue;
          for (const message of value.messages ?? []) {
            if (message.from !== testRecipient || typeof message.id !== 'string' ||
                !Number.isFinite(Number(message.timestamp)) ||
                Math.abs(Date.now() / 1000 - Number(message.timestamp)) > 3600) continue;
            const selection = message.type === 'interactive' ? message.interactive?.button_reply?.id : undefined;
            const greeting = message.type === 'text' && /^(hi|hello|hey|menu|start)$/i.test(String(message.text?.body ?? '').trim());
            let reply: Record<string, unknown> | undefined;
            if (selection === 'services') {
              reply = { type: 'text', text: { body: 'Our services: Product sourcing, dropshipping, OEM/ODM, 3PL and warehousing. Please share your requirements. Visit https://sourcing.center.' } };
            } else if (selection === 'track_order') {
              reply = { type: 'text', text: { body: 'Track your shipment at https://sourcing.center/track. For order-specific assistance, message our team.' } };
            } else if (selection === 'human_support') {
              reply = { type: 'text', text: { body: 'Please send your enquiry here. A member of our team can respond in this conversation.' } };
            } else if (greeting) {
              reply = { type: 'interactive', interactive: { type: 'button',
                body: { text: 'Welcome to Sourcing Center! Your trusted sourcing partner in China. How can we assist you today?' },
                footer: { text: 'www.sourcing.center' }, action: { buttons: [
                  { type: 'reply', reply: { id: 'services', title: 'Our Services' } },
                  { type: 'reply', reply: { id: 'track_order', title: 'Track My Order' } },
                  { type: 'reply', reply: { id: 'human_support', title: 'Talk to Our Team' } },
                ] } } };
            }
            if (!reply) continue;
            if (!redis) {
              redis = new Redis(process.env.REDIS_URL, { connectTimeout: 3000, commandTimeout: 3000, maxRetriesPerRequest: 1, enableOfflineQueue: true });
              redis.on('error', () => console.warn('WhatsApp pilot Redis connection unavailable'));
            }
            const key = 'whatsapp:pilot:message:' + message.id;
            if (await redis.set(key, '1', 'EX', 86400, 'NX') !== 'OK') continue;
            const response = await fetch('https://graph.facebook.com/v23.0/' + phoneId + '/messages', {
              method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
              body: JSON.stringify({ messaging_product: 'whatsapp', to: testRecipient, ...reply }),
              signal: AbortSignal.timeout(5000),
            });
            if (!response.ok) {
              console.warn('WhatsApp pilot send rejected: HTTP ' + response.status);
              await redis.del(key);
              res.sendStatus(502); return;
            }
          }
        }
      }
      res.sendStatus(200);
    } catch {
      console.warn('WhatsApp pilot webhook processing failed');
      res.sendStatus(503);
    }
  });
}
