import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { verifyChains } from './eventlog';
import { ClosedMonthError, ConflictError, PermissionError, Service, TEST_USERS } from './service';
import { MemoryStore } from '../storage/store';
import { runChecks, expectedRate, contractYear } from './checks';
import { extractAll, mappingFor, nearestItem, textLayerLooksBroken, detectSubcontractor } from './template';
import { readTextItems } from './pdfText';
import { draftFromFields } from './invoiceDraft';
import { buildCompany1Pdf, demoInvoiceSpecs } from '../synthetic/company1';
import { seedDemoSetup } from './demo';
import { guessMapping, parseTracker, reconcile } from './tracker';
import type { FieldKey, Invoice, Template } from './types';

const [admin, importer, approver, viewer] = TEST_USERS;

function clockAt(iso: string) {
  const state = { t: Date.parse(iso) };
  return { now: () => new Date((state.t += 1000)), set: (s: string) => (state.t = Date.parse(s)) };
}

async function setup(start = '2026-12-01T12:00:00Z') {
  const clock = clockAt(start);
  const svc = new Service(new MemoryStore(), clock.now);
  await svc.load();
  svc.user = admin;
  await seedDemoSetup(svc);
  return { svc, clock };
}

function sampleInvoice(svc: Service, over: Partial<Invoice> = {}): Invoice {
  const po = svc.list('po')[0];
  const clin = svc.list('clin').find((c) => c.data.chargeType === 'Labor')!;
  return {
    subcontractorId: po.data.subcontractorId, poId: po.id, invoiceNumber: 'INV-1', billingNumber: 'B1',
    invoiceDate: '2026-11-01', periodFrom: '2026-10-01', periodTo: '2026-10-31', dueDate: '2026-12-01',
    terms: 'NET 30', contractValue: 52000, fundedValue: 18000, cumulativeBilled: 100, prevBilled: 0,
    total: 100, currentHours: 0, cumulativeHours: 0,
    lines: [{ clinId: clin.id, description: 'LABOR CLIN - OCT 2026', current: 100, cumulative: 100 }],
    status: 'reviewed', ...over,
  };
}

describe('event log', () => {
  it('detects an edited entry in the master log', async () => {
    const { svc } = await setup();
    expect(await verifyChains(svc.events)).toEqual([]);
    const tampered = svc.events.map((e, i) => (i === 1 ? { ...e, data: { ...(e.data as object), poNumber: 'PO 999' } } : e));
    const problems = await verifyChains(tampered);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems[0].problem).toMatch(/altered/);
  });

  it('detects a removed entry', async () => {
    const { svc } = await setup();
    const problems = await verifyChains(svc.events.filter((_, i) => i !== 1));
    expect(problems.some((p) => /missing|link/.test(p.problem))).toBe(true);
  });

  it('keeps a separate chain per user', async () => {
    const { svc } = await setup();
    svc.user = importer;
    await svc.create('invoice', sampleInvoice(svc));
    await svc.logAccess('app.open');
    const mine = svc.events.filter((e) => e.userId === importer.id);
    expect(mine.map((e) => e.seq)).toEqual([1, 2]);
    expect(await verifyChains(svc.events)).toEqual([]);
  });
});

describe('history, revert, delete, as-of', () => {
  it('reverts to an earlier version as a new change', async () => {
    const { svc } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    await svc.update('invoice', id, { ...sampleInvoice(svc), invoiceNumber: 'INV-1X' }, 1);
    await svc.revert('invoice', id, 1);
    const rec = svc.get('invoice', id)!;
    expect(rec.data.invoiceNumber).toBe('INV-1');
    expect(rec.version).toBe(3);
    expect(rec.history.map((h) => h.change)).toEqual(['created', 'edited', 'reverted to v1']);
  });

  it('soft-deletes and restores', async () => {
    const { svc } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    await svc.remove('invoice', id);
    expect(svc.list('invoice')).toHaveLength(0);
    expect(svc.list('invoice', true)).toHaveLength(1);
    await svc.restore('invoice', id);
    expect(svc.list('invoice')).toHaveLength(1);
  });

  it('shows data as it stood on an earlier date', async () => {
    const { svc, clock } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    const before = new Date(Date.parse(svc.events.at(-1)!.ts) + 500).toISOString();
    clock.set('2026-12-05T00:00:00Z');
    await svc.update('invoice', id, { ...sampleInvoice(svc), total: 999 }, 1);
    expect(svc.asOf(before).entities.get(id)!.data).toMatchObject({ total: 100 });
    expect(svc.get('invoice', id)!.data.total).toBe(999);
  });
});

