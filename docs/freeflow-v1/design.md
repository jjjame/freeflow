# Free mobility and yoga technical design

## Architecture

- **Decided — one SvelteKit/TypeScript application on Railway:** server-rendered public pages, admin form actions and JSON read endpoints share one deployable service; GitHub is the source host.
- **Recommended — Node adapter with PostgreSQL:** use `@sveltejs/adapter-node`, Railway PostgreSQL and one-shot Railway cron jobs. No separate backend, Redis, queue, React app or always-on worker is needed at approximately 100 videos.
- **Recommended — thin public API boundary:** typed catalog services serve SSR directly and equivalent versioned JSON endpoints for search, routine details and daily selection. Browser components never query the database. A later `adapter-static` Capacitor shell can reuse the components and hosted JSON contracts; admin mutations remain web-only form actions.
- **Decided — browser-local visitor state:** versioned preferences, favourites and recommendation history use local storage behind a small storage adapter with an in-memory fallback. YouTube playback goes directly from the browser to the official player.

```text
Visitor ── SSR / JSON ── SvelteKit ── PostgreSQL
   │                       ▲            ▲
   │                       │            └── admin form actions + database sessions
   │                  Railway cron ── YouTube Data API ── validated drafts
   └── official YouTube player

Future Capacitor static shell ── hosted public JSON only
```

## Stack and tooling

| Choice | Status and reason |
|---|---|
| Node.js 24 LTS, npm and committed lockfile | **Decided (D22, D33, D34, A15):** `.nvmrc` and `.node-version` contain `24`, `engines.node` is `>=24 <25`, and CI reads `node-version-file`. Staging and production build one project-specific multi-stage Dockerfile at the repository root, and Railway's builder for this service is the Dockerfile builder, not Railpack. All image stages use a Node 24 base matching the pin; patch differences between local, CI, the image and the previous runtime are allowed, but the base must not follow `latest` or another major. A Node upgrade changes both pin files, `engines`, `@types/node`, the image base and the lockfile together. |
| `@types/node` 24.x | **Decided (D23):** types track the Node 24 runtime line, not the former Node 22 line; refresh the lockfile with the upgrade and keep type-check and build green. |
| SvelteKit, TypeScript, Node adapter | **Decided:** approved stack; the Node adapter is Railway's documented SSR target. Build with `npm run build`, start with `npm run start` (`node build`). |
| Production image | **Decided (D33-D36, A22):** one project-specific multi-stage Dockerfile at the repository root, tailored to this SvelteKit/`adapter-node` build rather than adapted from a generic example. Builder: Node 24 base, `npm ci` with devDependencies and `npm run build`. A separate production-dependencies stage receives `package.json` and `package-lock.json`, runs `npm ci --omit=dev --ignore-scripts`, and passes only `node_modules` forward, so the lockfile never enters the final layer. Runtime: copies only `build/` (`build/index.js`, `build/client`, `build/migrate.js`, `build/revision.js`, `build/drizzle`), production `node_modules` and `package.json`; runs as the non-root `node` user with `NODE_ENV=production`, takes `PORT` and secrets from the platform, and starts with `npm run start` (`node build`). |
| Development build, production runtime and migrations | **Decided (D17, D21, D33-D36, A18):** the builder's `npm ci` includes devDependencies and runs the package `prepare` hook (`scripts/prepare-migrations.mjs`) before `npm run build`; the runtime install uses `--ignore-scripts` and relies on the already-built `build/drizzle` and compiled entrypoints. The build emits a compiled migration entrypoint and copies `drizzle/` into the runtime artifact; `npm run db:migrate` runs that entrypoint with production dependencies only and must not need `tsx`, `vite`, `drizzle-kit` or another devDependency. |
| Structured logger seam | **Decided (D27):** one small structured JSON logger used by startup, pool, migration and job code; delivery is non-blocking and must not hold a public request open. Sentry exception capture and alerting remain with #3 or later. |
| PostgreSQL 18, Drizzle ORM and checked-in Drizzle migrations | **Recommended:** Railway supports the major version; Drizzle provides typed SQL without hiding required constraints. Pin PostgreSQL 18 in Compose, CI and Railway. |
| Zod at API, form, YouTube and local-storage boundaries | **Recommended:** one schema-validation tool for all untrusted input; types alone are insufficient. |
| Better Auth email/password with Drizzle database sessions | **Recommended:** documented SvelteKit integration, revocable sessions and database rate limits; disable public registration and self-service reset. |
| Native Svelte/HTML forms and scoped CSS | **Recommended:** smallest accessible UI layer; no Tailwind, component library or global state library. Add a web manifest/icons, but no offline service worker. |
| Vitest, Playwright and axe-core | **Recommended:** colocated unit/integration tests, real-browser acceptance and automated accessibility checks. |
| Prettier, ESLint, typescript-eslint, eslint-plugin-svelte and svelte-check | **Recommended:** standard formatting, lint and type safety; preserve the starter's existing `npm run check`. |
| Root Makefile | **Recommended:** thin convenience targets for local setup and common commands; npm scripts remain canonical so CI/Railway behavior cannot drift and Make is not a production dependency. |

