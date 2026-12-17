// Domain model. See docs/REQUIREMENTS.md for how these map to the requirements doc.
//
// Structure: Subcontractor -> PO -> CLIN (project + charge type) -> Invoice -> line items.

export type Role = 'importer' | 'approver' | 'viewer' | 'admin';

export interface User {
  id: string; // e.g. Windows username once hardened; test-mode id in the proof of concept
  fullName: string;
  roles: Role[];
}

export type ChargeType = 'Labor' | 'ODC' | 'Travel' | 'Other';
export type PaymentTerms = 'NET 10' | 'NET 15' | 'NET 30';

export interface LaborCategory {
  name: string;
  baseRate: number; // agreed rate in contract year 1, from the approved proposal
  yearOverrides?: Record<number, number>; // contract year -> rate, when a proposal differs from the escalation
}

export interface Subcontractor {
  name: string;
  identifiers?: string; // e.g. UEI / CAGE (fake in the proof of concept)
  terms: PaymentTerms;
  escalationPct: number; // generally 3
  laborCategories: LaborCategory[];
  detectText: string; // text that identifies this company's invoice form, e.g. its header
  readMethod: 'text' | 'ocr';
}

export interface PurchaseOrder {
  subcontractorId: string;
  poNumber: string;
  popStart: string; // ISO date
  popEnd: string;
}

export interface Clin {
  poId: string;
  clinNumber: string;
  project: string;
  chargeType: ChargeType;
  label: string; // text that appears on invoices for this CLIN, e.g. "LABOR CLIN"
  contractValue?: number;
  fundedValue?: number; // latest known; earlier values stay in the record's history
}

export interface FieldMapping {
  anchorText: string; // label next to the value, e.g. "Invoice Number:"
  dx: number; // value position relative to the anchor
  dy: number;
  x: number; // absolute fallback position (PDF points)
  w: number; // width of the value when mapped (amounts are often right-aligned)
  y: number;
  page: number;
}

export const TEMPLATE_FIELDS = [
  ['billingNumber', 'Billing number'],
  ['invoiceNumber', 'Invoice number'],
  ['invoiceDate', 'Invoice date'],
  ['poNumber', 'Customer PO number'],
  ['popStart', 'POP start'],
  ['popEnd', 'POP end'],
  ['terms', 'Terms'],
  ['dueDate', 'Due date'],
  ['periodFrom', 'Billing period from'],
  ['periodTo', 'Billing period to'],
  ['contractValue', 'Contract value (total)'],
  ['fundedValue', 'Funded value (total)'],
  ['cumulativeBilled', 'Cumulative amount billed'],
  ['lineDescription', 'Line item description'],
  ['prevBilled', 'Previously billed'],
  ['lineCurrent', 'Line item current amount'],
  ['invoiceTotal', 'Invoice total (current)'],
  ['currentHours', 'Current incurred hours'],
  ['cumulativeHours', 'Cumulative incurred hours'],
] as const;

export type FieldKey = (typeof TEMPLATE_FIELDS)[number][0];

export interface Template {
  subcontractorId: string;
  fields: Partial<Record<FieldKey, FieldMapping>>;
}

export interface InvoiceLine {
  clinId: string;
  description: string;
  current: number;
  cumulative: number;
  laborCategory?: string;
  hours?: number;
  rate?: number;
}

export type InvoiceStatus = 'reviewed' | 'approved' | 'registered' | 'rejected';

export interface Invoice {
  subcontractorId: string;
  poId: string;
  invoiceNumber: string;
  billingNumber: string;
  invoiceDate: string; // ISO; decides which month the invoice belongs to
  periodFrom: string;
  periodTo: string;
  dueDate: string;
  terms: string;
  contractValue: number;
  fundedValue: number;
  cumulativeBilled: number;
  prevBilled: number;
  total: number;
  currentHours: number;
  cumulativeHours: number;
  lines: InvoiceLine[];
  status: InvoiceStatus;
  rejectReason?: string;
  supersedes?: string; // id of the invoice this one corrects/resubmits
  sourceFileId?: string; // hash of the source file (stored separately)
  sourceFileName?: string;
}

export interface MonthClose {
  poId: string; // months close per contract (PO)
  month: string; // YYYY-MM
  closed: boolean;
}

export type EntityType = 'subcontractor' | 'po' | 'clin' | 'template' | 'invoice' | 'monthClose';

export interface EntityDataMap {
  subcontractor: Subcontractor;
  po: PurchaseOrder;
  clin: Clin;
  template: Template;
  invoice: Invoice;
  monthClose: MonthClose;
}

// ---- Event log ----
// Every change and every access is an append-only event. Each user's events form
// their own hash chain, so the proof of concept already matches the multi-user
// design (per-user change logs merged into one view).

export type EventType =
  | 'entity.create'
  | 'entity.update'
  | 'entity.delete'
  | 'entity.restore'
  | 'entity.revert'
  | 'access';

export interface EventBody {
  type: EventType;
  entityType?: EntityType;
  entityId?: string;
  data?: unknown; // full new data for create/update/revert
  revertToVersion?: number;
  action?: string; // for access events: 'app.open', 'invoice.view', 'export', ...
  note?: string;
}

export interface LogEvent extends EventBody {
  id: string;
  userId: string;
  machine: string;
  ts: string; // ISO timestamp
  seq: number; // per-user sequence number
  prevHash: string;
  hash: string;
}
