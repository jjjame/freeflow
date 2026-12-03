# Free mobility and yoga: decisions

## Decisions

D1. Build a free, content-discovery web app for general adults seeking guided mobility, stretching and yoga routines. It helps users find and start a suitable video without searching YouTube themselves. It is not a medical diagnosis, treatment or rehabilitation product. (purpose, users, scope)

D2. Maintain an allowlist of well-regarded YouTube channels. Import video metadata automatically and use configured routine-classification rules to identify clear routine candidates; unrelated or uncertain uploads remain drafts for admin review. (content, roles)

D3. Every video, including the initial catalog and all future imports, requires admin review before publication. Automatic import and classification prepare drafts; they do not publish videos. Admins can correct metadata and tags, publish, unpublish and remove content from circulation. (content, roles, lifecycle)

D4. Prefill body focus, discipline, experience level and equipment using channel defaults and deterministic title/description rules. Leave uncertain values unspecified rather than guessing. Videos with unspecified values remain in unfiltered search but are excluded from filtered results that require a known value. Admins can correct all generated tags. (rules, content)

D5. Use official YouTube playback with creator attribution and links to the source. Do not download, rehost or modify YouTube videos. YouTube may display its own advertising; the product itself has no ads or subscriptions in V1. (integrations, business)

D6. Include these core V1 flows: keyword search, combined filters, catalog results, routine details, creator attribution, embedded YouTube playback and a personalised daily recommendation. Add local favourites and share/copy links. (core flows, scope)

D7. Support hierarchical body-focus tags, from general selections such as full body and upper/lower body to specific regions including shoulders, back, lower back, hamstrings, legs and arms. A video may have multiple body-focus tags. (rules, filters)

D8. Support duration filtering and display each video's exact duration. Choose the duration ranges from the actual catalog distribution rather than committing to the initial example ranges now. (rules, filters)

D9. Also support discipline (mobility, yoga, stretching or combination), experience level, equipment and channel filters in V1. Base experience and equipment tags on editorial values, not medical or therapeutic claims. (rules, filters)

D10. Do not require public-user accounts. Store public preferences, favourites and daily-recommendation state in local browser storage. Clearing browser storage loses that data, and V1 does not synchronise it across devices. (access, data, privacy)

D11. Use a server-side database for shared channels, videos, tags and publication state. Require protected login for catalog administrators only. (data, access, security)

D12. Offer one stable personalised daily video per local calendar day. Keep it stable on revisit, avoid recently suggested videos where local state makes that possible and let the user request another suggestion. With no saved preferences, use a general curated pool. Never silently ignore active preferences; when nothing matches, explain that and offer a clear way to adjust them. (daily flow, failure behaviour)

D13. Launch with approximately 100 reviewed videos. No fixed visitor, concurrency or capacity target is established yet; revisit capacity before growth. (scale, launch)

D14. Launch as a responsive, installable web app first. Keep iOS and Android as later distribution targets using Capacitor rather than making native app-store releases part of V1. YouTube playback requires connectivity and offline video is not promised. (platform, scope)

D15. Use SvelteKit with TypeScript as the preferred application stack for technical design. Do not introduce React by default. Validate the detailed architecture, server/API boundaries and future Capacitor packaging path during Design. (platform)

D16. Publish source to GitHub and deploy from GitHub to Railway. Establish a production build, automated formatting, linting and other project checks before live deployment. (operations, quality)

## Assumptions (not confirmed by the user)

A1. V1 has an English-language interface. Language filtering is unnecessary unless the curated catalog becomes multilingual.

A2. Keyword search covers at least routine titles and channel names. Public routine URLs are shareable and suitable for search-engine indexing.

A3. Selecting a general body-focus value includes routines tagged with its more specific descendants. Multiple values within one filter facet broaden that facet, while different facets combine as additional requirements. Filter state is represented in the URL so results can be shared.

A4. Exact duration-range boundaries remain unset until the initial catalog has been audited. The specification and tests will use explicit configured boundaries once that inventory exists.

