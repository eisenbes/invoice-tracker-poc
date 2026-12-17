import type { FieldKey, FieldMapping, Template } from './types';

/** A piece of text on a PDF page, in PDF points (origin bottom-left). */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
}

const center = (t: TextItem) => ({ cx: t.x + t.w / 2, cy: t.y + t.h / 2 });

export function nearestItem(items: TextItem[], x: number, y: number, page: number): TextItem | undefined {
  let best: TextItem | undefined;
  let bestD = Infinity;
  for (const t of items) {
    if (t.page !== page || !t.str.trim()) continue;
    // distance to the item's box, 0 when the point is inside it
    const dx = Math.max(t.x - x, 0, x - (t.x + t.w));
    const dy = Math.max(t.y - y, 0, y - (t.y + t.h));
    const d = Math.hypot(dx, dy);
    if (d < bestD) { bestD = d; best = t; }
  }
  return bestD <= 25 ? best : undefined;
}

const isLabel = (s: string) => /[A-Za-z]/.test(s) && !/^\$?[\d,.\-/ ]+$/.test(s.trim());

/** The label a value belongs to: the closest label on the same line to its left, else the closest one above. */
export function findAnchor(items: TextItem[], value: TextItem): TextItem | undefined {
  const same = items.filter((t) => t !== value && t.page === value.page && isLabel(t.str)
    && Math.abs(t.y - value.y) < 3 && t.x + t.w <= value.x + 1);
  if (same.length) return same.reduce((a, b) => (b.x > a.x ? b : a));
  const above = items.filter((t) => t !== value && t.page === value.page && isLabel(t.str)
    && t.y > value.y && t.y - value.y < 30 && Math.abs(center(t).cx - center(value).cx) < 80);
  if (above.length) return above.reduce((a, b) => (b.y < a.y ? b : a));
  return undefined;
}

export function mappingFor(items: TextItem[], value: TextItem): FieldMapping {
  const anchor = findAnchor(items, value);
  return {
    anchorText: anchor?.str.trim() ?? '',
    dx: anchor ? value.x - anchor.x : 0,
    dy: anchor ? value.y - anchor.y : 0,
    x: value.x,
    y: value.y,
    w: value.w,
    page: value.page,
  };
}

function itemAt(items: TextItem[], x: number, y: number, page: number, w = 0): TextItem | undefined {
  // Values are matched by their left edge and baseline, which stay put when the text length changes
  // (right-aligned amounts are matched by right edge as a second try).
  let best: TextItem | undefined;
  let bestD = Infinity;
  for (const t of items) {
    if (t.page !== page || !t.str.trim()) continue;
    const left = Math.hypot(t.x - x, (t.y - y) * 2);
    const right = Math.hypot(t.x + t.w - (x + w), (t.y - y) * 2);
    const d = Math.min(left, right);
    if (d < bestD) { bestD = d; best = t; }
  }
  return bestD <= 12 ? best : undefined;
}

export function extractField(items: TextItem[], m: FieldMapping): string | undefined {
  if (m.anchorText) {
    const anchors = items.filter((t) => t.page === m.page && t.str.trim() === m.anchorText);
    // prefer the anchor nearest the original spot, in case a label repeats
    anchors.sort((a, b) => Math.hypot(a.x + m.dx - m.x, a.y + m.dy - m.y) - Math.hypot(b.x + m.dx - m.x, b.y + m.dy - m.y));
    for (const a of anchors) {
      const hit = itemAt(items, a.x + m.dx, a.y + m.dy, m.page, m.w);
      if (hit) return hit.str.trim();
    }
  }
  return itemAt(items, m.x, m.y, m.page, m.w)?.str.trim();
}

export function extractAll(items: TextItem[], template: Template): Partial<Record<FieldKey, string>> {
  const out: Partial<Record<FieldKey, string>> = {};
  for (const [key, m] of Object.entries(template.fields) as [FieldKey, FieldMapping][]) {
    const v = extractField(items, m);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** True when the text layer looks unusable (e.g. scrambled fonts or no digits), so OCR is needed. */
export function textLayerLooksBroken(items: TextItem[]): boolean {
  const text = items.map((t) => t.str).join(' ');
  if (text.trim().length < 20) return true;
  const digits = (text.match(/\d/g) ?? []).length;
  const words = text.match(/[A-Za-z]{3,}/g) ?? [];
  const common = words.filter((w) => /^(invoice|number|date|total|amount|bill|contract|terms|due|period|from|to)$/i.test(w));
  return digits < 5 || (words.length > 10 && common.length === 0);
}

export function detectSubcontractor(items: TextItem[], subs: { id: string; detectText: string }[]): string | undefined {
  const text = items.map((t) => t.str).join(' ').toLowerCase();
  return subs.find((s) => s.detectText && text.includes(s.detectText.toLowerCase()))?.id;
}

// ---- value parsing ----
export function parseMoney(s: string | undefined): number {
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s.trim()) || s.includes('-');
  const n = Number(s.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

/** "12/01/2026" -> "2026-12-01"; ISO dates pass through; anything else -> "". */
export function parseDate(s: string | undefined): string {
  if (!s) return '';
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : '';
}
