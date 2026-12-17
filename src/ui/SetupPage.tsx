import { useEffect, useState } from 'react';
import { useApp, money } from './ctx';
import { seedDemoSetup } from '../core/demo';
import type { ChargeType, Clin, PurchaseOrder, Subcontractor } from '../core/types';

const blankSub = (): Subcontractor => ({
  name: '', identifiers: '', terms: 'NET 30', escalationPct: 3, laborCategories: [],
  detectText: '', readMethod: 'text',
});

export function SetupPage() {
  const { svc, run } = useApp();
  const subs = svc.list('subcontractor');
  const [selId, setSelId] = useState<string | 'new' | null>(subs[0]?.id ?? null);
  const sel = selId && selId !== 'new' ? svc.get('subcontractor', selId) : undefined;
  const [form, setForm] = useState<Subcontractor>(blankSub());

  useEffect(() => { setForm(sel ? structuredClone(sel.data) : blankSub()); }, [selId, sel?.version]);

  const save = () => run(async () => {
    if (selId === 'new') setSelId(await svc.create('subcontractor', form));
    else if (sel) await svc.update('subcontractor', sel.id, form, sel.version);
  }, 'Subcontractor profile saved.');

  return (
    <>
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Subcontractor profiles</h2>
          <span className="row">
            <button onClick={() => setSelId('new')}>New subcontractor</button>
            {!subs.length && <button className="primary" onClick={() => run(() => seedDemoSetup(svc), 'Demo subcontractor, PO and CLINs created.')}>Load demo setup</button>}
          </span>
        </div>
        <div className="row">
          {subs.map((s) => (
            <button key={s.id} className={s.id === selId ? 'primary' : ''} onClick={() => setSelId(s.id)}>{s.data.name}</button>
          ))}
          {!subs.length && <span className="muted">No subcontractors yet. Load the demo setup or add one.</span>}
        </div>
      </section>

      {selId && (
        <section className="card">
          <h2>{selId === 'new' ? 'New subcontractor' : form.name}</h2>
          <div className="grid">
            <label className="f">Company name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="f">Identifiers (UEI / CAGE)<input value={form.identifiers ?? ''} onChange={(e) => setForm({ ...form, identifiers: e.target.value })} /></label>
            <label className="f">Payment terms
              <select value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value as Subcontractor['terms'] })}>
                <option>NET 10</option><option>NET 15</option><option>NET 30</option>
              </select>
            </label>
            <label className="f">Yearly rate escalation (%)<input type="number" step="0.1" value={form.escalationPct} onChange={(e) => setForm({ ...form, escalationPct: Number(e.target.value) })} /></label>
            <label className="f">Text that identifies their invoice<input value={form.detectText} onChange={(e) => setForm({ ...form, detectText: e.target.value })} placeholder="e.g. company name in the header" /></label>
            <label className="f">How to read their PDFs
              <select value={form.readMethod} onChange={(e) => setForm({ ...form, readMethod: e.target.value as Subcontractor['readMethod'] })}>
                <option value="text">Text layer</option><option value="ocr">OCR (scrambled text layer)</option>
              </select>
            </label>
          </div>
          <h3>Agreed labor categories (contract year 1 rates, from the approved proposal)</h3>
          <table>
            <thead><tr><th>Labor category</th><th className="num">Year 1 rate</th><th className="num">Year 2</th><th className="num">Year 3</th><th /></tr></thead>
            <tbody>
              {form.laborCategories.map((c, i) => (
                <tr key={i}>
                  <td><input value={c.name} onChange={(e) => { const lc = [...form.laborCategories]; lc[i] = { ...c, name: e.target.value }; setForm({ ...form, laborCategories: lc }); }} /></td>
                  <td className="num"><input type="number" step="0.01" style={{ width: 100 }} value={c.baseRate} onChange={(e) => { const lc = [...form.laborCategories]; lc[i] = { ...c, baseRate: Number(e.target.value) }; setForm({ ...form, laborCategories: lc }); }} /></td>
                  <td className="num">{money(c.baseRate * (1 + form.escalationPct / 100))}</td>
                  <td className="num">{money(c.baseRate * Math.pow(1 + form.escalationPct / 100, 2))}</td>
                  <td><button className="danger" onClick={() => setForm({ ...form, laborCategories: form.laborCategories.filter((_, j) => j !== i) })}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => setForm({ ...form, laborCategories: [...form.laborCategories, { name: '', baseRate: 0 }] })}>Add labor category</button>
            <button className="primary" onClick={save} disabled={!form.name}>Save profile</button>
            {sel && <span className="muted">Version {sel.version} · last changed by {sel.updatedBy}</span>}
          </div>
          {sel && <TemplateStatus subId={sel.id} />}
          {sel && <PoSection subId={sel.id} />}
        </section>
      )}
    </>
  );
}

