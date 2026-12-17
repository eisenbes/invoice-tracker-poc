import { useMemo, useState } from 'react';
import { useApp, money } from './ctx';
import { runChecks, expectedRate } from '../core/checks';
import { ConflictError } from '../core/service';
import type { EntityRecord } from '../core/state';
import type { Invoice, InvoiceLine, InvoiceStatus } from '../core/types';
import { PdfView, type Highlight } from './PdfView';

interface Props {
  initial: Invoice;
  existing?: EntityRecord<Invoice>; // editing a saved invoice
  source?: { bytes: Uint8Array; name: string; hash: string };
  highlights?: Highlight[];
  onDone: (id: string) => void;
  onCancel?: () => void;
}

const today = () => new Date().toISOString().slice(0, 10);

/** The review screen: source document beside the fields, with checks that must pass before saving. */
export function Review({ initial, existing, source, highlights, onDone, onCancel }: Props) {
  const { svc, run } = useApp();
  const [inv, setInv] = useState<Invoice>(structuredClone(initial));
  const [conflict, setConflict] = useState<EntityRecord<Invoice> | null>(null);
  const [baseVersion, setBaseVersion] = useState(existing?.version ?? 0);

  const sub = svc.get('subcontractor', inv.subcontractorId)?.data;
  const pos = svc.list('po').filter((p) => p.data.subcontractorId === inv.subcontractorId);
  const po = svc.get('po', inv.poId)?.data;
  const clins = svc.list('clin').filter((c) => c.data.poId === inv.poId);
  const checks = useMemo(() => runChecks(inv, {
    sub, po, clins: svc.list('clin'), today: today(),
    others: svc.list('invoice')
      .filter((o) => o.id !== existing?.id && o.data.subcontractorId === inv.subcontractorId && o.id !== inv.supersedes)
      .map((o) => o.data),
  }), [inv, svc.events.length]);
  const errors = checks.filter((c) => c.level === 'error');

  const set = <K extends keyof Invoice>(k: K, v: Invoice[K]) => setInv({ ...inv, [k]: v });
  const setLine = (i: number, l: Partial<InvoiceLine>) => {
    const lines = [...inv.lines];
    lines[i] = { ...lines[i], ...l };
    setInv({ ...inv, lines });
  };

  const save = (status: InvoiceStatus, reason?: string) => run(async () => {
    const data: Invoice = { ...inv, status, rejectReason: reason ?? (status === 'rejected' ? inv.rejectReason : undefined) };
    if (source && !data.sourceFileId) {
      await svc.store.putFile(source.hash, source.name, source.bytes);
      data.sourceFileId = source.hash;
      data.sourceFileName = source.name;
    }
    try {
      if (existing) {
        await svc.update('invoice', existing.id, data, baseVersion);
        onDone(existing.id);
      } else {
        // new invoices are saved as reviewed first, then moved on, so every step is its own logged change
        const id = await svc.create('invoice', { ...data, status: 'reviewed' });
        if (status !== 'reviewed') {
          await svc.update('invoice', id, { ...data, status: 'approved' }, 1);
          if (status === 'registered') await svc.update('invoice', id, { ...data, status: 'registered' }, 2);
        }
        onDone(id);
      }
    } catch (e) {
      if (e instanceof ConflictError) setConflict(e.current as EntityRecord<Invoice>);
      throw e;
    }
  }, status === 'rejected' ? 'Invoice rejected and kept in history.' : `Invoice saved as ${status}.`);

  const canApprove = svc.user.roles.some((r) => r === 'approver' || r === 'admin');
  const status = existing?.data.status;

  return (
    <div className="split">
      <div>
        {source ? <PdfView bytes={source.bytes} highlights={highlights} /> : <p className="muted">No source document (manual entry).</p>}
      </div>
      <div>
        {conflict && (
          <section className="card" style={{ borderColor: '#e5a49d' }}>
            <b>Someone else saved this invoice while you were editing.</b>
            <p className="muted">Their version (v{conflict.version}, by {conflict.updatedBy}) is on the left; yours is on the right. Check yours against it, then save again to make yours the current version.</p>
            <table><tbody>
              {(Object.keys(inv) as (keyof Invoice)[]).filter((k) => JSON.stringify(inv[k]) !== JSON.stringify(conflict.data[k])).map((k) => (
                <tr key={k}><th>{k}</th><td>{JSON.stringify(conflict.data[k])}</td><td><b>{JSON.stringify(inv[k])}</b></td></tr>
              ))}
            </tbody></table>
            <div className="row" style={{ marginTop: 6 }}>
              <button className="primary" onClick={() => { setBaseVersion(conflict.version); setConflict(null); }}>I've checked it, let me save mine</button>
              <button onClick={() => { setInv(structuredClone(conflict.data)); setBaseVersion(conflict.version); setConflict(null); }}>Discard mine, use theirs</button>
            </div>
          </section>
        )}
        <div className="grid">
          <label className="f">Subcontractor<input value={sub?.name ?? ''} disabled /></label>
          <label className="f">PO
            <select value={inv.poId} onChange={(e) => set('poId', e.target.value)}>
              <option value="">Choose…</option>
              {pos.map((p) => <option key={p.id} value={p.id}>{p.data.poNumber}</option>)}
            </select>
          </label>
          <label className="f">Invoice number<input value={inv.invoiceNumber} onChange={(e) => set('invoiceNumber', e.target.value)} /></label>
          <label className="f">Billing number<input value={inv.billingNumber} onChange={(e) => set('billingNumber', e.target.value)} /></label>
          <label className="f">Invoice date<input type="date" value={inv.invoiceDate} onChange={(e) => set('invoiceDate', e.target.value)} /></label>
          <label className="f">Due date<input type="date" value={inv.dueDate} onChange={(e) => set('dueDate', e.target.value)} /></label>
          <label className="f">Billing period from<input type="date" value={inv.periodFrom} onChange={(e) => set('periodFrom', e.target.value)} /></label>
          <label className="f">Billing period to<input type="date" value={inv.periodTo} onChange={(e) => set('periodTo', e.target.value)} /></label>
          <label className="f">Terms<input value={inv.terms} onChange={(e) => set('terms', e.target.value)} /></label>
          <label className="f">Contract value<input type="number" step="0.01" value={inv.contractValue} onChange={(e) => set('contractValue', Number(e.target.value))} /></label>
          <label className="f">Funded value<input type="number" step="0.01" value={inv.fundedValue} onChange={(e) => set('fundedValue', Number(e.target.value))} /></label>
          <label className="f">Previously billed<input type="number" step="0.01" value={inv.prevBilled} onChange={(e) => set('prevBilled', Number(e.target.value))} /></label>
          <label className="f">This invoice total<input type="number" step="0.01" value={inv.total} onChange={(e) => set('total', Number(e.target.value))} /></label>
          <label className="f">Cumulative billed<input type="number" step="0.01" value={inv.cumulativeBilled} onChange={(e) => set('cumulativeBilled', Number(e.target.value))} /></label>
          <label className="f">Current hours<input type="number" step="0.01" value={inv.currentHours} onChange={(e) => set('currentHours', Number(e.target.value))} /></label>
          <label className="f">Cumulative hours<input type="number" step="0.01" value={inv.cumulativeHours} onChange={(e) => set('cumulativeHours', Number(e.target.value))} /></label>
        </div>

        <h3>Line items</h3>
        <table>
          <thead><tr><th>CLIN</th><th>Description</th><th>Labor category</th><th className="num">Hours</th><th className="num">Rate</th><th className="num">Current</th><th /></tr></thead>
          <tbody>
            {inv.lines.map((l, i) => {
              const agreed = sub && po && l.laborCategory ? expectedRate(sub, l.laborCategory, po.popStart, inv.periodFrom || inv.invoiceDate) : undefined;
              return (
                <tr key={i}>
                  <td><select value={l.clinId} onChange={(e) => setLine(i, { clinId: e.target.value })}>
                    <option value="">Choose…</option>
                    {clins.map((c) => <option key={c.id} value={c.id}>{c.data.clinNumber} {c.data.project} {c.data.chargeType}</option>)}
                  </select></td>
                  <td><input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></td>
                  <td><select value={l.laborCategory ?? ''} onChange={(e) => setLine(i, { laborCategory: e.target.value || undefined, rate: e.target.value && sub && po ? expectedRate(sub, e.target.value, po.popStart, inv.periodFrom || inv.invoiceDate) : undefined })}>
                    <option value="">—</option>
                    {sub?.laborCategories.map((c) => <option key={c.name}>{c.name}</option>)}
                  </select></td>
                  <td className="num"><input type="number" step="0.01" style={{ width: 70 }} value={l.hours ?? ''} onChange={(e) => setLine(i, { hours: e.target.value === '' ? undefined : Number(e.target.value) })} /></td>
                  <td className="num"><input type="number" step="0.01" style={{ width: 80 }} value={l.rate ?? ''} onChange={(e) => setLine(i, { rate: e.target.value === '' ? undefined : Number(e.target.value) })} title={agreed ? `Agreed rate ${money(agreed)}` : ''} /></td>
                  <td className="num"><input type="number" step="0.01" style={{ width: 95 }} value={l.current} onChange={(e) => setLine(i, { current: Number(e.target.value) })} /></td>
                  <td><button className="danger" onClick={() => setInv({ ...inv, lines: inv.lines.filter((_, j) => j !== i) })}>×</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <button style={{ marginTop: 6 }} onClick={() => setInv({ ...inv, lines: [...inv.lines, { clinId: '', description: '', current: 0, cumulative: 0 }] })}>Add line</button>

        <h3>Checks</h3>
        {checks.length === 0 ? <p className="ok">All checks pass.</p> : (
          <ul>{checks.map((c, i) => <li key={i} className={c.level === 'error' ? 'err' : 'warn'}>{c.level === 'error' ? 'Must fix: ' : 'Check: '}{c.message}</li>)}</ul>
        )}

        <div className="row" style={{ marginTop: 10 }}>
          {(!existing || status === 'reviewed' || status === 'rejected') && <button disabled={errors.length > 0} onClick={() => save('reviewed')}>Save as reviewed</button>}
          {canApprove && (!existing || status === 'reviewed') && <button disabled={errors.length > 0} onClick={() => save('approved')}>Approve</button>}
          {canApprove && (!existing || status === 'reviewed' || status === 'approved') && <button className="primary" disabled={errors.length > 0} onClick={() => save('registered')}>{existing && status === 'approved' ? 'Register to profile' : 'Approve and register'}</button>}
          {existing && status === 'registered' && <button disabled={errors.length > 0} onClick={() => save('registered')}>Save changes</button>}
          {canApprove && existing && status !== 'rejected' && <button className="danger" onClick={() => {
            const reason = prompt('Reason for rejecting this invoice:');
            if (reason) save('rejected', reason);
          }}>Reject</button>}
          {onCancel && <button onClick={onCancel}>Cancel</button>}
        </div>
        {errors.length > 0 && <p className="muted">Fix the items marked "Must fix" to save.</p>}
      </div>
    </div>
  );
}