A5. Removed, private, unavailable or embedding-disabled YouTube videos show a clear playback/unavailability state and are excluded from daily recommendations. Routine metadata refreshes help admins detect and unpublish stale entries.

A6. Loading or playing YouTube content can disclose browser/network information to Google. V1 will include an appropriate privacy notice and use YouTube's privacy-enhanced embed option where feasible. No server-side health profile or public-user account data is collected.

A7. No custom product-analytics tracker is required for V1. Operational monitoring and any metrics supplied by YouTube or the hosting platform are sufficient unless separately approved.

A8. Public pages and controls will be mobile-first, keyboard accessible and screen-reader considerate. YouTube caption availability varies by source video and is not guaranteed by this product.

A9. A small trusted admin team is sufficient; V1 needs no granular editorial roles, approval chains or public creator submissions.

A10. The small public launch has no contractual availability or performance SLA. No fixed public launch deadline has been supplied.

A11. Routine operational monitoring, database backups, restore testing, secret management and deployment health checks will be specified during Design without expanding the user-facing scope.

A12. The catalog and YouTube playback are online experiences. PWA installability does not imply an offline catalog or offline video mode in V1.

## Deferred / out of scope

- Exact production duration-range boundaries: later, after auditing the initial catalog and before implementing duration filters.
- Optional public accounts and cross-device synchronisation: later.
- A recently watched page and broader watch-history features: later; limited local state for daily suggestions is still part of V1.
- Intensity and language filters: later, if consistent catalog metadata supports them.
- Native iOS and Android applications through Capacitor: later, after the web app is satisfactory.
- Native push notifications, purchases and other native plugins: later, only for concrete needs.
- Structured multi-day programmes, progress tracking, streaks, comments, ratings and social features: later.
- Public creator submissions and granular editorial workflows: later.
- AI-assisted classification or tagging: later, only if deterministic rules and admin review prove insufficient.
- Future monetisation beyond the free V1 product: later and undecided.
- Numerical traffic, concurrency and capacity targets: later, before material growth or a high-traffic launch.
- Downloading, rehosting or enabling offline playback of YouTube videos: never under the current product model.
- Medical diagnosis, injury-treatment claims or rehabilitation positioning: never under the current product boundary.

## Amendment: Railway production readiness (2026-12-03)

Static audit of commit `25e3f7862bc733248729eaf6b02fdb79ba451c90`; runtime behaviour was not verified. This section adds decisions for the Railway production-readiness pre-flight only. D1-D16 and A1-A13 remain in force and are not re-opened.

### Amendment basis (operator decisions, recorded)

AD1. Amend `docs/freeflow-v1/spec.md` and `docs/freeflow-v1/design.md` in place; keep one source of truth. Do not create a parallel spec or design.

AD2. Create exactly two new pre-flight tickets. Ticket #3 "[freeflow-v1] 02: Deploy safely to public staging" must depend on both and must not absorb their work. The operator approved the split after the single-ticket draft was honestly sized L.

AD3. The two pre-flight tickets must collectively cover all audit findings B1, H1-H4, M1-M5 and L1-L3, including medium and low severity. Items already owned by #3 or later are recorded as explicit scope boundaries in D30, not dropped.

### Decisions

D17. Build with dev dependencies; run with production dependencies. Railway and CI install the committed lockfile including devDependencies for `npm run build`; the production runtime may use `npm ci --omit=dev` only after the build. `npm run build` must produce a self-contained migration entrypoint and copy `drizzle/` into the runtime artifact, and `npm run db:migrate` must run that entrypoint with production dependencies only. It must not require `tsx`, `vite`, `drizzle-kit` or any other devDependency at runtime. Moving `tsx` to `dependencies` is not the chosen fix. The production smoke test in D25 proves build, production-pruned install, migrate and start in that order. (Audit B1; spec NF9; design Stack and tooling, Delivery.)

