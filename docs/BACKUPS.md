# Backups

One resident's Mac makes an encrypted copy of the live database and files every day (D-090).

## Before you start
- PostgreSQL 17 and OpenSSL from Homebrew.
- iCloud Drive turned on, or another synced folder (add `--folder "/path"`).
- The production **database password**. If nobody has it, reset it in Supabase under Database settings. The app doesn't use it, so nothing breaks.
- The production **secret key** (Supabase → Project settings → API keys).
- A recovery passphrase of 16 characters or more.
- Everyone's knowledge: a backup holds all residents' private records.

## Set up (once)
In a terminal, in this project's folder:

```bash
npm run backup -- setup --project PROJECT_REF --host SESSION_POOLER_HOST
```

`PROJECT_REF` and the host are in Supabase → Connect → Session pooler. It asks for the secrets without showing them and keeps them in the macOS Keychain. It then makes the first backup and turns on the daily job.

Afterwards, move `OOO recovery key.pem` from your home folder into a password manager with its passphrase. Give one flatmate a copy of both. **Without them no backup can ever be opened.**

## Everyday
```bash
npm run backup -- status
```
```bash
npm run backup -- run
```
The Mac shows a notification when a backup fails. Details are in `~/Library/Application Support/OOO Backup/backup.log`.

## Check a backup (do this monthly)
```bash
npm run backup -- restore --key "/path/to/OOO recovery key.pem"
```
It opens the newest copy in a temporary database on the Mac, checks it and deletes it. Supabase is never touched. Put a date before `--key` for an older copy.

## Real recovery
1. Add `--keep "/some/folder"` to the command above. That leaves an unlocked `database.dump` and `files/`.
2. Create a new Supabase project and load the data with `pg_restore`, then upload the files to the same buckets and paths.
3. Point the app at the new project, sign in, and check the balances.
4. Delete the unlocked folder.

Step 1 is tested. Steps 2 to 4 have not been rehearsed on Supabase.

## Stop
```bash
npm run backup -- remove
```
Backups and Keychain entries stay. To change a password or move to another Mac, run the setup again.
