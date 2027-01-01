# Architecture

Spaces is one Vercel project with two services, a Postgres database, and a Vercel Sandbox for every running space.

```mermaid
flowchart LR
  browser([Browser])

  subgraph vercel [Vercel project]
    web[Website<br/>apps/web]
    api[API<br/>apps/api]
    cron[Vercel Cron]
  end

  db[(Postgres<br/>on Orchard)]

  subgraph sandbox [Vercel Sandbox, one per running space]
    login[Sign-in server<br/>apps/space-runtime]
    tool[VS Code, the LÖVE editor<br/>or a desktop app]
  end

  hca[Hack Club Auth]
  hackatime[Hackatime]
  github[GitHub]
  clubs[Clubs API]
  airtable[Airtable]

  browser -- "pages and /love/" --> web
  browser -- "/api/v1, session cookie" --> api
  cron -- "/api/v1/cron/*" --> api
  api --> db
  api -- "create, start, stop, snapshot,<br/>upload the runtime files" --> sandbox
  browser -- "space URL with a one-time ticket" --> login
  login --> tool
  api -- "sign-in, verification" --> hca
  api -- "connect, coding time" --> hackatime
  api -- "connect, repos, tokens" --> github
  api -- "club membership" --> clubs
  api -- "sign-in code emails" --> airtable
  tool -. "heartbeats" .-> hackatime
```

## The pieces

