# Deployment and rollback runbook

## Environments and source branches

Staging tracks the `feature/freeflow-v1` branch. Every change merged into
`feature/freeflow-v1` is built and deployed to the public staging URL
`https://freeflow-staging.up.railway.app/` after the required CI checks pass.

Production builds `main` only after the approved feature release. No other
branch deploys to production.

Each deployment records its source branch, commit SHA and builder. The operator
verifies the branch and commit SHA before accepting the deployment.

## Production image

Staging and production build one project-specific multi-stage `Dockerfile` at
the repository root from the same contract. Every stage uses Node 24
(`node:24-bookworm-slim`).

- `builder` copies the build context, installs the committed lockfile with
  `npm ci` including devDependencies, and runs `npm run build`.
- `dependencies` copies `package.json` and `package-lock.json` and installs
  production dependencies only with `npm ci --omit=dev --ignore-scripts`.
  Peer auto-install is disabled in that stage, so dev-only Vite tooling never
  enters the image.
- `runtime` copies only `build/` (`build/index.js`, `build/client`,
  `build/migrate.js`, `build/revision.js`, `build/sync.js`,
  `build/retention.js` and `build/drizzle`), production `node_modules` and
  `package.json`. It runs as the non-root `node` user with `NODE_ENV=production`
  and starts with `npm run start`.

`PORT` and every secret come from the platform. The image never bakes `PORT`,
`DATABASE_URL`, `DATABASE_SSL`, `ORIGIN`, `BETTER_AUTH_SECRET`,
`YOUTUBE_API_KEY` or `SENTRY_DSN`. `.dockerignore` trims the builder context;
the runtime copy allowlist, not `.dockerignore`, decides what enters the final
image. The runtime image carries the non-secret `builder=dockerfile` label, the
A22 fallback marker to read when deployment metadata cannot identify the
builder.

Build the image locally and inspect its contents:

```sh
docker build --tag freeflow:local .
docker run --rm --entrypoint sh freeflow:local -c 'test -e /app/build/index.js'
```

Run the pre-deploy migration and start the image with platform configuration:

```sh
docker run --rm -e DATABASE_URL -e DATABASE_SSL -e ORIGIN freeflow:local npm run db:migrate
docker run --rm -e DATABASE_URL -e DATABASE_SSL -e ORIGIN -e XFF_DEPTH -e BETTER_AUTH_SECRET -e PORT -p 3000:3000 freeflow:local npm run start
curl --fail http://127.0.0.1:3000/health/live
```

The `production-smoke` image-content checks assert that `build/index.js`,
`build/client`, `build/migrate.js`, `build/revision.js`, `build/sync.js`,
`build/retention.js`, `build/drizzle/meta/_journal.json`, `package.json` and
`node_modules/pg` are present. They also assert that `src`, `tests`, `docs`,
`.opencode`, `.git`, `AGENTS.md`, `README.md`, `Makefile`, `.github`,
`.svelte-kit`, `compose.yaml`, `docker/`, `.env.example`, `package-lock.json`,
top-level `drizzle` and the Vite, TypeScript, Drizzle Kit and `tsx` markers are
absent.

## Health routes

| Route | Purpose |
|---|---|
| `/health/live` | Process liveness. Returns `200` when the web process is serving. |
| `/health/ready` | Database connectivity and migration readiness. |
| `/health/version` | Non-secret build identity: branch, commit and expected migration revision. |

Readiness requires a reachable database whose applied migration revision is at
least the build's expected revision. A database ahead of the build is allowed
because expand/contract migrations keep the previous release compatible and
rollback must not be blocked. Readiness returns `503` only when the database is
unreachable or behind the expected revision. The response is JSON with
`status`, `expectedRevision` and `appliedRevision`; it never returns connection
details or detailed errors.

`/health/version` returns the Railway platform variables
`RAILWAY_GIT_BRANCH` and `RAILWAY_GIT_COMMIT_SHA`. Both are non-secret and
provided by the platform. Missing or blank values are returned as `null`.
When Railway metadata is unavailable, this route keeps the deployed revision
verifiable.

## Railway configuration

Railway uses the Dockerfile builder, not Railpack, for staging and production.
The committed `railway.json` sets `build.builder` to `DOCKERFILE`, so a merge
into the tracked branch selects the Dockerfile builder without a manual service
setting; auto-detection is not required. A deployment that still shows Railpack
is a configuration error. When the
deployment metadata cannot identify the builder, read the non-secret
`builder=dockerfile` image label as the A22 fallback marker.

