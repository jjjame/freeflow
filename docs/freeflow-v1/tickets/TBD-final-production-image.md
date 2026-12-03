# TBD: Ship the final production image and prove it on staging

Blocked by: #3 (Deploy safely to public staging)    Estimate: M
Covers: NF6, NF7 (revision assertion only; `/health/ready` remains #3), NF9
Refs: AD4-AD6, D32-D39, A22-A26

Ticket number `TBD` is assigned at publication. This is strictly the last ticket
in the epic and does not re-open, renumber or absorb #3 or the pre-flight
tickets. #3 keeps the staging deploy, health gate, `/health/ready`, security
headers and rollback runbook; this ticket supplies the image, its proof and its
recorded evidence.

## What to build

Operators get one project-specific, multi-stage Docker image that both staging
and production build, containing only the compiled SvelteKit artifact,
production dependencies and `package.json`, and starting as a non-root process
with configuration supplied by the platform. The release runs the compiled
migration entrypoint from inside the image before the application starts, so a
failed migration aborts the release instead of replacing healthy service.
`production-smoke` stops relying on a repository checkout and instead builds,
migrates, starts and inspects the exact image, and Railway's staging deployment
switches from Railpack to that Dockerfile with branch, commit SHA, builder and
image-content evidence recorded. Deployment documentation states the image
contract, the rollback behaviour and the staging evidence required before the
`main` release.

## Acceptance criteria

- [ ] Given a clean checkout of `feature/freeflow-v1` at this ticket's merge commit, when the root `Dockerfile` is built from the committed `package-lock.json`, then the builder stage uses a Node 24 base, installs the lockfile with devDependencies and runs `npm run build`; a separate production-dependencies stage runs `npm ci --omit=dev --ignore-scripts` and passes only `node_modules` forward; the runtime stage copies only `build/`, that production `node_modules` and `package.json`, runs as the non-root `node` user with `NODE_ENV=production`, takes `PORT` and secrets from the runtime environment, and starts with `npm run start`; and `.dockerignore` excludes only paths the builder does not need (`.git/`, `docs/`, `.opencode/`, `AGENTS.md`, `README.md`, `.github/`, `.svelte-kit/`, `test-results/`, `playwright-report/`, `.env.example`, local env files) while keeping `src/`, referenced `tests/`, build/format/lint configs, `scripts/`, `static/`, `drizzle/`, `package.json` and `package-lock.json`, proven by a build that runs the `prepare` hook and emits `build/drizzle`; the runtime copy allowlist, not `.dockerignore`, is what enforces the final image contents.

- [ ] Given the built image, when its filesystem is inspected from a run of that image, then `build/index.js`, `build/client`, `build/migrate.js`, `build/revision.js`, `build/drizzle/meta/_journal.json`, `package.json` and production dependency markers including `node_modules/pg` are present; `src`, `tests`, `docs`, `.opencode`, `.git`, `AGENTS.md`, `README.md`, `Makefile`, `.github`, `.svelte-kit`, `compose.yaml`, `docker`, `.env.example`, `package-lock.json`, top-level `drizzle`, and Vite, TypeScript, Drizzle Kit and `tsx` markers are absent; and no `.env` file or secret-valued build argument is present in the image.

- [ ] Given a disposable PostgreSQL 18 database and the built image, when `npm run db:migrate` runs with production dependencies only, explicit valid `DATABASE_URL` and `ORIGIN`, and a working directory other than the migration module's directory, then it applies the migrations from `build/drizzle` resolved from the migration module's own URL and exits 0; when `build/drizzle` or the expected revision is missing, it exits non-zero; and the applied revision asserted through `build/revision.js` equals the build's expected revision.

- [ ] Given a pull request or a merge to `main`, when the required `production-smoke` check runs, then it builds the exact image from the committed lockfile, starts a disposable PostgreSQL 18 service, runs `npm run db:migrate` with explicit valid `DATABASE_URL` and `ORIGIN`, starts the container, receives a successful `/health/live` response, asserts the applied revision from `build/revision.js` equals the build's expected revision, runs the presence and absence assertions above, and fails if migrations depend on the working directory or the runtime needs a development-only tool; `npm run verify` and `npm run test:e2e` remain source-based and unchanged.

- [ ] Given the staging Railway service tracks `feature/freeflow-v1`, when this ticket merges, then the staging deployment is produced by the Dockerfile builder rather than Railpack and its health check passes; the operator selects the Dockerfile builder explicitly if auto-detection does not switch it; and the ticket records the deployed source branch, commit SHA, which builder produced the image (or the non-secret image build marker from A22 when the builder cannot be identified), the staging health-check result, the image-based `production-smoke` result and the image-content evidence.

- [ ] Given a healthy prior release serving staging traffic, when the pre-deploy `npm run db:migrate` fails or the new container fails its health check, then the release is not accepted, traffic is not switched and the prior recorded release continues serving; and the deployment documentation states the image contract and commands, required runtime configuration, branch/commit/builder recording, rollback by redeploying the prior recorded release, and that the `main` release is blocked until the staging evidence above exists while earlier staging deploys are not gated.

## RED test step

Before adding the root `Dockerfile`, convert the `production-smoke` assertions to
the image path and run the check: it must fail because no image can be built.
After the first Dockerfile exists, the same check must still fail on the first
`.dockerignore`, runtime-copy or content assertion that is incomplete. Where the
module-relative migration resolver already exists from pre-flight, treat only
the image-path assertions as RED and do not re-implement the resolver.

Run the narrow checks first (`npm run test:unit -- <test-file>` /
`npm run test:integration -- <test-file>` for any assertion helper added here),
then `npm run verify`, `npm run test:e2e` and the `production-smoke` job.

## Out of scope (D39, AD5)

Auth, the `/health/ready` route, security headers, alerts, backups, PITR, the
restore drill, `jobs:sync`, schema changes, the staging deploy and rollback
runbook (#3), and any reduction of what Railway receives from GitHub (trimmed
release branch, trimmed tag, CI-pushed prebuilt image, trimmed clone). No
numeric image-size or pull-time budget is adopted (A26).

## Evidence to record on the ticket and pull request

Staging deployment URL and health result, deployed branch `feature/freeflow-v1`,
commit SHA, builder identity, `production-smoke` run link and the captured
presence/absence output, plus the documentation change for the image contract
and rollback path.

## Definition of done

Acceptance criteria pass through the normal staging entry point; targeted RED
tests now pass; `verify`, `e2e` and `production-smoke` pass on the merge commit;
no earlier slice regresses; and the deployment documentation changed with the
behaviour. The staging evidence above exists before the `main` release, and the
recorded deployment identifies its source branch, commit SHA and builder.
