import type { Clin, Invoice, PurchaseOrder, Subcontractor } from './types';

export interface CheckResult {
  level: 'error' | 'warning';
  message: string;
}

export interface CheckContext {
  sub?: Subcontractor;
  po?: PurchaseOrder;
  clins: { id: string; data: Clin }[];
  /** other invoices from the same subcontractor (not counting this one or its earlier versions) */
  others: Invoice[];
  today: string; // ISO date
}

const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Contract year (1, 2, 3...) of a date, counted from the PO's period of performance start. */
export function contractYear(popStart: string, date: string): number {
  const s = new Date(popStart + 'T00:00:00Z');
  const d = new Date(date + 'T00:00:00Z');
  let years = d.getUTCFullYear() - s.getUTCFullYear();
  if (d.getUTCMonth() < s.getUTCMonth() || (d.getUTCMonth() === s.getUTCMonth() && d.getUTCDate() < s.getUTCDate())) years -= 1;
  return Math.max(1, years + 1);
}

/** Agreed rate for a labor category on a date: the proposal's base rate, escalated each contract year. */
export function expectedRate(sub: Subcontractor, category: string, popStart: string, date: string): number | undefined {
  const cat = sub.laborCategories.find((c) => c.name.toLowerCase() === category.toLowerCase());
  if (!cat) return undefined;
  const year = contractYear(popStart, date);
  const override = cat.yearOverrides?.[year];
  if (override !== undefined) return override;
  return Math.round(cat.baseRate * Math.pow(1 + sub.escalationPct / 100, year - 1) * 100) / 100;
}

export function runChecks(inv: Invoice, ctx: CheckContext): CheckResult[] {
  const out: CheckResult[] = [];
  const err = (message: string) => out.push({ level: 'error', message });
  const warn = (message: string) => out.push({ level: 'warning', message });

  if (!inv.invoiceNumber) err('Invoice number is missing.');
  if (!inv.invoiceDate) err('Invoice date is missing.');
  if (!inv.poId || !ctx.po) err('The invoice is not linked to a PO.');
  if (!inv.lines.length) err('The invoice has no line items.');

  // line items add up to the invoice total
  const lineSum = inv.lines.reduce((s, l) => s + l.current, 0);
  if (inv.lines.length && cents(lineSum) !== cents(inv.total)) {
    err(`Line items add up to ${money(lineSum)} but the invoice total is ${money(inv.total)}.`);
  }
  // previously billed + this invoice = cumulative billed
  if (inv.cumulativeBilled && cents(inv.prevBilled + inv.total) !== cents(inv.cumulativeBilled)) {
    err(`Previously billed ${money(inv.prevBilled)} + this invoice ${money(inv.total)} does not equal cumulative billed ${money(inv.cumulativeBilled)}.`);
  }
  // each line charges a CLIN on this PO
  for (const l of inv.lines) {
    if (!ctx.clins.some((c) => c.id === l.clinId && c.data.poId === inv.poId)) {
      err(`Line "${l.description}" is not assigned to a CLIN on this PO.`);
    }
  }
  // duplicates and sequence
  const dup = ctx.others.find((o) => o.invoiceNumber === inv.invoiceNumber && o.status !== 'rejected');
  if (dup && !inv.supersedes) err(`Invoice number ${inv.invoiceNumber} has already been entered.`);
  const num = (s: string) => Number(s.replace(/\D/g, '')) || 0;
  const highest = Math.max(0, ...ctx.others.map((o) => num(o.invoiceNumber)));
  if (highest && num(inv.invoiceNumber) && num(inv.invoiceNumber) < highest && !dup) {
    warn('Invoice number is lower than an earlier invoice from this subcontractor (out of sequence).');
  }
  // dates
  if (inv.invoiceDate && inv.invoiceDate > ctx.today) warn('Invoice date is in the future.');
  if (inv.periodFrom && inv.periodTo && inv.periodFrom > inv.periodTo) err('Billing period ends before it starts.');
  if (ctx.po && inv.periodFrom && (inv.periodFrom < ctx.po.popStart || inv.periodTo > ctx.po.popEnd)) {
    warn('Billing period falls outside the PO period of performance.');
  }
  // agreed rates
  if (ctx.sub && ctx.po) {
    for (const l of inv.lines) {
      if (!l.laborCategory || l.rate === undefined) continue;
      const exp = expectedRate(ctx.sub, l.laborCategory, ctx.po.popStart, inv.periodFrom || inv.invoiceDate);
      if (exp === undefined) warn(`Labor category "${l.laborCategory}" is not in this subcontractor's agreed rates.`);
      else if (cents(exp) !== cents(l.rate)) warn(`${l.laborCategory}: billed rate ${money(l.rate)} differs from agreed rate ${money(exp)}.`);
      if (l.hours !== undefined && cents(l.hours * l.rate) !== cents(l.current)) {
        warn(`${l.laborCategory}: ${l.hours} hours × ${money(l.rate)} does not equal ${money(l.current)}.`);
      }
    }
  }
  // unusually large
  const prior = ctx.others.filter((o) => o.status === 'registered' || o.status === 'approved').map((o) => o.total);
  if (prior.length >= 2) {
    const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
    if (avg > 0 && inv.total > 2 * avg) warn(`Total ${money(inv.total)} is more than twice this subcontractor's average (${money(avg)}).`);
  }
  return out;
}
