# 26: Prove the production artifact and module-relative migrations

Blocked by: none
Estimate: M
Covers: B1, H4, M1, M2, M4, M5, NF9, D17, D21, D22, D23, D25, D26, A15, A18, A19
Owner: agent

## What to build

An operator can build Freeflow once with development dependencies, then install production dependencies only and still run the compiled migration entrypoint and the server, with `drizzle/` resolved from the module rather than the working directory. The same Node 24 pin and type line are used locally, in CI and by Railway, the Drizzle metadata describes the schema already applied, and a required `production-smoke` check proves build, production-pruned migrate, start, liveness and revision equality on every pull request and `main`. This ticket supplies the production artifact and migration seam only; runtime configuration and CI operations belong to ticket 27, and the feature work remains with #3 or later.

## Scope boundary

Ticket 26 does not implement Railway service or environment configuration, the `/health/ready` route, security headers, the rollback runbook, Sentry or alerts, backups, PITR or the restore drill, the `jobs:sync` cron, auth, secure cookies or rate limits, or YouTube import. Those remain with #3 or later; ticket 27 owns only the runtime configuration and CI operations seam (D30).

## Acceptance criteria

- [ ] Given a full-dependency install, when `npm run build` completes, then the runtime artifact contains the compiled server, a compiled migration entrypoint and a copy of `drizzle/`; given that artifact with production dependencies only (`npm ci --omit=dev`), when `npm run db:migrate` runs from an unrelated working directory and `npm run start` starts the server, then both work without `tsx`, `vite`, `drizzle-kit` or any devDependency, and a missing `drizzle/` folder or expected revision exits non-zero. Proved by the `production-smoke` job and a unit test that resolves the migration folder from a copied artifact with `process.cwd()` elsewhere.

- [ ] Given the build's expected revision and the applied revision, when the readiness helper runs, then applied greater than or equal to expected reports ready, a database ahead is allowed, behind or unreachable reports not-ready, and detailed errors are logged rather than returned; the helper uses the same module-relative resolver as the migration entrypoint. Proved by revision-helper unit/integration tests covering equal, ahead, behind and unreachable cases.

- [ ] Given the repository and CI, when the Node pin, engine range, CI pin source and types are inspected, then `.nvmrc` and `.node-version` contain `24`, `engines.node` is `>=24 <25`, CI reads the pin file, the deployment notes record `24` for Railway (or `NIXPACKS_NODE_VERSION=24` where its builder ignores the pin files), `@types/node` is on the 24.x line and the lockfile is consistent, with a Node upgrade updating both pin files, `engines`, `@types/node` and the lockfile in one change; type-check and build pass. Proved by `npm run verify` and a CI assertion that the pin file, engine range and types agree.

- [ ] Given the existing `0000_initial` journal entry, when `drizzle/meta/0000_snapshot.json` is regenerated and committed, then it describes the applied schema, `drizzle-kit generate` reports no unexpected diff, the applied SQL migration is unchanged, and a CI metadata-sync check fails on drift. Proved by the metadata-sync CI check and `npm run verify`.

- [ ] Given a pull request or a push to `main`, when CI runs, then `production-smoke` performs a full-dependency build, `npm ci --omit=dev`, migrate against disposable PostgreSQL 18, start, a 200 from `/health/live` (adding the process-only liveness route if absent; `/health/ready` stays with #3) and the revision-equality assertion; it fails if the runtime needs a dev-only tool or a working-directory-relative migration path, and it is a required check on pull requests and `main` alongside `verify` and `e2e`. Proved by a successful `production-smoke` run and the repository's required-check configuration.
