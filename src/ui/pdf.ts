import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readTextItems } from '../core/pdfText';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };
export const readPdfText = (bytes: Uint8Array) => readTextItems(pdfjs, bytes);