D18. Use one canonical public origin. `ORIGIN` is the single source for adapter-node, Better Auth base URL, CSRF/origin checks, absolute links and secure-cookie policy; `APP_ORIGIN` is retired from the Railway contract and updated to `ORIGIN` in staging and production. In staging and production, `ORIGIN` must be an absolute `https://` URL matching the public host. Configure adapter-node trusted-proxy handling with `PROTOCOL_HEADER=x-forwarded-proto`, `HOST_HEADER=x-forwarded-host`, `ADDRESS_HEADER=x-forwarded-for` and `XFF_DEPTH=1`, subject to A14. The pre-flight work proves with a simulated Railway request that the derived origin and client address are correct. Auth, rate-limit and secure-cookie features remain in #3 or later, but must consume this same origin/proxy configuration. (Audit H1; spec NF4, NF6, NF9; design Environments, Security.)

D19. Fail fast on invalid production configuration. A single Zod-validated server config is loaded at the start of every entrypoint: web, migrate, seed and future jobs. Each entrypoint requires only the variables it actually uses now. The current web entrypoint requires `DATABASE_URL` and, in staging and production, `ORIGIN`. In development, `ORIGIN` defaults to `http://localhost:5173`; tests pass explicit values. `BETTER_AUTH_SECRET` is not required by the current web entrypoint; it becomes required when the auth entrypoint lands (#4), and the single config module must enforce it then. Missing, blank or localhost `DATABASE_URL` in staging or production, or a missing or invalid required `ORIGIN`, stops the process with a non-zero exit before listening, migrating or seeding. Railway staging and production run with `NODE_ENV=production`; local development and tests use `development` and `test`. `DATABASE_URL` may fall back to the local default only when `NODE_ENV=development`; tests pass explicit URLs. `YOUTUBE_API_KEY` is required by the sync job, not by public web startup. `SENTRY_DSN` is optional. Error messages name the invalid variable but never print its value. (Audit H2; spec NF7, NF9, R25; design Environments, Operations.)

D20. Use one bounded PostgreSQL pool factory. Web, migrate, seed, sync and readiness use it with `max=10` per process/role, `connectionTimeoutMillis=5000`, `idleTimeoutMillis=30000`, a role-specific `application_name`, and `allowExitOnIdle` only for one-shot CLIs. TLS is explicit through `DATABASE_SSL`: local Docker may use `disable`; staging and production must state `disable` or `require` explicitly, with `require` mandatory whenever the connection is not confined to Railway private networking. Certificate verification stays on; `rejectUnauthorized: false` is not permitted. The same pool and configuration back readiness through a bounded query. These numbers are initial operational values (A16), not capacity commitments. (Audit H3; spec NF7, R25; design Stack and tooling, Environments, Operations.)

D21. Make migrations independent of the working directory. The build copies `drizzle/` into the runtime artifact and emits a compiled migration entrypoint. The migration runner resolves the folder from its own module URL (`import.meta.url`), never `process.cwd()` or `resolve('drizzle')`, and fails non-zero if the folder or expected revision is missing. The same resolver computes the applied migration revision for the readiness contract owned by #3: readiness returns 200 when the database is reachable and the applied migration revision is greater than or equal to the build's expected revision. A database that is ahead is allowed because expand/contract migrations keep the previous release compatible and the documented rollback must not be blocked. Readiness returns 503 only when the database is unreachable or behind the expected revision. The revision is non-sensitive; detailed errors are logged, not returned. (Audit H4; spec NF7, NF9; design Delivery, Operations.)

D22. Pin Node 24 LTS everywhere. Add `.nvmrc` and `.node-version` containing `24`; set `engines.node` to `>=24 <25`; make CI read `node-version-file`; make Railway use the same pin, or `NIXPACKS_NODE_VERSION=24` if its builder ignores those files. Local, CI and Railway must not drift across Node majors. A Node upgrade updates the pin files, `engines`, `@types/node` and the lockfile in one change. (Audit M1; spec NF9; design Stack and tooling, Environments, Delivery.)

D23. Update `@types/node` to the Node 24 line (24.x) and refresh the lockfile; keep type-checking and the build green. Do not leave the runtime on Node 24 while the types describe Node 22. (Audit M2; spec NF9; design Stack and tooling.)

D24. Document the Railway environment contract. Extend `.env.example` and the README with a matrix for local, staging and production covering at minimum `DATABASE_URL`, `DATABASE_SSL`, `ORIGIN`, `BETTER_AUTH_SECRET`, `YOUTUBE_API_KEY`, `SENTRY_DSN`, `PORT`, `NODE_ENV` and the pool/timeout settings, marking required or optional, secret or server-only, and default. Correct the README's unconditional localhost-fallback description. Add the pre-flight deploy contract: full install and build, production-pruned install, migrate, then the health-gate contract that #3 implements. The complete staging deploy/rollback runbook is a required acceptance item for #3 and must not be replaced by a stub in either pre-flight ticket; the environment matrix and variable documentation are within the pre-flight scope. (Audit M3; spec NF9; design Environments, Delivery, Operations.)

D25. Prove the production path in CI. Add a `production-smoke` job that builds with full dependencies, creates a production-only install from the lockfile (`npm ci --omit=dev`), runs `npm run db:migrate` against a disposable PostgreSQL 18 service, starts `npm run start`, and checks `/health/live`. It then queries the migration-revision helper used by the future `/health/ready` and asserts the applied revision equals the build's expected revision. Once #3 adds `/health/ready`, its integration test must exercise the same assertion through the route. The smoke test fails if runtime needs a dev-only tool or a cwd-relative migration path. Make it a required check on pull requests and main alongside `verify` and `e2e`; update the design's required-check text. (Audit M4; spec NF9; design Delivery, Testing.)

D26. Restore Drizzle metadata before the next schema change. Generate and commit `drizzle/meta/0000_snapshot.json` for the existing `0000_initial` journal entry, then confirm `drizzle-kit generate` reports no unexpected schema diff. Add a CI check that schema and migration metadata are in sync. This is metadata only and must not alter the applied SQL migration. (Audit M5; spec NF9; design Stack and tooling, Data model, Delivery.)

D27. Stop swallowing database errors. Use a small structured JSON logger for pool, startup, migration and job failures with timestamp, level, event, role, request/run ID and sanitised error name and message. Never log `DATABASE_URL`, secrets, SQL parameters, visitor preferences or favourites, or admin-entered content. Logger delivery is non-blocking and must not hold a public request open. Sentry exception capture and alerting remain in the operations slice (#3 or later, D30); the pre-flight work provides the logger seam and the no-secret, non-blocking guarantee. (Audit L1; spec NF7, R25; design Operations, Security.)

D28. Harden GitHub Actions. Pin every action to a full commit SHA with a version comment; set top-level `permissions: contents: read` and grant only additional per-job scopes that are required; set `timeout-minutes` on all jobs; add concurrency keyed by workflow and ref with cancellation for pull requests but not main; set `persist-credentials: false` on checkout; avoid `pull_request_target` and secrets in untrusted pull-request jobs. Keep action updates reviewed. (Audit L2; spec NF6, NF9; design Delivery, Testing.)

D29. Guard synthetic seeding. `db:seed` exits non-zero before connecting unless `NODE_ENV` is `development` or `test`; staging-like and production environments are refused. There is no production override in V1. The guard applies at the CLI and at the seed function, and tests assert refusal with a production-like environment. Seeding stays idempotent for local and test use. (Audit L3; spec NF9; design Environments, Data model.)

D30. Keep the pre-flight to two tickets and preserve later ownership. Ticket 26 owns D17 build/runtime split, D21 migration artifact and revision helper, D22-D23 Node and type pins, D25 production smoke and D26 Drizzle snapshot. Ticket 27 owns D18 origin and proxy handling, D19 startup validation, D20 pool and TLS configuration, D24 environment matrix, D27 logger seam, D28 CI hardening and D29 seed guard. Both tickets include tests for their scope and both block ticket #3. The pre-flight tickets must not implement Railway config or environments, the `/health/ready` route, security headers, the rollback runbook, Sentry or alerts, backups, PITR or the restore drill, the `jobs:sync` cron, auth, secure cookies or rate limits, or YouTube import; those remain with #3 or later. Where a later item needs a contract, such as readiness exposing the revision or auth consuming `ORIGIN`, the pre-flight tickets provide the tested seam, not the feature. (Audit B1-H4, M1-M5, L1-L3 boundaries; spec NF7, NF9; design Delivery, Environments, Operations.)

D31. Amend the spec and design in place as the single source of truth. Update spec NF6 (trusted origin and proxy handling, secret handling, logging), NF7 (startup validation, readiness revision, structured logs and error tracking), NF9 (build, prune, migrate and health gate, Node pin, CI production proof) and R25 (database failure handling without fabricated results); update design Stack and tooling, Environments, Delivery, Testing, Security and Operations with the same contract. Add assumptions A14-A21. Do not rewrite approved D1-D16 or A1-A13, or published ticket content; the only delivery change is the two new pre-flight tickets and #3's dependency on both. (Audit B1-H4, M1-M5, L1-L3; spec NF6, NF7, NF9, R25; design cited sections.)

D32. Correct the Railway source branch before diagnosing application failures. The live Railpack deploy built `main` at `0e7cbac`, whose tree contains only `.opencode/`, `docs/`, `AGENTS.md` and `README.md`; Railpack therefore never reaches the application build contract. The catalog application exists on `feature/freeflow-v1`, so that failure is a wrong source branch, not audit B1. The staging Railway service must build `feature/freeflow-v1`. Production must build `main` only after the approved feature release. Each deployment must record its source branch and commit SHA in Railway deployment metadata, and the operator must verify them before accepting the deploy; a deploy whose revision cannot be identified is not acceptable. This is an operator-side Railway service configuration prerequisite, separate from the two pre-flight code tickets (AD2, D30). Ticket #3's staging-deployment acceptance criteria must prove the service tracks `feature/freeflow-v1` and must record the deployed branch and commit SHA alongside its deploy, migration and health evidence. (Live-deploy evidence, not an audit finding; spec NF9; design Environments, Delivery, Operations.)

### Amendment assumptions (not confirmed by the user)

A14. Railway's edge currently presents one trusted proxy hop with `x-forwarded-proto`, `x-forwarded-host` and `x-forwarded-for`; `XFF_DEPTH=1` is the initial value and must be re-verified against a real staging request before client-IP rate limits depend on it. If the topology differs, update the configuration and tests together.

A15. Node 24 LTS may resolve to the latest 24.x patch locally, in CI and on Railway; exact patch pinning is not required for this amendment. `@types/node` tracks the Node 24 major.

A16. Pool defaults of 10 connections, a 5-second connect timeout and a 30-second idle timeout are initial operational values, not capacity commitments; tune them from Railway metrics.

A17. `DATABASE_SSL` is explicit in staging and production. Private-network connections may use `disable` only with documented network isolation; connections leaving that network use `require`. Certificate verification is never silently disabled.

A18. The build can emit the migration entrypoint with existing build tooling without adding a runtime dependency. The exact artifact path is an implementation detail as long as resolution is module-relative and `drizzle/` ships with the artifact.

A19. The regenerated `0000_snapshot.json` describes the existing `0000_initial` schema and requires no SQL migration. If `drizzle-kit generate` reports a real schema diff, that diff is resolved as a separate approved change rather than hidden in this pre-flight.

A20. Railway deployment metadata exposes the source branch and commit SHA. If it does not, ticket #3 adds a non-secret build identifier so the deployed revision remains verifiable; the pre-flight tickets do not absorb that work.

A21. The live Railpack failure is a source-branch and configuration error, not evidence for or against B1-H4, M1-M5 or L1-L3. The static audit remains the basis for those findings until the two pre-flight tickets and #3 run against `feature/freeflow-v1`.
