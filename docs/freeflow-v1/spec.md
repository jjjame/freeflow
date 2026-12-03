# Free mobility and yoga spec

## Problem and goals

Adults looking for guided mobility, stretching or yoga routines must currently search through YouTube and assess fit themselves. This product provides a focused, reviewed catalog so a visitor can find and start a suitable routine without needing an account. It is a content-discovery product, not a medical or rehabilitation service.

V1 succeeds when acceptance testing shows that a visitor can discover a routine by search and filters, play it, receive a preference-matching daily recommendation, save favourites and share links, while an admin can review and maintain the catalog without exposing drafts. No numerical engagement KPI is approved because V1 has no custom product analytics (A7).

## Users and roles

| Role | How they get access | Can | Cannot |
|---|---|---|---|
| Visitor | Open the public web app; no login | Search, filter, view and play published routines; set preferences; receive daily suggestions; manage local favourites; share links; clear local data | Access drafts or admin functions; synchronise local data across devices; publish catalog content |
| Catalog admin | Protected individual admin login | Manage channel allowlist; review imported drafts; preview and correct metadata and tags; publish and unpublish; manage taxonomy; inspect import and source-availability problems | Access visitors' browser-local favourites, preferences or recommendation history |
| Operator | Authorised GitHub and Railway access | Deploy, configure secrets, monitor service health, maintain backups and restore the catalog | Change approved product behavior without the normal approval process |

V1 has one effective admin permission level and no public creator role (A9).

## Scope

### In V1

- Responsive, installable English-language web app for general adults (A1).
- Approximately 100 admin-reviewed launch videos from allowlisted YouTube channels.
- Automatic YouTube metadata imports, deterministic routine classification and tag suggestions, followed by mandatory admin review before every publication.
- Keyword search across routine titles and channel names.
- Hierarchical body-focus, duration, discipline, experience-level, equipment and channel filters.
- Public routine details, creator attribution, official YouTube playback and shareable URLs.
- Personalised stable daily recommendations with an on-demand alternative and explicit no-match recovery.
- Browser-local preferences, favourites and recommendation state; no public accounts.
- Protected catalog administration, source-unavailability handling, operational checks and recovery procedures.
- Free access without product-run advertising or subscriptions; YouTube may show its own advertising.

### Later

- Exact production duration-range boundaries are selected after the initial catalog audit and before duration-filter implementation.
- Optional public accounts and cross-device synchronisation.
- Recently watched pages and broader watch-history features.
- Intensity and language filters.
- Capacitor-based iOS and Android apps, native push notifications, purchases and other native plugins.
- Structured programmes, progress tracking, streaks, comments, ratings and social features.
- Public creator submissions and granular editorial workflows.
- AI-assisted classification or tagging if deterministic rules prove insufficient.
- Monetisation beyond the free V1 product.
- Numerical visitor, concurrency and capacity targets before material growth.

### Never under the current product model

- Downloading, rehosting or enabling offline playback of YouTube videos.
- Medical diagnosis, injury-treatment claims or rehabilitation positioning.

## Requirements

### Public discovery and sharing

R1. Public discovery exposes only admin-published routines whose source is currently available.
  - WHEN a visitor searches, browses, filters or receives a daily recommendation THEN no draft, unpublished or source-unavailable routine appears.
  - WHEN a visitor requests the public URL of a draft or unpublished routine THEN the app shows a generic not-found page and reveals no editorial metadata.

R2. Keyword search matches routine titles and channel names case-insensitively after trimming surrounding whitespace.
  - WHEN a visitor submits a query with different letter casing from the stored text THEN matching published routines are returned.
  - WHEN a visitor submits an empty or whitespace-only query THEN all otherwise matching published routines are returned.
  - WHEN a query exceeds the documented input limit THEN the app shows a validation message and does not execute the search.

