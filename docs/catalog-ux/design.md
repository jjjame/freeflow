# Catalog UX technical design

This design amends `docs/freeflow-v1/design.md` for the requirements approved in
`docs/catalog-ux/spec.md` and `docs/catalog-ux/decisions.md`. Everything not changed here
remains as in V1: one SvelteKit/TypeScript application, PostgreSQL, Drizzle migrations,
Railway delivery, official YouTube embeds and mandatory admin review.

## Architecture

- **Decided — keep one deployable SvelteKit service.** Channel lookup, deletion, tag rules,
  backfill, admin form actions and public reads stay in the existing web process. The sync job
  remains the existing one-shot Railway cron/CLI. No new backend, queue, cache or provider.
- **Recommended — isolate the new rules in pure modules.** `channel-identity` parses and
  normalises channel input; `tag-rules` matches seed aliases against stored source text. Both
  are unit-tested without a database. Server modules own DB transactions and the optional
  YouTube lookup client.
- **Decided — the browser never calls the YouTube Data API.** The admin server resolves
  handles/URLs with the optional `YOUTUBE_API_KEY`; the public browser only loads the official
  privacy-enhanced player after explicit visitor action.
- **Decided — deletion is one PostgreSQL transaction.** The channel, its routines, routine
  tags, tag proposals, channel/routine audit events and attributable import history commit or
  roll back together. Public routine detail, daily selection and search count/page reads use a
  read-only `REPEATABLE READ` transaction so a commit between their queries cannot expose a
  routine without its tags or a count and page from different catalog states. Imports are
  serialised with the existing sync advisory lock.
- **Recommended — per-channel `ImportRun` rows.** The current run has no channel FK, so a
  channel cannot be the deletion scope. New runs record one channel; a skipped lock run stays
  channel-less. Historical multi-channel runs remain channel-less and unattributable.

```text
Admin browser ── form actions ── SvelteKit ── PostgreSQL
                                   │  ├─ channel-identity (pure parse)
                                   │  ├─ tag-rules (pure deterministic match)
                                   │  └─ optional YouTube lookup client ── official Data API
                                   │
Railway cron ── jobs:sync ── YouTube Data API ── validated drafts
                                   │  └─ first-import tag application
Visitor ── SSR/JSON + local state ── SvelteKit
   └── privacy-enhanced YouTube iframe after click-to-play
```

## Stack and tooling

- **Decided — unchanged stack.** Node 24 LTS, SvelteKit, TypeScript, `adapter-node`,
  PostgreSQL 18, Drizzle ORM with checked-in migrations, `pg`, Zod, Vitest, Playwright,
  `axe-core`, Prettier, ESLint, `svelte-check` and the existing Docker/Railway contract.
- **Recommended — no new dependency.** URL parsing uses the WHATWG `URL` API, JSON/form
  validation uses Zod, and matching uses built-in Unicode-aware regular expressions.
- New server modules: `channel-identity` (shared pure parser), `server/channel-lookup`
  (official API client and error mapping), `server/channel-deletion` (transactional delete),
  `tag-rules` (pure matcher), `server/tag-proposals` (proposal/backfill/apply) and additions to
  `player.ts`.
- Tests use the existing Vitest projects and Playwright projects. Database tests run against
  the disposable PostgreSQL test database; YouTube calls use injected fixtures, never live
  quota.

## Data model

