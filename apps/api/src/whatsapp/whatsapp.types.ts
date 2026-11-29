export const WHATSAPP_TRIGGERS = [
  'customer_welcome',
  'invoice_created',
  'payment_received',
  'warehouse_arrival',
  'qc_completed',
  'shipped',
  'tracking_added',
] as const;
export type WhatsAppTrigger = (typeof WHATSAPP_TRIGGERS)[number];

/** Values a template body parameter can be filled from, in order. */
export const WHATSAPP_PARAM_SOURCES = [
  'customer_name',
  'customer_id',
  'private_link',
  'invoice_number',
  'invoice_total',
  'amount_paid',
  'carrier',
  'tracking_number',
] as const;
export type WhatsAppParamSource = (typeof WHATSAPP_PARAM_SOURCES)[number];

export interface TemplateConfig {
  name: string;
  language: string;
  params: WhatsAppParamSource[];
}

export interface WhatsAppConfig {
  enabled: Record<WhatsAppTrigger, boolean>;
  templates: Record<WhatsAppTrigger, TemplateConfig>;
}

export const TRIGGER_LABELS: Record<WhatsAppTrigger, string> = {
  customer_welcome: 'Customer welcome',
  invoice_created: 'Invoice created',
  payment_received: 'Payment receipt',
  warehouse_arrival: 'Warehouse arrival',
  qc_completed: 'QC completed',
  shipped: 'Shipped',
  tracking_added: 'Tracking added',
};

export const DEFAULT_TEMPLATES: Record<WhatsAppTrigger, TemplateConfig> = {
  customer_welcome: { name: 'soloflow_customer_welcome', language: 'en', params: ['customer_name', 'customer_id', 'private_link'] },
  invoice_created: { name: 'soloflow_invoice_created', language: 'en', params: ['customer_name', 'invoice_number', 'invoice_total', 'private_link'] },
  payment_received: { name: 'soloflow_payment_receipt', language: 'en', params: ['customer_name', 'invoice_number', 'amount_paid', 'private_link'] },
  warehouse_arrival: { name: 'soloflow_warehouse_arrival', language: 'en', params: ['customer_name', 'invoice_number'] },
  qc_completed: { name: 'soloflow_qc_completed', language: 'en', params: ['customer_name', 'invoice_number', 'private_link'] },
  shipped: { name: 'soloflow_order_shipped', language: 'en', params: ['customer_name', 'invoice_number', 'carrier', 'tracking_number'] },
  tracking_added: { name: 'soloflow_tracking_added', language: 'en', params: ['customer_name', 'invoice_number', 'carrier', 'tracking_number'] },
};

export function defaultConfig(): WhatsAppConfig {
  const enabled = {} as Record<WhatsAppTrigger, boolean>;
  const templates = {} as Record<WhatsAppTrigger, TemplateConfig>;
  for (const t of WHATSAPP_TRIGGERS) {
    enabled[t] = false; // every trigger is OFF until an admin turns it on
    templates[t] = { ...DEFAULT_TEMPLATES[t], params: [...DEFAULT_TEMPLATES[t].params] };
  }
  return { enabled, templates };
}

const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const LANGUAGE = /^[a-z]{2,3}(_[A-Z]{2})?$/;

/** Merge stored/untrusted JSON onto the defaults. Invalid pieces fall back to defaults. */
export function normalizeConfig(input: unknown): WhatsAppConfig {
  const config = defaultConfig();
  if (!input || typeof input !== 'object') return config;
  const raw = input as { enabled?: Record<string, unknown>; templates?: Record<string, Partial<TemplateConfig>> };
  for (const t of WHATSAPP_TRIGGERS) {
    config.enabled[t] = raw.enabled?.[t] === true;
    const tpl = raw.templates?.[t];
    if (tpl && typeof tpl === 'object') {
      if (typeof tpl.name === 'string' && TEMPLATE_NAME.test(tpl.name)) config.templates[t].name = tpl.name;
      if (typeof tpl.language === 'string' && LANGUAGE.test(tpl.language)) config.templates[t].language = tpl.language;
      if (Array.isArray(tpl.params) && tpl.params.length <= 8 &&
        tpl.params.every((p) => (WHATSAPP_PARAM_SOURCES as readonly string[]).includes(p))) {
        config.templates[t].params = [...tpl.params] as WhatsAppParamSource[];
      }
    }
  }
  return config;
}

/** Strict validation for the settings endpoint; returns an error message or null. */
export function validateConfigInput(input: unknown): string | null {
  if (!input || typeof input !== 'object') return 'Invalid settings';
  const raw = input as { enabled?: Record<string, unknown>; templates?: Record<string, Partial<TemplateConfig>> };
  for (const t of WHATSAPP_TRIGGERS) {
    if (raw.enabled && raw.enabled[t] !== undefined && typeof raw.enabled[t] !== 'boolean') return `Invalid toggle for ${t}`;
    const tpl = raw.templates?.[t];
    if (!tpl) continue;
    if (tpl.name !== undefined && !(typeof tpl.name === 'string' && TEMPLATE_NAME.test(tpl.name))) return `Template name for ${t} must be lowercase letters, numbers and underscores`;
    if (tpl.language !== undefined && !(typeof tpl.language === 'string' && LANGUAGE.test(tpl.language))) return `Language code for ${t} must look like en or en_US`;
    if (tpl.params !== undefined && !(Array.isArray(tpl.params) && tpl.params.length <= 8 &&
      tpl.params.every((p) => (WHATSAPP_PARAM_SOURCES as readonly string[]).includes(p)))) return `Parameters for ${t} are invalid`;
  }
  return null;
}