R3. Body-focus filtering supports multiple tags per routine and includes descendants of a selected parent body-focus value.
  - WHEN a visitor selects a body-focus value that has children THEN routines tagged with that value or any descendant are eligible.
  - WHEN a visitor selects full body THEN a routine must carry the full-body tag; upper-body-only and lower-body-only routines do not match merely because they are body routines.

R4. Duration filtering displays non-overlapping ranges derived from the audited catalog, and every routine detail displays its exact source duration.
  - WHEN a routine's duration equals a shared range boundary THEN it appears only in the range beginning at that boundary.
  - WHEN a routine has no valid positive duration THEN it cannot be published or included in duration-filtered discovery.

R5. Discipline, experience-level, equipment and channel filters match their editorial values exactly, and unspecified values are never guessed.
  - WHEN a visitor applies one of these filters THEN routines with an unspecified value for that facet are excluded.
  - WHEN no filter is applied for a facet THEN routines with unspecified values in that facet remain eligible.

R6. Multiple values within one facet broaden that facet, while separate facets combine as additional requirements, and public filter state is represented in the URL.
  - WHEN a visitor combines body-focus, duration and experience-level selections THEN every returned routine satisfies all three facets.
  - WHEN a visitor opens a shared filtered-results URL THEN the same selections and currently published matching results are shown.
  - WHEN no routines match THEN the app shows an explicit no-results message and a clear-filters action.

R7. Catalog results have a stable order and each matching routine appears once.
  - WHEN the same published catalog and query are loaded repeatedly THEN result ordering does not change between loads.
  - WHEN a visitor navigates through all available results THEN every matching routine is reachable without duplicate entries.

R8. A routine page shows its title, channel, exact duration, editorial tags, source link and official YouTube player, and provides a sharing action.
  - WHEN a visitor opens a published available routine THEN the creator and original YouTube source are identifiable before playback.
  - WHEN native sharing is available THEN the share action offers the routine URL through the device share sheet.
  - WHEN native sharing is unavailable THEN the share action copies the routine URL; if clipboard access fails, the app displays a selectable URL.

### Daily recommendation

R9. Daily preferences can contain body focus, duration, discipline, experience level, equipment and channel, but not a free-text search query.
  - WHEN a visitor saves daily preferences THEN subsequent daily suggestions must satisfy every specified facet.
  - WHEN a visitor has saved no daily preferences THEN suggestions come from the admin-curated general recommendation pool.

R10. The selected daily video is stable for the visitor's local calendar day and current preference set.
  - WHEN the visitor revisits on the same local day without changing preferences or requesting an alternative THEN the same selected routine appears.
  - WHEN the visitor requests another suggestion THEN a different matching routine replaces the current selection and remains stable on revisit.
  - WHEN preferences change THEN the app selects for the new preference set and never silently retains a routine that violates it.

R11. Daily selection avoids recent suggestions when enough eligible routines exist and handles exhausted or empty candidate sets explicitly.
  - WHEN at least one eligible routine has not been suggested recently THEN the app does not select a recently suggested routine.
  - WHEN every eligible routine has been suggested recently THEN the app reuses a matching routine and keeps the daily view populated.
  - WHEN exactly one eligible routine exists and the visitor requests another THEN the current routine remains and the app explains that no different match exists.
  - WHEN no published available routine matches active preferences THEN the app keeps those preferences visible, shows a no-match explanation and provides an adjust-preferences action without substituting an unmatched routine.

### Browser-local visitor data

R12. A visitor can add and remove favourites without an account, with each routine stored only once.
  - WHEN a visitor favourites a routine repeatedly THEN only one local favourite exists for that routine.
  - WHEN a favourite becomes unpublished THEN its local entry remains identifiable as unavailable and can be removed without contacting a public-user account service.