## Data model

**Recommended:** the relational model below keeps identity and editorial integrity in PostgreSQL because imports and admins can write concurrently.

| Entity | Important fields and integrity |
|---|---|
| `Channel` | UUID, unique YouTube channel ID, display name, enabled/disabled state, sync cursor, timestamps and version. Disabled channels are retained, never hard-deleted. |
| `Routine` | UUID, unique YouTube video ID, channel FK, source/editorial titles, source description, positive duration in seconds when known, thumbnail URL, draft/published/unpublished status, available/unavailable source status, clear/uncertain classification, general-daily flag, review metadata, source-check time and integer version. Unique source identity is retained so removed IDs cannot be reused. |
| `Tag` / `RoutineTag` / `ChannelDefaultTag` | Tag kind, name, Unicode-normalised case-insensitive name, slug and nullable parent FK; composite unique join keys prevent duplicate assignments. `RoutineTag` FKs restrict in-use deletion; channel defaults prefill drafts only. |
| Auth tables | Better Auth users, accounts and database sessions, plus an admin profile with disabled state. Normalised email is unique; public signup is disabled. |
| `AuditEvent` | Admin FK, action, entity, timestamp and safe before/after metadata. Written in the same transaction as admin mutations; secrets and visitor-local data are excluded. |
| `ImportRun` / `ImportIssue` | Run status, channel, timestamps, bounded error summary and source item identifier so operators can inspect malformed or failed imports. |

PostgreSQL constraints enforce required FKs, unique source IDs/normalised names, positive published duration and valid publication/review combinations. A database trigger rejects body-tag self-parenting and cycles; a recursive descendant query supports filters. `RoutineTag` queries use `EXISTS` to avoid duplicate results. Optimistic updates must match both UUID and `version`, returning a conflict on stale edits.

Indexes cover unique YouTube IDs, channel FK, tag joins, parent tags, normalised email, session expiry and a partial published/available discovery index. At this scale, parameterised case-insensitive title/channel substring scans are sufficient; add trigram indexes only after measured growth. Results use keyset pagination ordered by case-insensitive title then UUID, with **24 items per page (Recommended)**. Duration ranges are versioned configuration validated at startup as ordered, non-overlapping, lower-inclusive/upper-exclusive ranges; the V1 production values are recorded in **Duration ranges (Decided — operator approval, 2026-12-05)** below.

**Duration ranges (Decided — operator approval, 2026-12-05):** the V1 production configuration is this ordered, contiguous, non-overlapping table on `[0, ∞)`, with lower-inclusive and upper-exclusive bounds:

| id | lower inclusive | upper exclusive | label |
|---|---|---|---|
| `under-10` | 0 | 600 | `Under 10 min (0:00–9:59)` |
| `10-20` | 600 | 1200 | `10–20 min (10:00–19:59)` |
| `20-30` | 1200 | 1800 | `20–30 min (20:00–29:59)` |
| `30-45` | 1800 | 2700 | `30–45 min (30:00–44:59)` |
| `45-60` | 2700 | 3600 | `45–60 min (45:00–59:59)` |
| `60-plus` | 3600 | none | `60+ min (60:00 and over)` |

