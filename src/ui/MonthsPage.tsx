import { useApp, money, when } from './ctx';
import { monthOf } from '../core/service';

export function MonthsPage() {
  const { svc, run } = useApp();
  const isAdmin = svc.user.roles.includes('admin');
  const reminders = svc.monthCloseReminders();
  const groups = new Map<string, { poId: string; month: string; count: number; total: number; lastEdit: string }>();
  for (const inv of svc.list('invoice')) {
    const key = `${inv.data.poId}|${monthOf(inv.data.invoiceDate)}`;
    const g = groups.get(key) ?? { poId: inv.data.poId, month: monthOf(inv.data.invoiceDate), count: 0, total: 0, lastEdit: '' };
    g.count += 1; g.total += inv.data.total;
    if (inv.updatedAt > g.lastEdit) g.lastEdit = inv.updatedAt;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => b.month.localeCompare(a.month));
  return (
    <section className="card">
      <h2>Month close (per PO, by invoice date)</h2>
      <p className="muted">30 days after the last edit in a month, admins are reminded to close it. A closed month's invoices are locked until an admin reopens it.</p>
      <table>
        <thead><tr><th>PO</th><th>Month</th><th className="num">Invoices</th><th className="num">Total</th><th>Last edit</th><th>Status</th><th /></tr></thead>
        <tbody>
          {rows.map((g) => {
            const closed = svc.isMonthClosed(g.poId, g.month);
            const due = reminders.some((r) => r.poId === g.poId && r.month === g.month);
            return (
              <tr key={g.poId + g.month}>
                <td>{svc.get('po', g.poId)?.data.poNumber}</td><td>{g.month}</td>
                <td className="num">{g.count}</td><td className="num">{money(g.total)}</td>
                <td className="muted">{when(g.lastEdit)}</td>
                <td>{closed ? <b>Closed</b> : due ? <span className="warn">Ready to close</span> : 'Open'}</td>
                <td>{isAdmin && (closed
                  ? <button onClick={() => run(() => svc.setMonthClosed(g.poId, g.month, false), `${g.month} reopened.`)}>Reopen</button>
                  : <button className="primary" onClick={() => run(() => svc.setMonthClosed(g.poId, g.month, true), `${g.month} closed.`)}>Close month</button>)}</td>
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={7} className="muted">No invoices yet.</td></tr>}
        </tbody>
      </table>
      {!isAdmin && <p className="muted">Only admins can close or reopen months.</p>}
    </section>
  );
}
