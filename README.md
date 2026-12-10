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

Local Make targets that build, run, migrate, seed, format, lint, type-check or
test the app, together with the `scripts/runtime-setup`,
`scripts/runtime-qa-start` and `scripts/verify-*` wrappers, load
`scripts/local-env`. It pins the local Docker database, development or test
`NODE_ENV`, `DATABASE_SSL=disable` and the local `ORIGIN`, and clears platform
secrets. Variables injected by a Railway shell therefore cannot point local
development at Railway. Direct `npm` commands should be run after
`source scripts/local-env`, or from a normal shell without Railway variables.
Railway staging and production read their platform variables directly and do
not use this file.

The local database is created by `compose.yaml`. Seed data is synthetic and
contains no real personal data.

## Environment

Configuration is validated at process start. The database URL falls back to
`postgres://freeflow:freeflow@127.0.0.1:5432/freeflow` only when
`NODE_ENV=development`; an unset URL under `NODE_ENV=test` is an error. Staging
and production must set `NODE_ENV=production` and therefore require every
production setting. `ORIGIN` is the single canonical origin; `APP_ORIGIN` is
retired and ignored.

Adapter-node trusts exactly three headers: `x-forwarded-proto`,
`x-forwarded-host` and `x-forwarded-for`, selected by `PROTOCOL_HEADER`,
`HOST_HEADER` and `ADDRESS_HEADER`. `XFF_DEPTH=1` selects the rightmost
`x-forwarded-for` entry; every other forwarded or platform-specific header is
ignored. The canonical origin remains the configured `ORIGIN` even when a
forwarded host or protocol disagrees.

| Setting | Local | Staging | Production | Required | Visibility | Default |
|---|---|---|---|---|---|---|
| `NODE_ENV` | `development` | `production` | `production` | Optional locally; required in staging and production | Server-only | `development` |
| `DATABASE_URL` | Local PostgreSQL | Managed PostgreSQL | Managed PostgreSQL | Required except local development | Secret | `postgres://freeflow:freeflow@127.0.0.1:5432/freeflow` |
| `DATABASE_SSL` | `disable` | `require` | `require` | Required in production | Server-only | `disable` |
| `ORIGIN` | `http://localhost:5173` | `https://staging.example.com` | `https://app.example.com` | Required in production | Server-only | `http://localhost:5173` |
| `PROTOCOL_HEADER` | `x-forwarded-proto` | `x-forwarded-proto` | `x-forwarded-proto` | Optional | Server-only | `x-forwarded-proto` |
| `HOST_HEADER` | `x-forwarded-host` | `x-forwarded-host` | `x-forwarded-host` | Optional | Server-only | `x-forwarded-host` |
| `ADDRESS_HEADER` | `x-forwarded-for` | `x-forwarded-for` | `x-forwarded-for` | Optional | Server-only | `x-forwarded-for` |
| `XFF_DEPTH` | `1` | `1` | `1` | Required in production | Server-only | `1` |
| `PORT` | `5173` | Platform port | Platform port | Optional | Server-only | Adapter-node `3000` |
| `BETTER_AUTH_SECRET` | Empty; per-process development fallback | Set | Set | Required in staging and production `web` | Secret | None |
| `YOUTUBE_API_KEY` | Empty | Sync worker; optional web | Sync worker; optional web | Required for `sync`; optional for web channel lookup and source checks | Secret | None |
| `YOUTUBE_API_BASE_URL` | Empty | Official endpoint | Official endpoint | Optional for `web` and `sync`; only local and test may override | Server-only | `https://www.googleapis.com/youtube/v3` |
| `SENTRY_DSN` | Empty | Set when reporting | Set when reporting | Optional | Secret | None |
| `SENTRY_ENVIRONMENT` | Empty | `staging` | `production` | Optional | Server-only | None |
| Pool maximum | `10` | `10` | `10` | Required (fixed) | Server-only | `10` |
| Pool connect timeout | `5000 ms` | `5000 ms` | `5000 ms` | Required (fixed) | Server-only | `5000 ms` |
| Pool idle timeout | `30000 ms` | `30000 ms` | `30000 ms` | Required (fixed) | Server-only | `30000 ms` |

