import { sealEvent, newId } from './eventlog';
import { buildState, get, list, type AppState, type EntityRecord } from './state';
import type {
  EntityDataMap, EntityType, EventBody, Invoice, LogEvent, Role, User,
} from './types';
import type { Store } from '../storage/store';

export class PermissionError extends Error {}
export class ClosedMonthError extends Error {}
export class ConflictError extends Error {
  constructor(public current: EntityRecord) {
    super('Someone else changed this record since you opened it. Compare and save again.');
  }
}

/** Made-up users for test mode. The hardened app reads the Windows sign-in instead. */
export const TEST_USERS: User[] = [
  { id: 'test.admin', fullName: 'Alex Admin (test)', roles: ['admin', 'importer', 'approver'] },
  { id: 'test.importer', fullName: 'Pat Importer (test)', roles: ['importer'] },
  { id: 'test.approver', fullName: 'Riley Approver (test)', roles: ['approver', 'importer'] },
  { id: 'test.viewer', fullName: 'Vic Viewer (test)', roles: ['viewer'] },
];

const REFERENCE_TYPES: EntityType[] = ['subcontractor', 'po', 'clin', 'template', 'monthClose'];

export function can(user: User, action: 'edit' | 'revert' | 'approve', type: EntityType): boolean {
  const has = (r: Role) => user.roles.includes(r);
  if (has('admin')) return true;
  if (REFERENCE_TYPES.includes(type)) return false; // reference data and templates: admins only
  if (action === 'revert') return has('approver');
  if (action === 'approve') return has('approver');
  return has('importer') || has('approver');
}

export const monthOf = (isoDate: string) => isoDate.slice(0, 7);

export class Service {
  events: LogEvent[] = [];
  state: AppState = { entities: new Map() };
  user: User = TEST_USERS[0];
  machine = 'browser-poc';

  constructor(public store: Store, private clock: () => Date = () => new Date()) {}

  async load() {
    this.events = await this.store.allEvents();
    this.state = buildState(this.events);
  }

  private lastOwnEvent(): LogEvent | undefined {
    let last: LogEvent | undefined;
    for (const e of this.events) {
      if (e.userId === this.user.id && (!last || e.seq > last.seq)) last = e;
    }
    return last;
  }

  private async append(body: EventBody): Promise<LogEvent> {
    const ev = await sealEvent(body, this.user.id, this.machine, this.lastOwnEvent(), this.clock());
    await this.store.append(ev);
    this.events.push(ev);
    if (body.type !== 'access') this.state = buildState(this.events);
    return ev;
  }

  // ---- reads ----
  list<K extends EntityType>(type: K, includeDeleted = false) {
    return list(this.state, type, { includeDeleted });
  }
  get<K extends EntityType>(type: K, id: string) {
    return get(this.state, type, id);
  }
  asOf(isoTimestamp: string): AppState {
    return buildState(this.events, isoTimestamp);
  }

  isMonthClosed(poId: string, month: string): boolean {
    return this.list('monthClose').some((m) => m.data.poId === poId && m.data.month === month && m.data.closed);
  }

  // ---- guards ----
  private requireRole(action: 'edit' | 'revert' | 'approve', type: EntityType) {
    if (!can(this.user, action, type)) {
      throw new PermissionError(`${this.user.fullName} is not allowed to ${action} ${type} records.`);
    }
  }
  private guardInvoiceMonth(inv: Invoice | undefined) {
    if (!inv) return;
    if (this.isMonthClosed(inv.poId, monthOf(inv.invoiceDate))) {
      throw new ClosedMonthError(
        `${monthOf(inv.invoiceDate)} is closed for this PO. An admin must reopen it first.`,
      );
    }
  }

  // ---- writes ----
  async create<K extends EntityType>(type: K, data: EntityDataMap[K], id = newId()): Promise<string> {
    this.requireRole('edit', type);
    if (type === 'invoice') this.guardInvoiceMonth(data as Invoice);
    await this.append({ type: 'entity.create', entityType: type, entityId: id, data });
    return id;
  }

