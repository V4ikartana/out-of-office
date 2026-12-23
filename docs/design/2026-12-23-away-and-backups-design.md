# "I'm away" and the daily backup — design

Approved by a resident on 2026-12-23. Two separate pieces, released separately.

## I'm away (D-089)

**What it is.** A resident says which meal is the first they'll miss and which is the first they're back for. One entry replaces skipping each meal by hand. There is no field for where or why.

- **Meals.** Away means "out" for every meal from the first missed up to, not including, the one they're back for, including meals planned later. A choice made for one meal after saying "away" wins. An earlier "in" for a meal in the range is cleared, because "away" is the newer answer.
- **Cut-offs.** A meal whose cut-off has passed changes too and is counted as a late change on the cook sheet, as it is today.
- **Order of choices:** a choice for that meal → away → the resident's default → in.
- **Who sees it.** Everyone in the flat sees the dates; the form says so. Meals still show totals only (D-025).
- **Notices.** One to the others when added. A change of dates waits for the evening round-up. If every resident is away for the same meal, all of them are told once, so someone tells the cook.
- **Where it shows.** Home (away now, or within three days), the meals page, and beside the forms for calendar events, movie nights and repairs.
- **Coming back.** "I'm back" ends it from the next meal. Any later or earlier return can be set too. Cancelling before it starts removes it.
- **No history.** The row is deleted the day after the resident is back, and its notices with it. Nothing goes in the activity record.
- **Never touched:** expenses, splits, rent, polls and decisions.
- **Limits:** from now to a year ahead, up to 90 days each, 10 at a time, no overlaps.

## Daily backup (D-090)

**What it is.** A script on one resident's Mac, run once a day by macOS (`launchd`). A missed run happens when the Mac wakes.

- **Contents:** the production database (schemas `public`, `ooo_private`, `auth`, `storage`) from `pg_dump`, and every file in the private storage buckets. Each version of a file is downloaded once.
- **Encryption:** each backup, and each stored file beside it, is encrypted to a public certificate before it leaves a private temporary folder. The daily job can only encrypt. Opening one needs the recovery key and its passphrase, which are not kept with the backups.
- **Secrets:** the database password and the project's secret key are typed by the resident and kept in the macOS Keychain. They're never printed, logged or put on a command line.
- **Where:** a folder that syncs, such as iCloud Drive. 30 daily and 12 monthly copies are kept.
- **Failure is loud:** a macOS notification if a run fails. Being offline only counts once the newest backup is over two days old, because the job tries again within hours. A backup that is too small or can't be listed counts as a failure, and never replaces a good one.
- **Restore:** a script opens a backup, loads it into a throwaway local Postgres and checks it: the ledger adds up to zero, and row counts match the ones recorded when it was made. It never touches Supabase.
- **Privacy:** a backup holds everyone's private records. Whoever holds the recovery key could read them, so all residents should know and one other should hold a copy.
- **Why not GitHub Actions** (the plan in ARCHITECTURE §10): it would put production's secret key with one more company, and reports conflict on whether schedules run reliably on free private repositories.
