import { openDB, type IDBPDatabase } from 'idb';
import type { LogEvent } from '../core/types';
import type { Store } from './store';

const DB_NAME = 'invoice-tracker-poc';

export class BrowserStore implements Store {
  private db: Promise<IDBPDatabase>;
  constructor() {
    this.db = openDB(DB_NAME, 1, {
      upgrade(db) {
        db.createObjectStore('events', { keyPath: 'id' });
        db.createObjectStore('files');
      },
    });
  }
  async allEvents(): Promise<LogEvent[]> {
    return (await this.db).getAll('events');
  }
  async append(e: LogEvent) {
    await (await this.db).add('events', e);
  }
  async putFile(id: string, name: string, bytes: Uint8Array) {
    await (await this.db).put('files', { name, bytes }, id);
  }
  async getFile(id: string) {
    return (await this.db).get('files', id);
  }
  async clear() {
    const db = await this.db;
    await db.clear('events');
    await db.clear('files');
  }
}
