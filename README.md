# Freeflow

A reviewed catalog of mobility, stretching and yoga routines.

## Prerequisites

- Node.js 24 LTS and npm
- Docker with the Compose plugin
- Make

## Local setup

```sh
make setup
make dev
```

`make setup` installs the locked dependencies with `npm ci`, starts PostgreSQL
with Docker Compose, applies the database migrations, seeds the synthetic
catalog and installs the Playwright browsers. `make dev` serves the app at
<http://localhost:5173>.

The local database is created by `compose.yaml`. Seed data is synthetic and
contains no real personal data. Configuration is read from `DATABASE_URL` and
defaults to `postgres://freeflow:freeflow@127.0.0.1:5432/freeflow`.

## Commands

| Command | Behavior |
|---|---|
| `make setup` | Install dependencies, start PostgreSQL, migrate, seed and install browsers |
| `make dev` | Start the development server at <http://localhost:5173> |
| `make build` | Build the production application |
| `make start` | Start the production build |
| `make prod` | Build then start the production application locally |
| `make test` | Run unit, integration and browser tests |
| `make test-unit` | Run unit tests |
| `make test-integration` | Run integration tests against the test database |
| `make test-e2e` | Build and run the browser suite |
| `make verify` | Run formatting, lint, type-check, tests and build |
| `make format` | Format the codebase |
| `make lint` | Run ESLint |
| `make typecheck` | Run svelte-check |
| `make db-start` / `make db-stop` | Start or stop the local PostgreSQL container |
| `make db-migrate` / `make db-seed` | Apply migrations or seed the database |
| `make help` | List supported targets |

The npm scripts remain canonical and every Make target delegates to them:

```sh
npm run dev
npm run build
npm run start
npm run test
npm run verify
```

Integration and browser tests use `TEST_DATABASE_URL`, which defaults to
`postgres://freeflow:freeflow@127.0.0.1:5432/freeflow_test`. The test setup
migrates and seeds that database before running.

## Deployment

Railway runs the app on Node.js 24. The repository pins that version in
`.nvmrc` and `.node-version`; if the Railway builder ignores those files, set
`NIXPACKS_NODE_VERSION=24`. A Node upgrade updates both pin files, `engines`,
`@types/node` and the lockfile together.

## Continuous integration

GitHub Actions runs the `verify`, `e2e` and `production-smoke` jobs on every push
and pull request with the Node.js version from `.nvmrc` and PostgreSQL 18.
`verify` runs `npm run verify`; `e2e` installs Chromium, Firefox and WebKit and
runs `npm run test:e2e`; `production-smoke` builds with full dependencies,
installs production dependencies only, migrates from an unrelated working
directory, starts the server, checks liveness and asserts the applied migration
revision equals the build's expected revision.
