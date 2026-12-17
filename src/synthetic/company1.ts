import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

/**
 * Generates fake invoices laid out like the de-identified "Company 1" sample.
 * Every name, number and date here is made up. The real sample is never stored in this repo.
 */

export interface SyntheticInvoiceSpec {
  companyName: string;
  billingNumber: string;
  invoiceNumber: string;
  invoiceDate: string; // MM/DD/YYYY
  poNumber: string;
  popStart: string;
  popEnd: string;
  terms: string;
  dueDate: string;
  periodFrom: string;
  periodTo: string;
  contractCost: number;
  fundedCost: number;
  cumulativeBilled: number;
  lineDescription: string;
  prevBilled: number;
  current: number;
  currentHours: number;
  cumulativeHours: number;
}

const fmt = (n: number, dollar = true) =>
  (dollar ? '$' : '') + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function buildCompany1Pdf(s: SyntheticInvoiceSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${s.companyName} ${s.invoiceNumber} (synthetic)`);
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);
  const t = (str: string, x: number, y: number, size = 7.5, f: PDFFont = font) =>
    page.drawText(str, { x, y, size, font: f, color: black });
  const r = (str: string, right: number, y: number, size = 7.5) =>
    t(str, right - font.widthOfTextAtSize(str, size), y, size);
  const line = (p: PDFPage, x1: number, x2: number, y: number) =>
    p.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.5, color: black });

  const titleSize = 12;
  t(s.companyName, 306 - bold.widthOfTextAtSize(s.companyName, titleSize) / 2, 745, titleSize, bold);
  t('Billing Number:', 18, 735); t(s.billingNumber, 106, 735);
  t('Invoice Number:', 18, 726); t(s.invoiceNumber, 106, 726);
  t('Invoice Date:', 439, 726); t(s.invoiceDate, 520, 726);
  t('Bill To:', 18, 708); t('Remit To:', 341, 708);

  t('Contract Value', 429, 637); t('Funded Value', 516, 637);
  const left = ['Customer Number:', 'Prime Contract Number:', 'Subcontractor Number:', 'Customer PO Number:',
    'Task Order Number:', 'Project Number:', 'Project Name:', 'Project POP:', 'Terms:', 'Due Date:'];
  left.forEach((label, i) => t(label, 18, 628 - i * 9));
  t(s.poNumber, 128, 601);
  t(s.popStart, 128, 565); t('to', 168, 565); t(s.popEnd, 178, 565);
  t(s.terms, 128, 556);
  t(s.dueDate, 128, 547);

  t('Cost:', 380, 628); r(fmt(s.contractCost), 480, 628); r(fmt(s.fundedCost), 586, 628);
  t('Fee:', 370, 619); r(fmt(0), 466, 619); r(fmt(0), 556, 619);
  t('Total:', 395, 610); r(fmt(s.contractCost), 496, 610); r(fmt(s.fundedCost), 586, 610);
  t('Cumulative Amount Billed:', 337, 583); t(fmt(s.cumulativeBilled), 478, 583);
  t('Billing Period From:', 339, 556); t(s.periodFrom, 411, 556);
  t('To:', 392, 547); t(s.periodTo, 411, 547);
  t('Billing Currency:', 465, 556); t('USD', 571, 556);

  t('Current', 408, 528); t('Amount', 409, 519); line(page, 389, 453, 517);
  t('Cumulative', 530, 528); t('Amount', 537, 519); line(page, 520, 585, 517);
  t('Prev Bill From Sched', 31, 510); r(fmt(0), 453, 510); r(fmt(s.prevBilled), 585, 510);
  t(s.lineDescription, 31, 501); r(fmt(s.current, false), 453, 501); r(fmt(s.current, false), 585, 501);
  line(page, 389, 453, 498); line(page, 520, 585, 498);
  t('BILL SCHEDULE ITEMS', 18, 492); r(fmt(s.current), 453, 492); r(fmt(s.prevBilled + s.current), 585, 492);
  line(page, 389, 453, 474); line(page, 520, 585, 474);
  t('Invoice Total', 18, 465); r(fmt(s.current), 453, 465); r(fmt(s.prevBilled + s.current), 585, 465);
  line(page, 389, 453, 462); line(page, 389, 453, 460); line(page, 520, 585, 462); line(page, 520, 585, 460);
  t('Current Incurred Hours:', 18, 440); t(s.currentHours.toFixed(2), 332, 440);
  t('Cumulative Incurred Hours:', 18, 431); t(s.cumulativeHours.toFixed(2), 332, 431);
  t('SYNTHETIC SAMPLE - NOT A REAL INVOICE', 18, 60, 7);
  t('Page 1 of 1', 446, 36);
  return doc.save();
}

/** Small seeded random generator so the same demo data comes out every time. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const mdY = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
const addDays = (iso: string, days: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export const DEMO_COMPANY = 'Sample Co 1 Services';
export const DEMO_PO = 'PO 700123';
export const DEMO_POP = { start: '2026-09-24', end: '2027-09-23' };

/** A run of monthly LABOR and ODC invoices for the demo subcontractor (Oct 2026 onward). */
export function demoInvoiceSpecs(months = 3, seed = 7): { kind: 'LABOR' | 'ODC'; spec: SyntheticInvoiceSpec }[] {
  const rand = rng(seed);
  const out: { kind: 'LABOR' | 'ODC'; spec: SyntheticInvoiceSpec }[] = [];
  let laborCum = 0;
  let odcCum = 0;
  let invNo = 350600;
  for (let i = 0; i < months; i++) {
    const y = 2026 + Math.floor((9 + i) / 12);
    const m = ((9 + i) % 12) + 1;
    const mm = String(m).padStart(2, '0');
    const from = `${y}-${mm}-01`;
    const to = `${y}-${mm}-${lastDay(y, m)}`;
    const invDate = addDays(to, 1);
    const mon = new Date(from + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();
    const common = {
      companyName: DEMO_COMPANY, invoiceDate: mdY(invDate), poNumber: DEMO_PO,
      popStart: mdY(DEMO_POP.start), popEnd: mdY(DEMO_POP.end), terms: 'NET 30',
      dueDate: mdY(addDays(invDate, 30)), periodFrom: mdY(from), periodTo: mdY(to),
      currentHours: 0, cumulativeHours: 0,
    };
    const labor = Math.round((3500 + rand() * 1200) * 100) / 100;
    out.push({ kind: 'LABOR', spec: {
      ...common, billingNumber: `${mon}${String(y).slice(2)} LBR`, invoiceNumber: `INV-0000${invNo++}`,
      contractCost: 52000, fundedCost: 18000, prevBilled: laborCum, current: labor,
      cumulativeBilled: Math.round((laborCum + labor) * 100) / 100,
      lineDescription: `LABOR CLIN - ${mon} ${y}`,
    } });
    laborCum = Math.round((laborCum + labor) * 100) / 100;
    const odc = Math.round((10 + rand() * 40) * 100) / 100;
    out.push({ kind: 'ODC', spec: {
      ...common, billingNumber: `${mon}${String(y).slice(2)} ODC`, invoiceNumber: `INV-0000${invNo++}`,
      contractCost: 300, fundedCost: 300, prevBilled: odcCum, current: odc,
      cumulativeBilled: Math.round((odcCum + odc) * 100) / 100,
      lineDescription: `ODC CLIN - ${mon} ${y}`,
    } });
    odcCum = Math.round((odcCum + odc) * 100) / 100;
  }
  return out;
}