Railway runs `npm run db:migrate` as the pre-deploy command and uses
`/health/ready` as the health check. The pre-deploy migration runs with
production dependencies only from the compiled migration entrypoint.

A failed pre-deploy migration or failed health check keeps traffic on the
previous healthy deployment. Railway does not shift traffic to the prior
release, and the failure is visible to operators through the Railway deployment
log and the failed health check.

Staging sets the following web variables. `DATABASE_URL` holds the staging
connection string and is never echoed into documentation or logs.

| Variable | Staging value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Staging PostgreSQL connection URL (secret) |
| `DATABASE_SSL` | `require` when the connection leaves Railway private networking, otherwise `disable` |
| `ORIGIN` | `https://freeflow-staging.up.railway.app` |
| `BETTER_AUTH_SECRET` | Staging auth secret (secret) |
| `YOUTUBE_API_KEY` | Optional staging lookup key (secret); missing or blank keeps manual fallback |
| `YOUTUBE_API_BASE_URL` | Official endpoint `https://www.googleapis.com/youtube/v3` |
| `SENTRY_DSN` | Staging Sentry DSN (secret, operator-managed) |
| `SENTRY_ENVIRONMENT` | `staging` |
| `PORT` | Platform-provided port |
| `XFF_DEPTH` | `1` |
| `PROTOCOL_HEADER` | `x-forwarded-proto` |
| `HOST_HEADER` | `x-forwarded-host` |
| `ADDRESS_HEADER` | `x-forwarded-for` |

`XFF_DEPTH=1` selects the rightmost trusted forwarded address. A missing
`XFF_DEPTH` stops startup before the process listens. Secrets are stored in
Railway platform variables and are never echoed into documentation, logs or
build output.

The production `web` role requires `BETTER_AUTH_SECRET`; startup fails before
listening when it is missing or blank, and the error names the setting without
printing its value. `ORIGIN` drives Better Auth's base URL and trusted origins
and the secure-cookie policy, so staging and production must use their absolute
`https://` origin.

## Scheduled sync service

Deploy the YouTube sync as a separate Railway sync service using the same
repository and image as the web service. Configure a six-hour cron schedule, for
example `0 */6 * * *`, with `npm run jobs:sync` as the command. The npm script
runs the compiled `build/sync.js` artifact emitted by `npm run build` and
included in the image; the manual `make sync` target invokes the same npm script
after building.

Set `DATABASE_URL`, `DATABASE_SSL`, `NODE_ENV`, `YOUTUBE_API_KEY`,
`YOUTUBE_API_BASE_URL`, `SENTRY_DSN` and `SENTRY_ENVIRONMENT` on the sync
service. `YOUTUBE_API_KEY` is required on the sync service. The web service
starts without it; setting it there optionally enables admin channel lookup and
the manual source check. A missing, blank or invalid web key keeps manual
channel-ID entry available and never blocks startup. The key remains server-only.
`YOUTUBE_API_BASE_URL` is optional for web and sync, defaults to the official
`https://www.googleapis.com/youtube/v3`; only local and test may override it, and
staging and production must use the official endpoint. The sync service requires
`SENTRY_DSN` and `SENTRY_ENVIRONMENT=staging` for `freeflow-sync` check-ins and
correct alert environment identification; both are operator-managed and carry no
stored value in the repository. The cron monitor slug is `freeflow-sync`,
matching the six-hour schedule above.

The sync uses a PostgreSQL advisory lock. An overlapping run skips immediately
instead of waiting, records a `skipped` run with reason `already_running`, and
makes no YouTube requests. A channel request is retried at most three times.
When all attempts fail, the run is marked `failed` with one source-item
`request_failed` issue. The failed refresh leaves existing routines, editorial
fields, tags and publication state untouched, so it does not mass-unpublish or
duplicate routines; a later successful run reconciles the same routine identity.
Administrators inspect recent runs and source-item issues at `/admin/imports`.
Runs are recorded per enabled channel, so each channel has its own run and its
source-item issues belong to that run. A lock-skipped run and historical
multi-channel runs have no channel and appear as `Sync-wide` on
`/admin/imports`. Deleting a channel removes the import runs attributed to it
and their issues.