| Entity | Change and integrity |
|---|---|
| `Channel` | Keep UUID, unique `youtube_channel_id`, display name, enabled, timestamps. Add nullable `youtube_handle` as normalised context only (lowercase, no leading `@`); it is never the key. Hard delete replaces the V1 "retained" rule. Existing `updated_at` remains the optimistic token for display-name and status edits. |
| `Routine` | No new field. `channel_id` remains required and references `channels(id)`; the delete service removes routines explicitly. Add an index on `channel_id` for deletion and channel filters. |
| `RoutineTag` | Keep composite PK and `tag_id` restrict. Add `ON DELETE CASCADE` for `routine_id` so a routine delete cannot leave join rows; the delete service still removes them explicitly and counts first. |
| `Tag` | Keep kind, name, normalised name, slug and nullable body-focus parent. Retire `tags_id_kind_unique` after channel defaults are gone; it exists only for the old defaults FK. |
| `TagAlias` | New: UUID, `tag_id` FK on delete cascade, `alias`, `normalized_alias`, timestamps. Unique `(tag_id, normalized_alias)`; index `normalized_alias`. A trigger normalises the alias with NFKC, trim, whitespace collapse and lowercase. Aliases never create tags. |
| `RoutineTagProposal` | New: UUID, `routine_id` FK on delete cascade, `tag_id` FK on delete cascade, `origin` (`backfill` or `suggest`), `status` (`pending`, `applied`, `dismissed`), `created_at`, `applied_at`, `applied_by_user_id` FK to admin user. Unique `(routine_id, tag_id)`; index `(routine_id, status)`. This makes repeated backfill/suggest idempotent. |
| `ChannelDefaultTag` | Retire. Delete every row in the expand release; drop the table and its tag-kind unique index in the contract release. Routine tag assignments are untouched. |
| `ImportRun` | Add nullable `channel_id` FK to `channels(id)` with `ON DELETE CASCADE`; index `(channel_id, started_at)`. New sync runs are per enabled channel; the admin imports list joins the channel display name and labels a null-channel row as sync-wide. A lock-skipped run has no channel. `ImportIssue` stays run-scoped and is removed through its existing run cascade. |
| `AuditEvent` | No schema change. Channel-scoped events are selected by `entity = 'channel' AND metadata->>'channelId'`; routine events by `metadata->>'routineId'`. The single deletion event is written with no `channelId`. |

### Seeded taxonomy

**Recommended — seed the following exact vocabulary and aliases.** The data migration inserts
only missing values by `(kind, normalized_name)` and never creates a tag at match time. The
local/test seed mirrors the same list idempotently.

| Kind | Tag | Parent | Aliases (normalised) |
|---|---|---|---|
| body_focus | Full Body | — | `full body` |
| body_focus | Upper Body | — | `upper body` |
| body_focus | Lower Body | — | `lower body` |
| body_focus | Hips | Lower Body | `hips` |
| body_focus | Hamstrings | Lower Body | `hamstring`, `hamstrings` |
| body_focus | Shoulders | Upper Body | `shoulder`, `shoulders` |
| body_focus | Neck | Shoulders | `neck` |
| body_focus | Core | — | `core`, `core strength`, `abdominal`, `abdominals`, `abs` |
| body_focus | Back | — | `back` |
| body_focus | Hip Flexors | Hips | `hip flexor`, `hip flexors` |
| discipline | Mobility | — | `mobility` |
| discipline | Yoga | — | `yoga` |
| discipline | Stretching | — | `stretching` |
| discipline | Combination | — | `combination` |
| experience_level | Beginner | — | `beginner` |
| experience_level | Intermediate | — | `intermediate` |
| experience_level | Advanced | — | `advanced` |
| equipment | Mat | — | `mat` |
| equipment | Blocks | — | `block`, `blocks`, `yoga block`, `yoga blocks` |
| equipment | Strap | — | `strap` |

Core and Back are top-level body-focus values so selecting Full Body does not pull in every
Core or Back routine. Hip Flexors is a child of Hips, so the existing descendant filter makes
Hips include Hip Flexors. The `yoga` alias can co-match `yoga block`; that is deterministic and
allowed, but it is recorded as a matching risk below.

### Migration order (expand/contract)

1. **Expand identity and attribution:** add `channels.youtube_handle`, add
   `import_runs.channel_id` and indexes, add `routines.channel_id` index, and add
   `ON DELETE CASCADE` to `routine_tags.routine_id`.
2. **Expand tags:** create `tag_aliases` and `routine_tag_proposals`, their triggers and
   indexes.
3. **Seed data:** insert the taxonomy and aliases above idempotently. This is a data migration,
   not the guarded development seed, so production receives the vocabulary without
   `db:seed`.
4. **Retire defaults data:** delete every `channel_default_tags` row. The table remains in this
   release so the previous app version can still read it during the deploy window. Routine tag
   assignments and public channel filtering are untouched.
5. **Deploy the new code:** the channel form/server stops reading defaults; sync writes
   per-channel runs; new routines use alias rules; admin can delete and backfill.
6. **Contract release (separate deploy, after the code release is stable and a pre-migration
   backup exists):** drop `channel_default_tags` and `tags_id_kind_unique`, remove their schema
   exports, retention counts and tests.

Existing routines and routine tags are not rewritten by the migration. Existing channels keep
their canonical IDs and have null handles. Historical import runs remain null-channel because a
multi-channel run cannot be attributed reliably; deletion removes their attributable issue rows
by source ID where possible (see below).

