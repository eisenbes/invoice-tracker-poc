import type { LogEvent } from '../core/types';

/**
 * The one place data is stored. The proof of concept keeps it in the browser;
 * the hardened version swaps this for per-user log files on the CUI share.
 */
export interface Store {
  allEvents(): Promise<LogEvent[]>;
  append(event: LogEvent): Promise<void>;
  putFile(id: string, name: string, bytes: Uint8Array): Promise<void>;
  getFile(id: string): Promise<{ name: string; bytes: Uint8Array } | undefined>;
  clear(): Promise<void>;
}

export class MemoryStore implements Store {
  events: LogEvent[] = [];
  files = new Map<string, { name: string; bytes: Uint8Array }>();
  async allEvents() { return [...this.events]; }
  async append(e: LogEvent) { this.events.push(e); }
  async putFile(id: string, name: string, bytes: Uint8Array) { this.files.set(id, { name, bytes }); }
  async getFile(id: string) { return this.files.get(id); }
  async clear() { this.events = []; this.files.clear(); }
}
