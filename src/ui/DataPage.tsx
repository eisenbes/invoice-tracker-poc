import { useApp, downloadBlob } from './ctx';
import { seedDemoSetup } from '../core/demo';

export function DataPage() {
  const { svc, run } = useApp();
  return (
    <section className="card">
      <h2>Demo data</h2>
      <p>All data in this proof of concept is stored only in this browser, on this computer. It is fake, and clearing your browser data erases it, so back it up if you want to keep a demo.</p>
      <div className="row">
        <button onClick={() => { downloadBlob(`invoice-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, svc.exportBackup(), 'application/json'); svc.logAccess('export', undefined, 'backup'); }}>Download backup</button>
        <label className="row">Restore from backup
          <input type="file" accept=".json" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            if (confirm('Replace all data in this browser with the backup?')) await run(() => svc.importBackup(text), 'Backup restored.');
            e.target.value = '';
          }} />
        </label>
      </div>
      <h3>Start over</h3>
      <div className="row">
        <button className="danger" onClick={() => {
          if (confirm('Erase all demo data in this browser and start fresh with the demo setup?')) {
            run(async () => { await svc.store.clear(); await svc.load(); if (svc.user.roles.includes('admin')) await seedDemoSetup(svc); }, 'Demo data reset.');
          }
        }}>Reset demo data</button>
        <span className="muted">{svc.events.length} log entries · {svc.list('invoice', true).length} invoices</span>
      </div>
    </section>
  );
}
