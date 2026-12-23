# Deploy Out of Office

From nothing to a private address your flatmates can open on their phones. Follow it in order: each step uses something from the one before.

**What you end up with:** the app on Vercel, the database, sign-in and private files on Supabase, and an install only invited people can enter.

1. [What you need](#1-what-you-need)
2. [Get the code](#2-get-the-code)
3. [Create the Supabase project](#3-create-the-supabase-project)
4. [Create the database](#4-create-the-database)
5. [Deploy to Vercel](#5-deploy-to-vercel)
6. [Set up sign-in](#6-set-up-sign-in)
7. [Set up email](#7-set-up-email)
8. [Check the setup](#8-check-the-setup)
9. [Create your household](#9-create-your-household)
10. [Put it on your phones](#10-put-it-on-your-phones)
11. [Before you rely on it](#11-before-you-rely-on-it)

Then: [update an install](#update-an-install) · [troubleshooting](#troubleshooting) · [undo it](#undo-it)

## 1. What you need

| | For | Cost |
|---|---|---|
| [Node.js](https://nodejs.org) 22 or newer, with npm and Git | Running the setup commands | Free |
| [Supabase](https://supabase.com) account | Database, sign-in, private files | The free plan is enough for one flat |
| [Vercel](https://vercel.com) account | Hosting the app | The Hobby plan is for personal, non-commercial use |
| An email sender with SMTP | Sign-in emails to your flatmates | Many providers have a free allowance |
| A domain name | Optional. Vercel gives you a free `.vercel.app` address, but most email senders want a domain you own | Yours to choose |

Check your plan's current terms yourself: both providers change them.

## 2. Get the code

```bash
git clone https://github.com/V4ikartana/out-of-office.git
cd out-of-office
npm install
cp .env.example .env.local
```

`.env.local` holds your keys. Git ignores it. Never commit it or paste it into a chat.

## 3. Create the Supabase project

1. In the [Supabase dashboard](https://supabase.com/dashboard), create a new project. Choose the region nearest your flat and save the **database password** in a password manager: step 4 needs it.
2. Open **Project Settings → API keys** and copy three values into the REQUIRED block of `.env.local`:

| Setting | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | The project URL, `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The key starting `sb_publishable_`. It is meant to be public |
| `SUPABASE_SECRET_KEY` | The key starting `sb_secret_`. **Server only.** It bypasses the access rules, so treat it like a master key |

You can leave "Automatically expose new tables" off when you create the project. Every migration states its own permissions.

## 4. Create the database

In Supabase, press **Connect**, choose **Session pooler**, and copy the connection string. Put your database password where it says `[YOUR-PASSWORD]`. If the password contains symbols such as `@` or `/`, they must be [percent-encoded](https://developer.mozilla.org/en-US/docs/Glossary/Percent-encoding).

This asks for the string without showing it or saving it in your shell history (macOS and Linux):

```bash
read -rs DB_URL
```

Paste the string, press Enter, then:

```bash
npx supabase db push --remote="$DB_URL"
```

It lists the migrations, asks for a yes, and applies them in order. It also records which ones ran, so [updating later](#update-an-install) is the same command.

<details>
<summary>No terminal access to the database? Use the SQL editor</summary>

```bash
npm run db:sql
```

This joins every migration into `supabase/setup.sql`. Open **SQL Editor** in Supabase, paste the whole file and run it **once, on the empty project**. The file is large, so the editor can be slow. Nothing is recorded as applied, so later updates must be pasted by hand, one new migration at a time.

</details>

## 5. Deploy to Vercel

1. Put your copy of the code in a GitHub repository of your own (a fork, or a private repository).
2. In Vercel, choose **Add New → Project** and import it. Next.js is detected, so leave the build settings alone.
3. Pick the project name now. Your address will usually be `https://<project-name>.vercel.app`.
4. Add these environment variables for **Production**:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Same as `.env.local` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same as `.env.local` |
| `SUPABASE_SECRET_KEY` | Same as `.env.local`. Mark it as sensitive |
| `NEXT_PUBLIC_APP_URL` | Your `https://` address, with no slash at the end |
| `NEXT_PUBLIC_APP_ENV` | `prod` |

5. Deploy, then open the address. You should see the sign-in page.

**If the address isn't the one you typed**, or you add your own domain later, correct `NEXT_PUBLIC_APP_URL` and **redeploy**. Values starting `NEXT_PUBLIC_` are fixed when the app is built, so saving them changes nothing until the next deployment.

**Region.** `vercel.json` runs the server code in London (`lhr1`). Change it to the [Vercel region](https://vercel.com/docs/regions) closest to your **Supabase project**, not to you: every page makes several database calls, and that distance is what you feel. Mumbai is `bom1`.

Now set the same `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_APP_ENV=prod` in `.env.local`, so the setup scripts print links to the real address.

## 6. Set up sign-in

In Supabase → **Authentication**:

1. **Sign In / Providers:** keep **Email** on. Turn **off** "Allow new users to sign up". People enter only by invitation.
2. **URL Configuration:** set **Site URL** to your `NEXT_PUBLIC_APP_URL`, and add `<your address>/**` under **Redirect URLs**.

## 7. Set up email

There are no passwords. People sign in with an emailed link or a code.

Supabase's built-in sender is for testing only: it [writes only to members of your Supabase team](https://supabase.com/docs/guides/auth/auth-smtp), at about two emails an hour. Your flatmates will get nothing until you add your own.

1. Create SMTP credentials with an email provider, and verify your domain there.
2. In Supabase → **Authentication → Emails → SMTP Settings**, turn on custom SMTP and enter them.
3. Then open the **Magic Link** template and add the code to it, for example:

```html
<h2>Your sign-in code</h2>
<p>Type this code in the app: <strong>{{ .Token }}</strong></p>
<p>Or <a href="{{ .ConfirmationURL }}">sign in with this link</a> in the browser that asked for it.</p>
```

Do it in that order: new free projects [can't edit the templates](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier) until custom SMTP is on. The code matters because a link can't open inside an app installed on an iPhone's Home Screen, and a code can be typed there.

## 8. Check the setup

```bash
npm run doctor
```

One line per item: `✔` is fine, `!` is worth fixing, `✖` must be fixed. It never prints your keys.

## 9. Create your household

Give the email address of everyone who lives there now. Look first, with nothing written:

```bash
npm run bootstrap -- --household "Our Flat" --founder you@example.com --founder flatmate@example.com --production --dry-run
```

Then run it again without `--dry-run`.

It prints **one invite link per person** and emails nobody. Send each person their own link yourself. The links work once and expire in 7 days; run the command again to replace one.

Each person signs in with **their own** address and accepts. The household becomes active when **every** founder has accepted. After that, someone new joins only if every resident approves it in the app, so there is no admin who can add people quietly.

## 10. Put it on your phones

- **iPhone:** open the address in Safari → Share → **Add to Home Screen**. Open the new icon and sign in with the emailed code.
- **Android:** open the address in Chrome → menu → **Install app** or **Add to Home screen**.

## 11. Before you rely on it

- [ ] Sign in on two phones as two different people.
- [ ] Add a small expense on one and check the split on the other. Then reverse it.
- [ ] Tell your flatmates who runs the infrastructure. That person can reach the database, even though the app has no admin.
- [ ] Set up backups. Supabase's free plan has none: see [`BACKUPS.md`](BACKUPS.md).
- [ ] Know that Supabase [pauses free projects](https://supabase.com/docs/guides/platform/free-project-pausing) with little activity over 7 days. A flat that uses the app daily shouldn't meet this. An empty test project will.
- [ ] Optional extras (notifications, the AI Intern, your own AI apps, film posters) are in the [README](../README.md#optional-features). Each one is off until you turn it on.

## Update an install

1. [Back up](BACKUPS.md) first.
2. Pull the new code and run `npm install`.
3. Apply only the new migrations: `read -rs DB_URL`, paste the connection string, then `npx supabase db push --remote="$DB_URL"`. Add `--dry-run` to see the list first.
4. Compare `.env.example` with your settings and add what's new.
5. Run `npm run doctor`, then push to GitHub. Vercel redeploys.

**Installed through the SQL editor?** Supabase doesn't know which migrations you ran, so don't use `db push`: it would start again from the first. Run each newer file from `supabase/migrations` in the SQL editor, in order. Run `0051`, `0052` and `0053` straight after each other, because server requests fail between the last two. Never run `setup.sql` twice.

## Troubleshooting

| What you see | Likely cause and fix |
|---|---|
| "Backend not configured" instead of the sign-in page | The Supabase settings weren't there when the app was built. Add them in Vercel and redeploy |
| No sign-in email arrives | Custom SMTP isn't on, the address isn't an invited resident, or the hourly limit was reached. The app gives the same answer in each case on purpose, so nobody can probe who lives there. Look in Supabase → Logs → Auth |
| The link opens the wrong site, or `localhost` | `NEXT_PUBLIC_APP_URL` is wrong or was changed without a redeploy, or the address is missing from Redirect URLs |
| The link says it expired | Links work once, in the browser that asked. Some mail apps open links to scan them, which uses them up. Type the code instead |
| "This invitation is for a different email" or similar | Each link belongs to one address. Sign out and sign in with that one |
| `bootstrap` says `permission denied for table households` | Migration `20261224006000_server_key_tables.sql` hasn't run |
| `bootstrap` refuses to run | It needs `--production` when `NEXT_PUBLIC_APP_ENV=prod`, and refuses the flag otherwise. This stops you writing to the wrong project |
| `db push` can't connect | Use the **Session pooler** string: the direct one needs IPv6 on most plans. Check the password and its percent-encoding |
| Every page feels slow | The Vercel region and the Supabase region are far apart. See step 5 |

Still stuck? [Open an issue](https://github.com/V4ikartana/out-of-office/issues/new/choose) with the output of `npm run doctor`, which contains no keys.

## Undo it

Delete the Vercel project, then the Supabase project. That removes the app, the database and the files. Backups on your own computer stay until you delete them. Ask your flatmates first: it is their data too.