  async update<K extends EntityType>(type: K, id: string, data: EntityDataMap[K], expectedVersion: number) {
    const current = this.get(type, id);
    if (!current) throw new Error('Record not found');
    const action = type === 'invoice' && (data as Invoice).status !== (current.data as Invoice).status
      && ['approved', 'registered', 'rejected'].includes((data as Invoice).status) ? 'approve' : 'edit';
    this.requireRole(action, type);
    if (type === 'invoice') {
      this.guardInvoiceMonth(current.data as Invoice);
      this.guardInvoiceMonth(data as Invoice);
    }
    if (current.version !== expectedVersion) throw new ConflictError(current);
    await this.append({ type: 'entity.update', entityType: type, entityId: id, data });
  }

  async remove(type: EntityType, id: string) {
    this.requireRole('edit', type);
    const current = this.get(type, id);
    if (type === 'invoice') this.guardInvoiceMonth(current?.data as Invoice);
    await this.append({ type: 'entity.delete', entityType: type, entityId: id });
  }

  async restore(type: EntityType, id: string) {
    this.requireRole('edit', type);
    const current = this.get(type, id);
    if (type === 'invoice') this.guardInvoiceMonth(current?.data as Invoice);
    await this.append({ type: 'entity.restore', entityType: type, entityId: id });
  }

  async revert(type: EntityType, id: string, toVersion: number) {
    this.requireRole('revert', type);
    const current = this.get(type, id);
    if (type === 'invoice') {
      this.guardInvoiceMonth(current?.data as Invoice);
      const target = current?.history.find((h) => h.version === toVersion);
      this.guardInvoiceMonth(target?.data as Invoice);
    }
    await this.append({ type: 'entity.revert', entityType: type, entityId: id, revertToVersion: toVersion });
  }

  async logAccess(action: string, entityId?: string, note?: string) {
    await this.append({ type: 'access', action, entityId, note });
  }

  // ---- month close ----
  async setMonthClosed(poId: string, month: string, closed: boolean) {
    if (!this.user.roles.includes('admin')) {
      throw new PermissionError('Only an admin can close or reopen a month.');
    }
    const existing = this.list('monthClose').find((m) => m.data.poId === poId && m.data.month === month);
    if (existing) await this.update('monthClose', existing.id, { poId, month, closed }, existing.version);
    else await this.create('monthClose', { poId, month, closed });
  }

  /** Months with no edits for 30+ days that are still open: admins get a reminder to close them. */
  monthCloseReminders(): { poId: string; month: string; lastEdit: string }[] {
    const now = this.clock().getTime();
    const last = new Map<string, string>();
    for (const inv of this.list('invoice', true)) {
      const key = `${inv.data.poId}|${monthOf(inv.data.invoiceDate)}`;
      if (!last.has(key) || inv.updatedAt > last.get(key)!) last.set(key, inv.updatedAt);
    }
    const out: { poId: string; month: string; lastEdit: string }[] = [];
    for (const [key, lastEdit] of last) {
      const [poId, month] = key.split('|');
      const days = (now - Date.parse(lastEdit)) / 86_400_000;
      if (days >= 30 && !this.isMonthClosed(poId, month)) out.push({ poId, month, lastEdit });
    }
    return out;
  }

  // ---- demo data ----
  exportBackup(): string {
    return JSON.stringify({ format: 'invoice-tracker-poc/1', events: this.events }, null, 1);
  }
  async importBackup(json: string) {
    const parsed = JSON.parse(json);
    if (parsed.format !== 'invoice-tracker-poc/1') throw new Error('Not a backup file from this app.');
    await this.store.clear();
    for (const e of parsed.events as LogEvent[]) await this.store.append(e);
    await this.load();
  }
}
