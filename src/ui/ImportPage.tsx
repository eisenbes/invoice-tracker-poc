import { useState } from 'react';
import { useApp, downloadBlob } from './ctx';
import { readPdfText } from './pdf';
import { PdfView, type Highlight } from './PdfView';
import { Review } from './Review';
import { sha256Bytes } from '../core/eventlog';
import {
  detectSubcontractor, extractAll, mappingFor, nearestItem, textLayerLooksBroken, type TextItem,
} from '../core/template';
import { draftFromFields } from '../core/invoiceDraft';
import { TEMPLATE_FIELDS, type FieldKey, type Invoice, type Template } from '../core/types';
import { buildCompany1Pdf, demoInvoiceSpecs } from '../synthetic/company1';
import { seedDemoSetup } from '../core/demo';

interface Loaded {
  name: string;
  bytes: Uint8Array;
  hash: string;
  items: TextItem[];
  broken: boolean;
}

type Step = 'pick' | 'build' | 'review' | 'done';

const COLORS = ['#1f5fa8', '#1d7a3a', '#a3261b', '#8a5a00', '#6b3fa0', '#00707a'];

export function ImportPage() {
  const { svc, run } = useApp();
  const [file, setFile] = useState<Loaded | null>(null);
  const [step, setStep] = useState<Step>('pick');
  const [subId, setSubId] = useState('');
  const [poId, setPoId] = useState('');
  const [draft, setDraft] = useState<Invoice | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [savedId, setSavedId] = useState('');
  const subs = svc.list('subcontractor');

  const load = async (name: string, bytes: Uint8Array) => {
    const hash = await sha256Bytes(bytes);
    const { items } = await readPdfText(bytes);
    const loaded = { name, bytes, hash, items, broken: textLayerLooksBroken(items) };
    setFile(loaded);
    const detected = detectSubcontractor(items, subs.map((s) => ({ id: s.id, detectText: s.data.detectText })));
    setSubId(detected ?? '');
    const pos = svc.list('po').filter((p) => p.data.subcontractorId === detected);
    const text = items.map((t) => t.str).join(' ');
    setPoId((pos.find((p) => text.includes(p.data.poNumber)) ?? pos[0])?.id ?? '');
    setStep('pick');
    await svc.logAccess('invoice.file.open', undefined, name);
  };

  const template = svc.list('template').find((t) => t.data.subcontractorId === subId);

  const goReview = (t: Template | undefined) => {
    if (!file) return;
    const fields = t && !file.broken ? extractAll(file.items, t) : {};
    const d = draftFromFields(fields, { subcontractorId: subId, poId, clins: svc.list('clin') });
    setDraft(d);
    setHighlights(t ? highlightsFor(file.items, t) : []);
    setStep('review');
  };

  const sampleButtons = (
    <div className="row">
      <span className="muted">Synthetic look-alikes of the Company 1 invoice:</span>
      {demoInvoiceSpecs(3).map(({ kind, spec }) => (
        <button key={spec.invoiceNumber} onClick={async () => {
          if (!svc.list('subcontractor').length) await run(() => seedDemoSetup(svc));
          await load(`${spec.invoiceNumber}-${kind}.pdf`, await buildCompany1Pdf(spec));
        }}>{spec.billingNumber}</button>
      ))}
      <button onClick={async () => {
        const { spec, kind } = demoInvoiceSpecs(1)[0];
        downloadBlob(`${spec.invoiceNumber}-${kind}-synthetic.pdf`, await buildCompany1Pdf(spec), 'application/pdf');
      }}>Download one</button>
    </div>
  );

  if (step === 'done') {
    const inv = svc.get('invoice', savedId);
    return (
      <section className="card">
        <h2>Saved</h2>
        <p>Invoice {inv?.data.invoiceNumber} is <b>{inv?.data.status}</b>. Every step is in the master log.</p>
        <button className="primary" onClick={() => { setFile(null); setStep('pick'); }}>Import another</button>
      </section>
    );
  }

  return (
    <>
      <section className="card">
        <h2>Import an invoice</h2>
        <div className="row">
          <input type="file" accept="application/pdf" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) await load(f.name, new Uint8Array(await f.arrayBuffer()));
            e.target.value = '';
          }} />
          <span className="muted">PDF invoices. Excel and Word invoices: use manual entry for now.</span>
        </div>
        <div style={{ marginTop: 8 }}>{sampleButtons}</div>
      </section>

      {file && step === 'pick' && (
        <section className="card">
          <h2>{file.name}</h2>
          {file.broken && <p className="warn">This PDF's text layer is scrambled or empty, so it can't be read directly (like the real Company 1 invoice). OCR reading comes in V1.1; enter the fields by hand for now.</p>}
          <div className="row">
            <label className="f">Subcontractor
              <select value={subId} onChange={(e) => { setSubId(e.target.value); setPoId(svc.list('po').find((p) => p.data.subcontractorId === e.target.value)?.id ?? ''); }}>
                <option value="">Choose…</option>
                {subs.map((s) => <option key={s.id} value={s.id}>{s.data.name}</option>)}
              </select>
            </label>
            <label className="f">PO
              <select value={poId} onChange={(e) => setPoId(e.target.value)}>
                <option value="">Choose…</option>
                {svc.list('po').filter((p) => p.data.subcontractorId === subId).map((p) => <option key={p.id} value={p.id}>{p.data.poNumber}</option>)}
              </select>
            </label>
            {subId && <span className="muted">{template ? 'Template found for this subcontractor.' : 'No template yet for this subcontractor.'}</span>}
          </div>
          {!subs.length && <p className="muted">No subcontractors set up. Add one under "Subcontractors & POs" first.</p>}
          <div className="row" style={{ marginTop: 10 }}>
            {template && !file.broken && <button className="primary" disabled={!subId || !poId} onClick={() => goReview(template.data)}>Read with template and review</button>}
            {!template && !file.broken && <button className="primary" disabled={!subId || !poId} onClick={() => setStep('build')}>Build template from this invoice</button>}
            {template && !file.broken && <button disabled={!subId} onClick={() => setStep('build')}>Rebuild template</button>}
            <button disabled={!subId || !poId} onClick={() => goReview(undefined)}>Enter manually</button>
          </div>
        </section>
      )}

      {file && step === 'build' && (
        <TemplateBuilder file={file} subId={subId} existing={template?.data}
          onSaved={(t) => goReview(t)} onCancel={() => setStep('pick')} />
      )}

      {file && step === 'review' && draft && (
        <section className="card">
          <h2>Review: {file.name}</h2>
          <Review initial={draft} source={{ bytes: file.bytes, name: file.name, hash: file.hash }} highlights={highlights}
            onDone={(id) => { setSavedId(id); setStep('done'); }} onCancel={() => setStep('pick')} />
        </section>
      )}
    </>
  );
}

