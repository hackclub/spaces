# Operations

## Deploys and migrations

Production builds on Vercel run `knex migrate:latest` (the `app` service's `buildCommand` in `vercel.json`) before the new code is promoted. Preview builds don't migrate.

That means the code that's already live runs on the new schema: for a few minutes during every deploy, and for good if the build fails or the deploy is rolled back. Vercel's rollback only rolls back code, never the schema. So **every migration must work with the code that's live when it runs.**

### Expand, then contract

Change the schema in two steps, in two separate deploys.

1. **Expand**, in the same deploy as the code change. Only add things the live code can ignore:
   - new tables;
   - new columns that are nullable or have a default;
   - new indexes;
   - triggers that keep an old column and its replacement in sync.
2. **Contract**, in a later deploy, once no live code uses the old shape:
   - dropping a table or column;
   - renaming anything;
   - adding `NOT NULL` without a default, tightening a constraint or changing a type.

Write the contract migration along with the code change, but put it in `apps/api/db/migrations/next-deploy/`. Knex doesn't read subfolders, so it doesn't run. Once the deploy with the code change is live and you won't roll back past it, move the file into `apps/api/db/migrations/` unchanged, and deploy that on its own.

A rename is an expand and a contract: add the new column, keep both in sync with a trigger, switch the code to the new one, then drop the old one from `next-deploy/`. `20261124_add_sandbox_name_and_run_secret.js` and `next-deploy/20261202_drop_container_id_password_image_and_port.js` are an example.

### Writing a migration

Create every new migration with the script:

```bash
npm run db:make -- add_space_tags                 # apps/api/db/migrations/<timestamp>_add_space_tags.js
npm run db:make -- drop_space_tags --next-deploy  # apps/api/db/migrations/next-deploy/<timestamp>_drop_space_tags.js
```

- The name is lowercase snake_case and starts with what it does: `add_`, `drop_`, `rename_`, `backfill_`.
- The prefix is a 14-digit UTC timestamp (`YYYYMMDDHHMMSS`). Knex runs migrations in filename order, so the script uses the current time, or one second after the newest existing migration if that's later. A new file always runs last.
- Don't guard a new migration with `hasTable` or `hasColumn`. If the schema isn't what it expects, it should fail instead of hiding the difference.
- Older files use other prefixes (`001_`, date-only `YYYYMMDD_`, a few timestamps). Leave them as they are: production's `knex_migrations` table records each filename, so renaming one breaks the next production migration.

### Other rules

- Keep migrations fast. They run inside the build, while live traffic uses the same tables. Backfill large tables in batches, or from a job after the deploy.
- Every migration has a `down` that works. Check it locally: `npm run db:migrate`, then `npm run db:rollback` (undoes the last batch), then `npm run db:migrate` again. Never run `down` against production.
- Put sample data in `apps/api/db/seeds/`, not in migrations. A migration only inserts rows the app can't work without.

## Cupid, the LÖVE editor

`apps/web/public/love/` is the build of [Cupid](https://github.com/mostlime12195/cupid), committed as is. The website serves it as the playground at `/love/`, and the API uploads it into every LÖVE space. `CUPID_VERSION` records the source commit, the workflow run it came from and the SHA-256 of `love.wasm`.

It stays in the repo instead of being fetched at build time: Cupid publishes no releases, only a GitHub Pages artifact that needs a GitHub token to download and expires after 90 days, so a fetching build would break on its own. `.gitattributes` marks the folder as vendored, so it doesn't count in the repo's language stats.

To update it, find a successful "Deploy to GitHub Pages" run on Cupid's Actions page and run:

```bash
npm run cupid:update -w @hackclub/spaces-web -- <run-id>
```

It needs the GitHub CLI (`gh`), signed in. It replaces the folder, rewrites `CUPID_VERSION` and updates the commit shown for LÖVE spaces in `apps/api/src/modules/spaces/types/love2d.js`.

Spaces changes Cupid only through files in `apps/space-runtime/love/`, which the space's server serves in place of Cupid's: `fs-store.js` stores projects in the space instead of the browser, `share.js` turns off share links, and `activity.js` reports coding time to Hackatime. After an update, check the playground and a LÖVE space.