## Key flows

### 1. Channel registration

1. The admin submits a URL or handle to the `resolve` action. The pure parser trims and
   NFKC-normalises the value, accepts an optional `http(s)` scheme, `youtube.com`,
   `www.youtube.com` or `m.youtube.com`, an optional trailing slash, and ignores query/hash on
   accepted paths. Accepted paths are `/channel/UC...`, `/@handle`, `/c/<name>`,
   `/user/<name>` and `/<name>`. A bare `@handle` or `handle` is treated as the same bare-handle
   form, case-insensitively. A bare value matching the strict canonical ID shape is rejected in
   the main field and directed to manual entry; a non-ID value beginning with `UC` is still a
   handle.
2. Empty, whitespace-only, spaced text, `/watch`, `/playlist`, `/shorts`, `/embed`, `/results`,
   another host, an unsupported path, an invalid handle or a malformed channel ID returns a
   validation failure. No API call is made and the submitted value is preserved.
3. `/channel/UC...` extracts and validates the canonical ID locally with
   `^UC[A-Za-z0-9_-]{22}$`; no API call. For a handle, the server calls the official
   `channels?part=snippet&forHandle=<handle>` endpoint. `/user/<name>` uses
   `forUsername=<name>`. `/c/<name>` and `youtube.com/<name>` try `forHandle` then `forUsername`
   and merge candidates by canonical ID. `/@handle` and bare handles use `forHandle`.
4. A missing, blank or invalid `YOUTUBE_API_KEY` yields `unavailable` with reason
   `missing_key`; it never fails web startup. Network errors, non-2xx responses, rate limits,
   unauthorised responses and malformed bodies yield `unavailable` with `request_failed` or
   `invalid_response`. Lookup requests are bounded and are not retried in the admin request.
   The action logs only the reason and source kind, never the submitted handle/URL or key.
5. Zero candidates returns `no_match`; lookup failure returns `unavailable`. Both keep the
   submitted input in the form, explain the accepted forms and offer manual entry. One candidate
   returns a resolved form with the canonical ID, editable display name, resolved handle/URL as
   read-only context and `method = 'lookup-single'`. More than one distinct canonical ID returns
   every candidate with display name and ID and requires an explicit choice.
6. Candidate state across requests is stateless hidden form data: the candidate ID/name pairs
   and the selected ID are submitted with the `choose` action. The server validates the shape
   and that the selected ID is one of the submitted IDs; it then returns the resolved form with
   `method = 'lookup-selected'`. A missing or unknown selection is rejected with a validation
   message and no registration. This is not a security boundary because the manual fallback is equally
   available to a trusted admin, but it satisfies the explicit-selection requirement without new
   server state. All distinct candidates are shown; there is no auto-selection.
7. The `register` action requires an enabled admin session and an exact canonical ID shape plus
   a non-blank display name. It writes the channel in one transaction. The canonical ID is the
   unique key; the handle is context. A duplicate pre-check and the existing unique constraint
   both reject a duplicate; the action names the existing channel and creates no second row.
   Two rapid submissions therefore create at most one channel. A duplicate writes no audit.
8. Manual fallback is always available as a secondary disclosure. It accepts a raw
   `^UC[A-Za-z0-9_-]{22}$` ID and a required display name, performs no API call, and follows the
   same duplicate rules. A missing display name or malformed ID is rejected while preserving the
   other fields.
9. Successful registration writes `channel.registered` with `channelId`, canonical ID, handle
   context, `method` (`lookup-single`, `lookup-selected`, `manual`) and lookup outcome
   (`resolved`, `no_key`, `no_match`, `failed`) but no submitted URL, raw handle or key.
   Re-adding a previously deleted canonical ID creates a new channel UUID and fresh drafts on
   the next scheduled or manual sync; nothing is republished and no immediate import runs.
10. The channel edit action changes display name only using the existing `updated_at` optimistic
    token. The status toggle remains a separate enable/disable action but also submits the
    current `updated_at` token, so a stale toggle returns a conflict instead of silently
    overwriting another admin. The resolved identity is read-only. No default-tag action or
    field remains.

Legacy synthetic IDs remain readable by the existing permissive stored-ID check, but all new
registrations, URL IDs and manual IDs use the strict 24-character `UC` pattern. Test fixtures
for the registration path are updated to valid IDs.

