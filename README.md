# Async Projects

A small project tracker for a software team: projects, issues, a board, comments, files, and GitHub on the projects that want it.

Built with Next.js, TypeScript, Tailwind, PostgreSQL with Drizzle, Auth.js, Resend and Vercel Blob.

## Run it locally

You need Node 22 or newer. You do not need Docker, a database or any account.

```bash
npm install
npm run dev
```

Open http://localhost:3000 and sign in as `admin@example.com`. The sign-in link is printed in the terminal. To use another address for the first admin, put `INITIAL_ADMIN_EMAIL=you@example.com` in `.env.local` before you first sign in.

Everything local lives in `.local/`: a real Postgres on port 54329, uploaded files and a generated secret. Stop the dev server and delete that folder to start again from nothing.

These shortcuts are switched off when `NODE_ENV` is `production`. Without its settings, a production server refuses to store files or offer email sign-in instead of falling back to them.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts Postgres, applies migrations, runs the app |
| `npm test` | Permissions, numbering, sign-in, board and webhook tests |
| `npm run test:http` | Builds for production and tests that build over HTTP |
| `npm run check` | Lint, types, all tests and the build |
| `npm run db:generate` | Writes a migration after you change `src/server/schema.ts` |
| `npm run db:migrate` | Applies migrations to `DATABASE_URL` |

Tests start their own temporary Postgres and never touch your development data.

## Who can do what

Nobody gets in without an invite. An invite is for one email address and lasts 14 days. With GitHub sign-in, one of the account's verified addresses must be the invited one.

| | Member | Admin |
| --- | --- | --- |
| See projects open to everyone; create and edit issues, comments, labels and files | Yes | Yes |
| The same in a private project | If added to it | Yes |
| Edit or delete a comment | Own only | Own only |
| Delete an issue or file | Own only | Any |
| Create, edit or archive projects; choose who sees them; delete labels; link GitHub | No | Yes |
| Invite or remove people, change roles | No | Yes |
| See Team status: how many issues each person has open and solved | No | Yes |

A private project is hidden completely: other members do not see it in lists, cannot open its links or files, and cannot be assigned or mentioned there. Set this when you create a project, or later under its Settings.

Removing someone signs them out immediately. Their issues and comments stay.

## How the code is laid out

- `src/server/services/` holds every read and write. Each function takes the signed-in person and checks what they may do. Add new features here, not in pages.
- `src/app/actions.ts` finds out who is asking from the session, then calls a service.
- `src/server/github/` verifies and handles webhooks.
- `src/server/storage.ts` is the only code that touches stored files.

## Environment variables

[`.env.example`](.env.example) lists all of them with a short explanation. Set real values in the Vercel dashboard, never in git.

## The GitHub App

One GitHub App provides both "Continue with GitHub" and linking repositories. You can skip it if you use emailed sign-in links and do not need repository linking.

To use it for sign-in only, untick Active under Webhook, and leave out the webhook secret, the repository permission, the events and the private key.

Create it under your organization: Settings → Developer settings → GitHub Apps → New GitHub App.

| Setting | Value |
| --- | --- |
| Homepage URL | Your `APP_URL` |
| Callback URL | `APP_URL/api/auth/callback/github` (add one for each address people sign in on) |
| Webhook URL | `APP_URL/api/github/webhook` |
| Webhook secret | A long random value, also saved as `GITHUB_WEBHOOK_SECRET` |
| Repository permissions | Pull requests: Read-only (Metadata is added automatically) |
| Account permissions | Email addresses: Read-only |
| Subscribe to events | Pull request, Repository |
| Where can it be installed | Only on this account |

Keep "Only on this account". Otherwise strangers could install the App and their repositories would appear in your list.

Then:

1. Copy the App ID, client ID and a new client secret into the environment variables. Generate a private key and paste the whole `.pem` file into `GITHUB_APP_PRIVATE_KEY`.
2. Install the App on the repositories you want.
3. In the project, open Settings → GitHub and choose the repository.

What happens next:

- A pull request that mentions `WEB-12` in its title, description or branch name shows up on that issue.
- Merging one whose title or description says `Fixes WEB-12` moves the issue to Done. `Closes` and `Resolves` work too. This applies to a merge into any branch.
- A repository can only affect issues in projects linked to it.
- Pull requests opened before you linked the repository appear after their next change.

To test webhooks against your own machine, forward them to `/api/github/webhook` with a tool such as [smee.io](https://smee.io).

## Deploy to Vercel

1. Import the repository in Vercel. It detects Next.js and runs the `vercel-build` script, which applies migrations and then builds.
2. Add a Neon Postgres database from Vercel's Storage tab. Preview builds do not apply migrations, in case they share the production database. If you turn on a separate database branch for previews, set `MIGRATE_PREVIEWS=true` for Preview.
3. Create a Blob store with **private** access and connect it to the project.
4. Set up at least one way to sign in: the GitHub App above, or Resend with a verified sending domain and an API key with sending access only. Without Resend, the app sends no email, so you send people the address yourself after inviting them.
5. Set the remaining variables from `.env.example`. Set `APP_URL` for Production only, so preview links open the preview. Use a different `AUTH_SECRET` for previews.
6. Deploy, open the site and sign in with `INITIAL_ADMIN_EMAIL`.
7. Add your domain in the project's Domains settings and create the DNS record Vercel shows you.

GitHub sign-in only works on addresses listed as callback URLs in the GitHub App. For a preview, add the branch address, which stays the same between deployments. Emailed links open the preview that sent them.

## Known limits

- Files can be up to 4 MB, because Vercel rejects larger requests to the app.
- The board updates when you change something or return to the tab, not live.
- Issues can be nested to any depth inside one project. Finishing or deleting a parent leaves its sub-issues as they are.
- The Done column shows the top 50 issues; the list shows all of them.

## License

[MIT](LICENSE)