describe('roles and guards', () => {
  it('viewers cannot change data; importers cannot approve or revert; only admins edit reference data', async () => {
    const { svc } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    svc.user = viewer;
    await expect(svc.create('invoice', sampleInvoice(svc, { invoiceNumber: 'X' }))).rejects.toBeInstanceOf(PermissionError);
    svc.user = importer;
    await expect(svc.update('invoice', id, { ...sampleInvoice(svc), status: 'approved' }, 1)).rejects.toBeInstanceOf(PermissionError);
    await expect(svc.revert('invoice', id, 1)).rejects.toBeInstanceOf(PermissionError);
    await expect(svc.create('clin', { poId: 'x', clinNumber: '9', project: '', chargeType: 'ODC', label: '' })).rejects.toBeInstanceOf(PermissionError);
    svc.user = approver;
    await svc.update('invoice', id, { ...sampleInvoice(svc), status: 'approved' }, 1);
    expect(svc.get('invoice', id)!.data.status).toBe('approved');
  });

  it('flags a conflicting edit so the second person can compare and re-save', async () => {
    const { svc } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    await svc.update('invoice', id, { ...sampleInvoice(svc), total: 5 }, 1);
    await expect(svc.update('invoice', id, { ...sampleInvoice(svc), total: 7 }, 1)).rejects.toBeInstanceOf(ConflictError);
    await svc.update('invoice', id, { ...sampleInvoice(svc), total: 7 }, 2);
  });

  it('locks a closed month per PO until an admin reopens it', async () => {
    const { svc } = await setup();
    const id = await svc.create('invoice', sampleInvoice(svc));
    const poId = svc.list('po')[0].id;
    await svc.setMonthClosed(poId, '2026-11', true);
    svc.user = approver;
    await expect(svc.update('invoice', id, { ...sampleInvoice(svc), total: 1 }, 1)).rejects.toBeInstanceOf(ClosedMonthError);
    await expect(svc.setMonthClosed(poId, '2026-11', false)).rejects.toBeInstanceOf(PermissionError);
    svc.user = admin;
    await svc.setMonthClosed(poId, '2026-11', false);
    svc.user = approver;
    await svc.update('invoice', id, { ...sampleInvoice(svc), total: 1 }, 1);
  });

  it('reminds admins to close a month 30 days after its last edit', async () => {
    const { svc, clock } = await setup();
    await svc.create('invoice', sampleInvoice(svc));
    expect(svc.monthCloseReminders()).toHaveLength(0);
    clock.set('2027-01-02T00:00:00Z');
    expect(svc.monthCloseReminders()).toEqual([expect.objectContaining({ month: '2026-11' })]);
  });
});

describe('checks', () => {
  it('escalates agreed rates 3% per contract year', async () => {
    const { svc } = await setup();
    const sub = svc.list('subcontractor')[0].data;
    expect(contractYear('2026-09-24', '2027-09-23')).toBe(1);
    expect(contractYear('2026-09-24', '2027-09-24')).toBe(2);
    expect(expectedRate(sub, 'Analyst II', '2026-09-24', '2027-10-01')).toBe(87.55);
  });

  it('catches totals that do not add up, duplicates and wrong rates', async () => {
    const { svc } = await setup();
    const inv = sampleInvoice(svc, {
      total: 150, cumulativeBilled: 10,
      lines: [{ ...sampleInvoice(svc).lines[0], laborCategory: 'Analyst II', hours: 1, rate: 90, current: 100 }],
    });
    const ctx = {
      sub: svc.list('subcontractor')[0].data, po: svc.list('po')[0].data,
      clins: svc.list('clin'), others: [sampleInvoice(svc)], today: '2026-12-17',
    };
    const msgs = runChecks(inv, ctx).map((r) => r.message).join('\n');
    expect(msgs).toMatch(/add up/);
    expect(msgs).toMatch(/cumulative/);
    expect(msgs).toMatch(/already been entered/);
    expect(msgs).toMatch(/agreed rate \$85\.00/);
  });

  it('passes a clean invoice', async () => {
    const { svc } = await setup();
    const ctx = { sub: svc.list('subcontractor')[0].data, po: svc.list('po')[0].data, clins: svc.list('clin'), others: [], today: '2026-12-17' };
    expect(runChecks(sampleInvoice(svc), ctx)).toEqual([]);
  });
});