R13. Preferences, favourites and recommendation state persist locally until the visitor clears them, and all locally read values are validated.
  - WHEN local data contains malformed entries THEN the app discards only invalid entries, retains valid entries and uses safe defaults for invalid preferences.
  - WHEN a visitor uses the clear-my-data action THEN all product-owned preferences, favourites and recommendation state are removed from that browser.

R14. Unavailable browser storage does not prevent public search, routine details or YouTube playback.
  - WHEN local storage is blocked, full or malformed beyond recovery THEN the visitor can continue core discovery and is told that personal changes cannot be saved.

### Catalog import, review and taxonomy

R15. Only allowlisted channels are imported, and every import is validated before it becomes an editable draft.
  - WHEN an allowlisted channel supplies a new routine candidate THEN the app imports its source metadata and creates one draft without publishing it.
  - WHEN configured rules do not recognise a clear routine THEN the upload remains a draft flagged for admin assessment.
  - WHEN imported metadata is malformed or incomplete THEN no partial public record is created and the admin sees an import error identifying the affected source item.

R16. An admin must review every initial and future video before publication.
  - WHEN an import has not been reviewed by an admin THEN it is absent from all public entry points.
  - WHEN an admin publishes a draft THEN the app first validates source identity, title, channel and positive duration, and the reviewed routine becomes publicly discoverable.
  - WHEN an admin reviews a draft THEN the admin can preview its source and edit its editorial metadata before choosing to publish.

R17. Channel defaults and deterministic title/description rules prefill body focus, discipline, experience level and equipment for admin review.
  - WHEN a rule cannot confidently assign a value THEN that value remains unspecified and the admin can correct it.
  - WHEN an admin changes a suggested tag and publishes THEN public filters use the admin-corrected value.

R18. Metadata refreshes preserve admin editorial decisions and never change publication state automatically.
  - WHEN a refresh supplies new source metadata THEN existing admin-corrected editorial fields and publication state remain unchanged.
  - WHEN a source identity changes to an already known video THEN the admin sees a conflict rather than a second public routine.

R19. A YouTube video identity maps to at most one catalog record, and repeated operations are idempotent.
  - WHEN the same source video is imported or published more than once THEN no duplicate catalog record or public result is created.
  - WHEN an old source identifier is removed THEN it cannot be reused for a different video.

R20. The editable body-focus taxonomy rejects ambiguous names and hierarchical cycles without losing existing assignments.
  - WHEN an admin creates a tag whose trimmed, case-insensitive name already exists THEN the app rejects the duplicate.
  - WHEN an admin makes a tag its own parent or creates a longer cycle THEN the app rejects the change.
  - WHEN an admin attempts to delete a tag still assigned to routines or children THEN the app requires reassignment before deletion.

R21. Removing a channel stops future imports and removes its routines from public discovery.
  - WHEN an admin removes an allowlisted channel THEN its routines become unpublished and no new uploads are imported from that channel.
  - WHEN that channel is allowlisted again THEN its former routines remain unpublished until admin review.

R22. Concurrent admin actions do not silently overwrite one another.
  - WHEN an admin repeats a publish or unpublish submission THEN the resulting state is the same as one successful submission.
  - WHEN two admins edit different versions of the same record concurrently THEN the later submission receives a conflict and must reload instead of overwriting the earlier edit silently.

### Playback, source lifecycle and dependency failures

R23. Playback uses the official YouTube embed with a visible source link, without downloading or rehosting content.
  - WHEN a visitor starts playback THEN the request goes to YouTube and the app does not present the video as self-hosted content.

R24. Source-unavailable routines have a distinct lifecycle from drafts and admin-unpublished routines.
  - WHEN a previously published video becomes private, removed, unavailable or embedding-disabled THEN it disappears from discovery and daily selection, while its existing public URL shows a clear source-unavailable state.
  - WHEN that same published source becomes available again THEN it becomes eligible for discovery without a new publication review.
  - WHEN an import refresh fails because YouTube is slow or down THEN the app does not mark otherwise healthy routines unavailable.