The repository records the required operator configuration but cannot prove the
deployed Railway schedule. After deployment, confirm the cron setting, command
and sync service variables in Railway.

Run `scripts/verify-sync-overlap` to prove the advisory lock skips an overlapping
run and `scripts/verify-sync-failure` to prove bounded retries, a recorded failed
run, an unchanged public catalog and reconciliation of the same source identity.
Both build the application, migrate a disposable database and never call the
live YouTube API.

## Observability, Sentry and alerting

Sentry server-side error reporting is active in ticket #24. It is errors-only and server-side only: it captures unhandled exceptions, admin action failures, sync failures, retention failures, and startup and readiness failures. Each event carries the deployment revision as `release`, the environment as `environment`, and route id, method, status and request id tags. It never collects preferences, favourites, daily selection, recommendation history, search text, cookies, Authorization headers, admin request bodies, passwords, API keys or DSNs, and it attaches no user, request body, header, breadcrumb or URL field. Before capture, the Sentry error transport sanitises the error name and message, strips query strings and query parameters so only a pathname is kept, and redacts database URLs, Sentry DSNs and bearer tokens. There is no session replay, no user feedback, no profiling, no custom analytics events and no client breadcrumbs with DOM or interaction data. Delivery is server-side only with a short bounded timeout; a slow or unavailable transport drops events after one attempt, with no retry. Release is `RAILWAY_GIT_COMMIT_SHA` and environment is `SENTRY_ENVIRONMENT`. No SLA is claimed. There is no user tracking.

The `freeflow-sync` cron monitor uses the six-hour schedule `0 */6 * * *` in UTC. The sync service sends start, success and failure check-ins to monitor slug `freeflow-sync`, so a failed import reports a failed check-in instead of silence. The `freeflow-uptime` readiness monitor watches `/health/ready` and reports readiness failures. The operator alert destination is `ejieg.codew@allmail.net`; confirm the alert environment, monitor slug and notification destination in the Sentry dashboard.

Railway remains the source for request and run ids, latency, failures, import outcomes and unavailable-source counts. Do not duplicate those metrics into Sentry. Railway dashboards show the observed staging baselines from 2026-12-08. They are observations, not targets, and cover the stated windows:

- Last 24 hours: 370 requests (352 2xx, 4 3xx, 14 4xx, 0 5xx errors); the slowest bucket p95 latency is 341 ms.
- Web over 24 hours: CPU max 0.0219 cores and average 0.0001 cores; memory current 0.0595 GB, average 0.0703 GB and max 0.1240 GB. These are resource usage observations, not capacity targets.
- Sync over 168 hours: CPU max 0.1025 cores and memory max 0.1190 GB.

The Sentry plan and retention are confirmed by the operator in Sentry settings; this runbook does not invent a plan or retention number.

## Source availability operations

A routine whose YouTube source becomes private, deleted, non-embeddable or
otherwise unavailable is withdrawn from public discovery: it is hidden from the
catalog and search, while its existing stable public URL keeps returning a
source-unavailable detail page that explains why the routine is unavailable.
Recovery is automatic once a later sync or manual source check confirms the
source again: the routine becomes eligible again without a new publication
review, and its editorial title, tags, publication state and version are kept.
Recovery requires no new publication review.

A failed check leaves the stored source availability unchanged and does not
mass-withdraw the catalog. A slow or down YouTube API, quota exhaustion, a
timeout or a malformed response is recorded as a request failure, not as
unavailability. Administrators inspect routines and import runs at
`/admin/routines` and `/admin/imports`, see the current source availability
counts, and can run a manual source check on a routine. Each successful manual
check writes a `routine.source.checked` audit event with the previous and new
source status.

The admin manual source check and channel-handle lookup use the optional
web-service `YOUTUBE_API_KEY`. Production always calls the official
`https://www.googleapis.com/youtube/v3` base and rejects any non-official
override. Without the key the manual source check is unavailable and channel
handles fall back to manual channel-ID registration, and the scheduled sync
remains the refresh path.

## Routine playback and privacy

A published available routine page shows its title, channel, exact duration,
editorial tags and original source link before playback. The player is a
click-to-play facade: the initial page makes no request to YouTube and loads no
iframe or remote thumbnail. Activating Play video embeds the official player
from `https://www.youtube-nocookie.com/embed/`; the original `youtube.com` watch
link remains visible as the source action.