The seed command refuses to run unless `NODE_ENV` is exactly `development` or
`test`, so it cannot touch a staging or production database. The Make targets
and operator wrappers set `NODE_ENV=development` for local setup and `test` for
verification through `scripts/local-env`. `.env.example` lists the complete
local setting set and already points at the local Docker database.

`DATABASE_SSL=disable` is permitted in staging or production only when the
database connection stays on a documented private network with isolation, such
as Railway private networking. Any connection that leaves that private network
must use `DATABASE_SSL=require`. `rejectUnauthorized: false` is never permitted.

Staging and production must set `BETTER_AUTH_SECRET` in the platform secret
store. Local development and tests use a per-process fallback when it is absent,
so sessions do not survive a restart. `ORIGIN` drives `baseURL`, trusted origins
and the secure-cookie policy: cookies are `Secure` only when `ORIGIN` uses
`https:`.

## Administrator access

Catalog administration uses a protected email/password sign-in. There is no
public registration, self-service password reset or browser account recovery;
operators create accounts and reset credentials from the server.

The development and test seed creates these synthetic accounts:

| Email | Password | State |
|---|---|---|
| `admin@freeflow.test` | `freeflow-test-admin-password` | Enabled |
| `disabled@freeflow.test` | `freeflow-test-admin-password` | Disabled |
| `request-admin@freeflow.test` | `freeflow-test-admin-password` | Enabled |

Sessions are database-backed for a 12-hour absolute lifetime with no sliding
refresh and no cookie cache. Each sign-in creates a new session identifier.
Changing a password or disabling an administrator revokes every stored session
for that account, so the next sign-in rotates the identifier. The cookie is
`HttpOnly`, `SameSite=Lax`, scoped to `/`, and `Secure` on an `https:` origin.
Signing out, changing a password or disabling an administrator revokes every
stored session for that account. Sessions are revalidated against the database
on every admin request. The admin area shows a session summary with the
signed-in email, session start time and session expiry.

Sign-in failures return one generic message. The database allows five failed
attempts per normalized email and client-address pair in a rolling 15-minute
window; the sixth attempt returns the same generic message with an HTTP 429
status. Only Railway's trusted forwarded address is used as the client address.

Audit events record successful, failed and throttled sign-ins, sign-out,
password changes and enable/disable operations. They store the email and client
address but never a password, session token, cookie value, auth secret or
database URL.

The channel allowlist stores each YouTube channel ID, display name and default
body-focus, discipline, experience-level and equipment tags. Administrators can
resolve a channel from a YouTube channel URL or handle, or register a raw
`UC...` channel ID through the manual fallback. The web service uses the optional
`YOUTUBE_API_KEY` to resolve handles through the official YouTube Data API at
`https://www.googleapis.com/youtube/v3`; it never scrapes YouTube pages. Without
the key, or when lookup is unavailable or returns no match, the submitted input
stays in the form and manual channel-ID entry remains available. A channel-ID URL
resolves locally without an API call. When a lookup returns several distinct
channels, every candidate is listed and none is selected or registered
automatically. Default tags apply only to future imports; changing them never
rewrites existing routine titles, tags or publication state. Registering a
channel and changing its defaults are both recorded in the audit log.

To disable a channel, use the status form on its allowlist entry. Disabling a
channel unpublishes every published routine that belongs to it, so public
listing, search and routine URLs stop serving them, and future syncs skip the
disabled channel and import nothing from it. Re-enabling a channel resumes
imports of new drafts, but its former routines stay unpublished until an
administrator reviews and republishes them explicitly. Each effective channel
disable or enable is recorded in the audit log with the acting administrator,
the previous and new state, and how many routines were unpublished.

To hard-delete a channel, select **Delete channel** on its allowlist entry,
review the confirmation naming the channel, then confirm the permanent removal.
Hard deletion permanently removes the channel, all of its routines including
published routines, routine tags, tag proposals, channel and routine audit
events, and attributable import history. It is irreversible, with no undo or
restore control. Each successful hard deletion writes one
non-channel-scoped deletion audit event with the acting administrator, canonical
channel ID, display name and deleted routine count.

