# Operations

This page is for whoever deploys and runs Spaces. [architecture.md](architecture.md) explains how the pieces fit together.

## Deploys

Spaces is one Vercel project. `vercel.json` defines two services and the routing between them:

| Service  | Root       | What it is                                                                |
| -------- | ---------- | ------------------------------------------------------------------------- |
| `app`    | `apps/api` | The Express API as a function. Serves `/api/*`, including the cron routes |
| `client` | `apps/web` | The website, built with Vite. Serves everything else, including `/love/`  |

Vercel builds the production branch on every push, and a preview for other branches. Both services install from the root `bun.lock` with `bun install`, which Vercel picks because of the lockfile. Bun installs devDependencies even when `NODE_ENV=production`, which the website build needs. Only the install uses Bun: `engines.node` keeps the API function on Node.

After a deploy, `GET /api/v1/health` answers `{ "database": "up" }` when the API can reach Postgres. `GET /api/v1/up` answers without touching the database, so it also works on previews, which have no database.

## Monitoring

An uptime monitor outside Spaces should watch these, because Spaces doesn't send alerts itself:

| Address                     | Answers 503 when                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/health`        | The API can't reach Postgres                                                                                                                             |
| `GET /api/v1/health/spaces` | Spaces don't start in a region or nothing was tested or started for two hours (neither counts while creation is paused), or the API can't reach Postgres |

The second one lists the regions that are down in `regions`. It relies on the [test spaces](architecture.md#test-spaces) a cron job makes. To see why a test space failed, search the logs for `A test space did not start`.

## Rolling back

Use Vercel's Instant Rollback to promote the previous production deployment. It only rolls back code. The schema stays as the newer deploy left it, so migrations have to follow the rules below. Never roll back past a deploy whose contract migration has already run.

## Deploys and migrations

Production builds on Vercel run `knex migrate:latest` (the `app` service's `buildCommand` in `vercel.json`) before the new code is promoted. Preview builds don't migrate.

So the code that's already live runs on the new schema for a few minutes during every deploy, and for good if the build fails or the deploy is rolled back. **Every migration must work with the code that's live when it runs.**

### Expand, then contract

Change the schema in two steps, in two separate deploys.

1. Expand, in the same deploy as the code change. Only add things the live code can ignore:
   - new tables;
   - new columns that are nullable or have a default;
   - new indexes;
   - triggers that keep an old column and its replacement in sync.
2. Contract, in a later deploy, once no live code uses the old shape:
   - dropping a table or column;
   - renaming anything;
   - adding `NOT NULL` without a default, tightening a constraint or changing a type.

Write the contract migration along with the code change, but put it in `apps/api/db/migrations/next-deploy/`. Knex doesn't read subfolders, so it doesn't run. Once the deploy with the code change is live and you won't roll back past it, move the file into `apps/api/db/migrations/` unchanged, and deploy that on its own.

A rename is an expand and a contract: add the new column, keep both in sync with a trigger, switch the code to the new one, then drop the old one from `next-deploy/`. For an example, see `20261124_add_sandbox_name_and_run_secret.js` and `20261202_drop_container_id_password_image_and_port.js`.

### Writing a migration

Create every new migration with the script:

```bash
bun run db:make add_space_tags                    # apps/api/db/migrations/<timestamp>_add_space_tags.js
bun run db:make drop_space_tags --next-deploy     # apps/api/db/migrations/next-deploy/<timestamp>_drop_space_tags.js
```

- The name is lowercase snake_case and starts with what it does: `add_`, `drop_`, `rename_`, `backfill_`.
- The prefix is a 14-digit UTC timestamp (`YYYYMMDDHHMMSS`). Knex runs migrations in filename order, so the script uses the current time, or one second after the newest existing migration if that's later. A new file always runs last.
- Don't guard a new migration with `hasTable` or `hasColumn`. If the schema isn't what it expects, it should fail so you find out.
- Older files use other prefixes (`001_`, date-only `YYYYMMDD_`, a few timestamps). Leave them as they are: production's `knex_migrations` table records each filename, so renaming one breaks the next production migration.

### Other rules

- Keep migrations fast. They run inside the build, while live traffic uses the same tables. Backfill large tables in batches, or from a job after the deploy.
- Every migration has a `down` that works. Check it locally: `bun run db:migrate`, then `bun run db:rollback` (undoes the last batch), then `bun run db:migrate` again. Never run `down` against production.
- Put sample data in `apps/api/db/seeds/`, not in migrations. A migration only inserts rows the app can't work without.

## Environment variables

`apps/api/src/lib/config.js` is the only place that reads them, and `.env.example` lists every one with what it's for. Locally they come from `.env` at the repo root. On Vercel they're set in the project's settings and shared by both services.

The API refuses to start when a required variable is missing or malformed: `PG_CONNECTION_STRING` everywhere, and more in production. For a recommended one it only logs a warning. To add one, read it in `config.js` (and list it there as required or recommended if it is), document it in `.env.example`, and set it in Vercel before deploying the code that needs it.

## Cron jobs

Vercel Cron calls the routes under `/api/v1/cron/` on the schedules in `vercel.json` (UTC), sending `Authorization: Bearer $CRON_SECRET`. A request without that header gets a 401. [architecture.md](architecture.md#cron-jobs) lists what each job does. Each one answers with a JSON summary, which shows up in the cron's logs in Vercel.

To run one by hand, for example after an outage:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://spaces.hackclub.com/api/v1/cron/auto-stop
```

