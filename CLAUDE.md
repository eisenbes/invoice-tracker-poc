# Notes for Claude

- Never add real invoice, contract or CUI data to this repo. Use or extend the generators in `src/synthetic/`.
  The user shares structure only (headers, blank templates, fake-value copies).
- Business logic belongs in `src/core/` with tests in `core.test.ts`; UI in `src/ui/`; storage only via `src/storage/`.
- Run `npm test` and `npx tsc -b` before committing. Add a `CHANGELOG.md` entry for each release.
