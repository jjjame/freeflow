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
| Node.js 24 LTS, npm and committed lockfile | **Recommended:** supported LTS baseline satisfying the repository's Node 22.13+ minimum; pin the same major locally, in CI and Railway. |
| SvelteKit, TypeScript, Node adapter | **Decided:** approved stack; the Node adapter is Railway's documented SSR target. Build with `npm run build`, start with `npm run start` (`node build`). |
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

Indexes cover unique YouTube IDs, channel FK, tag joins, parent tags, normalised email, session expiry and a partial published/available discovery index. At this scale, parameterised case-insensitive title/channel substring scans are sufficient; add trigram indexes only after measured growth. Results use keyset pagination ordered by case-insensitive title then UUID, with **24 items per page (Recommended)**. Duration ranges are versioned configuration validated at startup as ordered, non-overlapping, lower-inclusive/upper-exclusive ranges; production values still await the catalog audit.

## Key flows

1. **Discover and play:** Validate a trimmed query of at most **200 characters (Recommended)** and bounded URL facets. Discovery queries only published/available routines, combining OR within facets and AND across facets; body filters resolve descendants. Detail lookup permits a published/source-unavailable routine only for its unavailable page; drafts and unpublished routines return not-found. A routine URL uses its stable UUID and shows editorial data before a click-to-play privacy-enhanced YouTube player. Player API errors and load timeouts expose retry and source-link actions. Database failure returns a retryable error without touching local state.
2. **Daily recommendation:** The browser validates local state and keys the current selection by local date plus canonical preferences. If absent or stale, the daily endpoint selects from eligible routines using that deterministic key, excluding IDs in the **30-entry recent-history window (Recommended)** until no unshown candidate remains. An alternative excludes the current ID and replaces the stored selection. Empty and one-result cases remain explicit. Favourites retain routine ID/title/channel snapshots so removed entries remain identifiable.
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
| `make prod` | Build, then start the production application locally |
| `make test` | Run unit, integration and browser tests against the disposable test database |
| `make test-unit` / `make test-integration` / `make test-e2e` | Run one test level |
| `make verify` | Run the same aggregate verification used by CI |
| `make format` / `make lint` / `make typecheck` | Format or run the selected static check |
| `make db-start` / `make db-stop` / `make db-migrate` / `make db-seed` | Manage the local database |
| `make sync` | Run the YouTube sync job locally |
| `make help` | List supported targets |

Direct npm equivalents remain available for contributors without Make. Production-like acceptance can use `make prod` or `npm run build && npm run start`.

**CI:** GitHub Actions uses Node 24, PostgreSQL 18, `npm ci`, migrations and disposable fixture data. **Staging:** one Railway web service/PostgreSQL environment tracks `feature/freeflow-v1`, providing the deployable acceptance URL for ticket slices. **Production:** a separate Railway environment tracks `main`.

Ignored `.env.local` holds local configuration. Railway manages `DATABASE_URL`, `YOUTUBE_API_KEY`, `BETTER_AUTH_SECRET`, `APP_ORIGIN` and `SENTRY_DSN`; YouTube/auth secrets are server-only, never `PUBLIC_`. Staging and production use separate databases, auth secrets and YouTube quota projects. Test fixtures contain no real personal data.

## Delivery

**Decided:** delivery uses GitHub and Railway. **Recommended:** staging tracks the feature branch and production tracks `main`, so every tracer slice has a public acceptance target without releasing unfinished V1 scope.

Ticket branches target `feature/freeflow-v1`; the completed feature later merges to `main`. Required GitHub checks are exactly **`verify`** and **`e2e`** on pull requests and merge commits. Merging a ticket deploys staging; merging the release to `main` deploys production.

Railway runs `npm ci` and `npm run build`, then `npm run db:migrate` as a bounded pre-deploy command; failure aborts deployment. `npm run start` must pass `/health/ready` before Railway switches traffic. `/health/live` checks the process and `/health/ready` checks database connectivity and migration revision. Migrations use expand/contract steps compatible with the previous application version. Roll back by redeploying the prior Railway release; destructive migrations require a fresh backup and separate follow-up release.

## Testing strategy

**Recommended:** use the smallest three-level suite that covers pure rules, real database integrity and normal browser entry points.

