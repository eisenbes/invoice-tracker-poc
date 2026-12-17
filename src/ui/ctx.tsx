import { createContext, useContext } from 'react';
import type { Service } from '../core/service';

export interface Ctx {
  svc: Service;
  refresh: () => void;
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
}
export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export const money = (n: number) =>
  '$' + (n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const when = (iso: string) => new Date(iso).toLocaleString();

export function downloadBlob(name: string, data: BlobPart | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
