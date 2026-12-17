/**
 * Generic funding-tracker import. The real tracker's layout isn't known yet, so the
 * user maps its columns to these fields once; the mapping can be changed any time.
 */
import type { ChargeType } from './types';

export const TRACKER_FIELDS = [
  ['subcontractor', 'Subcontractor name', true],
  ['poNumber', 'PO number', true],
  ['clinNumber', 'CLIN', true],
  ['project', 'Project / program', false],
  ['chargeType', 'Charge type (Labor, ODC, Travel)', false],
  ['contractValue', 'Contract value', false],
  ['fundedValue', 'Funded value', false],
  ['popStart', 'POP start', false],
  ['popEnd', 'POP end', false],
] as const;

export type TrackerField = (typeof TRACKER_FIELDS)[number][0];
export type TrackerMapping = Partial<Record<TrackerField, number>>; // field -> column index

export interface TrackerRow {
  subcontractor: string;
  poNumber: string;
  clinNumber: string;
  project: string;
  chargeType: ChargeType;
  contractValue: number;
  fundedValue: number;
  popStart: string;
  popEnd: string;
}

const cell = (row: unknown[], i: number | undefined) =>
  i === undefined || row[i] === null || row[i] === undefined ? '' : row[i];

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function toIsoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
}

function toChargeType(v: unknown): ChargeType {
  const s = String(v).toLowerCase();
  if (s.includes('odc')) return 'ODC';
  if (s.includes('trav')) return 'Travel';
  if (s.includes('lab')) return 'Labor';
  return 'Other';
}

/** Guesses the mapping from header names, so a renamed column is the only thing to fix by hand. */
export function guessMapping(headers: string[]): TrackerMapping {
  const find = (re: RegExp) => {
    const i = headers.findIndex((h) => re.test(h));
    return i >= 0 ? i : undefined;
  };
  return {
    subcontractor: find(/sub|vendor|company/i),
    poNumber: find(/\bpo\b|purchase/i),
    clinNumber: find(/clin/i),
    project: find(/project|program/i),
    chargeType: find(/type|category/i),
    contractValue: find(/contract.*val|ceiling/i),
    fundedValue: find(/fund/i),
    popStart: find(/start|pop.*begin/i),
    popEnd: find(/end|pop.*finish/i),
  };
}

export interface ParseResult {
  rows: TrackerRow[];
  skipped: { line: number; reason: string }[];
}

/** rows[0] is the header row. Line numbers in `skipped` match the spreadsheet (1 = header). */
export function parseTracker(rows: unknown[][], mapping: TrackerMapping): ParseResult {
  const out: TrackerRow[] = [];
  const skipped: { line: number; reason: string }[] = [];
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    if (row.every((c) => c === null || c === undefined || String(c).trim() === '')) return;
    const sub = String(cell(row, mapping.subcontractor)).trim();
    const po = String(cell(row, mapping.poNumber)).trim();
    const clin = String(cell(row, mapping.clinNumber)).trim();
    const missing = [!sub && 'subcontractor', !po && 'PO number', !clin && 'CLIN'].filter(Boolean);
    if (missing.length) { skipped.push({ line, reason: `missing ${missing.join(', ')}` }); return; }
    out.push({
      subcontractor: sub,
      poNumber: po,
      clinNumber: clin,
      project: String(cell(row, mapping.project)).trim(),
      chargeType: toChargeType(cell(row, mapping.chargeType)),
      contractValue: toNumber(cell(row, mapping.contractValue)),
      fundedValue: toNumber(cell(row, mapping.fundedValue)),
      popStart: toIsoDate(cell(row, mapping.popStart)),
      popEnd: toIsoDate(cell(row, mapping.popEnd)),
    });
  });
  return { rows: out, skipped };
}