describe('template builder on a synthetic Company 1 look-alike', () => {
  const KEYS: [FieldKey, string][] = [
    ['invoiceNumber', 'INV-0000350600'], ['invoiceDate', '11/01/2026'], ['billingNumber', 'OCT26 LBR'],
    ['poNumber', 'PO 700123'], ['terms', 'NET 30'], ['periodFrom', '10/01/2026'], ['periodTo', '10/31/2026'],
    ['lineDescription', 'LABOR CLIN - OCT 2026'], ['cumulativeBilled', ''], ['invoiceTotal', ''], ['lineCurrent', ''],
  ];

  it('maps fields from one invoice by clicking, then reads a later invoice automatically', async () => {
    const specs = demoInvoiceSpecs(3);
    const first = await readTextItems(pdfjs as any, await buildCompany1Pdf(specs[0].spec));
    expect(textLayerLooksBroken(first.items)).toBe(false);
    // simulate clicks: find the item holding each value and click its centre
    const template: Template = { subcontractorId: 's', fields: {} };
    const s0 = specs[0].spec;
    const want: Record<string, string> = {
      invoiceNumber: s0.invoiceNumber, invoiceDate: s0.invoiceDate, billingNumber: s0.billingNumber,
      poNumber: s0.poNumber, terms: s0.terms, periodFrom: s0.periodFrom, periodTo: s0.periodTo,
      lineDescription: s0.lineDescription, cumulativeBilled: '$' + s0.cumulativeBilled.toLocaleString('en-US', { minimumFractionDigits: 2 }),
    };
    for (const [key, val] of Object.entries(want)) {
      const target = first.items.find((t) => t.str === val)!;
      expect(target, key).toBeTruthy();
      const hit = nearestItem(first.items, target.x + target.w / 2, target.y + target.h / 2, 1)!;
      template.fields[key as FieldKey] = mappingFor(first.items, hit);
    }
    // invoice total: the "$x" on the Invoice Total row, current column
    const totalItem = first.items.filter((t) => t.str.startsWith('$') && Math.abs(t.y - 465) < 1).sort((a, b) => a.x - b.x)[0];
    template.fields.invoiceTotal = mappingFor(first.items, totalItem);
    const prevItem = first.items.filter((t) => Math.abs(t.y - 510) < 1 && t.str.startsWith('$')).sort((a, b) => b.x - a.x)[0];
    template.fields.prevBilled = mappingFor(first.items, prevItem);
    expect(template.fields.invoiceNumber!.anchorText).toBe('Invoice Number:');

    // a later month: different values and widths
    const third = specs[4].spec; // LABOR, month 3
    const later = await readTextItems(pdfjs as any, await buildCompany1Pdf(third));
    const got = extractAll(later.items, template);
    expect(got.invoiceNumber).toBe(third.invoiceNumber);
    expect(got.invoiceDate).toBe(third.invoiceDate);
    expect(got.billingNumber).toBe(third.billingNumber);
    expect(got.lineDescription).toBe(third.lineDescription);
    expect(got.periodTo).toBe(third.periodTo);
    expect(got.invoiceTotal).toBe('$' + third.current.toLocaleString('en-US', { minimumFractionDigits: 2 }));
    expect(got.prevBilled).toBe('$' + third.prevBilled.toLocaleString('en-US', { minimumFractionDigits: 2 }));
    expect(detectSubcontractor(later.items, [{ id: 'x', detectText: 'Sample Co 1 Services' }])).toBe('x');

    // and the draft passes the checks
    const { svc } = await setup();
    const po = svc.list('po')[0];
    const draft = draftFromFields(got, { subcontractorId: po.data.subcontractorId, poId: po.id, clins: svc.list('clin') });
    expect(draft.lines[0].clinId).toBe(svc.list('clin').find((c) => c.data.label === 'LABOR CLIN')!.id);
    const ctx = { sub: svc.list('subcontractor')[0].data, po: po.data, clins: svc.list('clin'), others: [], today: '2027-03-01' };
    expect(runChecks(draft, ctx)).toEqual([]);
    void KEYS;
  });
});

describe('funding tracker import', () => {
  it('guesses columns, skips incomplete rows and totals what it read', () => {
    const rows = [
      ['Vendor', 'PO #', 'CLIN', 'Program', 'Type', 'Contract Value', 'Funded', 'POP Start', 'POP End'],
      ['Sample Co 1', 'PO 700123', '0001', 'Alpha', 'Labor', '52,000.00', '18000', '9/24/2026', '9/23/2027'],
      ['Sample Co 1', 'PO 700123', '0002', 'Alpha', 'ODC', 300, 300, '9/24/2026', '9/23/2027'],
      ['Sample Co 2', '', '0001', 'Beta', 'Travel', 1000, 500, '', ''],
    ];
    const mapping = guessMapping(rows[0] as string[]);
    expect(mapping).toMatchObject({ subcontractor: 0, poNumber: 1, clinNumber: 2, fundedValue: 6 });
    const { rows: parsed, skipped } = parseTracker(rows, mapping);
    expect(parsed).toHaveLength(2);
    expect(skipped).toEqual([{ line: 4, reason: 'missing PO number' }]);
    expect(parsed[0]).toMatchObject({ contractValue: 52000, popStart: '2026-09-24', chargeType: 'Labor' });
    expect(reconcile(parsed)).toEqual({ subcontractors: 1, pos: 1, clins: 2, contractValue: 52300, fundedValue: 18300 });
  });
});
