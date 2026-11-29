/**
 * Normalize to WhatsApp "to" digits (E.164 without +). Only numbers that are explicitly
 * international (leading + or 00) are accepted; local-format numbers are never guessed.
 */
export function normalizeWhatsAppNumber(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!/^(\+|00)?[\d\s().-]+$/.test(trimmed)) return null;
  if (!trimmed.startsWith('+') && !trimmed.startsWith('00')) return null;
  const digits = trimmed.replace(/\D/g, '').replace(/^00/, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