### 2. Channel deletion

The UI adds a distinct `Delete channel` action and no undo/restore control. `requestDelete`
loads the channel and returns an in-page confirmation naming the channel and warning in text
(not colour alone) that all routines (including published), audit events and import history will
be permanently removed. It makes no database change. Cancel simply returns to the list. The `delete` action is POST-only, requires an enabled admin
session and CSRF/origin checks, and re-verifies the admin inside the service transaction.

Ordered transaction:

1. `BEGIN`; set a bounded lock timeout; acquire `pg_advisory_xact_lock` on the existing sync
   lock key. This waits for any running sync and prevents a new sync from starting; a lock
   timeout returns a retryable failure with no changes.
2. Lock the channel row `FOR UPDATE`. If absent, commit and report `absent` without an audit
   event. This makes repeated and concurrent deletes idempotent.
3. Verify the actor is a current enabled admin.
4. Select and lock all routines of the channel and collect their IDs, video IDs and count.
5. Delete `routine_tags` and `routine_tag_proposals` for those routine IDs (or rely on their
   cascades; the service still issues the explicit deletes so the order is observable).
6. Delete routine-scoped audit events by `metadata->>'routineId' = ANY(routineIds)`, then
   channel-scoped audit events by `entity = 'channel' AND metadata->>'channelId'`.
7. Delete import runs with `channel_id` equal to this channel (their issues cascade). Also
   delete attributable legacy `import_issues` whose `source_item_id` is the channel's canonical
   ID or one of the deleted video IDs. Legacy multi-channel run rows remain channel-less; they
   are not attributable to one channel.
8. Delete the routines, then the channel.
9. Write exactly one non-channel-scoped audit event: action `channel.deleted`, entity
   `channel_deletion`, actor in `actor_user_id`, `created_at` automatic, metadata
   `{ youtubeChannelId, displayName, deletedRoutineCount }`. It has no `channelId`, no routine
   titles and no visitor data, so no channel deletion can remove it. It follows the existing
   audit retention schedule and is not editable through any admin UI.
10. `COMMIT`.

If any step fails, roll back everything, log a sanitised failure and write no audit event.
Public reads see the pre-commit state or the post-commit state, never a partial catalog;
detail, daily and search reads hold one snapshot across their multiple queries.
Concurrent deletes serialise on the channel row; the loser sees `absent` and writes no second
event. A running import is waited for or excluded by the advisory lock; a sync starting during
deletion records a skipped run. A deleted routine's public URL returns the existing generic
404, and no channel routines remain in discovery, filters or daily candidates. Because the
routine and its unique YouTube video ID are removed, a later re-import creates a new routine;
V1 R19's no-reuse rule applies only while a record exists.

### 3. Auto-tagging, suggest-tags, and backfill

**Rule engine (pure).** `tag-rules` receives stored source title/description and a tag/alias
snapshot loaded once per sync run or admin action. It NFKC-normalises and lowercases the text,
collapses whitespace, and matches each normalised alias as a whole phrase using Unicode
letter/number boundaries. This is case-insensitive and prevents `abs` matching `absolute`,
`core` matching `score`, or `block` matching `blocking`. A leading quantity is not part of the
alias, so `1 block` matches `block`, `2 blocks` matches `blocks`, and `three yoga blocks` matches
`yoga blocks`; the seed includes singular and plural aliases for Blocks. Matching is
deterministic and produces no tags for unknown phrases. It never writes `tags`.

**Facet selection.** All matched `body_focus` tags and all matched `equipment` tags are
proposed. For `experience_level` and `discipline`, exactly one matched tag is proposed; if two
or more different tags match, that facet is left unspecified. A tag matched by several aliases
counts once. Results are sorted by kind, lower name and ID for stable output.

**First import.** On the new-routine insert path only, the sync computes matches from the
validated stored title/description and inserts `routine_tags` rows in the same transaction as
the draft. Channel defaults are gone. The routine remains a draft and absent from public
entry points. If no alias matches, no tags are added. Refresh transactions continue to update
source title, description, duration, classification and source status only; they never add,
remove or re-evaluate tags, whether automatic or manual.