R25. Dependency failures preserve the core path where possible and never expose unpublished content.
  - WHEN YouTube metadata import is slow or down THEN the existing published catalog remains usable and imports retry without creating duplicates.
  - WHEN YouTube playback is slow or down THEN routine metadata and its source link remain visible and the visitor receives a retryable playback-error state.
  - WHEN required database configuration is missing or invalid THEN startup validation fails before the app serves any request, naming the invalid setting without printing its value.
  - WHEN the catalog database is slow or down THEN bounded connection attempts end within the configured timeout and the app shows a retryable service error, preserves valid local visitor data and does not fabricate results.
  - WHEN error tracking, metrics or audit delivery fails THEN public browsing and playback requests are not held open waiting for that secondary service.

## Edge cases and errors

| E# | Situation | Expected behaviour | R# |
|---|---|---|---|
| E1 | Empty, whitespace-only or differently cased search input | Apply the documented trimming and case-insensitive behavior; empty input does not produce an error | R2 |
| E2 | Over-limit or malformed search input | Reject invalid input safely with a validation message; never execute supplied text as markup or a query fragment | R2 |
| E3 | No matching results | Show no-results feedback and a clear-filters action | R6 |
| E4 | Duration exactly on a range boundary | Include the routine only in the range beginning at that boundary | R4 |
| E5 | Missing duration or unspecified editorial facet | Missing duration blocks publication; unspecified facets are excluded only when their facet is filtered | R4, R5 |
| E6 | General body-focus selection | Include tagged descendants, but do not treat full body as a match for every body-specific routine | R3 |
| E7 | Duplicate import, publish double-submit or removed source ID | Keep one identity, make repetition idempotent and never reassign the old identity | R19, R22 |
| E8 | Duplicate tag name, self-parent, hierarchy cycle or in-use deletion | Reject the unsafe taxonomy change and preserve existing assignments | R20 |
| E9 | Direct request for draft or unpublished routine | Return generic not-found without editorial metadata | R1 |
| E10 | Previously shared routine loses its YouTube source | Hide it from discovery and daily selection; show source-unavailable at its existing URL | R24 |
| E11 | Source availability returns | Restore eligibility only if the routine remains admin-published | R24 |
| E12 | Simultaneous admin edits | Return a conflict on the stale submission and require reload | R22 |
| E13 | Channel removed and later restored | Stop imports and publication immediately; require review before restored-channel routines return | R21 |
| E14 | Corrupt local preferences, favourites or history | Discard invalid entries, retain valid entries and apply safe preference defaults | R13 |
| E15 | Browser storage blocked or full | Keep discovery and playback usable; disclose that changes cannot be saved | R14 |
| E16 | Device timezone changes | Use the new local calendar day for subsequent selection; never reuse a stored selection that violates current preferences | R10 |
| E17 | One or zero alternative daily matches | Keep the current match for one result; show no-match recovery for zero results | R11 |
| E18 | YouTube import timeout, quota failure or malformed response | Preserve the current public catalog, report import failure and retry without mass-unpublishing or duplication | R15, R24, R25 |
| E19 | YouTube player failure | Keep routine information and source link available with a retryable error | R25 |
| E20 | Catalog database failure or invalid database configuration | Refuse to start before serving on invalid configuration; otherwise end bounded connection attempts promptly, show a retryable service error and preserve local data; do not expose cached drafts or invent results | R25 |
| E21 | Favourite later becomes unavailable | Let the visitor identify and remove it without requiring an account | R12, R24 |
| E22 | Malicious YouTube metadata or admin-entered content | Treat it as untrusted text, encode output and prevent script execution | R15, NF6 |
| E23 | Removed admin or changed admin permissions | Deny the next request under the old access and require current authorisation | NF4 |
| E24 | Shared filters after catalog or taxonomy changes | Restore valid selections, ignore obsolete values with visible feedback and never display an ineligible routine | R6 |