Deleted data is recoverable only by restoring a Railway point-in-time copy or
database backup. A restore reintroduces the deleted channel, routines, audit
events and import history from that backup point. Re-importing the channel
recreates drafts only and cannot restore deleted editorial work. Backups may
retain deleted data until their retention expiry, and the deletion audit event
follows the 90-day audit retention schedule.

The routines review list shows every draft, published and unpublished routine.
Opening a routine shows the official source preview, its publication
requirements, the current status, version and last audit action. Administrators
can correct the editorial title and tags, then save, publish or unpublish.
Publication is blocked while the source identity, editorial title, channel or
positive duration is missing, and a blocked routine stays out of public search
and detail pages. Saves and publication use optimistic concurrency: a stale
version returns a conflict and asks for a reload instead of overwriting the
first editor. Every save, publish and unpublish writes its audit event in the
same transactional database operation as the routine change. Source refreshes
keep the editorial title, tags, publication state and version while updating
source-owned metadata.

Operator recovery uses the interactive commands, which read passwords from
stdin without echoing:

```sh
npm run admin:create -- admin@example.com
npm run admin:password -- admin@example.com
npm run admin:disable -- admin@example.com
```

## Source availability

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
handles fall back to manual channel-ID entry, while the scheduled sync remains
the refresh path.

## Routine playback and sharing

A published available routine page shows its title, channel, exact duration,
editorial tags, original YouTube source link and a Play video control. Playback
is click-to-play: the page loads no YouTube script, iframe or remote thumbnail
until the visitor activates the control. Activation embeds the official player
from `https://www.youtube-nocookie.com/embed/`, and the original source link
stays available as an alternative.

A real player error, including the 101 and 150 embedding-blocked codes, shows an
alert with a Retry playback button; the routine metadata and source link stay
visible. A slow or not-yet-ready player stays in the loading state and is not
replaced by an error on elapsed time alone.
Only messages from the exact `https://www.youtube-nocookie.com` origin affect
the player, and no video is downloaded or rehosted. The Share routine control
uses the native share sheet when the device provides it and sends only the
routine title and canonical URL. Otherwise it copies the absolute routine URL
and announces success through a live region. When clipboard access is denied or
unavailable, the page keeps focus on Share, shows a selectable readonly routine
link and explains in the same live region that automatic copying did not occur.

A published source-unavailable routine keeps its stable URL and shows the
unavailable explanation in place of playback, without a play control, iframe or
video element. Draft, unpublished, disabled-channel and unknown routines still
return not-found.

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

## Daily routine and preferences

A visitor can save daily preferences for body focus, duration, discipline,
experience level, equipment and channel. Saving preferences stores only
validated browser-local values under `freeflow:preferences`; there is no
free-text preference, no account and no server-side visitor profile.

The selected daily routine is stored in `freeflow:daily-selection` as the
visitor's local calendar date, the canonical preference key and the routine id.
On the same local date with the same preference key, the stored routine is
revalidated and kept when it is still published and available. Changed
preferences never retain a routine that violates them, and a missing match
shows an explicit no-match explanation, an Adjust preferences control that moves
focus to the preferences form, and clears the stored selection instead of
silently substituting another routine.

The daily endpoint returns the deterministic ordered list of every eligible
routine with full details. The browser applies that order locally: it keeps the
stored routine when it still matches, otherwise picks the first candidate
outside the 30-entry recent-history window, and reuses the first candidate when
every candidate is recent. `freeflow:recommendation-history` records each shown
routine newest first with duplicates removed and at most 30 entries. The
Show another routine control refetches on demand and replaces the stored
selection with a different candidate, preferring one outside that history; when
only one candidate exists it keeps the routine and announces that no different
match exists. Exactly one routine is displayed at a time. Recommendation
history stays in the browser and is never sent in a request, URL or body.