**Manual suggest-tags.** The admin routine page has a `Suggest tags` action. It computes current
matches, stores pending proposals with `origin = 'suggest'`, and shows them with checkboxes. It
does not change routine tags, version or publication state. A current match that was previously
applied or dismissed but is no longer on the routine is reset to pending so the admin can
reconsider it; a match already on the routine is not re-proposed. Applying selected proposals
adds tags, marks proposals applied, increments the routine version, and writes an audit event;
unselected proposals are left pending or dismissed. Discarding marks proposals dismissed
without changing tags. Applying never changes `status`, `source_status` or `general_daily`.

**Published backfill.** A one-time admin action on the imports page acquires a backfill advisory
lock and processes routines in small per-routine transactions. Drafts: add matched tags with
`ON CONFLICT DO NOTHING`; bump version and audit only when a row is actually added. Published
routines: create pending `backfill` proposals with `ON CONFLICT DO NOTHING`; never change tags,
version or publication state. Routines with no match or an ambiguous single-value facet get no
proposal for that facet. Re-running backfill makes no duplicate assignments or proposals and
does not resurrect applied/dismissed proposals. The action reports sanitised counts; a failure
in one routine rolls back that routine only and is logged, without blocking public reads.

**Applying published proposals.** The admin selects pending proposals and submits with the
current routine version. The transaction locks the routine, validates the version, adds the
selected tag IDs, marks the proposals applied, increments the version and audits
`routine.tags.applied`. Publication state is unchanged. A stale version returns a conflict and
requires reload. Applied tags can still be edited or removed through the normal routine form.

### 4. Playback

Current implementation verified in the repository:

- `buildEmbedUrl` always sends `autoplay=1` and no `origin`.
- The routine page inserts the iframe only after the facade button, but `play()` starts a
  five-second timer that unconditionally sets `error` and removes the iframe.
- Player messages are accepted only from `https://www.youtube-nocookie.com`; the page sends one
  `{ event: 'listening' }` message on iframe load.
- Existing browser tests assert a timeout error for a slow player and for a ready-but-not-playing
  player; those assertions conflict with R30 and must be replaced.

**Root-cause candidates, not findings.** (a) `autoplay=1` can be blocked or interrupted by
autoplay policy. (b) The five-second timer converts a slow or working player into an app error,
which matches the reported start-stop-then-error symptom but is an app-side defect, not proof of
the cause. (c) The missing `origin` parameter and single handshake can make player error/state
messages unreliable. (d) The source may be non-embeddable or owner-restricted (player errors
101/150) even though direct `youtube.com` playback works. (e) The iframe lacks `playsinline` for
mobile Safari. The playback ticket starts with a reproduction record (two routines, two
channels, Chromium/Firefox, direct YouTube), then fixes the definite app-side defects.

**Configuration change.** The page keeps the click-to-play facade and renders no iframe on load.
The embed URL uses the privacy-enhanced host with `enablejsapi=1`, `origin` set to the canonical
app origin, `playsinline=1`, and **no `autoplay` parameter at all**. The visitor's facade click
loads the player; the official player controls start media. No media starts before that click.

**States and errors.** States are `idle`, `loading`, `ready`, `playing`, `error`. The fixed
timeout is removed. `onReady`/`onStateChange` move the player forward; no elapsed time can create
an error. `onError` creates a real error state with a mapped message: 101/150 means embedding is
blocked and directs the visitor to YouTube; 2/5/100 and unknown codes mean the player could not
start. The error state keeps all routine metadata, the source link and a Retry action. Retry
returns to `loading`, reinitialises the iframe without an autoplay parameter and requires a new
explicit play action. A slow or never-ready player stays in a loading state with the source link
visible; it is not replaced by a timeout error. Source-unavailable routines keep the V1
unavailable lifecycle, and client-only failures never change publication or source status.

### 5. Local favourites and daily state after deletion

The favourite status endpoint already distinguishes `missing` (deleted, draft or unpublished)
from `unavailable` (published but source-unavailable) and returns 503 on service failure. The
favourites page will render `missing` as a local dead entry with the exact message "This routine
is no longer available.", the stored title/channel snapshot as context and a local Remove
action; the title is not linked. The entry remains until Remove or clear-my-data and does not
block other favourites. `unavailable` keeps the V1 unavailable presentation. A network or 503
failure shows a retryable per-entry error and never marks the entry dead; other favourites
remain usable.