## Non-functional

NF1. **Scale and targets:** V1 supports approximately 100 reviewed launch videos. No numerical visitor, concurrency, latency or availability target has been approved; capacity must be reassessed before material growth. This is a stated limit on claims, not a performance guarantee.

NF2. **Usability and accessibility:** The public app supports current stable Chrome, Firefox, Safari and Edge, including iOS Safari and Android Chrome. Product-owned navigation, forms and controls target WCAG 2.2 AA, keyboard operation, screen-reader labels, visible focus, touch use and responsive layouts. YouTube-player accessibility and captions remain partly source-dependent (A8).

NF3. **Privacy:** Public preferences, favourites and recommendation state remain in the browser until cleared through the product or browser. The server stores catalog data, admin account data and security/operational records, but no public-user health profile. The privacy notice discloses that YouTube embeds and media requests can share browser/network information with Google; privacy-enhanced embedding is used where feasible (A6).

NF4. **Admin authentication and sessions:** Admin session identifiers are unguessable, rotated at login and privilege changes, protected against cross-site request forgery and valid only until configured expiry, logout, credential change or admin removal. Removed access fails on the next request. Exact session lifetimes are an open configuration value, not an unlimited-session allowance.

NF5. **Authentication abuse and audit:** Admin login failures return generic messages and repeated attempts are throttled. Successful and failed logins, permission changes, publish/unpublish actions and security-relevant configuration changes produce audit records without storing secrets. Public routine identifiers may be enumerable because they never grant access to non-public records.

NF6. **Application security:** All external metadata and admin input are validated and output-encoded. The app derives its public origin, CSRF/origin checks, absolute links and secure-cookie policy from one canonical configured origin; in staging and production that origin is an absolute `https://` URL matching the public host. Behind Railway's edge it trusts only the documented proxy headers for protocol, host and client address, and ignores client-supplied forwarded values outside that trusted path (A14). Required production configuration is validated before any entrypoint listens, migrates or seeds; a missing, blank or invalid required value, including a localhost database URL in staging or production, stops the process with a non-zero exit and an error that names the setting but never prints its value. Secrets live only in managed platform storage and never enter source control, logs, error messages or public browser data. Database connections state TLS explicitly, keep certificate verification enabled and never silently disable it (A17). Production uses security headers, server-side authorisation on every admin mutation and locked dependencies with reviewed security updates.

NF7. **Operability:** Production exposes liveness and readiness checks and collects structured logs, error tracking, request failure/latency metrics, import failures and source-availability failures. Readiness returns 200 when the database is reachable and the applied migration revision is greater than or equal to the build's expected revision; a database ahead of the build is allowed so rollback is not blocked, and readiness returns 503 only when the database is unreachable or behind. Database access uses one bounded pool per process, capped at 10 connections with a 5-second connect timeout and a 30-second idle timeout, and readiness uses a bounded query through the same configuration (A16). Application logs are structured JSON containing timestamp, level, event, role, request or run identifier and a sanitised error name and message; they never contain `DATABASE_URL`, secrets, SQL parameters, visitor preferences or favourites, or admin-entered content. Log delivery is non-blocking and never holds a public request open. Alerts identify failed imports and unhealthy production service. Logging, metrics and alerting remain secondary to the public critical path (A11).

NF8. **Backup and recovery:** Recurring backups include the catalog, admin corrections, taxonomy and admin records because editorial work cannot be reconstructed from YouTube alone. A restore is tested before public launch and after material recovery-process changes. Numerical recovery-point and recovery-time objectives remain open.