When the visitor has no preferences, selection uses only the admin-curated
general pool. Administrators mark published routines eligible for that general
pool from the routine review page; each change is audited, and an unavailable
routine is never chosen. There is no synchronisation between browsers.

## Retention and data requests

Audit events are kept for a 90-day window. Retention uses an exact boundary:
events older than the cutoff are deleted, events exactly at the boundary are
retained, and newer events stay unchanged. Catalog rows stay untouched.
Disabled administrators whose profile was last updated before the cutoff are
anonymised and remain disabled without restoring access; active administrators
stay intact.

Retention is ticket #23, reviewed on 2026-12-06. Railway cron runs a daily
retention job at `15 3 * * *` with `npm run jobs:retention`. That command runs
the compiled `build/retention.js` artifact included in the image. Authorised
operators can also run the manual admin trigger at `/admin/retention`.
Admin app sign-in is email/password at `/admin/login`; GitHub and Railway
access governs the repository and deployment, not app login. Authenticated
administrators run the manual trigger, and the CLI or cron path runs the
scheduled purge.

Export and deletion requests require a request reference. No credentials,
passwords, tokens or secrets are written to audit metadata or exports. The
page re-checks the authenticated session before every action, and unauthorised
actions redirect with 303 to `/admin/login` without changing data.

Railway Hobby platform-log retention is 7 days. That is the operator answer
recorded for #23 and can be re-checked in the Railway dashboard.

Sentry server-side error reporting is active in ticket #24 for errors only.
`SENTRY_DSN` is set by the operator in the platform secret store;
`SENTRY_ENVIRONMENT` names the environment and is optional. Sentry captures
unhandled exceptions, admin action failures, sync failures, retention failures,
and startup and readiness failures. It records error diagnostics and stack
frames with the deployment revision, route id, method, status and request id.
It does not collect preferences, favourites, daily selection, recommendation
history, search text, cookies, Authorization headers, admin request bodies,
passwords, API keys or DSNs. Before capture, the Sentry error transport sanitises
the error name and message, strips query strings and query parameters so only a
pathname is kept, and redacts database URLs, Sentry DSNs and bearer tokens. Sentry
runs server-side only: there is no session replay, no user feedback, no
profiling, no custom analytics events and no client breadcrumbs with DOM or
interaction data. Delivery is time-bounded, events are dropped when the
transport is slow or unavailable, and there are no retries. The Sentry plan and
retention are confirmed by the operator in Sentry settings; this runbook does
not invent a plan or number. Never add a DSN or Sentry secret to the repository
or source control. `scripts/secrets` scans the repository for committed
secrets. No SLA is claimed. There is no user tracking. Runtime logs, audit
metadata and exports are redacted by the logger and retention tests; the audit
writers omit passwords, tokens, cookies, DSNs and connection strings.

Privacy and data requests live at `/privacy/data-request`. The server stores no
public-user favourites, preferences or recommendation history; these live only
in the browser. Visitors use the Clear my data control or browser clear site
data controls.

## Commands

| Command | Behavior |
|---|---|
| `make setup` | Install dependencies, start PostgreSQL, migrate, seed and install browsers |
| `make dev` | Start the development server at <http://localhost:5173> |
| `make build` | Build the production application |
| `make start` | Start the production build |
| `make prod` | Build then run the production build with local development configuration |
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
| `make sync` | Run the YouTube sync import once through `npm run jobs:sync` |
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
`.nvmrc` and `.node-version`. A Node upgrade updates both pin files, `engines`,
`@types/node`, the image base and the lockfile together.

Staging tracks `feature/freeflow-v1` and deploys to
<https://freeflow-staging.up.railway.app/>. Production builds `main` only after
the approved feature release. Railway uses the root `Dockerfile` with the
Dockerfile builder, not Railpack, for both environments; `railway.json` selects
that builder so a merge does not need a manual service setting.