A real player error, including the 101 and 150 embedding-blocked codes, shows an
alert with a keyboard-accessible Retry playback button while metadata and the
source link stay visible. A slow or not-yet-ready player stays in the loading
state and is not replaced by an error on elapsed time alone. Player messages are
accepted only from the exact `https://www.youtube-nocookie.com` origin. No video
is downloaded, proxied or rehosted, and no new deployment variable is required.

The Share routine control sends only the routine title and canonical URL through
the native share sheet when the device provides it. Otherwise it copies the
absolute routine URL and announces success through a live region. If clipboard
access is denied or unavailable, the page keeps focus on Share, shows a
selectable readonly routine link and explains in the same live region that
automatic copying did not occur. Sharing never reads browser-local preferences,
favourites or recommendation history, and needs no deployment setting.

A published source-unavailable routine keeps its stable URL and replaces
playback with the unavailable explanation; drafts, unpublished routines and
disabled channels still return not-found.

## Installable web app and connectivity

Freeflow ships a web app manifest at `/manifest.webmanifest` with the name
`Freeflow`, `standalone` display, theme and background colours, and 192x192 and
512x512 SVG icons under `/icons/`. Installation is browser-controlled, and
Freeflow registers no offline service worker.

Installation adds no offline catalog or offline video. The catalog and YouTube
playback are online experiences that need an internet connection. Lost
connectivity shows a retryable online-required state and fabricates no results.

Playback uses the privacy-enhanced YouTube embed from
`https://www.youtube-nocookie.com/embed/`. Google and YouTube may receive
browser and network information and video requests when a visitor starts
playback. Freeflow adds no custom product analytics or user-tracking telemetry.

## Browser-local favourites and visitor data

Visitors add and remove favourites without an account, and each routine is
stored only once. A favourite keeps an `id`, `title` and `channel` snapshot so
an entry that later becomes unpublished or source-unavailable remains
identifiable, shows an `Unavailable` marker and can be removed. The snapshot is
kept when the routine becomes unavailable.

Daily preferences have six facets: body focus, duration, discipline, experience
level, equipment and channel. Facet values are validated tag slugs, duration
range identifiers or channel identifiers. There is no free-text preference.
Saving preferences stores only validated browser-local values under
`freeflow:preferences`.

`freeflow:daily-selection` stores one daily selection as the visitor's local
calendar date, the canonical preference key and the selected routine id. On the
same local date with the same preference key the stored routine is revalidated
and kept only while it is still published and available. Changed preferences
produce a new key, so a routine that violates them is never retained. A
preference set with no matching routine returns an explicit no-match result,
shows an Adjust preferences control that moves focus to the preferences form,
clears the stored selection and is never replaced by a general-pool routine.

The daily endpoint exposes the deterministic ordered list of every eligible
routine with full details, while the browser applies the history window locally.
On a successful daily result the browser picks the stored routine when it still
matches, otherwise the first candidate outside the 30-entry recent-history
window, and reuses the first candidate when every candidate is recent.
`freeflow:recommendation-history` records each shown routine newest first with
duplicates removed and at most 30 entries. The Show another routine control
refetches on demand and replaces the stored selection with a different
candidate, preferring one outside that history; with a single candidate it keeps
the routine and announces that no different match exists. Exactly one routine is
displayed at a time, and history is never transmitted.

Favourites, preferences, the daily selection and recommendation history are
versioned browser-local values in `window.localStorage` under the `freeflow:`
prefix, and every read is validated. Invalid entries are discarded with valid
entries retained, and invalid preferences fall back to safe defaults. When local
storage is blocked or full, the app falls back to in-memory state for the
session for every stored value, including the daily selection, and tells the
visitor that personal changes cannot be saved. Catalog browsing, routine
details and playback continue.

No favourites, preferences, daily selection or recommendation history are
synchronised to the server or uploaded, and the server keeps no visitor
profile. The namespaced `freeflow:recommendation-history` key keeps the recent
suggestion identifiers, newest first and at most 30 entries, in the browser only
and never sends them in a request, URL or body.

Clear my data removes every product-owned `freeflow:` key, including
`freeflow:favourites`, `freeflow:preferences`, `freeflow:daily-selection` and
`freeflow:recommendation-history`, while leaving unrelated keys and other
applications' storage untouched. It sends no request to the server.

When the visitor has no preferences, selection uses only the admin-curated
general daily pool. Only published routines whose source is available can be
selected from the pool, and every change to the pool state is audited. The pool
is never used to substitute a routine for a preference set that matched
nothing.

