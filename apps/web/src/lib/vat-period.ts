export type VatPeriod = { from: string; to: string; label: string };

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Calendar VAT period; offset 0 is the current one and -1 the one before. */
export function vatPeriod(frequency: 'monthly' | 'quarterly', offset = 0, now = new Date()): VatPeriod {
  const months = frequency === 'monthly' ? 1 : 3;
  const start = Math.floor(now.getUTCMonth() / months) * months + offset * months;
  const from = new Date(Date.UTC(now.getUTCFullYear(), start, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), start + months, 0));
  const name = (date: Date) => date.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  const label = months === 1 ? `${name(from)} ${from.getUTCFullYear()}` : `${name(from)}–${name(to)} ${to.getUTCFullYear()}`;
  return { from: iso(from), to: iso(to), label };
}
