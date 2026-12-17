import { useEffect, useRef, useState } from 'react';
import { pdfjs } from './pdf';

export interface Highlight {
  x: number; y: number; w: number; h: number; page: number;
  color: string; label?: string;
}

interface Props {
  bytes: Uint8Array;
  page?: number;
  highlights?: Highlight[];
  onClickPoint?: (x: number, y: number, page: number) => void;
  width?: number;
}

/** Renders one PDF page and maps clicks back to PDF coordinates. */
export function PdfView({ bytes, page = 1, highlights = [], onClickPoint, width = 640 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewport, setViewport] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
      const p = await doc.getPage(page);
      const base = p.getViewport({ scale: 1 });
      const vp = p.getViewport({ scale: width / base.width });
      if (cancelled || !canvas.current) return;
      canvas.current.width = vp.width;
      canvas.current.height = vp.height;
      await p.render({ canvasContext: canvas.current.getContext('2d')!, viewport: vp }).promise;
      if (!cancelled) setViewport(vp);
    })();
    return () => { cancelled = true; };
  }, [bytes, page, width]);

  const rectFor = (h: Highlight) => {
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([h.x, h.y - 1, h.x + h.w, h.y + h.h]);
    return { left: Math.min(x1, x2) - 2, top: Math.min(y1, y2) - 2, width: Math.abs(x2 - x1) + 4, height: Math.abs(y2 - y1) + 4 };
  };

  return (
    <div className="pdfview" style={{ width }}>
      <canvas
        ref={canvas}
        style={{ cursor: onClickPoint ? 'crosshair' : 'default' }}
        onClick={(e) => {
          if (!onClickPoint || !viewport) return;
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
          const [x, y] = viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
          onClickPoint(x, y, page);
        }}
      />
      {viewport && highlights.filter((h) => h.page === page).map((h, i) => (
        <div key={i} className="hl" style={{ ...rectFor(h), borderColor: h.color }} title={h.label}>
          {h.label && <span style={{ background: h.color }}>{h.label}</span>}
        </div>
      ))}
    </div>
  );
}