The image uses Node 24 and the same contract in staging and production. The
builder runs `npm ci` with devDependencies and `npm run build`. A separate
production-dependencies stage runs `npm ci --omit=dev --ignore-scripts` and
passes only production `node_modules` forward. Peer auto-install is disabled in
that stage, so dev-only Vite tooling never enters the image. The runtime copies
only `build/`, production `node_modules` and `package.json`, runs as the non-root
`node` user with `NODE_ENV=production`, and starts with `npm run start`. `PORT`
and secrets come from Railway platform variables.

## Scheduled sync

Railway runs the YouTube sync in a separate sync service built from the same
repository and image. Configure its cron schedule to run every six hours, for
example `0 */6 * * *`, with the command `npm run jobs:sync`. That command runs
the compiled `build/sync.js` artifact emitted by `npm run build` and included in
the image; the manual `make sync` target invokes the same npm script after
building. Set `DATABASE_URL`,
`DATABASE_SSL`, `NODE_ENV`, `YOUTUBE_API_KEY` and `YOUTUBE_API_BASE_URL` on the
sync service. `YOUTUBE_API_KEY` is required on the sync service and stays
server-only; the web service starts and serves without it, and an optional web
value enables admin channel lookup and manual source checks with manual
channel-ID fallback. `YOUTUBE_API_BASE_URL` defaults to the official endpoint;
only local and test may override it for fixtures, while staging and production
must use `https://www.googleapis.com/youtube/v3`.

An overlapping sync skips instead of waiting: the advisory lock makes the second
run finish as `skipped` with reason `already_running` and it makes no YouTube
requests. A channel request that still fails after three bounded attempts marks
the run `failed` and records one source-item issue. Failed runs leave existing
routines, editorial fields, tags and publication state untouched, so they do not
mass-unpublish or duplicate routines, and a later successful run reconciles the
same routine identity. Administrators inspect recent runs and source-item issues
at `/admin/imports`.

The repository documents this operator configuration but cannot prove the
deployed Railway schedule. Confirm the cron setting and sync service variables
in Railway after deployment.

Build and run the image:

```sh
docker build --tag freeflow:local .
docker run --rm -e DATABASE_URL -e DATABASE_SSL -e ORIGIN freeflow:local npm run db:migrate
docker run --rm -e DATABASE_URL -e DATABASE_SSL -e ORIGIN -e XFF_DEPTH -e BETTER_AUTH_SECRET -e PORT -p 3000:3000 freeflow:local npm run start
curl --fail http://127.0.0.1:3000/health/live
```

Railway runs `npm run db:migrate` as the pre-deploy command and uses
`/health/ready` as the readiness health check. The staging and production web
roles require `BETTER_AUTH_SECRET`; startup fails before listening when it is
missing. The full deployment and rollback runbook is in
[`docs/freeflow-v1/deployment.md`](docs/freeflow-v1/deployment.md).

The image contains `build/index.js`, `build/client`, `build/migrate.js`,
`build/revision.js`, `build/sync.js`, `build/retention.js`, `build/drizzle`,
`package.json` and production `node_modules`. It does not contain source,
tests, docs, the lockfile or development tooling. The health gate uses
`/health/live` for liveness and `/health/ready` for readiness. Readiness
requires a reachable database whose applied revision is at least the build's
expected revision: it returns `200` when healthy and `503` when the database is
unreachable or behind. `/health/version` reports the non-secret build identity.

Dependency updates keep the committed lockfile, install reproducibly with
`npm ci`, and record a security review before deployment.

## Continuous integration

GitHub Actions runs the `verify`, `e2e` and `production-smoke` jobs on every push
and pull request with PostgreSQL 18. Workflows run with `contents: read`, pinned
action commits, per-job timeouts and non-persisted checkout credentials;
superseded pull-request runs are cancelled. `verify` reads the Node 24 pin file,
runs `npm ci` and `npm run verify`; `e2e` runs `npm ci`, installs Chromium,
Firefox and WebKit and runs `npm run test:e2e`. `production-smoke` builds the
exact root Dockerfile image, checks its contents, runs the pre-deploy migration
from an unrelated working directory, starts the container, checks
`/health/live` and asserts the applied revision equals the build's expected
revision.
