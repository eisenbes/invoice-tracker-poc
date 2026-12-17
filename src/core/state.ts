import { mergeLogs } from './eventlog';
import type { EntityDataMap, EntityType, LogEvent } from './types';

export interface VersionEntry<T = unknown> {
  version: number;
  data: T;
  deleted: boolean;
  eventId: string;
  userId: string;
  ts: string;
  change: string; // created / edited / deleted / restored / reverted to vN
}

export interface EntityRecord<T = unknown> {
  id: string;
  type: EntityType;
  data: T;
  version: number;
  deleted: boolean;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  history: VersionEntry<T>[];
}

export interface AppState {
  entities: Map<string, EntityRecord>;
}

/**
 * Rebuilds current state by replaying the merged log. Passing `asOf` gives the
 * data exactly as it stood at that moment (the "as-of date" view).
 */
export function buildState(events: LogEvent[], asOf?: string): AppState {
  const entities = new Map<string, EntityRecord>();
  for (const e of mergeLogs(events)) {
    if (asOf && e.ts > asOf) break;
    if (e.type === 'access' || !e.entityId || !e.entityType) continue;
    const existing = entities.get(e.entityId);
    const push = (rec: EntityRecord, change: string) => {
      rec.version += 1;
      rec.updatedBy = e.userId;
      rec.updatedAt = e.ts;
      rec.history.push({
        version: rec.version, data: rec.data, deleted: rec.deleted,
        eventId: e.id, userId: e.userId, ts: e.ts, change,
      });
    };
    switch (e.type) {
      case 'entity.create': {
        if (existing) break;
        const rec: EntityRecord = {
          id: e.entityId, type: e.entityType, data: e.data, version: 0, deleted: false,
          createdBy: e.userId, createdAt: e.ts, updatedBy: e.userId, updatedAt: e.ts, history: [],
        };
        push(rec, 'created');
        entities.set(e.entityId, rec);
        break;
      }
      case 'entity.update':
        if (existing) { existing.data = e.data; push(existing, 'edited'); }
        break;
      case 'entity.delete':
        if (existing) { existing.deleted = true; push(existing, 'deleted'); }
        break;
      case 'entity.restore':
        if (existing) { existing.deleted = false; push(existing, 'restored'); }
        break;
      case 'entity.revert':
        if (existing) {
          const target = existing.history.find((h) => h.version === e.revertToVersion);
          if (target) {
            existing.data = target.data;
            existing.deleted = target.deleted;
            push(existing, `reverted to v${target.version}`);
          }
        }
        break;
    }
  }
  return { entities };
}

export function list<K extends EntityType>(
  state: AppState,
  type: K,
  opts: { includeDeleted?: boolean } = {},
): EntityRecord<EntityDataMap[K]>[] {
  const out: EntityRecord<EntityDataMap[K]>[] = [];
  for (const rec of state.entities.values()) {
    if (rec.type === type && (opts.includeDeleted || !rec.deleted)) {
      out.push(rec as EntityRecord<EntityDataMap[K]>);
    }
  }
  return out;
}

export function get<K extends EntityType>(
  state: AppState,
  _type: K,
  id: string,
): EntityRecord<EntityDataMap[K]> | undefined {
  return state.entities.get(id) as EntityRecord<EntityDataMap[K]> | undefined;
}
