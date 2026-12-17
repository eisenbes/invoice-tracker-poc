import { useEffect, useState } from 'react';
import { useApp, money, when } from './ctx';
import { Review } from './Review';
import { PdfView } from './PdfView';
import { list as listIn } from '../core/state';
import { monthOf } from '../core/service';
import type { Invoice } from '../core/types';
import type { EntityRecord, VersionEntry } from '../core/state';

export function InvoicesPage() {
  const { svc } = useApp();
  const [showDeleted, setShowDeleted] = useState(false);
  const [status, setStatus] = useState('');
  const [asOf, setAsOf] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const state = asOf ? svc.asOf(new Date(asOf + 'T23:59:59').toISOString()) : svc.state;
  const rows = listIn(state, 'invoice', { includeDeleted: showDeleted })
    .filter((r) => !status || r.data.status === status)
    .sort((a, b) => b.data.invoiceDate.localeCompare(a.data.invoiceDate) || b.data.invoiceNumber.localeCompare(a.data.invoiceNumber));
  const name = (id: string, type: 'subcontractor' | 'po') => {
    const r = state.entities.get(id)?.data as any;
    return type === 'po' ? r?.poNumber : r?.name;
  };
  const projects = (inv: Invoice) => [...new Set(inv.lines.map((l) => (state.entities.get(l.clinId)?.data as any)?.project).filter(Boolean))].join(', ');

  if (openId && !asOf) return <InvoiceDetail id={openId} onClose={() => setOpenId(null)} />;

  return (
    <section className="card">
      <h2>Invoices</h2>
      <div className="row" style={{ marginBottom: 8 }}>
        <label className="f">Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option><option>reviewed</option><option>approved</option><option>registered</option><option>rejected</option>
          </select>
        </label>
        <label className="f">Show data as of date
          <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        </label>
        {asOf && <button onClick={() => setAsOf('')}>Back to today</button>}
        <label className="row"><input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} /> Show deleted</label>
      </div>
      {asOf && <p className="warn">Read-only view of the data as it stood at the end of {asOf}.</p>}
      <table>
        <thead><tr><th>Invoice</th><th>Date</th><th>Subcontractor</th><th>PO</th><th>Projects affected</th><th className="num">Total</th><th className="num">Cumulative</th><th>Status</th><th>Last change</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} style={{ cursor: asOf ? 'default' : 'pointer', opacity: r.deleted ? 0.55 : 1 }} onClick={() => !asOf && setOpenId(r.id)}>
              <td>{r.data.invoiceNumber}{r.data.supersedes && <span className="muted"> (corrected)</span>}</td>
              <td>{r.data.invoiceDate}</td>
              <td>{name(r.data.subcontractorId, 'subcontractor')}</td>
              <td>{name(r.data.poId, 'po')}</td>
              <td>{projects(r.data)}</td>
              <td className="num">{money(r.data.total)}</td>
              <td className="num">{money(r.data.cumulativeBilled)}</td>
              <td><span className={`pill ${r.deleted ? 'deleted' : r.data.status}`}>{r.deleted ? 'deleted' : r.data.status}</span>{svc.isMonthClosed(r.data.poId, monthOf(r.data.invoiceDate)) && <span className="muted"> · month closed</span>}</td>
              <td className="muted">v{r.version} · {r.updatedBy} · {when(r.updatedAt)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={9} className="muted">No invoices{asOf ? ' as of that date' : ' yet. Import one to get started'}.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function diff(a: unknown, b: unknown): string {
  const A = (a ?? {}) as Record<string, unknown>;
  const B = (b ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(A), ...Object.keys(B)])];
  return keys.filter((k) => JSON.stringify(A[k]) !== JSON.stringify(B[k]))
    .map((k) => `${k}: ${JSON.stringify(A[k])} → ${JSON.stringify(B[k])}`).join('\n');
}

function InvoiceDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { svc, run } = useApp();
  const rec = svc.get('invoice', id) as EntityRecord<Invoice> | undefined;
  const [editing, setEditing] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [source, setSource] = useState<Uint8Array | null>(null);

  useEffect(() => { svc.logAccess('invoice.view', id); }, [id]);
  if (!rec) return null;
  const inv = rec.data;
  const canRevert = svc.user.roles.some((r) => r === 'approver' || r === 'admin');

  if (correcting) {
    return (
      <section className="card">
        <h2>Corrected / resubmitted version of {inv.invoiceNumber}</h2>
        <p className="muted">The new invoice is linked to the original, which stays in history.</p>
        <Review initial={{ ...structuredClone(inv), status: 'reviewed', supersedes: id, rejectReason: undefined, sourceFileId: undefined, sourceFileName: undefined }}
          onDone={() => { setCorrecting(false); onClose(); }} onCancel={() => setCorrecting(false)} />
      </section>
    );
  }

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Invoice {inv.invoiceNumber} <span className={`pill ${rec.deleted ? 'deleted' : inv.status}`}>{rec.deleted ? 'deleted' : inv.status}</span></h2>
          <button onClick={onClose}>Back to list</button>
        </div>
        {inv.rejectReason && inv.status === 'rejected' && <p className="err">Rejected: {inv.rejectReason}</p>}
        <p className="muted">Created by {rec.createdBy} {when(rec.createdAt)} · last changed by {rec.updatedBy} {when(rec.updatedAt)} · version {rec.version}</p>
        <div className="row">
          {!rec.deleted && <button onClick={() => setEditing(!editing)}>{editing ? 'Close editor' : 'Edit / change status'}</button>}
          {inv.status === 'rejected' && !rec.deleted && <button onClick={() => setCorrecting(true)}>Enter corrected version</button>}
          {inv.sourceFileId && <button onClick={async () => {
            const f = await svc.store.getFile(inv.sourceFileId!);
            if (f) { setSource(f.bytes); await svc.logAccess('invoice.source.view', id, f.name); }
          }}>View source document</button>}
          {!rec.deleted && <button className="danger" onClick={() => run(() => svc.remove('invoice', id), 'Invoice deleted. It is hidden but kept, and can be restored.')}>Delete</button>}
          {rec.deleted && <button onClick={() => run(() => svc.restore('invoice', id), 'Invoice restored.')}>Restore</button>}
        </div>
      </section>

      {editing && (
        <section className="card">
          <Review key={rec.version} initial={inv} existing={rec} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
        </section>
      )}
      {source && !editing && <section className="card"><PdfView bytes={source} /></section>}

      <section className="card">
        <h2>History</h2>
        <table>
          <thead><tr><th>Version</th><th>Change</th><th>By</th><th>When</th><th>What changed</th><th /></tr></thead>
          <tbody>
            {[...rec.history].reverse().map((h: VersionEntry, i, arr) => {
              const prev = arr[i + 1];
              return (
                <tr key={h.version}>
                  <td>v{h.version}</td><td>{h.change}</td><td>{h.userId}</td><td>{when(h.ts)}</td>
                  <td><pre className="diff">{prev ? diff(prev.data, h.data) || (h.deleted !== prev.deleted ? (h.deleted ? 'hidden' : 'visible again') : '—') : 'first version'}</pre></td>
                  <td>{h.version !== rec.version && canRevert && (
                    <button onClick={() => run(() => svc.revert('invoice', id, h.version), `Reverted to version ${h.version}.`)}>Revert to this</button>
                  )}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!canRevert && <p className="muted">Only approvers and admins can revert.</p>}
      </section>
    </>
  );
}