NF9. **Delivery:** Local, staging and production configuration are documented in one environment matrix covering at least database connection, database TLS mode, canonical origin, auth secret, YouTube API key, error-tracking DSN, port, environment name and pool/timeout settings, marking each as required or optional, secret or server-only, and its default. Staging and production deploy through one project-specific, multi-stage Docker production image tailored to this SvelteKit application, not a generic example container definition or different build mechanisms per environment. The image is built on the Node 24 pin. Beyond its base runtime, the final image contains only the compiled `build/` artifact, including `build/index.js`, `build/client` static assets, `build/migrate.js`, `build/revision.js` and `build/drizzle`, production dependencies and `package.json`. It runs as a non-root user with `NODE_ENV=production`. Development dependencies, application source, tests, documentation, `.opencode/`, repository metadata, operational files such as `compose.yaml` and `docker/`, `.env.example`, the top-level `drizzle/` source, and build, type-check or lint tooling configurations never enter the final image. Migrations run with production dependencies only, from the compiled migration artifact inside the image, before the application starts. The same formatting, linting, type-checking, automated tests and production build run in CI before deployment. The build runs with development dependencies; the runtime and migrations run with production dependencies only, from a compiled migration entrypoint, with migration files included in the runtime artifact and resolved independently of the working directory. Node 24 LTS is pinned identically for local, CI and Railway, and the image base follows the same Node 24 pin; a Node upgrade changes the pin, engine range, types, image base and lockfile together (A15). The `production-smoke` check builds the exact image that is deployed from the committed lockfile, runs it with explicit valid database and origin configuration, and proves the production path in order: full-dependency build, production-only install, migrate against a disposable PostgreSQL 18 database, start, liveness check and an assertion that the applied migration revision equals the build's expected revision. It also asserts image contents: the compiled server, `build/client`, `build/migrate.js`, `build/revision.js`, `build/drizzle/meta/_journal.json`, `package.json` and production dependency markers including `node_modules/pg` are present, while source, tests, documentation, `.opencode/`, repository metadata, operational, build and type-check tooling files, build intermediates such as `.svelte-kit`, and all development dependencies are absent. This check is required on pull requests and main alongside `verify` and `e2e`, and fails if the runtime needs a development-only tool or a working-directory-relative migration path; `verify` and `e2e` remain source-based and unchanged. Schema and migration metadata must stay in sync, with a CI check. The synthetic seed command refuses to run outside development and test. The staging service builds `feature/freeflow-v1`; production builds `main` only after the approved feature release. Every deployment records its source branch and commit SHA, the operator verifies them before accepting it, and a deployment whose revision cannot be identified is not acceptable (A20); an image deployment also records which builder produced the image. A final delivery ticket follows the staging deployment, health gate and rollback runbook work; it does not gate earlier staging deploys, but the `main` release is blocked until staging evidence from the image exists: the staging health check, the image-based `production-smoke` result and recorded image-content evidence. Reducing what Railway receives from GitHub is out of scope: the repository clone continues to include documentation, tooling files and git history, and V1 does not promise a trimmed release branch, a trimmed tag or a CI-pushed prebuilt image (AD5). Production releases use controlled migrations, deployment health checks and rollback procedures; failed migrations or health checks prevent a release from replacing healthy service. CI workflows run with least privilege, pin every action to a full commit SHA, bound job time, cancel superseded pull-request runs and never expose secrets to untrusted pull-request jobs.

NF10. **Installability and connectivity:** The V1 web app is mobile-first and installable where the browser supports installation. Catalog discovery and YouTube playback are online experiences; installation does not claim offline catalog or video functionality (A12).

NF11. **Analytics:** No custom product-analytics tracker is required in V1. Operational measurements and platform-provided metrics must not be represented as user-engagement analytics (A7).

NF12. **Retention and deletion:** Browser-local data is deleted through the clear-my-data action or browser controls. Admin account, audit and operational-record retention requires a documented schedule and authorised deletion/export procedure; exact retention periods remain open.

## Constraints

