# Contributing

Thanks for helping with Spaces! Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md). To report a vulnerability, see [SECURITY.md](SECURITY.md) instead of opening an issue.

## Running it locally

You need Node.js 24 (`nvm use` reads `.nvmrc`), [Bun](https://bun.com) for installing packages and running scripts, PostgreSQL, and a separate Vercel project to create sandboxes in (every space you start locally is a real sandbox). `docker compose up -d` starts a local PostgreSQL that matches the connection URL in `.env.example`.

```bash
cp .env.example .env  # then fill it in
bun install           # installs every workspace from the one lockfile
bun run db:migrate
bun run db:seed       # sample users, spaces and roles
bun run dev           # API on http://localhost:3000, website on http://localhost:5173
```

`bun run db:seed` prints a login cookie for each sample user. It only runs against a database on localhost, 127.0.0.1 or ::1, and never with `NODE_ENV=production`. The sample spaces have no sandbox behind them, so they can't be started.

`bun run --cwd apps/api dev` and `bun run --cwd apps/web dev` run the API and the website on their own. The API restarts when its files change.

## Layout

The repo is a Bun workspace with one lockfile, `bun.lock`, at the root. Bun only installs packages and runs scripts: the API, the tests and the build tools still run on Node.

| Folder               | What it is                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api`           | The Express API (`src/`), its tests (`test/`), and the database migrations and seeds (`db/`)                                         |
| `apps/web`           | The website, Svelte 5 and Vite, with the LÖVE playground in `public/love`                                                            |
| `apps/space-runtime` | What runs inside a space: the sign-in servers (`desktop/`, `love/`, `shared/`) and the files that build each space image (`images/`) |
| `docs`               | [How it fits together](docs/architecture.md), the [API reference](docs/api/openapi.yaml) and [how it's run](docs/operations.md)      |

`.env` stays at the root; the API's scripts read it from there.

## Style

Prettier formats everything and ESLint catches mistakes:

```bash
bun run format     # rewrite files in the house style
bun run lint       # bun run lint:fix fixes what it can
bun run typecheck  # tsc for the API, svelte-check for the website
```

`bun install` also sets up a pre-commit hook that runs ESLint and Prettier on the files you commit, so it stays fast; type checks and tests run in CI.

The code is JavaScript with JSDoc types, checked with `checkJs` (not strict yet). Add a JSDoc type where the checker can't work one out.

The website's API types in `apps/web/src/lib/api/schema.d.ts` are generated from [docs/api/openapi.yaml](docs/api/openapi.yaml). When you change a route, update the spec, then run `bun run api:types` and commit both. CI fails if the generated file is out of date. The website calls the API through the typed `api` client in `apps/web/src/lib/api/client.js`, so a route or field that changes in the spec shows up as a type error wherever the website uses it.

Source files have no comments: name things so they don't need one. The commit that first formatted the codebase is listed in `.git-blame-ignore-revs`; run `git config blame.ignoreRevsFile .git-blame-ignore-revs` so `git blame` skips it, as GitHub does.

## Tests

```bash
bun run test
```

Use `bun run test`, not `bun test`: `bun test` starts Bun's own test runner instead of the project's. That runs the API tests with `node:test` and the website tests with Vitest. The API tests that need a database are skipped unless `TEST_DATABASE_URL` points at a throwaway Postgres database whose name contains `test`; they drop and rebuild its schema, so never point it at real data. With the database from `docker-compose.yml`:

```bash
docker compose exec postgres createdb -U postgres spaces_test
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/spaces_test bun run test
```

Vercel Sandbox and Airtable are faked in the tests, and any request to a host other than localhost fails, so tests never reach a real service.

Every successful JSON answer the database tests get is checked against [docs/api/openapi.yaml](docs/api/openapi.yaml), so a test fails when a route returns something the spec doesn't describe.

`bun run --cwd apps/web test:e2e` builds the website and runs the Playwright smoke test against it with the API faked. Run `bunx playwright install chromium` in `apps/web` once first, or set `PLAYWRIGHT_CHANNEL=msedge` or `chrome` to use a browser you already have.

Also make sure the website still builds: `bun run build`.

## Migrations

Create a migration with `bun run db:make <name_in_snake_case>`. Production migrates while the old code is still live, so every migration has to work with that code: add first, and drop or rename only in a later deploy. The rules are in [docs/operations.md](docs/operations.md#deploys-and-migrations).

## Commit messages

One line, in the imperative, saying what the change does: `Stop running spaces after 3 hours`, not `fixed stuff` or `update lifecycle.service.js`. No body.

## Pull requests

- Keep each pull request to one change, and describe what it does and why.
- Run the tests and build the website before opening it.
- Add screenshots for anything that changes how the website looks.
- Say so if it adds a migration or a new environment variable.