A routine exactly on a shared boundary belongs only to the range beginning at that boundary. The initial distribution report found the 26 imported published seed routines at 601–626 seconds (10:01–10:26) apart from the existing 754-second (12:34) published fixture, and all of them fall in the 10–20 min range. The added synthetic boundary fixtures are acceptance data, not part of the audited import distribution. Re-audit these ranges when the real initial catalog is imported.

**Decided (D26, A19):** commit the regenerated `drizzle/meta/0000_snapshot.json` for the existing `0000_initial` journal entry so Drizzle's metadata describes the schema that is already applied. This is metadata only: it must not alter the applied SQL migration, and a real `drizzle-kit generate` diff becomes a separate approved change. CI runs a schema/metadata sync check that fails when the snapshot and schema drift.

**Decided (D29):** the synthetic seed is idempotent for local and test use, and `npm run db:seed` refuses to run unless `NODE_ENV` is `development` or `test`. The guard applies at both the CLI and the seed function, exits non-zero before connecting, and has no production override in V1.

## Key flows

1. **Discover and play:** Validate a trimmed query of at most **200 characters (Recommended)** and bounded URL facets. Discovery queries only published/available routines, combining OR within facets and AND across facets; body filters resolve descendants. Detail lookup permits a published/source-unavailable routine only for its unavailable page; drafts and unpublished routines return not-found. A routine URL uses its stable UUID and shows editorial data before a click-to-play privacy-enhanced YouTube player. Player API errors and load timeouts expose retry and source-link actions. Database failure returns a retryable error without touching local state.
2. **Daily recommendation:** The daily endpoint returns the deterministic ordered list of every eligible routine with full details. The browser validates local state and keys the current selection by local date plus canonical preferences. If absent or stale, it selects the first candidate outside the **30-entry recent-history window (Recommended)**, reusing the first candidate when none remains, so exactly one routine is displayed. An on-demand alternative refetches and excludes the current ID, preferring a candidate outside the history, then replaces the stored selection; a single candidate stays and announces that no different match exists. Empty and one-result cases remain explicit, a no-match result clears the selection and offers Adjust preferences, and history stays browser-local and is never transmitted. Favourites retain routine ID/title/channel snapshots so removed entries remain identifiable.
3. **Import and review:** A Railway cron invokes `npm run jobs:sync` every **6 hours (Recommended)**; admins can run the same job manually. A PostgreSQL advisory lock prevents overlap. Page through allowlisted channel uploads, validate responses, classify clear/uncertain routines and transactionally upsert drafts without changing editorial overrides. A successful per-video refresh may change source availability; a failed run changes no availability. Admins preview, correct and publish with optimistic concurrency.
4. **Failure and recovery:** YouTube quota/network failures create an import issue and bounded retry logs while public catalog reads continue. A confirmed missing/private/non-embeddable source hides the routine from discovery but retains its published URL state; confirmed recovery restores eligibility. Logging/metrics transports are non-blocking. Local-storage failure switches to memory and discloses non-persistence.

## Environments

**Local (Recommended):** install Node 24 LTS, Docker and Make, then run `make setup` followed by `make dev`. Setup performs `npm ci`, starts PostgreSQL with `docker compose up -d db`, migrates and seeds. The app runs at `http://localhost:5173`; seed data is synthetic and includes a local-only admin. `npm run admin:create` interactively bootstraps an admin without passwords in shell history.

The root Makefile provides this command interface; each target delegates to the canonical npm/Docker commands without embedding separate build or test logic.

| Target | Behavior |
|---|---|
| `make setup` | Install locked dependencies, start the local database, migrate and seed |
| `make dev` | Start the development server |
| `make build` | Build the production application |
| `make start` | Start the existing production build |
| `make prod` | Build, then run the production build with local development configuration |
| `make test` | Run unit, integration and browser tests against the disposable test database |
| `make test-unit` / `make test-integration` / `make test-e2e` | Run one test level |
| `make verify` | Run the same aggregate verification used by CI |
| `make format` / `make lint` / `make typecheck` | Format or run the selected static check |
| `make db-start` / `make db-stop` / `make db-migrate` / `make db-seed` | Manage the local database |
| `make sync` | Run the YouTube sync job locally |
| `make help` | List supported targets |

