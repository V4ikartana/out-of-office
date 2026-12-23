# Changelog

Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a minor version may need setup steps; they will be listed here.

## 0.1.0 (2026-12-24)

The first public release. One household uses it every day.

### Included
- **Money:** rent shares, expenses with five kinds of split, settlements, bills, deposits, budgets and monthly statements, in whole paise on an append-only ledger.
- **Equal say:** one role for everyone. Rent, splits, members, rules and budgets change only when everyone affected agrees.
- **Home:** groceries, pantry, meals, guests, household staff, repairs, assets, documents, decisions, movie nights, days off, birthdays, "I'm away" and moving out.
- **AI, optional:** the built-in Unpaid Intern, and an MCP server for residents' own AI apps. 30 tools: 14 read, 16 only draft. A person confirms every change.
- **Running it:** a deployment guide, a setup check (`npm run doctor`), one-command database installs and updates, and encrypted backups from a Mac.

### Good to know
- Built for one household per copy, in India: rupees and IST only.
- The database install is tested on a local PostgreSQL 17. The full guide has not yet been followed on brand-new Supabase and Vercel accounts.
- Restoring a backup into a new Supabase project has not been rehearsed.
- Connecting AI apps relies on Supabase's OAuth server, which is in beta.
