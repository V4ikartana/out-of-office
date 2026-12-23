# Security

This app holds a household's money, documents and private notes, so reports are welcome and taken seriously.

## Report a problem

Please don't post the details in public. [Open an issue](https://github.com/V4ikartana/out-of-office/issues/new) titled "Security contact" that says only that you have something to report, and I'll arrange a private way to send it.

Say what you did, what happened and what you expected. Use a demo household: never include anyone's real data or keys. This is a one-person project, so there is no promised response time.

Only the latest version on `main` gets fixes.

## How it is protected

- Every table has row-level security. Tests check that one household can't read another's records, and that private records stay with their owner.
- Every change to money or shared state goes through a database function that checks membership.
- The app has one role. There is no admin screen to break into.
- The AI Intern and connected AI apps can only draft. A resident confirms each change.

The threat model is in [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md). The app has not had an independent security audit.

## If you run your own copy

- Whoever holds `SUPABASE_SECRET_KEY` or the database password can read everything, whatever the app shows. Keep both in a password manager.
- If a key leaks, replace it in Supabase first, then in your hosting settings, then redeploy.
