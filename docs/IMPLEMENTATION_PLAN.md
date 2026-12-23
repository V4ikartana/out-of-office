# Status

**Rule:** something is "done" only when it is built and its tests pass (`npm run check`).

## Built
| Area | Where it is described |
|---|---|
| Sign-in by emailed code, invites, equal membership, proposals | FSD, D-049 |
| Rent, expenses, splits, cashback, settlements, bills, deposits, budgets, statements | FSD, D-003, D-004 |
| Groceries, pantry, meals, leftovers, guests, staff, calendar | FSD |
| Repairs, assets, document vault, decisions, movie nights, moving out | FSD, D-031 onwards |
| Unpaid Intern (optional AI) | AI_TOOL_REGISTRY, D-054, D-071, D-076 |
| Notifications and phone push | NOTIFICATION_DESIGN, D-050, D-082 to D-084 |
| The living flat (home screen, motion, sounds) | DESIGN_SYSTEM, D-085 |
| Residents' own AI apps over MCP (migrations 0051 to 0053) | D-081, README "Connect AI apps" |
| Days off, festivals and birthdays (0056 to 0058) | D-087, D-088 |
| "I'm away" (0059) | D-089 |
| Encrypted backups from a Mac | D-090, BACKUPS |
| Setup with the Supabase CLI, server key grants (0060) | D-091, DEPLOYMENT |

## Not built
- A first-login tour (BR-ONB-01).
- Cashback evidence upload and per-card reward rules (BR-FIN-03).
- Poll deadline notice and one-tap poll-to-proposal (BR-DEC-01).
- Pro-rated final bills and a final statement screen for someone leaving (BR-EXIT-01).
- Monthly accounting-period close (BR-FIN-04). Issued statements already freeze a month.

## Known gaps
- Row-level security tests run on PGlite with an auth stub, not on Supabase itself (D-014).
- VoiceOver on a real iPhone has not been checked.
- Restoring a backup into a new Supabase project is documented but has not been rehearsed.
- `docs/TRACEABILITY.md` maps requirements to code and tests; update it with each change.