The daily selection code already keys the stored selection by date and preference set and
replaces it when the routine is absent from the returned candidates; the replacement is saved
for the same local day. The client also prunes the stored recommendation history to IDs present
in the returned eligible candidate set, discarding deleted, draft and currently unavailable
references without touching history on a service failure. A 503 keeps the selection and shows
the retryable service error. No server schema change is needed; tests cover deletion of the
stored selection, exhausted candidates and service failure.

## Environments

- **Local (Recommended):** unchanged `make setup`, `make dev`, `make verify`, `make test`.
  `YOUTUBE_API_KEY` is optional; without it the admin lookup shows the manual fallback. A local
  `.env.local` may hold a test key; it stays ignored.
- **CI:** unchanged required checks `verify`, `e2e` and `production-smoke`. `verify` runs
  format check, lint, type check, Drizzle metadata check, unit, integration and build; `e2e`
  runs the built app against a migrated disposable database. YouTube lookup uses injected fetch
  fixtures; no live quota.
- **Staging/production:** the same Docker image and Railway environment. `YOUTUBE_API_KEY`
  becomes optional for the web entrypoint and remains required by `jobs:sync`. A missing or
  invalid web key enables manual fallback and never blocks startup. The key stays server-only.
- **Configuration contract:** add `YOUTUBE_API_KEY` (optional web, required sync, secret,
  server-only) and `YOUTUBE_API_BASE_URL` (optional web/sync, server-only; non-production may
  override for fixtures, production must be the official `https://www.googleapis.com/youtube/v3`).
  `loadConfig('web')` reads both optionally; `loadConfig('sync')` keeps its required-key rule.
  `locals` carries them to the admin actions only. `.env.example` and the environment matrix are
  updated. No new provider, runtime or deployment mechanism is introduced.

## Delivery

- Ticket branches start from and merge back to `feature/freeflow-v1`; staging tracks that
  branch and production builds `main` only after the approved feature release. The V1 Docker,
  pre-deploy migration, health-check and rollback contracts are unchanged.
- **Migrate in expand/contract order.** The code release ships migrations 1-4 and the new
  behaviour. The contract drop of `channel_default_tags` is a separate follow-up release after
  the code release is stable and a fresh backup exists; do not drop it in the same pre-deploy
  step that must keep the previous release rollback-compatible.
- A failed pre-deploy migration aborts the release before traffic switches. Roll back by
  redeploying the prior recorded release. The contract release is not rollback-compatible
  without a database restore; record its commit SHA and take the pre-contract backup.
- No generated data, build output or ticket drafts are committed.

## Testing strategy

**Unit (Vitest).**

- Channel parser: every accepted URL/handle form, optional scheme/www/mobile/trailing slash,
  case-insensitive handles, `@handle` equivalence, bare `UC...` redirect to manual, malformed
  and unsupported forms, empty input, strict ID shape, handle normalisation, candidate dedupe.
- Lookup client: `forHandle`/`forUsername` selection, zero/one/many candidates, missing key,
  non-2xx, malformed JSON, network failure, no key in logs, dedupe by canonical ID.
- Tag rules: exact Core/Core strength/abdominal/abs, Back, Hip Flexors, Blocks aliases, casing,
  punctuation boundaries, whole phrase, leading quantities, plural/singular, multiple
  body/equipment, single vs multiple discipline/experience, unknown phrases, deterministic
  repeats and no tag creation.
- Player: embed URL has no autoplay parameter, exact privacy-enhanced origin, `origin` and
  `playsinline`, error code mapping, event parsing and origin rejection.

**Integration (Vitest + PostgreSQL 18).**

- Migrations create the new columns/tables/indexes; the seed is idempotent; the defaults table
  is empty in the expand release and gone after the contract.
- Registration: single, manual, duplicate, malformed, concurrent duplicate, audit metadata and
  no audit on failure; re-add after delete creates a new UUID.
- Deletion: row counts for routines, tags, proposals, audit and import history; the single
  non-channel-scoped event content; repeated delete is `absent`; concurrent delete writes one
  event; delete during a held sync lock skips the sync or waits; a public read sees pre- or
  post-delete state; a forced mid-transaction failure rolls back everything.
- Import attribution: new runs are per channel; deleting a channel removes its runs and issues;
  legacy issue cleanup by canonical/video ID; refresh preserves tags.
- Backfill: drafts add tags once, published gets pending proposals only, repeat run is
  idempotent, apply adds tags without changing status and is optimistic-version safe, discard
  changes no tags, proposals cascade on routine/channel delete.