- **Unit (Vitest):** query/facet canonicalisation, duration boundaries, rule-based tagging, deterministic daily selection, local-state migrations and validation.
- **Integration (Vitest + real PostgreSQL 18):** migrations, uniqueness/check/trigger constraints, descendant filters, idempotent imports, optimistic locking, source-state transitions, auth revocation and audit transactions. YouTube uses sanitised recorded fixtures and an injected HTTP boundary, never live quota in CI.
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

The three narrow commands are the RED commands for their respective test levels. CI runs `npm run verify` as `verify` and `npm run test:e2e` as `e2e`.

## Security

- **Recommended session policy:** database-backed **12-hour absolute sessions**, no sliding refresh or cookie cache; secure, HttpOnly, SameSite=Lax cookies. Verify session and admin-enabled state on every admin request; logout, password change or disabling revokes sessions immediately.
- **Recommended abuse limits:** database-backed limit of **5 failed sign-ins per 15 minutes per account/IP pair**, generic login errors and trusted Railway proxy-header configuration. Public reads use bounded queries/pages; mutations require origin validation and CSRF protection.
- Validate all external/form/local data with Zod, parameterise SQL and rely on Svelte escaping for untrusted metadata. Use a CSP allowing only required YouTube frame/media/image origins, HSTS in production, `nosniff`, restrictive frame ancestors/referrer/permissions policies and adapter body-size limits.
- Better Auth password hashing and cryptographic session generation remain library-owned. Secrets use Railway variables, dependency lockfiles and reviewed updates; audit login/security events. Admin recovery is operator-only.
- Visitors can clear all product local keys. **Recommended retention:** purge audit events after **90 days**; retain admin accounts until disabled, then delete or anonymise their identifiers with that purge cycle. Operators handle verified admin export/deletion requests; document actual Railway/Sentry log retention in the launch runbook.

## Operations

**Recommended:** emit structured JSON with request/run IDs to Railway logs; use Sentry for sanitised server/admin exceptions and Railway metrics for latency, errors, CPU/memory and database health. Track import success/failure, source-unavailable counts, request failures and latency without recording visitor preferences or favourites. Alert on failed syncs, readiness failures, elevated server errors and backup failures; secondary delivery is non-blocking.

Enable Railway **point-in-time recovery (PITR)** and **daily/weekly volume backups** (24-hour/7-day schedules with 6-day/27-day retention), plus a manual pre-migration backup. Confirm the selected Railway plan includes these features; otherwise configure an equivalent restore-tested backup before launch. Before launch, restore PITR to a new sibling PostgreSQL service and verify migrations, routine/tag counts and admin access; also rehearse the same-environment volume-restore flow on staging. Repeat after material recovery changes. No numerical RPO/RTO or availability SLA is claimed. Record that Railway project/account loss requires a future independent backup layer.

## Risks and spikes

- **YouTube semantics and quota:** before import implementation, spike the uploads-playlist/videos flow against one real channel and fixtures for private, deleted, live/upcoming and non-embeddable videos. Confirm quota budget and that only successful per-video checks change availability.
- **Auth integration:** in the tracer/auth slice verify Better Auth's current SvelteKit/Drizzle transaction support, disabled-user revocation, secure cookies and Railway proxy/IP handling; do not build custom cryptography.
- **Player and installability:** verify click-to-play error events, privacy-enhanced playback, manifest installation and keyboard/touch behavior on target browsers. Browser iframe limitations must not remove the source-link fallback.
- **Duration metadata:** audit initial drafts and approve exact ranges before the duration-filter ticket; fixture ranges must use the same boundary semantics.
- **Capacitor later:** prove the versioned public JSON contracts and CORS/origin policy during a later static-shell spike; do not point a native wrapper at SSR routes or enable broad CORS now.

## Definition of done

A ticket is done when its acceptance criteria pass through the normal staging entry point, targeted RED tests now pass, `verify` and `e2e` pass on its merge commit, and no earlier slice regresses. Data changes include migrated integration coverage; browser changes include keyboard/responsive/axe checks; admin changes include authorisation and audit coverage. Documentation and operational runbooks change with behavior. Final production release additionally requires real-player/device smoke tests, successful Railway health checks, configured alerts/backups and a recorded restore drill.
