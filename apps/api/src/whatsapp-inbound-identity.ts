// The account and phone-number checks and webhook signature verification happen
// before this identifier is used. A profile is optional; the signed sender is authoritative.
export const phoneIdPattern = /^[1-9]\d{6,14}$/;
export const userIdPattern = /^[A-Z]{2}\.[A-Za-z0-9]{1,128}$/;

export function readWhatsAppMessageIdentity(message: any): { number?: string; userId?: string } {
  const from = typeof message?.from === 'string' ? message.from : '';
  const number = phoneIdPattern.test(from) ? from : undefined;
  const fromUserId = typeof message?.from_user_id === 'string' && userIdPattern.test(message.from_user_id)
    ? message.from_user_id : undefined;
  const legacyUserId = userIdPattern.test(from) ? from : undefined;
  // Do not merge two conflicting business-scoped IDs.
  if (fromUserId && legacyUserId && fromUserId !== legacyUserId) return {};
  const userId = fromUserId || legacyUserId;
  return { ...(number ? { number } : {}), ...(userId ? { userId } : {}) };
}