| Folder               | What it is                                                                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api`           | Express 5 on Node 24. `src/modules/<feature>` holds routes, services and queries; `src/integrations` the clients for outside services; `src/lib` config, database, errors and HTTP helpers. Migrations and seeds are in `db/`. |
| `apps/web`           | The website: Svelte 5 built with Vite into static files. It only talks to the API through `src/lib/api`. `public/love` is the vendored Cupid build, served as the LÖVE playground at `/love/`.                                 |
| `apps/space-runtime` | What the API puts into a sandbox: the sign-in servers (`desktop/`, `love/`, `shared/`) and the scripts and Dockerfiles that set up each space type (`images/`).                                                                |

`vercel.json` sends `/api/*` to the `app` service (the API) and everything else to the `client` service (the website). The API reads files from `apps/space-runtime` and `apps/web/public/love` at runtime with `new URL(..., import.meta.url)`, which is how Vercel's file tracing knows to include them in its function.

`apps/api/src/lib/config.js` is the only place that reads environment variables. `.env.example` lists them all.

## Space types

| Kind    | Types                                                                                | What runs in the sandbox                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Editor  | VS Code                                                                              | code-server behind the sign-in server. New spaces boot from an image that already has code-server, or install it when that image can't be used. |
| Web     | LÖVE                                                                                 | The LÖVE server from `apps/space-runtime/love`, which serves Cupid and stores projects in the space                                             |
| Desktop | Blender, FreeCAD, Godot, IntelliJ IDEA, KiCad, Onshape, Ren'Py, Slick, Linux desktop | A linuxserver.io desktop, streamed to the browser, behind the sign-in server. See [Desktop apps](#desktop-apps).                                |

Each type is a file in `apps/api/src/modules/spaces/types/`.

VS Code and Godot can start from a public GitHub repo. VS Code opens it as the workspace. Godot clones it into the home folder, lists it in the Project Manager, and adds the two plugins Spaces puts into every project (`addons/spaces_uploads/` and `addons/godot_super-wakatime/`) to the clone's local `.git/info/exclude`, so they don't end up in the person's repo. The `project.godot` change that enables them still shows in `git status`.

## Desktop apps

A desktop space runs in one of two ways.

|                     | Classic                                                                                                     | Image                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Machine             | One persistent sandbox, saved as a snapshot when it stops                                                   | A fresh sandbox on every start, booted from the type's image in Vercel Container Registry |
| App                 | Runs in Docker inside the sandbox. New spaces start from a snapshot template that a cron job keeps current. | Comes with the image, so every start uses the current version                             |
| Files               | `/vercel/sandbox/config`, mounted into the container as `/config`                                           | A Vercel Drive mounted at `/config`                                                       |
| `spaces.drive_name` | Empty                                                                                                       | The Drive's name                                                                          |

Two settings on the admin Space types tab decide who gets image spaces. "Use prebuilt image" turns them on for one type, and "Desktop images" chooses between people with beta access and everyone. Linux desktop has no image and is always classic, because people install their own tools on it. IntelliJ IDEA is marked `imageOnly`: it always runs from its image whatever the settings say, and has no templates. Its image has JetBrains' open-source build, because the license of the regular one doesn't allow giving other people access to it.

Slick is `imageOnly` too. It's Slack's website in Chromium with the Slick extension, which updates itself from the Chrome Web Store. A browser policy only lets it open Slack and the sign-in pages Slack uses. Because the browser holds the owner's Slack login, the type is marked `browserLogin`: when staff open the space, its browser profile is deleted first, and the owner signs in to Slack again next time. Staff can't read browser profiles in any space's files. The type is also marked `oneRunsFree`: one running Slick space doesn't count towards the owner's limit on running spaces, but with two or more they all count. The rule is in `apps/api/src/modules/spaces/running-limit.js`.

If those settings give a classic space's owner image spaces, the space moves the next time they start it:

1. A temporary sandbox boots from the classic machine's snapshot with a new Drive attached, copies the home folder onto it and stops. Stopping saves the Drive.
2. The image sandbox boots with the Drive, and the API compares a fingerprint of all its files with the original.
3. If they match, the space switches to the new machine and the classic one is deleted.

The space starts as a classic one, and tries again next time, if the home folder is over 3 GB, a step fails or the move takes more than two minutes. Moving doesn't change its region.

KiCad footprint libraries are folders that usually come in a zip, so in KiCad spaces the sign-in server unpacks every uploaded zip into a folder next to it (`apps/space-runtime/desktop/unpack.mjs`).

## Regions

New spaces run in one of five Vercel regions: `iad1` (Washington, D.C.), `sfo1` (San Francisco), `fra1` (Frankfurt), `bom1` (Mumbai) and `syd1` (Sydney), listed in `apps/api/src/modules/spaces/regions.js`. `arn1` (Stockholm) only runs spaces made there before `fra1` replaced it.

- A new space goes to the region nearest the person creating it, from Vercel's `x-vercel-ip-*` location headers, unless they pick one in the create window. Only the chosen region is stored, never the location.
- A space stays in its region for good, because its snapshot only resumes there and its Drive can only be attached there. Each region has a backup region Vercel can fall back to, except for image desktops.
- Desktop templates are kept per type and region in `space_type_templates`, and the template cron builds every type that isn't `imageOnly` in every region that takes new spaces.
- The API and database stay in Europe, so each setup step for a space elsewhere takes a little longer; the stream itself goes straight from the browser to the space.

## Opening a space

A space's URL is public, so every space has its own secret and only opens with a ticket signed by it.

1. Every time a space starts, the API makes a new random secret, stores it encrypted with `SPACES_TICKET_KEY` and hands it to the sign-in server in the sandbox.
2. Open calls `POST /api/v1/spaces/{id}/open`. The API signs a ticket with the secret: an HMAC over an expiry one minute away and a random nonce. For a stopped space, the dashboard first opens `/open/{id}` on the website in a new tab. That page starts the space, waits for it and then makes the same call, so a ticket is never part of the website's own address.
3. The browser goes to `/__spaces/enter?ticket=…` on the space. The sign-in server checks the signature, the expiry and that the nonce is new, then sets its own session cookie and redirects to the tool.
4. Anything without that cookie gets a page that says to open the space from Spaces.
5. The ticket names the Spaces sign-in that opened it. When that sign-in ends, because someone signs out here, signs out their other devices or is signed out by staff, the API calls `/__spaces/end` on their running spaces. The space then refuses that cookie and cuts its open connections; other devices stay in.

The sandbox verifies tickets with `apps/space-runtime/shared/space-login.mjs`, and the API signs them with its own copy in `apps/api/src/lib/space-tickets.js`. The API must never import from `apps/space-runtime`: the deploy bundler would trim any file it imports, and the API uploads those files into spaces. One test checks that rule, and another checks that the API's tickets pass the sandbox's verifier.

## Signing in to Spaces

People sign in with Hack Club Auth. Anyone can also sign in with a 6-digit code sent by email instead, except superadmins and people with a staff role, who always use Hack Club Auth: the API adds the code to the "Spaces Emails" table in Airtable, which sends the email, and deletes the record once the code is used. Codes open an account that already exists. A code only creates a new account for an email the Clubs API lists as a club member, or for someone joining an event with its code; leaders and everyone else are sent to Hack Club Auth. A staff role promised to an email is given at that person's first Hack Club Auth sign-in, not after an emailed code. After every sign-in, Spaces asks the Clubs API which club the email belongs to and connects or disconnects it to match. Every sign-in creates a row in `sessions` (the token is stored hashed) and sets the `auth_token` cookie for 7 days. In production the cookie is called `__Host-auth_token`: browsers only accept that prefix from this exact site over HTTPS, so another hackclub.com site can't set it.

Staff can suspend an account. That ends its sessions and MCP tokens, stops its running spaces and refuses every sign-in until someone lifts it; the spaces and files stay. `blocked_sign_ins` keeps the account's Hack Club Auth ID and a hash of its email, so the same person can't make another account. That block outlives the account: when a suspended account is deleted, it stays until someone removes it.

Admin access comes from roles: each role is a list of permissions, and superadmins have all of them. See `apps/api/src/modules/roles/permissions.service.js`.

## Unusual runs

When a space stops, its row in `space_runs` gets the processor time and network traffic Vercel measured for that run. Runs with at least 3 hours of processor time or 2 GB sent show up in the admin panel, under Usage, until someone marks the space as checked. Nothing is stopped or blocked automatically: heavy use can be a big project. Limits are in `UNUSUAL_RUNS` in `apps/api/src/modules/spaces/space-runs.repo.js`.

## Timing

Every create and start is saved in `space_measurements` with its total time and the time each step took, and logged as `Space timing`. Staff see them per space type and region at `GET /api/v1/admin/measurements`, which the Latency tab in the admin panel shows. The same answer says in which regions spaces don't start, and where creating or starting VS Code spaces takes over 15 seconds and over twice as long as in the 7 days before (`apps/api/src/modules/spaces/slow-spaces.js`). To time a new step, wrap it in `timeStep` from `apps/api/src/lib/step-times.js`.

Responses to signed-in people carry a `Server-Timing` header with the total time and the time spent in the database, which browsers show in the network tab. Signed-out requests don't get it, because the number of queries could reveal whether an account exists.

## Test spaces

Every 5 minutes a cron job decides whether to check that spaces still start. It makes a VS Code machine the way a real create does, checks that its address asks for a pass, and deletes it. It does this:

- in a region where the last two creates, or the last two starts, both failed within six hours, unless a test has run there since;
- in a region whose last test failed, every time until a test passes;
- in one region, each in turn, when nothing was tested or started successfully for an hour.

It does nothing while creation is paused. A test has 90 seconds. Its machine has no row in `spaces`, is tagged `spaces-test` instead of `spaces`, never saves a snapshot and switches itself off after 5 minutes. If deleting it fails, the next run deletes it. Results are saved in `space_measurements` with the kind `test`, which the numbers in the admin panel leave out.

`GET /api/v1/health/spaces` answers 503 with a region's ID when the last two tests there failed, until one passes. Failed starts of people's own spaces only cause a test, so one broken space never counts as an outage. Working starts don't end an outage, because creates can be broken while starts work. While creation is paused, no region counts as down. The rules are in `apps/api/src/modules/spaces/space-health.js`.

## Cron jobs

Vercel Cron calls these with `Authorization: Bearer $CRON_SECRET` (schedules are in `vercel.json`, in UTC).

| Route                       | When             | What it does                                                                                                                                                                                                                   |
| --------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/v1/cron/auto-stop`    | Every 5 minutes  | Stops spaces nobody has used for 30 minutes, that stopped reporting for 45 minutes or that ran for 8 hours, switches off machines still running for a stopped space, deletes expired sessions, sign-in codes and rate counters |
| `/api/v1/cron/test-spaces`  | Every 5 minutes  | Checks that spaces start, where there is a reason to (see [Test spaces](#test-spaces))                                                                                                                                         |
| `/api/v1/cron/templates`    | Daily at 04:00   | Rebuilds out-of-date desktop snapshot templates                                                                                                                                                                                |
| `/api/v1/cron/hackatime`    | Hourly at :20    | Imports coding time per space from Hackatime                                                                                                                                                                                   |
| `/api/v1/cron/slack`        | Every 10 minutes | Finds Slack accounts by email and refreshes Slack names and pictures older than a day                                                                                                                                          |
| `/api/v1/cron/retention`    | Daily at 04:40   | Deletes logins, space runs and records of deleted spaces after a year, admin log entries and staff notes after two                                                                                                             |
| `/api/v1/cron/storage`      | Daily at 05:10   | Records how much storage each space's saved machine takes                                                                                                                                                                      |
| `/api/v1/cron/event-access` | Hourly at :50    | Stops running spaces whose owner no longer has access, such as after an event ends                                                                                                                                             |

## Outside services

| Service        | Used for                                                                                        | Client                               |
| -------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------ |
| Vercel Sandbox | The machines spaces run on, their snapshots and images, and the Drives that hold desktop files  | `src/integrations/vercel-sandbox.js` |
| Hack Club Auth | Signing in and the Hack Club verification status                                                | `src/integrations/hackclub-auth.js`  |
| Hackatime      | Connecting an account, and reading the coding time of each space                                | `src/integrations/hackatime.js`      |
| GitHub         | An OAuth app that lets spaces clone and push to people's public repos                           | `src/integrations/github.js`         |
| Clubs API      | Checking club membership and leadership                                                         | `src/integrations/clubs-api.js`      |
| Slack          | The Slack name and profile picture shown in the header, from the Slack ID Hack Club Auth shares | `src/integrations/slack.js`          |
| Airtable       | Sending sign-in codes by email                                                                  | `src/integrations/airtable.js`       |

The API reference is [`api/openapi.yaml`](api/openapi.yaml). Deploys, migrations and the other runbooks are in [`operations.md`](operations.md).
