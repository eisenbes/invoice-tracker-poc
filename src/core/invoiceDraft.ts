import { parseDate, parseMoney } from './template';
import type { Clin, FieldKey, Invoice } from './types';

/** Turns extracted text into an invoice for the review screen. Nothing is saved until a person confirms. */
export function draftFromFields(
  f: Partial<Record<FieldKey, string>>,
  ctx: { subcontractorId: string; poId: string; clins: { id: string; data: Clin }[] },
): Invoice {
  const desc = f.lineDescription ?? '';
  const clin = ctx.clins.find((c) => c.data.poId === ctx.poId && c.data.label
    && desc.toUpperCase().includes(c.data.label.toUpperCase()));
  const current = parseMoney(f.lineCurrent ?? f.invoiceTotal);
  const prev = parseMoney(f.prevBilled);
  return {
    subcontractorId: ctx.subcontractorId,
    poId: ctx.poId,
    invoiceNumber: f.invoiceNumber ?? '',
    billingNumber: f.billingNumber ?? '',
    invoiceDate: parseDate(f.invoiceDate),
    periodFrom: parseDate(f.periodFrom),
    periodTo: parseDate(f.periodTo),
    dueDate: parseDate(f.dueDate),
    terms: f.terms ?? '',
    contractValue: parseMoney(f.contractValue),
    fundedValue: parseMoney(f.fundedValue),
    cumulativeBilled: parseMoney(f.cumulativeBilled),
    prevBilled: prev,
    total: parseMoney(f.invoiceTotal ?? f.lineCurrent),
    currentHours: parseMoney(f.currentHours),
    cumulativeHours: parseMoney(f.cumulativeHours),
    lines: desc || current ? [{ clinId: clin?.id ?? '', description: desc, current, cumulative: prev + current }] : [],
    status: 'reviewed',
  };
}
