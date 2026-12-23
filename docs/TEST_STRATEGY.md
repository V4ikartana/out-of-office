# Test Strategy

> Report actual results only. A feature is not "done" without passing tests (CONTRIBUTING.md).

## Tiers
| Tier | Tool | Location | What it proves | Runs |
|---|---|---|---|---|
| Domain unit | Vitest | `tests/unit/**` | Pure business rules: money, splits, rounding, journals, settlement, AI policy, copy rules | every commit (`npm test`) |
| Property/invariant | Vitest + seeded PRNG | `tests/unit/finance/invariants.test.ts` | Splits always sum exactly; journals balance; settling clears balances; equal splits differ ≤ 1 paisa | every commit |
| DB / RLS | Vitest + PGlite | `tests/db/**` | Real migrations apply; RLS isolation (anon, cross-household, owner-private, former members); RPC validation; ledger append-only & balanced; idempotency; governance consent rules | every commit |
| DB remote | Vitest + Supabase dev project | `tests/db-remote/**` (planned) | Same assertions through PostgREST, Storage policies, Realtime channel auth | before each release; needs U-1 |
| E2E | Playwright (iPhone 15 profile, Chromium, `next start`) | `tests/e2e/pwa.spec.ts` (signed out), `tests/e2e/tap-through.spec.ts` (signed in as a dev demo resident via `auth.setup.ts`) | Built: every signed-in screen renders with a heading and no error page, bottom navigation taps through. Not yet: write flows (expense, grocery, guest, meal opt-out), AI confirm flow, Pixel profile | pre-merge for UI slices |
| Accessibility | axe-core in Playwright (`@axe-core/playwright`) | `tests/e2e/tap-through.spec.ts` | Built: WCAG 2.1 A/AA on all 55 signed-in screens, failing on serious or critical findings, scanned after entrance animations settle. Default theme only; screen-reader and real-device checks still manual | pre-release |
| Device (manual) | Real iPhones of all residents | checklist in `docs/NOTIFICATION_DESIGN.md` §3 | PWA install, push permission/delivery, safe areas, Safari vs installed | pre-launch |

## Finance golden cases (release blockers) — `tests/unit/finance/golden.test.ts`
₹33,000 allocation totals exactly (fixed & percent) · mismatched fixed amounts rejected · ₹1,000/3 → 333.34/333.33/333.33 · same expense → same rounding · spare paisa rotates across expenses · Wi-Fi 1,000−250 & electricity 3,000−300 → payer +2,300, others −1,150 each, net burden 1,150 · expected cashback not booked · partial credits ≡ single credit · reversed reward restores gross split · cashback can't exceed expense · cashback after settlement = adjustment journal · reversal after settlement correct · ≤ n−1 transfers · unbalanced balances rejected · rupee parsing never silently rounds.

## PGlite harness notes (D-014)
- `tests/db/harness.ts` stubs `auth.users`, `auth.uid()` (reads `request.jwt.claims`), roles `anon`/`authenticated`/`service_role`.
- `as(db, userId, fn)` runs `fn` inside a transaction with `set local role` + claims. **PGlite is single-connection: never call `db.query` inside an `as()` callback** (it deadlocks) — read what you need first.
- PGlite's `now()` is ~millisecond-grained; tests that depend on ordering by time must leave a gap.
- No `pgcrypto` in PGlite: migrations use core `gen_random_uuid()` and `sha256()`.
