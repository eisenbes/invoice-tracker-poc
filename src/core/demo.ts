import { DEMO_COMPANY, DEMO_PO, DEMO_POP } from '../synthetic/company1';
import type { Service } from './service';

/** Fake reference data matching the synthetic invoices: one subcontractor, one PO, three CLINs. */
export async function seedDemoSetup(svc: Service) {
  if (svc.list('subcontractor').some((s) => s.data.name === DEMO_COMPANY)) return;
  const subId = await svc.create('subcontractor', {
    name: DEMO_COMPANY,
    identifiers: 'UEI TEST00000001 (fake)',
    terms: 'NET 30',
    escalationPct: 3,
    laborCategories: [
      { name: 'Analyst II', baseRate: 85 },
      { name: 'Engineer III', baseRate: 120 },
    ],
    detectText: DEMO_COMPANY,
    readMethod: 'text',
  });
  const poId = await svc.create('po', {
    subcontractorId: subId, poNumber: DEMO_PO, popStart: DEMO_POP.start, popEnd: DEMO_POP.end,
  });
  await svc.create('clin', { poId, clinNumber: '0001', project: 'Project Alpha', chargeType: 'Labor', label: 'LABOR CLIN', contractValue: 52000, fundedValue: 18000 });
  await svc.create('clin', { poId, clinNumber: '0002', project: 'Project Alpha', chargeType: 'ODC', label: 'ODC CLIN', contractValue: 300, fundedValue: 300 });
  await svc.create('clin', { poId, clinNumber: '0003', project: 'Project Alpha', chargeType: 'Travel', label: 'TRAVEL CLIN', contractValue: 5000, fundedValue: 2500 });
}