## Administrator sessions and recovery

Administrators sign in at `/admin/login` with email and password. Public
registration, password reset and browser account recovery are absent. Only an
operator with GitHub and Railway access may create accounts, reset passwords or
disable access.

Sessions are stored in PostgreSQL for a 12-hour absolute lifetime with no
sliding refresh and no cookie cache. Each sign-in creates a new session
identifier. Changing a password or disabling an administrator revokes all
stored sessions for that account, so the next sign-in rotates the identifier.
The session cookie is `HttpOnly`, `SameSite=Lax`, scoped to `/`, and `Secure`
when `ORIGIN` uses `https:`. Every admin request revalidates the session
against the database and requires the admin profile to be enabled. Signing
out, changing a password or disabling an administrator revokes all stored
sessions for that account immediately. The admin area shows a session summary
with the signed-in email, session start time and session expiry.

Sign-in failures return one generic message. The database-backed limiter allows
five failed attempts per normalized email and client-address pair in a rolling
15-minute window; further attempts return the same message with HTTP 429.
Client addresses come only from Railway's trusted forwarded headers.

Audit events cover successful, failed and throttled sign-ins, sign-out,
password changes and enable/disable operations. Metadata may include the email
and client address but never a password, session token, cookie value, auth
secret or database URL. Audit retention remains 90 days with the launch purge
procedure.

Operator recovery commands read the password from stdin without echoing it:

```sh
npm run admin:create -- admin@example.com
npm run admin:password -- admin@example.com
npm run admin:disable -- admin@example.com
```

## Retention and data-request operations

Audit events are kept for 90 days. The purge uses an exact boundary: events
strictly older than the cutoff are deleted, events exactly at the cutoff are
retained, and newer events stay unchanged. Catalog tables stay untouched.
Disabled administrators whose profile was last updated before the cutoff are
anonymised and remain disabled without restoring access. Active administrators
stay intact.

Retention is ticket #23, reviewed on 2026-12-06. Railway cron runs a daily job
at `15 3 * * *` with `npm run jobs:retention`. The script executes the compiled
`build/retention.js` artifact in the image. Authorised operators can also use
the manual admin trigger at `/admin/retention`. Admin app sign-in is
email/password at `/admin/login`; GitHub and Railway access governs the
repository and deployment, not app login. Authenticated administrators run the
manual trigger, while the CLI or cron runs the scheduled path. Export and
deletion requests require a request reference. No credentials, passwords,
tokens or secrets are written to audit metadata or exports. The page re-checks
the authenticated session before every action, and unauthorised actions
redirect with 303 to `/admin/login` without a mutation.

Railway Hobby platform-log retention is 7 days, as supplied by the operator answer for #23; it must be re-checked in the Railway dashboard before release.

Sentry server-side error reporting is active in ticket #24 for errors only. `SENTRY_DSN` is set by the operator as a platform secret; `SENTRY_ENVIRONMENT` identifies the environment. Set both for the web and sync services. Sentry captures unhandled exceptions, admin action failures, sync failures, retention failures, and startup and readiness failures. It excludes visitor preferences, favourites, daily selection, recommendation history, search text, cookies, Authorization headers, admin request bodies, passwords, API keys and DSNs. Query strings are stripped so only a pathname remains. The Sentry plan and retention are confirmed by the operator in Sentry settings; no fixed plan or number is invented here. Secret handling: never add a DSN or SENTRY_DSN to the repository or source control. `scripts/secrets` scans the repository for committed secrets. Runtime logs, audit metadata and exports are redacted by the logger and retention tests; the audit writers omit passwords, tokens, cookies, DSNs and connection strings.

The visitor data request is at `/privacy/data-request`. The server stores no
public-user favourites, preferences, daily selection or recommendation history;
those live only in the browser. Visitors use the Clear my data control or
browser clear site data controls.

## Channel removal operations

The channel allowlist at `/admin/channels` controls which YouTube channels the
sync imports. Migration `0007_channels_enabled` adds a required `enabled` flag
that defaults existing channels to enabled.

To remove a channel, an administrator opens its allowlist entry and selects
**Disable channel**. Disabling is effective immediately:

- every published routine belonging to the channel becomes unpublished and its
  version increments; drafts and already-unpublished routines keep their state;