function TemplateStatus({ subId }: { subId: string }) {
  const { svc, run } = useApp();
  const t = svc.list('template').find((x) => x.data.subcontractorId === subId);
  return (
    <p className="muted">
      Invoice template: {t ? `${Object.keys(t.data.fields).length} fields mapped (version ${t.version})` : 'not built yet. Import their first invoice to build it.'}
      {t && <> · <button className="danger" onClick={() => run(() => svc.remove('template', t.id), 'Template removed; the next import will rebuild it.')}>Remove template</button></>}
    </p>
  );
}

function PoSection({ subId }: { subId: string }) {
  const { svc, run } = useApp();
  const pos = svc.list('po').filter((p) => p.data.subcontractorId === subId);
  const [po, setPo] = useState<PurchaseOrder>({ subcontractorId: subId, poNumber: '', popStart: '', popEnd: '' });
  return (
    <>
      <h3>Purchase orders and CLINs</h3>
      {pos.map((p) => (
        <div key={p.id} style={{ border: '1px solid #e3e6eb', borderRadius: 6, padding: 10, marginBottom: 10 }}>
          <b>{p.data.poNumber}</b> <span className="muted">POP {p.data.popStart} to {p.data.popEnd}</span>
          <ClinTable poId={p.id} />
        </div>
      ))}
      <div className="row">
        <input placeholder="PO number" value={po.poNumber} onChange={(e) => setPo({ ...po, poNumber: e.target.value })} />
        <label className="f">POP start<input type="date" value={po.popStart} onChange={(e) => setPo({ ...po, popStart: e.target.value })} /></label>
        <label className="f">POP end<input type="date" value={po.popEnd} onChange={(e) => setPo({ ...po, popEnd: e.target.value })} /></label>
        <button disabled={!po.poNumber || !po.popStart || !po.popEnd} onClick={() => run(async () => { await svc.create('po', { ...po, subcontractorId: subId }); setPo({ ...po, poNumber: '' }); }, 'PO added.')}>Add PO</button>
      </div>
    </>
  );
}

function ClinTable({ poId }: { poId: string }) {
  const { svc, run } = useApp();
  const clins = svc.list('clin').filter((c) => c.data.poId === poId).sort((a, b) => a.data.clinNumber.localeCompare(b.data.clinNumber));
  const blank: Clin = { poId, clinNumber: '', project: '', chargeType: 'Labor', label: '', contractValue: 0, fundedValue: 0 };
  const [c, setC] = useState<Clin>(blank);
  return (
    <table style={{ marginTop: 6 }}>
      <thead><tr><th>CLIN</th><th>Project</th><th>Charge type</th><th>Text on invoice</th><th className="num">Contract value</th><th className="num">Funded value</th><th /></tr></thead>
      <tbody>
        {clins.map((x) => (
          <tr key={x.id}>
            <td>{x.data.clinNumber}</td><td>{x.data.project}</td><td>{x.data.chargeType}</td><td>{x.data.label}</td>
            <td className="num">{money(x.data.contractValue ?? 0)}</td>
            <td className="num">{money(x.data.fundedValue ?? 0)}</td>
            <td><button onClick={() => {
              const v = prompt('New funded value (the old value stays in history):', String(x.data.fundedValue ?? 0));
              if (v !== null) run(() => svc.update('clin', x.id, { ...x.data, fundedValue: Number(v) }, x.version), 'Funded value updated.');
            }}>Update funding</button></td>
          </tr>
        ))}
        <tr>
          <td><input style={{ width: 60 }} value={c.clinNumber} onChange={(e) => setC({ ...c, clinNumber: e.target.value })} placeholder="0004" /></td>
          <td><input value={c.project} onChange={(e) => setC({ ...c, project: e.target.value })} placeholder="Project" /></td>
          <td><select value={c.chargeType} onChange={(e) => setC({ ...c, chargeType: e.target.value as ChargeType })}><option>Labor</option><option>ODC</option><option>Travel</option><option>Other</option></select></td>
          <td><input value={c.label} onChange={(e) => setC({ ...c, label: e.target.value })} placeholder="e.g. LABOR CLIN" /></td>
          <td className="num"><input type="number" style={{ width: 100 }} value={c.contractValue} onChange={(e) => setC({ ...c, contractValue: Number(e.target.value) })} /></td>
          <td className="num"><input type="number" style={{ width: 100 }} value={c.fundedValue} onChange={(e) => setC({ ...c, fundedValue: Number(e.target.value) })} /></td>
          <td><button disabled={!c.clinNumber} onClick={() => run(async () => { await svc.create('clin', { ...c, poId }); setC(blank); }, 'CLIN added.')}>Add CLIN</button></td>
        </tr>
      </tbody>
    </table>
  );
}