Direct npm equivalents remain available for contributors without Make. `make prod` and `npm run build && npm run start` exercise the production build with local development configuration; they do not validate production-only settings. The deployed image path is exercised by `production-smoke` and staging.

**CI:** GitHub Actions reads the Node 24 pin file, uses PostgreSQL 18, installs the lockfile with `npm ci` including devDependencies, runs migrations and disposable fixture data, and separately builds and runs the exact production image with explicit valid configuration; `verify` and `e2e` remain source-based (D25, D37). **Staging:** one Railway web service/PostgreSQL environment, built by the root Dockerfile through Railway's Docker builder (not Railpack), tracks `feature/freeflow-v1` and provides the deployable acceptance URL for ticket slices. **Production:** a separate Railway environment builds `main` only after the approved feature release through the same Dockerfile. The staging service must track `feature/freeflow-v1`; building `main` before release is a source-branch error, not an application failure (D32, A21).

The image contract is the same for staging and production (D33-D36): the builder stage uses the Node 24 base, installs with devDependencies and runs `npm run build`; a separate production-dependencies stage supplies `node_modules` from `npm ci --omit=dev --ignore-scripts`; the runtime stage runs as non-root `node` with `NODE_ENV=production`, takes `PORT` and secrets from Railway, and starts with `npm run start`. A pre-deploy `npm run db:migrate` runs before start from `build/drizzle` and aborts the release before traffic switches on failure. The final image contains only the runtime allowlist; `.dockerignore` trims the build context and does not define image contents (D35).

Ignored `.env.local` holds local configuration. Railway manages the staging and production variables below; staging and production use separate databases, auth secrets and YouTube quota projects. Test fixtures contain no real personal data.

**Environment matrix (Decided — D19, D24):**

