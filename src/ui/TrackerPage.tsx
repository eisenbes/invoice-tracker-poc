import { useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import { useApp, money, downloadBlob } from './ctx';
import {
  TRACKER_FIELDS, applyTracker, guessMapping, parseCsv, parseTracker, reconcile, syntheticTrackerCsv, type TrackerMapping,
} from '../core/tracker';

export function TrackerPage() {
  const { svc, run } = useApp();
  const [name, setName] = useState('');
  const [rows, setRows] = useState<unknown[][] | null>(null);
  const [mapping, setMapping] = useState<TrackerMapping>({});
  const isAdmin = svc.user.roles.includes('admin');

  const loadRows = (n: string, r: unknown[][]) => {
    setName(n); setRows(r); setMapping(guessMapping((r[0] ?? []).map(String)));
    svc.logAccess('tracker.file.open', undefined, n);
  };
  const headers = (rows?.[0] ?? []).map(String);
  const parsed = rows ? parseTracker(rows, mapping) : null;
  const totals = parsed ? reconcile(parsed.rows) : null;

  return (
    <>
      <section className="card">
        <h2>Funding tracker import</h2>
        <p className="muted">Loads subcontractors, POs and CLINs with their contract and funded values from a spreadsheet. Map the columns once; if the spreadsheet's layout changes, just remap.</p>
        <div className="row">
          <input type="file" accept=".xlsx,.csv" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.name.toLowerCase().endsWith('.csv')) loadRows(f.name, parseCsv(await f.text()));
            else loadRows(f.name, (await readSheet(f)) as unknown as unknown[][]);
            e.target.value = '';
          }} />
          <button onClick={() => loadRows('synthetic-tracker.csv', parseCsv(syntheticTrackerCsv()))}>Try with a synthetic tracker</button>
          <button onClick={() => downloadBlob('synthetic-tracker.csv', syntheticTrackerCsv(), 'text/csv')}>Download synthetic tracker</button>
        </div>
      </section>
      {rows && parsed && totals && (
        <section className="card">
          <h2>{name}</h2>
          <h3>Column mapping</h3>
          <div className="grid">
            {TRACKER_FIELDS.map(([key, label, required]) => (
              <label key={key} className="f">{label}{required ? ' *' : ''}
                <select value={mapping[key] ?? ''} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                  <option value="">(not in this file)</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          <h3>Check before importing</h3>
          <p>Read {totals.clins} CLINs on {totals.pos} POs for {totals.subcontractors} subcontractors. Contract value {money(totals.contractValue)}, funded value {money(totals.fundedValue)}. <span className="muted">Compare these totals with the spreadsheet.</span></p>
          {parsed.skipped.length > 0 && <ul className="warn">{parsed.skipped.map((s) => <li key={s.line}>Row {s.line} skipped: {s.reason}</li>)}</ul>}
          <table>
            <thead><tr><th>Subcontractor</th><th>PO</th><th>CLIN</th><th>Project</th><th>Type</th><th className="num">Contract</th><th className="num">Funded</th><th>POP</th></tr></thead>
            <tbody>{parsed.rows.slice(0, 50).map((r, i) => (
              <tr key={i}><td>{r.subcontractor}</td><td>{r.poNumber}</td><td>{r.clinNumber}</td><td>{r.project}</td><td>{r.chargeType}</td>
                <td className="num">{money(r.contractValue)}</td><td className="num">{money(r.fundedValue)}</td><td>{r.popStart} to {r.popEnd}</td></tr>
            ))}</tbody>
          </table>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!isAdmin || !parsed.rows.length} onClick={() => run(async () => {
              const c = await applyTracker(svc, parsed.rows);
              await svc.logAccess('tracker.import', undefined, `${name}: ${c.subcontractors} subs, ${c.pos} POs, ${c.clins} CLINs added, ${c.updated} CLINs updated`);
              setRows(null);
            }, 'Tracker imported. See Subcontractors & POs.')}>Import</button>
            {!isAdmin && <span className="warn">Only admins can import reference data.</span>}
          </div>
        </section>
      )}
    </>
  );
}