## Moderation

Moderators are people with a role that has the moderation permissions, given out by a superadmin in Admin > Roles:

| Permission               | Lets them                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `moderation.lock`        | Lock a space, with a reason: it gets a new secret so open links stop working, its machine stops, and its owner can't start it until it's unlocked, even if it was starting at that moment |
| `moderation.files`       | Browse a space's files and preview or download them                                                                                                                                       |
| `moderation.full_access` | Open someone's space. It starts if it isn't running, and the owner's GitHub, Hackatime and Slack sign-ins are removed from it first. Release stops it again unless the owner is using it  |

The ready-made reasons for locking a space are in `apps/web/src/lib/admin/lock-reasons.js`. The owner reads the reason on their dashboard, so write them for the owner.

Only superadmins can moderate the spaces of people who have a role themselves. Every moderation and admin action is written to the admin log (`admin_actions`), with who did it, to whom and the reason; people with `logs.view` read it in Admin > Logs. Entries are deleted after two years. An entry keeps the ID, name and type of its space after the space is deleted. When an account is deleted, its email and the names of its spaces are removed from the entry's own fields, and the IDs stay.

Staff with `users.view` can write notes about a person in Admin > Users > Manage, or about its owner in a space's moderation window. Only staff can read them, and only superadmins can read or write notes about people who have a role themselves. Everyone can delete their own notes, and superadmins can delete any. The admin log says when a note was added or deleted, without its text. Notes are deleted after two years, or with the account.

The Manage window also has a timeline of the person: their account, sign-ins, spaces, runs, Hackatime time and every admin action about them or their spaces. Each part needs the permission of the tab it comes from, and it goes back as far as those records are kept.

## Cupid, the LÖVE editor

`apps/web/public/love/` is the build of [Cupid](https://github.com/mostlime12195/cupid), committed as is. The website serves it as the playground at `/love/`, and the API uploads it into every LÖVE space. `CUPID_VERSION` records the source commit, the workflow run it came from and the SHA-256 of `love.wasm`.

It stays in the repo instead of being fetched at build time: Cupid publishes no releases, only a GitHub Pages artifact that needs a GitHub token to download and expires after 90 days, so a fetching build would break on its own. `.gitattributes` marks the folder as vendored, so it doesn't count in the repo's language stats.

To update it, find a successful "Deploy to GitHub Pages" run on Cupid's Actions page and run:

```bash
bun run --cwd apps/web cupid:update <run-id>
```

It needs the GitHub CLI (`gh`), signed in. It replaces the folder, rewrites `CUPID_VERSION` and updates the commit shown for LÖVE spaces in `apps/api/src/modules/spaces/types/love2d.js`.

Spaces changes Cupid only through files in `apps/space-runtime/love/`, which the space's server serves in place of Cupid's: `fs-store.js` stores projects in the space instead of the browser, `share.js` turns off share links, and `activity.js` reports coding time to Hackatime. After an update, check the playground and a LÖVE space.
