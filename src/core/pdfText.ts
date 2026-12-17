import type { TextItem } from './template';

// Minimal shape of the pdf.js API we use, so the same code runs in the browser and in tests.
interface PdfJsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean }): { promise: Promise<any> };
}

/** Reads every text item with its position. Coordinates are PDF points, origin bottom-left. */
export async function readTextItems(pdfjs: PdfJsLike, bytes: Uint8Array): Promise<{ items: TextItem[]; pages: number }> {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const items: TextItem[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    for (const it of content.items as any[]) {
      if (typeof it.str !== 'string' || !it.str.trim()) continue;
      const [, , , d, e, f] = it.transform as number[];
      items.push({ str: it.str, x: e, y: f, w: it.width, h: it.height || Math.abs(d), page: p });
    }
  }
  return { items, pages: doc.numPages };
}
