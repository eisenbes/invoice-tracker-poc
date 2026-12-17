import type { EventBody, LogEvent } from './types';

export const GENESIS = '0'.repeat(64);

async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Bytes(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Everything in an event except its own hash, in a fixed key order. */
function canonical(e: Omit<LogEvent, 'hash'>): string {
  return JSON.stringify([
    e.id, e.userId, e.machine, e.ts, e.seq, e.prevHash,
    e.type, e.entityType ?? null, e.entityId ?? null, e.data ?? null,
    e.revertToVersion ?? null, e.action ?? null, e.note ?? null,
  ]);
}

export async function hashEvent(e: Omit<LogEvent, 'hash'>): Promise<string> {
  return sha256(canonical(e));
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

/** Builds the next event in a user's chain. */
export async function sealEvent(
  body: EventBody,
  userId: string,
  machine: string,
  previous: LogEvent | undefined,
  now: Date = new Date(),
): Promise<LogEvent> {
  const unsealed: Omit<LogEvent, 'hash'> = {
    ...body,
    id: newId(),
    userId,
    machine,
    ts: now.toISOString(),
    seq: previous ? previous.seq + 1 : 1,
    prevHash: previous ? previous.hash : GENESIS,
  };
  return { ...unsealed, hash: await hashEvent(unsealed) };
}

export interface ChainProblem {
  userId: string;
  seq: number;
  problem: string;
}

/** Checks every user's chain; any edited, removed or reordered entry shows up here. */
export async function verifyChains(events: LogEvent[]): Promise<ChainProblem[]> {
  const problems: ChainProblem[] = [];
  const byUser = new Map<string, LogEvent[]>();
  for (const e of events) {
    const list = byUser.get(e.userId) ?? [];
    list.push(e);
    byUser.set(e.userId, list);
  }
  for (const [userId, list] of byUser) {
    list.sort((a, b) => a.seq - b.seq);
    let prev = GENESIS;
    let expectedSeq = 1;
    for (const e of list) {
      if (e.seq !== expectedSeq) {
        problems.push({ userId, seq: e.seq, problem: `missing entry before #${e.seq}` });
        expectedSeq = e.seq;
      }
      if (e.prevHash !== prev) {
        problems.push({ userId, seq: e.seq, problem: 'does not link to the previous entry' });
      }
      const { hash, ...rest } = e;
      if ((await hashEvent(rest)) !== hash) {
        problems.push({ userId, seq: e.seq, problem: 'entry was altered after it was written' });
      }
      prev = e.hash;
      expectedSeq += 1;
    }
  }
  return problems;
}

/** The master log: every user's events merged and sorted by time. */
export function mergeLogs(events: LogEvent[]): LogEvent[] {
  return [...events].sort(
    (a, b) => a.ts.localeCompare(b.ts) || a.userId.localeCompare(b.userId) || a.seq - b.seq,
  );
}