| Variable | Local | Staging and production | Required | Secret | Default / notes |
|---|---|---|---|---|---|
| `NODE_ENV` | `development`; tests use `test` | `production` | Staging/production | No | `development` locally. Railway sets `production`; tests pass `test`. |
| `DATABASE_URL` | Local Docker default | Explicit non-localhost URL | Staging/production | Yes, server-only | May fall back to the local default only when `NODE_ENV=development`; tests pass explicit URLs. A missing, blank or localhost URL in staging/production stops startup. |
| `DATABASE_SSL` | `disable` | Explicit `disable` or `require` | Staging/production | No, server-only | `require` is mandatory when the connection leaves Railway private networking; `disable` is allowed there only with documented network isolation. Certificate verification stays enabled and `rejectUnauthorized: false` is never permitted (A17). |
| `ORIGIN` | `http://localhost:5173` | Absolute `https://` URL matching the public host | Staging/production | No, server-only | Single canonical origin for adapter-node, Better Auth base URL, CSRF/origin checks, absolute links and secure cookies. `APP_ORIGIN` is retired (D18). |
| `PROTOCOL_HEADER`, `HOST_HEADER`, `ADDRESS_HEADER`, `XFF_DEPTH` | Unset | `x-forwarded-proto`, `x-forwarded-host`, `x-forwarded-for`, `1` | Railway | No, server-only | Trusted-proxy configuration; only these documented headers are honoured behind Railway's edge, subject to A14. |
| `BETTER_AUTH_SECRET` | Optional until auth lands | Optional now; required when auth lands (#4) | Not by current web entrypoint | Yes, server-only | The single config module enforces it when the auth entrypoint lands. |
| `YOUTUBE_API_KEY` | Optional until sync is used | Required by `jobs:sync` | Sync job only | Yes, server-only | Not required by public web startup. |
| `YOUTUBE_API_BASE_URL` | Unset | Unset | No | No, server-only | Optional sync-only override; defaults to the official `https://www.googleapis.com/youtube/v3`. Non-production may point it at a local fixture server, while production rejects a non-official base (D19). |
| `SENTRY_DSN` | Unset | Optional | No | Yes, server-only | Error capture remains with #3 or later. |
| `PORT` | `5173` in dev; adapter default otherwise | Platform-provided | No | No | Adapter-node's default applies when unset. |
| Pool and timeouts | Defaults | Defaults | No | No | `max=10` connections per process/role, `connectionTimeoutMillis=5000`, `idleTimeoutMillis=30000` and a role-specific `application_name`; initial operational values tuneable from Railway metrics (A16). One-shot CLIs may use `allowExitOnIdle`. |

No secret is ever `PUBLIC_` or exposed to browser code. Startup validation names an invalid setting but never prints its value (D19). The seed command refuses to run outside `development` and `test` (D29).

## Delivery

**Decided:** delivery uses GitHub and Railway. **Recommended:** staging tracks `feature/freeflow-v1` and production tracks `main`, so every tracer slice has a public acceptance target without releasing unfinished V1 scope. Both deploy the same project-specific Docker image. The staging service must build `feature/freeflow-v1`; production builds `main` only after the approved feature release (D32, D33). The earlier live deploy failure on `main` was a source-branch and configuration error, not evidence about the build contract (A21).

Ticket branches target `feature/freeflow-v1`; the completed feature later merges to `main`. Required GitHub checks are exactly **`verify`**, **`e2e`** and **`production-smoke`** on pull requests and `main`. Merging a ticket deploys staging; merging the release to `main` deploys production.

CI workflows pin every action to a full commit SHA with a version comment, default to `permissions: contents: read`, grant only required per-job scopes, set `timeout-minutes`, cancel superseded pull-request runs but not `main`, set `persist-credentials: false` on checkout, and never expose secrets to untrusted pull-request jobs (D28).

**Build and start contract (Decided — D17, D21, D33-D36, A18):** staging and production build one project-specific multi-stage Dockerfile at the repository root, and Railway's builder for this service is the Dockerfile builder rather than Railpack (D33, A22). The builder stage uses the Node 24 base matching the pin, runs `npm ci` from the committed lockfile including devDependencies, and runs `npm run build`; that install also runs the package `prepare` hook (`scripts/prepare-migrations.mjs`), and the build emits `build/index.js`, `build/client`, `build/migrate.js`, `build/revision.js` and `build/drizzle`. A separate production-dependencies stage receives `package.json` and `package-lock.json`, runs `npm ci --omit=dev --ignore-scripts`, and passes only production `node_modules` forward; the lockfile never enters the final layer. The runtime stage copies only `build/`, production `node_modules` and `package.json` from those stages, runs as the non-root `node` user with `NODE_ENV=production`, takes `PORT` and secrets from the platform, and starts with `npm run start` (`node build`). `npm run db:migrate` runs before start through a Railway pre-deploy command or equivalent entrypoint with production dependencies only; migrations resolve `build/drizzle` from the migration module's own URL, never `process.cwd()`, and fail non-zero when the folder or expected revision is missing. A failed pre-deploy migration aborts the release before traffic switches while the previous release continues serving. The runtime must not require a dev-only tool; re-enabling lifecycle scripts or adding a runtime build step requires a new decision (D36).

**Build context and image contents (Decided — D35):** `.dockerignore` excludes only paths the builder does not need — `.git/`, `docs/`, `.opencode/`, `AGENTS.md`, `README.md`, `.github/`, `.svelte-kit/`, `test-results/`, `playwright-report/`, `.env.example` and local env files — and keeps `src/`, `tests/` when the build references them, all build configs (`svelte.config.js`, `vite.config.ts`, `tsconfig*.json`, ESLint and Prettier configs), `scripts/`, `static/`, `drizzle/`, `package.json` and `package-lock.json` in the builder context. The runtime copy allowlist, not `.dockerignore`, enforces what enters the final image: `build/` including `build/client`, `build/migrate.js`, `build/revision.js` and `build/drizzle`, production `node_modules`, and `package.json`. `package-lock.json`, `compose.yaml`, `docker/`, devDependencies, source, tests, documentation and tooling configs are absent by allowlist; the top-level `drizzle/` is build input only. Acceptance proves `.git` absence from the image rather than assuming the checkout layout (A25).

**Readiness gate contract (for #3):** `/health/live` checks the process; `/health/ready` checks database connectivity and that the applied migration revision is greater than or equal to the build's expected revision. A database ahead of the build is allowed because expand/contract migrations keep the previous release compatible and rollback must not be blocked; readiness returns 503 only when the database is unreachable or behind. The pre-flight supplies the module-relative revision helper and its tests; #3 owns the route, the Railway health gate and security headers (D21, D30).

Migrations use expand/contract steps compatible with the previous application version. Roll back by redeploying the prior Railway release; destructive migrations require a fresh backup and separate follow-up release. Every deployment records its source branch and commit SHA in Railway deployment metadata, and the operator verifies both before accepting it; a deployment whose revision cannot be identified is not acceptable (D32, A20). If Railway does not expose that metadata, #3 adds a non-secret build identifier rather than the pre-flight absorbing it.

**Final image release gate (Decided — D38, D39):** one new final ticket follows #3, depends on #3's deployable health gate and rollback runbook, and is not absorbed into #3. It owns the Dockerfile, `.dockerignore`, the builder switch and its evidence, the image-content assertions, the image path of `production-smoke` and the deployment documentation of the image contract; #3 keeps the staging deploy, health gate and runbook. It does not gate earlier staging deploys, but the final `main` release is blocked until staging image evidence exists: the staging health check, the image-based `production-smoke` result and recorded image-content evidence. The deployment records its source branch and commit SHA, and the ticket records which builder produced the image (D32, A22). Auth, the `/health/ready` route, security headers, alerts, backups, PITR, the restore drill, `jobs:sync` and schema changes stay out of this ticket (D39).

## Testing strategy

**Recommended:** use the smallest suite that covers pure rules, real database integrity, normal browser entry points and the exact production image path.

- **Unit (Vitest):** query/facet canonicalisation, duration boundaries, rule-based tagging, deterministic daily selection, local-state migrations and validation.
- **Integration (Vitest + real PostgreSQL 18):** migrations, uniqueness/check/trigger constraints, descendant filters, idempotent imports, optimistic locking, source-state transitions, auth revocation and audit transactions. YouTube uses sanitised recorded fixtures and an injected HTTP boundary, never live quota in CI.
- **Production smoke (CI `production-smoke`):** build the exact multi-stage Docker image from the committed lockfile; start a disposable PostgreSQL 18 service; run `npm run db:migrate` with explicit valid `DATABASE_URL` and `ORIGIN`; start the container; check `/health/live`; then assert the applied revision from `build/revision.js` equals the build's expected revision. It also asserts image contents: `build/index.js`, `build/client`, `build/migrate.js`, `build/revision.js`, `build/drizzle/meta/_journal.json`, `package.json` and production dependency markers such as `node_modules/pg` are present, while `src`, `tests`, `docs`, `.opencode`, `.git`, `AGENTS.md`, `README.md`, `Makefile`, `.github`, `.svelte-kit`, `compose.yaml`, `docker`, `.env.example`, `package-lock.json`, top-level `drizzle`, and Vite, TypeScript, Drizzle Kit and `tsx` markers are absent. It fails if migrations depend on the working directory or the runtime needs a development-only tool. `verify` and `e2e` remain source-based and unchanged; once #3 adds `/health/ready`, its integration test repeats the revision assertion through the route (D25, D37).
- **Pre-flight coverage:** unit/integration tests cover config validation (missing, blank or localhost database URL; invalid `ORIGIN`; named setting without its value), trusted proxy headers deriving origin and client address, pool limits/timeouts and explicit TLS verification, the migration resolver and revision comparison, seed-guard refusal under a production-like environment, and logger redaction.
- **Browser (Playwright):** public search/filter/share, daily and local-storage failures, favourites, admin review/publish and unavailable playback through normal entry points. Run Chromium, Firefox and WebKit; axe checks product-owned UI. Real iOS Safari/Android Chrome and real YouTube playback receive a pre-release smoke test.
- **Every ticket:** write and run its narrow failing tests before implementation, then add no unrelated scope. Every browser-visible ticket includes accessibility and the relevant failure state; regressions in earlier slices block completion.

Commands:

```sh
npm run verify             # starter check, format:check, lint, typecheck, unit, integration, build
npm run test:e2e           # built app plus migrated disposable test database
npm run format             # write formatting
npm run test:unit -- <test-file>
npm run test:integration -- <test-file>
npm run test:e2e -- <test-file>
```

The three narrow commands are the RED commands for their respective test levels. CI runs `npm run verify` as `verify` and `npm run test:e2e` as `e2e`; the `production-smoke` job builds the exact Docker image from the committed lockfile and runs the migrate, start, liveness, revision and image-content assertions against it. `verify` and `e2e` remain source-based and unchanged (D37).

## Security

- **Recommended session policy:** database-backed **12-hour absolute sessions**, no sliding refresh or cookie cache; secure, HttpOnly, SameSite=Lax cookies. Verify session and admin-enabled state on every admin request; logout, password change or disabling revokes sessions immediately.
- **Recommended abuse limits:** database-backed limit of **5 failed sign-ins per 15 minutes per account/IP pair**, generic login errors. The client address comes only from Railway's documented trusted proxy headers (`x-forwarded-for`, `XFF_DEPTH=1`), ignoring client-supplied forwarded values; A14 must be re-verified against a real staging request before client-IP rate limits depend on it. Public reads use bounded queries/pages; mutations require origin validation and CSRF protection.
- **Decided (D18, D19):** one canonical `ORIGIN` drives the derived public origin, CSRF/origin checks, absolute links and secure-cookie policy; staging and production require an absolute `https://` URL matching the public host. A single Zod-validated config module loads at the start of every entrypoint and stops the process before it listens, migrates or seeds on a missing, blank or invalid required value, naming the setting but never its value. Adapter-node trusts only `x-forwarded-proto`, `x-forwarded-host` and `x-forwarded-for` with `XFF_DEPTH=1`.
- **Decided (D20, A17):** database TLS is explicit through `DATABASE_SSL`, stated in staging and production. Certificate verification stays enabled, `rejectUnauthorized: false` is forbidden, and the bounded pool and readiness query share one configuration.
- Validate all external/form/local data with Zod, parameterise SQL and rely on Svelte escaping for untrusted metadata. Use a CSP allowing only required YouTube frame/media/image origins, HSTS in production, `nosniff`, restrictive frame ancestors/referrer/permissions policies and adapter body-size limits.
- Better Auth password hashing and cryptographic session generation remain library-owned. Secrets live only in Railway managed variables, dependency lockfiles and reviewed updates; they never enter source control, logs, error messages or public browser data. Log audit login/security events; admin recovery is operator-only.
- Visitors can clear all product local keys. **Recommended retention:** purge audit events after **90 days**; retain admin accounts until disabled, then delete or anonymise their identifiers with that purge cycle. Operators handle verified admin export/deletion requests; document actual Railway/Sentry log retention in the launch runbook.

## Operations

**Recommended:** emit structured JSON logs with timestamp, level, event, role, request or run ID and a sanitised error name and message. Logs never contain `DATABASE_URL`, secrets, SQL parameters, visitor preferences or favourites, or admin-entered content; delivery is non-blocking and never holds a public request open. The pre-flight supplies this logger seam (D27); Sentry capture, alert routing and the `/health/ready` route remain with #3 or later (D30).

Track import success/failure, source-unavailable counts, request failures and latency without recording visitor preferences or favourites. Readiness returns 200 when the database is reachable and the applied migration revision is at least the build's expected revision, and 503 only when the database is unreachable or behind; a database ahead of the build is allowed so rollback is not blocked. Every deployment records its source branch and commit SHA, and rollback redeploys the prior recorded release. When #3 lands, alert on failed syncs, readiness failures, elevated server errors and backup failures with non-blocking delivery. The `jobs:sync` cron, auth and secure-cookie/rate-limit work also remain #3 or later.

Backups and restore testing remain a later slice; the approved target contract is:

Enable Railway **point-in-time recovery (PITR)** and **daily/weekly volume backups** (24-hour/7-day schedules with 6-day/27-day retention), plus a manual pre-migration backup. Confirm the selected Railway plan includes these features; otherwise configure an equivalent restore-tested backup before launch. Before launch, restore PITR to a new sibling PostgreSQL service and verify migrations, routine/tag counts and admin access; also rehearse the same-environment volume-restore flow on staging. Repeat after material recovery changes. No numerical RPO/RTO or availability SLA is claimed. Record that Railway project/account loss requires a future independent backup layer.

## Risks and spikes

- **Image contents and build/runtime parity:** the multi-stage Dockerfile must keep exactly `build/`, production `node_modules` and `package.json` in the final layer, with no source, docs, tooling, devDependencies or lockfile. The builder's `npm ci` runs the `prepare` hook and produces `build/drizzle`; the runtime install uses `--ignore-scripts` and must not silently diverge from that artifact. `production-smoke` builds and runs the exact image, and its presence/absence assertions are the guard. If the builder needs a path that `.dockerignore` wrongly excluded, fix the context rather than copying source into the runtime; if the compiled runtime reads a path outside `build/`, emit that artifact under `build/` rather than copying source into the image (D35-D37, A23).
- **Node base variant and native modules:** the chosen Node 24 base variant plus `npm ci --omit=dev --ignore-scripts` must run the lockfile without native compilation beyond packages already prebuilt for it. Check native modules on the chosen variant; if a native module is added later, revisit the builder and runtime base variants together (D34, A24).
- **Railway builder selection:** confirm Railway detects the root Dockerfile and switches away from Railpack; otherwise select the Dockerfile builder explicitly and record the builder from deployment evidence, adding a non-secret image build marker if it cannot be identified (D33, A22).
- **Wrong source branch:** staging must build `feature/freeflow-v1`; production builds `main` only after the approved release. Record and verify the branch and commit SHA on every deployment, and reject a deploy whose revision cannot be identified (D32, A20, A21).
- **Proxy-hop assumption A14:** confirm with a real staging request that Railway presents one trusted hop and that `XFF_DEPTH=1` yields the correct client address before client-IP rate limits depend on it. If the topology differs, change the proxy configuration and tests together.
- **YouTube semantics and quota:** the sync job resolves each allowlisted channel's uploads-playlist, pages its items, then batches the referenced videos through the videos endpoint before validating each item in its own transaction. Sanitised recorded fixtures cover private, deleted, live/upcoming and non-embeddable videos; the HTTP client is injected so CI never spends live quota. Ticket 10 owns source-availability lifecycle changes; this import leaves source availability unchanged on refresh. `YOUTUBE_API_BASE_URL` is an optional, server-only sync setting with the official default and a non-production fixture override, and the YouTube API key is server-only. Confirm the quota budget before depending on per-video availability checks in ticket 10.
- **Auth integration:** in the tracer/auth slice verify Better Auth's current SvelteKit/Drizzle transaction support, disabled-user revocation, secure cookies and Railway proxy/IP handling; do not build custom cryptography.
- **Player and installability:** verify click-to-play error events, privacy-enhanced playback, manifest installation and keyboard/touch behavior on target browsers. Browser iframe limitations must not remove the source-link fallback.
- **Duration metadata:** audit initial drafts and approve exact ranges before the duration-filter ticket; fixture ranges must use the same boundary semantics.
- **Capacitor later:** prove the versioned public JSON contracts and CORS/origin policy during a later static-shell spike; do not point a native wrapper at SSR routes or enable broad CORS now.

## Definition of done

A ticket is done when its acceptance criteria pass through the normal staging entry point, targeted RED tests now pass, `verify`, `e2e` and `production-smoke` pass on its merge commit, and no earlier slice regresses. Data changes include migrated integration coverage; browser changes include keyboard/responsive/axe checks; admin changes include authorisation and audit coverage. Documentation and operational runbooks change with behavior. Final production release additionally requires real-player/device smoke tests, successful Railway health checks, configured alerts/backups and a recorded restore drill. Before that release, the final image ticket (D38) must be complete and last: its staging deployment supplies the staging health check, the image-based `production-smoke` result and recorded image-content evidence; earlier staging deployments are not gated by it. That ticket records the source branch, commit SHA and which builder produced the image, and its acceptance proves the runtime image contains only the allowlist and passes the image-content assertions (D37-D39).