function highlightsFor(items: TextItem[], t: Template): Highlight[] {
  const out: Highlight[] = [];
  const labels = Object.fromEntries(TEMPLATE_FIELDS);
  Object.entries(t.fields).forEach(([key, m], i) => {
    if (!m) return;
    const anchor = items.find((x) => x.page === m.page && x.str.trim() === m.anchorText);
    const px = anchor ? anchor.x + m.dx : m.x;
    const py = anchor ? anchor.y + m.dy : m.y;
    const hit = nearestItem(items, px + 1, py + 1, m.page) ?? nearestItem(items, px + m.w - 1, py + 1, m.page);
    if (hit) out.push({ ...hit, color: COLORS[i % COLORS.length], label: labels[key] });
  });
  return out;
}

function TemplateBuilder({ file, subId, existing, onSaved, onCancel }: {
  file: Loaded; subId: string; existing?: Template; onSaved: (t: Template) => void; onCancel: () => void;
}) {
  const { svc, run } = useApp();
  const [fields, setFields] = useState<Template['fields']>(existing?.fields ? { ...existing.fields } : {});
  const [active, setActive] = useState<FieldKey>('invoiceNumber');
  const t: Template = { subcontractorId: subId, fields };
  const preview = extractAll(file.items, t);
  const isAdmin = svc.user.roles.includes('admin');

  const next = (k: FieldKey) => {
    const keys = TEMPLATE_FIELDS.map(([key]) => key);
    const after = keys.slice(keys.indexOf(k) + 1).find((key) => !fields[key]);
    if (after) setActive(after);
  };

  return (
    <section className="card">
      <h2>Build the template for {svc.get('subcontractor', subId)?.data.name}</h2>
      <p className="muted">Pick a field on the right, then click its value on the invoice. The app remembers where it sits and which label it's next to, so later invoices from this company are read automatically. Skip fields this company doesn't use.</p>
      <div className="split">
        <PdfView bytes={file.bytes} highlights={highlightsFor(file.items, t)} onClickPoint={(x, y, page) => {
          const hit = nearestItem(file.items, x, y, page);
          if (!hit) return;
          setFields({ ...fields, [active]: mappingFor(file.items, hit) });
          next(active);
        }} />
        <div>
          <div className="fieldlist">
            {TEMPLATE_FIELDS.map(([key, label]) => (
              <button key={key} className={key === active ? 'active' : ''} onClick={() => setActive(key)}>
                <b>{label}</b>{' '}
                {fields[key] ? <span className="ok">→ {preview[key] ?? '(not found)'}</span> : <span className="muted">not mapped</span>}
                {fields[key] && <span className="muted"> · next to "{fields[key]!.anchorText}"</span>}
                {fields[key] && <span className="err" style={{ float: 'right' }} onClick={(e) => { e.stopPropagation(); const f = { ...fields }; delete f[key]; setFields(f); }}>clear</span>}
              </button>
            ))}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={!isAdmin || !fields.invoiceNumber} onClick={async () => {
              const ok = await run(async () => {
                const cur = svc.list('template').find((x) => x.data.subcontractorId === subId);
                if (cur) await svc.update('template', cur.id, t, cur.version);
                else await svc.create('template', t);
              }, 'Template saved. Later invoices from this company will be read automatically.');
              if (ok) onSaved(t);
            }}>Save template and review this invoice</button>
            <button onClick={onCancel}>Back</button>
          </div>
          {!isAdmin && <p className="warn">Only an admin can save templates. Switch to the admin test user at the top.</p>}
        </div>
      </div>
    </section>
  );
}
