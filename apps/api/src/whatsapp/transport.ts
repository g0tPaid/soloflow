export interface TemplateSendRequest {
  to: string;
  type: 'template';
  name: string;
  language: string;
  components: unknown[];
}

/**
 * sent       - provider accepted it.
 * rejected   - provider refused it definitively (4xx); never retried automatically.
 * not_sent   - the request provably never reached the provider (connect failure, 429); safe to retry.
 * ambiguous  - the request may have been delivered (timeout, reset, 5xx); NEVER retried automatically.
 */
export interface SendResult {
  outcome: 'sent' | 'rejected' | 'not_sent' | 'ambiguous';
  code: string;
  providerMessageId?: string;
}

export interface WhatsAppTransport {
  readonly configured: boolean;
  send(request: TemplateSendRequest): Promise<SendResult>;
}
export const WHATSAPP_TRANSPORT = Symbol('WHATSAPP_TRANSPORT');

/** In-memory transport for development and tests. Never touches the network. */
export class MockWhatsAppTransport implements WhatsAppTransport {
  readonly configured = true;
  readonly sent: TemplateSendRequest[] = [];
  next: SendResult[] = [];
  async send(request: TemplateSendRequest): Promise<SendResult> {
    this.sent.push(request);
    return this.next.shift() ?? { outcome: 'sent', code: 'mock', providerMessageId: `mock-${this.sent.length}` };
  }
}

export class UnconfiguredWhatsAppTransport implements WhatsAppTransport {
  readonly configured = false;
  async send(): Promise<SendResult> {
    return { outcome: 'not_sent', code: 'not_configured' };
  }
}

const NEVER_SENT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ERR_INVALID_URL']);

export class HttpWhatsAppTransport implements WhatsAppTransport {
  readonly configured = true;
  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 15_000,
  ) {}

  async send(request: TemplateSendRequest): Promise<SendResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        redirect: 'manual', // never forward the bearer token to a redirect target
        signal: controller.signal,
      });
      if (response.status >= 200 && response.status < 300) {
        let id: string | undefined;
        try {
          const body = (await response.json()) as { messages?: Array<{ id?: unknown }>; id?: unknown; messageId?: unknown };
          const candidate = body?.messages?.[0]?.id ?? body?.id ?? body?.messageId;
          if (typeof candidate === 'string') id = candidate.slice(0, 200);
        } catch { /* body is optional */ }
        return { outcome: 'sent', code: 'http_' + response.status, providerMessageId: id };
      }
      if (response.status === 429) return { outcome: 'not_sent', code: 'http_429' };
      if (response.status >= 400 && response.status < 500) return { outcome: 'rejected', code: 'http_' + response.status };
      return { outcome: 'ambiguous', code: 'http_' + response.status };
    } catch (error) {
      const cause = (error as { cause?: { code?: unknown } })?.cause;
      const code = typeof cause?.code === 'string' ? cause.code : '';
      if (NEVER_SENT_CODES.has(code)) return { outcome: 'not_sent', code };
      return { outcome: 'ambiguous', code: controller.signal.aborted ? 'timeout' : code || 'network_error' };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createTransportFromEnv(env: NodeJS.ProcessEnv = process.env): WhatsAppTransport {
  if (env.NODE_ENV !== 'production') return new MockWhatsAppTransport();
  const url = env.WHATSAPP_API_URL?.trim();
  const key = env.WHATSAPP_INTERNAL_API_KEY?.trim();
  if (!url || !key) return new UnconfiguredWhatsAppTransport();
  try {
    if (new URL(url).protocol !== 'https:') return new UnconfiguredWhatsAppTransport();
  } catch {
    return new UnconfiguredWhatsAppTransport();
  }
  return new HttpWhatsAppTransport(url, key);
}
