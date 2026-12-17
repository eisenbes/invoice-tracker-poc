import { useEffect, useMemo, useState } from 'react';
import { Service, TEST_USERS, PermissionError, ClosedMonthError, ConflictError } from '../core/service';
import { BrowserStore } from '../storage/browserStore';
import { AppCtx, type Ctx } from './ctx';
import { SetupPage } from './SetupPage';
import { ImportPage } from './ImportPage';
import { InvoicesPage } from './InvoicesPage';
import { MonthsPage } from './MonthsPage';
import { LogPage } from './LogPage';
import { TrackerPage } from './TrackerPage';
import { DataPage } from './DataPage';

const PAGES = {
  import: ['Import invoice', ImportPage],
  invoices: ['Invoices', InvoicesPage],
  setup: ['Subcontractors & POs', SetupPage],
  tracker: ['Funding tracker import', TrackerPage],
  months: ['Month close', MonthsPage],
  log: ['Master log', LogPage],
  data: ['Demo data', DataPage],
} as const;
type PageKey = keyof typeof PAGES;

export function App() {
  const svc = useMemo(() => new Service(new BrowserStore()), []);
  const [ready, setReady] = useState(false);
  const [, setTick] = useState(0);
  const [page, setPage] = useState<PageKey>('import');
  const [toast, setToast] = useState<{ text: string; good: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      await svc.load();
      const saved = localStorage.getItem('poc.user');
      svc.user = TEST_USERS.find((u) => u.id === saved) ?? TEST_USERS[0];
      await svc.logAccess('app.open');
      setReady(true);
    })();
  }, [svc]);

  const ctx: Ctx = {
    svc,
    refresh: () => setTick((t) => t + 1),
    run: async (fn, ok) => {
      try {
        await fn();
        if (ok) setToast({ text: ok, good: true });
        setTick((t) => t + 1);
        return true;
      } catch (e) {
        const known = e instanceof PermissionError || e instanceof ClosedMonthError || e instanceof ConflictError;
        setToast({ text: known ? (e as Error).message : `Something went wrong: ${(e as Error).message}`, good: false });
        setTick((t) => t + 1);
        return false;
      }
    },
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!ready) return <p style={{ padding: 20 }}>Loading…</p>;
  const reminders = svc.user.roles.includes('admin') ? svc.monthCloseReminders() : [];
  const Page = PAGES[page][1];

  return (
    <AppCtx.Provider value={ctx}>
      <header>
        <h1>Invoice Tracker · proof of concept</h1>
        <span className="row">
          Signed in as
          <select
            value={svc.user.id}
            onChange={async (e) => {
              svc.user = TEST_USERS.find((u) => u.id === e.target.value)!;
              localStorage.setItem('poc.user', svc.user.id);
              await svc.logAccess('user.switch', undefined, 'test mode');
              ctx.refresh();
            }}
          >
            {TEST_USERS.map((u) => <option key={u.id} value={u.id}>{u.fullName} – {u.roles.join(', ')}</option>)}
          </select>
        </span>
      </header>
      <div className="banner">
        Test mode: made-up users and synthetic data only. Never enter real invoice or contract data here.
        {reminders.length > 0 && (
          <> · <a href="#" onClick={(e) => { e.preventDefault(); setPage('months'); }}>
            {reminders.length} month{reminders.length > 1 ? 's' : ''} ready to close</a></>
        )}
      </div>
      <nav>
        {(Object.keys(PAGES) as PageKey[]).map((k) => (
          <button key={k} className={k === page ? 'on' : ''} onClick={() => setPage(k)}>{PAGES[k][0]}</button>
        ))}
      </nav>
      <main><Page /></main>
      {toast && <div className={`toast ${toast.good ? 'good' : 'bad'}`} onClick={() => setToast(null)}>{toast.text}</div>}
    </AppCtx.Provider>
  );
}
