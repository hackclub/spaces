# Hack Club Spaces

Spaces gives Hack Clubbers a development environment in the browser, so anyone can build projects no matter what computer they have. Each space is its own cloud machine running one of ten tools: VS Code, IntelliJ IDEA, Blender, KiCad, FreeCAD, Onshape, Godot, LÖVE, Ren'Py or Slick (Slack with themes and plugins). Files stay in the space between sessions.

It runs at [spaces.hackclub.com](https://spaces.hackclub.com). Spaces is a [Hack Club](https://hackclub.com) project maintained by [Wally](https://github.com/wally-hc), and previously by [Ivie Fonner](https://github.com/charmunks/) and [Arnav](https://github.com/arnavravinder).

![The Spaces dashboard, with a VS Code, a Blender and a Godot space](docs/images/dashboard.png)

## How it works

The website and the API deploy to Vercel from this repo. Every space is a [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox): a small virtual machine whose disk is kept when it stops. A sign-in server inside each space only lets people in with a one-time ticket from the dashboard. Data lives in PostgreSQL.

[docs/architecture.md](docs/architecture.md) explains the pieces, the space types and how signing in works.

## Running it locally

You need Node.js 24, Bun, PostgreSQL (or Docker, to use the included `docker-compose.yml`), and a separate Vercel project to create sandboxes in.

```bash
cp .env.example .env   # then fill it in
docker compose up -d   # optional: a local PostgreSQL
bun install
bun run db:migrate
bun run db:seed        # sample users, spaces and roles
bun run dev            # API on http://localhost:3000, website on http://localhost:5173
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the details: signing in as a sample user, running the tests, and the code style.

## Layout

| Folder               | What it is                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `apps/api`           | The Express API, its tests, and the database migrations and seeds                             |
| `apps/web`           | The website (Svelte 5 and Vite), including the LÖVE playground                                |
| `apps/space-runtime` | What runs inside a space: the sign-in servers and the files that build each space's image     |
| `docs`               | Architecture, the [API reference](docs/api/openapi.yaml) and [operations](docs/operations.md) |

## Scripts

| Command                                                   | What it does                                      |
| --------------------------------------------------------- | ------------------------------------------------- |
| `bun run dev`                                             | Migrate, then run the API and website with reload |
| `bun run test`                                            | Run the API and website tests                     |
| `bun run lint`, `bun run format`, `bun run typecheck`     | Check and format the code                         |
| `bun run build`                                           | Build the website                                 |
| `bun run db:migrate`, `db:rollback`, `db:seed`, `db:make` | Manage the database                               |

## More

- [Contributing](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md)
- [Reporting a vulnerability](SECURITY.md)
- [Deploys, migrations and operations](docs/operations.md)
- [License](LICENSE): MIT