- Favourites/daily: deleted routine status is `missing`, service failure is 503, daily selection
  replacement is stable, stale selection/history references are pruned and no-match recovery
  works.

**Browser (Playwright, Chromium/Firefox/WebKit).**

- Admin resolve/ambiguous/no-match/no-key/manual/duplicate flows; candidate choice required;
  form retains input; candidate list, destructive confirmation and proposal controls have
  keyboard, visible-focus, narrow-viewport and axe checks; no defaults fields.
- Delete confirmation names the channel, cancel changes nothing, confirm removes the public
  routine and local favourite/daily states recover; repeated delete reports absent.
- Tag proposals appear for a published routine, apply changes tags but not status, and refresh
  does not alter them.
- Playback: no iframe or YouTube request before click; after click no autoplay parameter; error
  101/150 shows source fallback and metadata; real error shows Retry; slow/never-ready beyond
  five seconds does not show an error; retry reloads without a page reload; source-unavailable
  state is unchanged; axe and touch checks.

**Acceptance evidence.** The playback ticket records `docs/catalog-ux/playback-evidence.md`
with at least two routines from two channels, Chromium and Firefox (plus the existing WebKit
run), direct playback of the same sources on `youtube.com`, the observed before/after result,
browser versions, date and whether the original symptom reproduced. CI proves the app-side
matrix with stubbed players; the manual record covers real YouTube behaviour.

Commands:

```sh
scripts/verify-red                 # unit, integration and e2e RED/verification loop
scripts/verify-full                # format, lint, typecheck, db check, unit, integration, build
scripts/runtime-setup              # dependencies, browsers, database, migrate, seed
scripts/runtime-qa-start           # normal and failure QA servers
scripts/runtime-cleanup            # stop QA servers and local database
scripts/secrets                    # gitleaks secret scan
npm run test:unit -- <file>
npm run test:integration -- <file>
npm run test:e2e -- <file>
```

Every ticket writes and runs its narrow failing test first, then adds no unrelated scope.
Browser-visible tickets include keyboard, responsive and axe checks; data tickets include
migration and rollback coverage.

## Security

- **Admin authorisation and CSRF (Decided, NF1).** Every resolve, choose, register, edit,
  delete, suggest, apply and backfill action verifies the current admin session and enabled
  profile on the server and runs through SvelteKit origin/form-action checks. Deletion is never
  a GET. A disabled or expired admin gets no mutation and no audit event.
- **Untrusted input (Decided, NF1).** Zod/parser validation covers URLs, handles, IDs, tag IDs,
  proposal IDs and versions. Svelte escapes all output, including display names, source text and
  candidate names. No submitted URL is fetched; only the configured official YouTube base URL
  is called, which prevents SSRF and page scraping.
- **Lookup key (Decided, NF5).** The key is read only by the server config, never enters
  `PUBLIC_` data, browser code, logs or error messages. Startup validation names a setting but
  never its value.
- **Audit integrity (Decided, R15/NF1).** The deletion event is written in the delete
  transaction with no channel link; no admin UI edits audit rows. Channel-scoped audit and
  import history are deleted as required, and the event remains the deliberate exception.
- **Playback (Decided, R28-R31).** The player remains the official privacy-enhanced iframe; the
  CSP keeps only the required YouTube frame origins, no YouTube script source, no wildcard and
  `media-src 'none'`. Removing autoplay and the timeout does not weaken the player sandbox.
- **Rate limiting.** No new public endpoint is added. Admin lookup uses the existing
  authenticated admin surface; YouTube quota is an operational risk, not a new trust boundary.

## Operations

- **Structured logs (Recommended, NF6).** Log `channel.lookup.failed` with reason and source
  kind, `channel.lookup.manual_fallback`, `channel.deleted` with deleted routine/import counts,
  `channel.delete.failed` with a reason, and backfill started/completed/failed with counts. Never
  log submitted URLs, handles, display names, routine titles, keys or database URLs. Delivery
  stays non-blocking.
- **Audit.** Registration, edit, enable/disable, tag proposal apply/dismiss, backfill and
  deletion produce audit events without secrets. Deletion removes channel-scoped audit and
  import history and leaves the one deletion event.
- **Backups and retention (Decided, NF3/NF4).** Hard deletion is reversible only by Railway PITR
  or a database backup; a restore returns the catalog to the backup point and may reintroduce
  deleted channels, routines, audit events and import history. The runbook states that re-import
  recreates drafts only and cannot restore deleted editorial work; backups may retain deleted
  data until expiry. The deletion audit event follows the 90-day audit retention. Take a
  pre-migration backup before the contract drop and record the restore procedure with the V1
  restore drill.