/** Totals to compare against the spreadsheet before switching over. */
export function reconcile(rows: TrackerRow[]) {
  const sum = (f: (r: TrackerRow) => number) => Math.round(rows.reduce((s, r) => s + f(r), 0) * 100) / 100;
  return {
    subcontractors: new Set(rows.map((r) => r.subcontractor)).size,
    pos: new Set(rows.map((r) => `${r.subcontractor}|${r.poNumber}`)).size,
    clins: rows.length,
    contractValue: sum((r) => r.contractValue),
    fundedValue: sum((r) => r.fundedValue),
  };
}

/** Minimal service surface used here, to avoid a circular import. */
interface SvcLike {
  list(type: 'subcontractor' | 'po' | 'clin'): { id: string; version: number; data: any }[];
  create(type: 'subcontractor' | 'po' | 'clin', data: any): Promise<string>;
  update(type: 'subcontractor' | 'po' | 'clin', id: string, data: any, v: number): Promise<void>;
}

/** Creates missing subcontractors, POs and CLINs, and updates CLIN values that changed. */
export async function applyTracker(svc: SvcLike, rows: TrackerRow[]) {
  const counts = { subcontractors: 0, pos: 0, clins: 0, updated: 0 };
  for (const r of rows) {
    let sub = svc.list('subcontractor').find((s) => s.data.name.toLowerCase() === r.subcontractor.toLowerCase());
    if (!sub) {
      await svc.create('subcontractor', {
        name: r.subcontractor, identifiers: '', terms: 'NET 30', escalationPct: 3,
        laborCategories: [], detectText: r.subcontractor, readMethod: 'text',
      });
      sub = svc.list('subcontractor').find((s) => s.data.name === r.subcontractor)!;
      counts.subcontractors++;
    }
    let po = svc.list('po').find((p) => p.data.subcontractorId === sub!.id && p.data.poNumber === r.poNumber);
    if (!po) {
      await svc.create('po', { subcontractorId: sub.id, poNumber: r.poNumber, popStart: r.popStart, popEnd: r.popEnd });
      po = svc.list('po').find((p) => p.data.subcontractorId === sub!.id && p.data.poNumber === r.poNumber)!;
      counts.pos++;
    }
    const clin = svc.list('clin').find((c) => c.data.poId === po!.id && c.data.clinNumber === r.clinNumber);
    if (!clin) {
      await svc.create('clin', {
        poId: po.id, clinNumber: r.clinNumber, project: r.project, chargeType: r.chargeType,
        label: `${r.chargeType.toUpperCase()} CLIN`, contractValue: r.contractValue, fundedValue: r.fundedValue,
      });
      counts.clins++;
    } else if (clin.data.fundedValue !== r.fundedValue || clin.data.contractValue !== r.contractValue) {
      await svc.update('clin', clin.id, { ...clin.data, fundedValue: r.fundedValue, contractValue: r.contractValue }, clin.version);
      counts.updated++;
    }
  }
  return counts;
}

/** A fake tracker for trying the import before the real layout is known. */
export function syntheticTrackerCsv(): string {
  return [
    'Subcontractor,PO Number,CLIN,Program,Charge Type,Contract Value,Funded Value,POP Start,POP End',
    'Sample Co 1 Services,PO 700123,0001,Project Alpha,Labor,52000.00,18000.00,09/24/2026,09/23/2027',
    'Sample Co 1 Services,PO 700123,0002,Project Alpha,ODC,300.00,300.00,09/24/2026,09/23/2027',
    'Sample Co 1 Services,PO 700123,0003,Project Alpha,Travel,5000.00,2500.00,09/24/2026,09/23/2027',
    'Sample Co 2 Engineering,PO 700456,0001,Project Beta,Labor,140000.00,60000.00,01/01/2026,12/31/2026',
    'Sample Co 2 Engineering,PO 700456,0002,Project Beta,Travel,8000.00,4000.00,01/01/2026,12/31/2026',
  ].join('\n');
}

/** Small CSV reader (quoted fields, commas, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