- SvelteKit with TypeScript is the preferred stack for Design; React is not required.
- GitHub is the source host and Railway is the deployment target, with a verified production build and automated formatting and linting.
- YouTube is the source and playback provider; official embeds, attribution and source links are mandatory.
- The initial catalog contains approximately 100 reviewed videos.
- The product is free in V1 and has no product-run ads or subscriptions.
- The web app comes first; Capacitor iOS and Android packaging is later and needs a deliberate static-client/hosted-service boundary.
- No fixed public launch deadline, visitor target, concurrency target or availability SLA has been supplied (A10).

## Assumptions and open questions

### Approved working assumptions

A1. V1 uses an English-language interface; a language filter is added only for a multilingual catalog.
A2. Search covers at least titles and channel names, and public routine/filter URLs are shareable and indexable.
A3. Parent body-focus selections include descendants; values within a facet broaden it, facets combine conjunctively and filters live in the URL. Full body remains a distinct editorial tag rather than a universal match.
A4. Production duration boundaries await the initial catalog audit; boundary behavior is specified before those numeric values are chosen.
A5. Confirmed source-unavailable routines leave discovery and daily selection, show an unavailable state at existing URLs and can recover if still admin-published.
A6. YouTube can receive browser/network information; a privacy notice and privacy-enhanced embeds are required where feasible.
A7. No custom product-analytics tracker is required in V1.
A8. Product-owned controls target WCAG 2.2 AA, while YouTube captions and some player behavior depend on the source.
A9. A small trusted admin team uses one permission level; granular roles and public submissions are absent.
A10. The small public launch has no contractual performance/availability SLA or fixed launch deadline.
A11. Monitoring, backups, restore testing, secrets management and deployment health checks are production requirements.
A12. Installation does not imply an offline catalog or offline playback.
A13. Admin account recovery is handled by a trusted operator in V1; no public self-service reset flow is required.

### Amendment assumptions (2026-12-03, not confirmed by the user)

A14. Railway's edge currently presents one trusted proxy hop with `x-forwarded-proto`, `x-forwarded-host` and `x-forwarded-for`; `XFF_DEPTH=1` is the initial value and must be re-verified against a real staging request before client-IP rate limits depend on it. If the topology differs, update the configuration and tests together.
A15. Node 24 LTS may resolve to the latest 24.x patch locally, in CI and on Railway; exact patch pinning is not required for this amendment. `@types/node` tracks the Node 24 major.
A16. Pool defaults of 10 connections, a 5-second connect timeout and a 30-second idle timeout are initial operational values, not capacity commitments; tune them from Railway metrics.
A17. `DATABASE_SSL` is explicit in staging and production. Private-network connections may use `disable` only with documented network isolation; connections leaving that network use `require`. Certificate verification is never silently disabled.
A18. The build can emit the migration entrypoint with existing build tooling without adding a runtime dependency. The exact artifact path is an implementation detail as long as resolution is module-relative and `drizzle/` ships with the artifact.
A19. The regenerated `0000_snapshot.json` describes the existing `0000_initial` schema and requires no SQL migration. If `drizzle-kit generate` reports a real schema diff, that diff is resolved as a separate approved change rather than hidden in this pre-flight.
A20. Railway deployment metadata exposes the source branch and commit SHA. If it does not, ticket #3 adds a non-secret build identifier so the deployed revision remains verifiable; the pre-flight code ticket does not absorb that work.
A21. The live Railpack failure is a source-branch and configuration error, not evidence for or against B1-H4, M1-M5 or L1-L3. The static audit remains the basis for those findings until the pre-flight and #3 run against `feature/freeflow-v1`.

### Open configuration questions for Design or catalog audit

O1. What exact duration ranges fit the audited initial catalog? This must be resolved before duration-filter implementation.
O2. What numerical latency, traffic, availability, backup-recovery and restoration-time targets should be adopted if the launch grows beyond the current small-scale envelope?
O3. What concrete admin session lifetimes, login throttles, input-length limits and admin/audit retention periods should production configuration use? Standard secure defaults may be proposed in Design and require design approval.