- **Backfill operability.** The admin action is bounded and per-routine; it does not hold public
  requests. A failed run reports counts and remains safe to repeat. No custom analytics is added.

## Risks and open questions

1. **Playback root cause is not proven.** The observed start-stop-then-error is recorded, not
   diagnosed. The definite app-side defects (autoplay, five-second timer, missing origin/handshake)
   are fixed, but real-network evidence may reveal a YouTube-side cause. The reproduction ticket
   is required before claiming the fix; needs user acceptance of the evidence.
2. **Candidate state is stateless hidden form data.** It is not tamper-proof; a trusted admin
   can bypass it with the manual fallback, which has equal power. If the user wants a
   tamper-proof selection record, a short-lived server-side lookup table is the alternative;
   needs approval if required.
3. **`ImportRun` history.** New runs are per channel, but historical multi-channel runs have no
   reliable channel attribution. They remain channel-less; only attributable issue rows are
   removed. This is the design's reading of R9; needs confirmation if all legacy rows must be
   removed.
4. **Proposal apply semantics.** A11 says applying "sets the four auto-taggable facets to the
   proposed values" while unrelated manual tags remain. This design applies proposals
   **additively** and leaves existing manual tags and facets without proposals unchanged, because
   there is no provenance on `routine_tags`. If replacement semantics are required, proposal
   storage needs a manual/automatic provenance or a destructive apply confirmation; needs
   approval.
5. **Draft backfill semantics.** The design adds draft tags without removing existing tags, to
   avoid destroying manual corrections. If "drafts are updated automatically" must mean replace
   each facet, this is a different migration/backfill rule; needs approval.
6. **Taxonomy placement.** Core and Back are top-level body-focus values; Hip Flexors is under
   Hips. This avoids Full Body descendant false positives. A5 delegates Back placement; needs
   confirmation of the exact taxonomy.
7. **`/c/` and legacy URL resolution.** `/c/<name>` and `youtube.com/<name>` try `forHandle`
   then `forUsername`; some custom URLs may resolve to nothing and fall back to manual. This is
   the official-API limit, not a scraping exception.
8. **Contract migration timing.** Dropping `channel_default_tags` in the same pre-deploy as the
   code release would break the previous release during the migration window. The design uses a
   separate contract release; if the project must ship one release, leave the empty table in
   place and schedule the drop later.
9. **Strict ID pattern vs legacy data.** New registrations use `^UC[A-Za-z0-9_-]{22}$`, while
   existing synthetic/legacy stored IDs stay readable. Test fixtures and any old allowlist
   entries with non-standard IDs must be reviewed; needs confirmation.
10. **`yoga` alias overlap.** "yoga block" can produce both discipline Yoga and equipment Blocks.
    This is deterministic and permitted, but may be noisy; the seed can be narrowed later only
    with a new decision.
11. **Two-click playback.** With no autoplay parameter, the facade click loads the player and
    the visitor uses the player control to start media. If a single click must start playback,
    the app needs an explicit IFrame API command path (and a CSP/script decision); R28/R30
    wording should be confirmed.
12. **Admin lookup quota.** Repeated ambiguous/no-match lookups consume YouTube quota. No new
    throttle is added in this design; needs an operational limit if usage grows.
13. **Deletion can wait for a sync.** Deletion serialises with the existing sync lock; a long
    or stuck sync makes deletion fail after the bounded lock timeout with a retryable message.
    This is deliberate concurrency safety, but the operator should know how to inspect a stuck
    sync. No cancellation mechanism is introduced.

## Definition of done

A ticket is done when its acceptance criteria pass through the normal admin/public entry point
on staging, its narrow RED tests pass, `scripts/verify-full`, `scripts/verify-red` and the
required CI checks `verify`, `e2e` and `production-smoke` pass on the merge commit, and no
earlier slice regresses. Data tickets include migrated integration coverage; admin tickets include
authorisation, CSRF, audit and axe coverage; playback includes the browser matrix and the
recorded real-source evidence. The hard-deletion and backup/retention procedure, the
environment matrix and the tag vocabulary are documented. The contract migration is not
accepted until a pre-contract backup and restore check are recorded.