- public listing, search and routine URLs stop serving those routines, and a
  former public URL returns not-found;
- the next sync skips the disabled channel entirely, so no new upload is
  imported from it;
- one `channel.disabled` audit event records the acting administrator, the
  channel, the previous and new state, and how many routines were unpublished.

Submitting the same disable or enable action again is idempotent. It leaves the
state and routine versions unchanged and writes no second audit event; the page
reports that the channel already has that status.

To restore the channel, an administrator selects **Enable channel**. Enabling
resumes imports, so a later sync may create new drafts from the channel. Every
former routine stays unpublished until an administrator reviews and publishes
it explicitly; enabling never republishes old content. One `channel.enabled`
audit event records the acting administrator and the transition.

If an import or publication problem is traced to a channel and its identities,
editorial overrides, tags, review history and audit events must be retained,
disable it instead. Re-enable only when new imports are wanted, and review
former routines before republishing them. Disabling is reversible; hard
deletion is not.

Hard deletion is irreversible. An administrator opens a channel entry, selects
**Delete channel**, reviews the confirmation naming the channel, then selects
**Delete channel permanently**. This permanently removes the channel, all
routines including published routines, routine tags and tag proposals,
channel-scoped and routine-scoped audit events, and attributable import history
in one transaction. There is no in-app undo or restore control.

Deleted data can be returned only by a Railway point-in-time restore or database
backup. Restoring a backup reintroduces the deleted channel, routines, audit
events and import history from that point. Re-importing the channel recreates
drafts only and cannot restore deleted editorial work. Backups may retain
deleted data until their retention expiry, and the `channel.deleted` deletion
audit event follows the 90-day audit retention schedule.

## Deploy staging

1. Merge the change into `feature/freeflow-v1` and confirm the required CI
   checks pass.
2. Confirm Railway builds the `feature/freeflow-v1` commit with the Dockerfile
   builder and records its branch, commit SHA and builder.
3. Confirm the pre-deploy `npm run db:migrate` completes.
4. Confirm the Railway health check against `/health/ready` returns `200`.
5. Check `/health/live` and `/health/version`.
6. Record the deployment evidence, including the image-content evidence.

## Deployment record

For every staging deployment, record the deployment evidence before accepting
the release:

- source branch and commit SHA;
- builder used by Railway;
- migration result and the expected/applied revision;
- health results from `/health/live`, `/health/ready` and `/health/version`;
- the image-content evidence from `production-smoke`;
- the staging URL and the deployment timestamp.

## Release gate

The `main` release is blocked until staging evidence exists: the staging health
check, the image-based `production-smoke` result and the recorded image-content
evidence. Earlier staging deploys are not gated by this final image ticket; the
production release is.

`production-smoke` builds the exact image against PostgreSQL 18, runs the
pre-deploy migration from an unrelated working directory, starts the container,
checks `/health/live` and compares the applied revision with the expected
revision. It fails when the runtime needs a dev-only tool or when the migration
uses a working-directory-relative path instead of the compiled artifact.

## Rollback runbook

1. Identify the faulty release from the deployment record and its commit SHA.
2. Redeploy the prior healthy Railway release. Do not rebuild from an
   unrecorded branch.
3. Record the rolled-back branch and commit SHA, and which release is serving
   staging.
4. Check `/health/ready` after rollback and confirm the applied revision is at
   least the rollback build's expected revision; a database ahead of the
   rollback build is allowed.
5. Take a fresh backup before any destructive migration.
6. Never apply an incompatible schema change during rollback. Use
   expand/contract migrations so the previous release remains compatible.

## Dependency updates

Dependency updates keep the committed lockfile and install reproducibly with
`npm ci`. A security review of the update is recorded before deployment. The
same review covers transitive dependency changes in the lockfile.

## Security headers

Every staging response carries:

- `Content-Security-Policy`
- `Strict-Transport-Security` in production
- `X-Frame-Options`
- `Referrer-Policy`
- `X-Content-Type-Options`

The CSP allows only the application's own scripts and styles, no YouTube script
origin, the required YouTube image origins, `frame-src` for exactly
`https://www.youtube-nocookie.com` and `https://www.youtube.com`, `media-src
'none'` and `connect-src 'self'`. The application remains unframeable.

## Log redaction

Logs are structured JSON and never contain `DATABASE_URL`, secrets,
SQL parameters, visitor preferences or favourites. Detailed database errors
stay out of public responses.
