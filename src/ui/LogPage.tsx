import { useState } from 'react';
import { useApp, downloadBlob, when } from './ctx';
import { mergeLogs, verifyChains, type ChainProblem } from '../core/eventlog';
import { TEST_USERS } from '../core/service';
import type { LogEvent } from '../core/types';

function describe(e: LogEvent, svc: ReturnType<typeof useApp>['svc']): string {
  const rec = e.entityId ? svc.state.entities.get(e.entityId) : undefined;
  const d = rec?.data as any;
  const label = d ? (d.invoiceNumber ?? d.name ?? d.poNumber ?? (d.clinNumber && `CLIN ${d.clinNumber}`) ?? (d.month && `month ${d.month}`) ?? '') : '';
  if (e.type === 'access') return `${e.action}${label ? ` · ${label}` : ''}${e.note ? ` · ${e.note}` : ''}`;
  const verb = { 'entity.create': 'created', 'entity.update': 'changed', 'entity.delete': 'deleted', 'entity.restore': 'restored', 'entity.revert': `reverted to v${e.revertToVersion}` }[e.type];
  const status = e.entityType === 'invoice' && e.type === 'entity.update' ? ` (status: ${(e.data as any)?.status})` : '';
  return `${e.entityType} ${label} ${verb}${status}`;
}

export function LogPage() {
  const { svc } = useApp();
  const [user, setUser] = useState('');
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [kind, setKind] = useState('');
  const [check, setCheck] = useState<ChainProblem[] | null>(null);
  const name = (id: string) => TEST_USERS.find((u) => u.id === id)?.fullName ?? id;

  const rows = mergeLogs(svc.events).reverse().filter((e) =>
    (!user || e.userId === user) && (!from || e.ts >= from) &&
    (!kind || (kind === 'access' ? e.type === 'access' : e.type !== 'access')) &&
    (!text || describe(e, svc).toLowerCase().includes(text.toLowerCase())));

  const exportCsv = () => {
    const lines = [['time', 'user', 'machine', 'event', 'record id', 'entry #', 'hash'].join(',')];
    for (const e of mergeLogs(svc.events)) {
      lines.push([e.ts, e.userId, e.machine, describe(e, svc), e.entityId ?? '', e.seq, e.hash].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }
    downloadBlob('master-log.csv', lines.join('\n'), 'text/csv');
    svc.logAccess('export', undefined, 'master log CSV');
  };

  return (
    <section className="card">
      <h2>Master log</h2>
      <p className="muted">Every change and access, merged from each user's own log and sorted by time. Read-only. Each user's entries are chained, so an edited or removed entry is detected.</p>
      <div className="row" style={{ marginBottom: 8 }}>
        <select value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">All users</option>
          {[...new Set(svc.events.map((e) => e.userId))].map((u) => <option key={u} value={u}>{name(u)}</option>)}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Changes and access</option><option value="change">Changes only</option><option value="access">Access only</option>
        </select>
        <input placeholder="Search (invoice, PO…)" value={text} onChange={(e) => setText(e.target.value)} />
        <label className="f">From<input type="date" onChange={(e) => setFrom(e.target.value)} /></label>
        <button onClick={async () => setCheck(await verifyChains(svc.events))}>Verify log integrity</button>
        <button onClick={exportCsv}>Export CSV</button>
      </div>
      {check && (check.length === 0
        ? <p className="ok">All {svc.events.length} entries verified: nothing has been altered or removed.</p>
        : <ul className="err">{check.map((p, i) => <li key={i}>{name(p.userId)} entry #{p.seq}: {p.problem}</li>)}</ul>)}
      <table>
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Entry</th></tr></thead>
        <tbody>
          {rows.slice(0, 500).map((e) => (
            <tr key={e.id}>
              <td className="muted">{when(e.ts)}</td><td>{name(e.userId)}</td><td>{describe(e, svc)}</td>
              <td className="muted" title={e.hash}>#{e.seq} · {e.hash.slice(0, 8)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 500 && <p className="muted">Showing the latest 500 of {rows.length}. Use the filters or export to see more.</p>}
    </section>
  );
}
