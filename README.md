# Invoice Tracker (proof of concept)

A browser app for importing subcontractor invoices, reviewing and approving them, and keeping a full,
tamper-evident history of every change and access. Version 1 gets invoice data in; projections and
reports come in V1.1.

**This repository and the published app hold code and generated fake data only.** No real invoices,
contracts or CUI ever go here. The Company 1 invoice layout is reproduced by a generator
(`src/synthetic/company1.ts`) with made-up values; the real sample is not stored in the repo.

## What V1 does

| Area | What you can do |
| --- | --- |
| Subcontractor profiles | Company details, payment terms (Net 10/15/30), agreed labor categories and rates with yearly escalation (3% default), POs, CLINs (project + charge type) with contract and funded values |
| Template builder | Import a subcontractor's first invoice, click each value on the page once; later invoices from that company are read automatically |
| Import and review | Source document beside the extracted fields (highlighted), checks before saving: totals add up, previous + current = cumulative, duplicate and out-of-sequence numbers, CLIN on the PO, billing inside the POP, agreed rates, unusually large amounts |
| Workflow | Reviewed → approved → registered to the profile; reject with a reason; enter a corrected version linked to the original |
| History | Every version kept; revert (approvers and admins); soft delete and restore; view all data as of any date |
| Month close | Per PO, by invoice date; admins reminded 30 days after the last edit; only admins reopen |
| Master log | Every change and access, merged from each user's own hash-chained log; integrity check; CSV export |
| Funding tracker import | Map spreadsheet columns once (CSV or Excel), check totals, then create or update subcontractors, POs and CLINs |
| Test mode | Switch between made-up users with different roles (admin, importer, approver, viewer) |
| Demo data | Backup, restore and reset; data lives only in your browser |

Not in V1 yet: OCR for PDFs with scrambled text (like the real Company 1 invoice: use manual entry
for now), Excel/Word invoice templates, projections and reports.

## Run it

```
npm install
npm run dev      # http://localhost:5173/invoice-tracker-poc/
npm test         # core logic tests
npm run build    # static site in dist/
```

## How it's built

- `src/core/`: all business logic, no UI. Fully tested (`core.test.ts`).
  - `eventlog.ts`: append-only events, one SHA-256 hash chain per user, merge into the master log.
  - `state.ts`: rebuilds current (or as-of) data by replaying the log; version history per record.
  - `service.ts`: roles, closed months, edit conflicts, month-close reminders.
  - `template.ts`, `invoiceDraft.ts`, `checks.ts`, `tracker.ts`: reading invoices, checks, tracker import.
- `src/storage/`: the only place data is stored. Browser storage now; per-user log files on the CUI
  share once hardened.
- `src/ui/`: React screens.
- `src/synthetic/`: fake invoice generator.

Every feature is a separate module so V1.1+ additions and rewrites don't disturb what works. See
`CHANGELOG.md` for releases and the requirements document for the decisions behind each part.
