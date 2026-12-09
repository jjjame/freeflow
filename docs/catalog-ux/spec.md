# Catalog UX spec

## Problem and goals

Catalog admins need low-friction channel registration, a complete deletion path, a simpler channel form, deterministic tags prepared for review, and reliable click-to-play playback. The shipped V1 product remains in force except where this document amends it explicitly. Hard deletion is irreversible and deliberately trades in-app recoverability for a clean catalog; database restore is the only recovery path. Success is acceptance testing of the flows below through the normal admin and public entry points; no new engagement metric is introduced.

## Users and roles

| Role | How they get access | Can | Cannot |
|---|---|---|---|
| Visitor | Open the public web app; no login | Search, filter, view and play published routines; keep local favourites and daily state; remove dead local entries; clear local data | Access drafts or admin functions; restore a deleted routine; publish content |
| Catalog admin | Protected individual admin login | Register or re-add a channel by URL, handle or manual ID; choose between ambiguous candidates; edit display name and status; review candidates and proposed tags; correct routine tags; hard-delete a channel and its routines with explicit confirmation | Undo a delete; recover deleted history from the app; configure platform secrets; restore a backup |
| Operator | Authorised GitHub and Railway access | Configure the optional admin lookup key and secrets; run backups and point-in-time restores; inspect operational logs | Change approved product behaviour; recover a single deleted channel without restoring the database |

V1's one effective admin permission level and absence of a public creator role remain unchanged.

## Scope

### In this round

- Channel registration by full URL or bare handle, official YouTube API resolution with an optional admin-side key, candidate selection, manual channel-ID fallback and editable auto-filled display name.
- Distinct hard deletion of a channel with all its routines (published included) and all channel-scoped audit and import history, plus explicit consequences for public URLs, local favourites and local daily state.
- Channel form reduced to display name, resolved identity and status; all channel-default tag groups and rows removed; routine tags unchanged.
- Deterministic auto-tagging of routines from stored title and description for body focus, equipment, experience level and discipline; first-import application to drafts; mandatory review; refresh preservation; manual suggest-tags; one-time draft backfill and published proposals.
- Playback reproduction and fix: click-to-play, no autoplay, app-side player configuration, real error handling, source-link fallback and retry without a fixed-timeout error.

### Later

- Immediate import when a channel is added or re-added; the next scheduled or manual sync is the current behaviour (A1).
- Spaced display-name search for channels.
- AI-assisted or probabilistic tagging.

### Never under the current product model

- In-app undo or restore of a hard-deleted channel or routine.
- Automatic creation of tags by auto-tagging.
- Automatic re-tagging of published routines without review.
- Reintroduction of channel-level default tags without a new decision.
- Changing the playback provider away from YouTube.

## Requirements

Requirement, edge-case and non-functional IDs in this document are local to `catalog-ux`. V1 requirements are referred to as `V1 R#`.

### Channel registration and identity

R1. Channel registration accepts exactly these forms: `youtube.com/channel/UC...`, `youtube.com/@handle`, `youtube.com/c/...`, `youtube.com/user/...`, `youtube.com/<handle-or-legacy-name>`, a bare `@handle`, and a bare handle without `@`; `@handle` and `handle` are equivalent. A raw `UC...` channel ID is accepted only through the manual fallback in R6, and spaced display-name search is not performed.
  - WHEN an admin submits any accepted form THEN the app normalises it to a channel ID or handle and begins resolution.
  - WHEN the input is empty, whitespace-only, malformed, a display name alone or an unsupported URL form THEN the app shows a validation message and performs no lookup.

R2. Resolution parses channel IDs and supported URLs locally first, then resolves handles through the official YouTube Data API from the admin server using the optional admin-side `YOUTUBE_API_KEY`; it uses `channels?forHandle=` or `channels?forUsername=` as appropriate and never scrapes YouTube pages.
  - WHEN a supported channel-ID URL is submitted THEN the canonical ID is extracted without an API call.
  - WHEN a handle is submitted and a key is configured THEN resolution uses the official API.
  - WHEN no key is configured THEN the app keeps the manual channel-ID fallback available and does not fail startup.

R3. Ambiguous lookup requires an explicit admin choice and never auto-selects a channel.
  - WHEN lookup returns more than one distinct channel THEN the app shows every candidate with its display name and canonical channel ID and requires the admin to select exactly one.
  - WHEN the admin submits without selecting from an ambiguity list THEN the app blocks the submission with a validation message.

R4. A lookup with no match or a failed lookup keeps the submitted input and offers the manual fallback; it never becomes an unhandled server error.
  - WHEN lookup returns zero matches, no key is configured, or the API is unreachable, rate-limited, unauthorised or malformed THEN the app retains the admin's input, explains the accepted forms and offers manual channel-ID entry.
  - WHEN lookup fails and the admin completes registration through R6 THEN the channel is created successfully.

R5. The canonical YouTube channel ID is the unique channel key; the handle is stored only as context.
  - WHEN lookup succeeds THEN the app auto-fills an editable display name from the resolved channel and shows the resolved URL or handle as read-only context.
  - WHEN lookup is unavailable THEN the app requires a display name and shows the manually entered channel ID as the identity.
  - WHEN the submitted canonical ID already belongs to a channel THEN the app rejects the duplicate and names the existing channel; it creates no second record.

R6. The manual fallback accepts a raw `UC...` channel ID and creates the channel without an API lookup.
  - WHEN a manual ID is submitted without a display name THEN the app rejects the submission with a validation message.
  - WHEN a manual ID is malformed or does not have the required channel-ID shape THEN the app rejects it with a validation message and preserves the other form values.
  - WHEN a manual ID duplicates an existing channel THEN R5's duplicate rule applies.

R7. Adding or re-adding a channel does not start an import immediately.
  - WHEN a channel is added or re-added THEN it waits for the next scheduled sync or an admin-triggered manual sync before videos are imported.
  - WHEN no sync has run since the channel was added THEN no routines from that channel are present.

### Channel deletion

R8. Hard deletion is a distinct destructive admin action, separate from the existing enable/disable status control.
  - WHEN an admin chooses Delete THEN the app shows an explicit confirmation naming the channel and warning that all of its routines, including published routines, and all of its audit and import history will be permanently removed.
  - WHEN the admin cancels or dismisses the confirmation THEN no channel, routine, audit event or import history changes.

R9. A confirmed deletion hard-deletes the channel and its complete current catalog footprint.
  - WHEN deletion succeeds THEN the channel record, every routine of that channel regardless of publication or source state, every audit event scoped to that channel, and every import run and import issue attributable to that channel are removed.
  - WHEN the deletion completes THEN no routine is unpublished and retained as a recoverable record through the delete path and no in-app recovery record exists.

R10. The delete path is admin-authorised, transactional and concurrency-safe.
  - WHEN a non-admin or an expired session submits the delete THEN the app denies it and changes nothing.
  - WHEN deletion races with an import or a public read THEN public discovery sees either the complete pre-delete state or the complete post-delete state, never a partial state or orphaned rows.
  - WHEN the delete submission is repeated THEN the first successful request deletes, later requests report that the channel is absent, and no duplicate deletion event is created.

R11. A routine deleted with its channel returns the same generic not-found state as a draft or unpublished routine.
  - WHEN any visitor or crawler requests a deleted routine's public URL THEN the app shows generic not-found with no editorial metadata and no redirect.
  - WHEN discovery, filtering or daily selection runs after deletion THEN none of that channel's routines appear.

R12. Re-adding the same YouTube channel creates a fresh channel and fresh drafts; it restores nothing.
  - WHEN a deleted channel is re-added THEN a new channel record is created, videos are imported as new drafts on the next scheduled or manual sync, and no former routine or publication is restored.
  - WHEN a video from the deleted channel is re-imported THEN it is allowed to create a new routine record; while a routine record exists, V1 R19's single-identity rule still applies.

R13. A local favourite that points at a deleted routine becomes a local dead entry, because the server can no longer identify the routine.
  - WHEN a stored favourite's routine request returns not-found THEN the app shows a dead entry with the message "This routine is no longer available.", keeps the stored title and channel snapshot as context, and offers a Remove action.
  - WHEN the visitor removes the dead entry THEN removal is local and immediate and requires no account.
  - WHEN the routine request fails with a network or service error rather than not-found THEN the app shows a retryable error and does not mark the favourite dead.
  - WHEN the routine still exists but is source-unavailable THEN V1 R12's unavailable behaviour applies instead of the dead entry.
  - WHEN the visitor does not remove a dead entry THEN it remains until removal or the clear-my-data action and does not block other favourites.

R14. Local daily-recommendation state that references a deleted routine recovers without showing a broken selection.
  - WHEN the stored daily selection or recent history references a routine that is no longer in the eligible set or returns not-found THEN the app discards that reference, selects a replacement satisfying the current preferences for the same local day and stores it.
  - WHEN no eligible routine matches after the discarded reference THEN the app shows V1's no-match explanation and adjust-preferences action.
  - WHEN the lookup fails because the catalog service is unreachable rather than the routine being gone THEN the app keeps the selection and shows V1 R25's retryable service error instead of silently replacing it.
  - WHEN a replacement is selected THEN it remains stable for the local day until preferences change or the visitor requests another suggestion.

R15. The deletion itself is recorded as a deliberate, non-channel-scoped audit exception to the rule that deletes channel audit history.
  - WHEN a channel hard-delete succeeds THEN exactly one deletion audit event survives, is not linked to the deleted channel record and is not removed by any channel deletion.
  - WHEN that event is written THEN it records the acting admin, timestamp, action, deleted canonical channel ID, display name and the count of routines deleted, with no routine titles or visitor data.
  - WHEN a delete is denied, cancelled or fails THEN no deletion event is written.
  - WHEN the channel is already absent and deletion is retried THEN no additional event is written.

R16. Deletion is irreversible without a database restore.
  - WHEN an admin or operator wants to reverse a deletion THEN the app offers no undo or restore action and the only recovery path is restoring a backup or point-in-time copy.
  - WHEN a restore is performed THEN the catalog returns to the backup point and may reintroduce deleted channels, routines, audit events and import history; re-import alone does not restore deleted editorial work.

### Channel form and defaults

R17. The admin channel form contains only the display name, the resolved channel identity and the status.
  - WHEN an admin opens the form for a new or existing channel THEN no body-focus, discipline, experience-level or equipment default fields are present.
  - WHEN the admin saves the form THEN only display name and status are editable channel settings; the resolved identity remains read-only context.

R18. All channel-default tag rows are retired and deleted; routine tags are untouched.
  - WHEN this round is applied THEN every existing channel-default row, including discipline defaults, is deleted and no channel-level tag remains.
  - WHEN an existing routine is viewed after the cleanup THEN its routine tag assignments are exactly as before.
  - WHEN a visitor filters by channel THEN public channel filtering behaves as in V1.

### Automatic tagging

R19. Auto-tagging extracts body focus, equipment, experience level and discipline from the routine's stored source title and description only, using deterministic rules.
  - WHEN a routine is first imported THEN the app evaluates its stored title and description.
  - WHEN neither text contains a recognised value for a facet THEN that facet receives no tag.
  - WHEN tagging runs THEN it does not use YouTube creator tags, external signals, AI or probabilistic classification.

R20. A routine may carry multiple body-focus and multiple equipment tags but at most one experience level and at most one discipline.
  - WHEN several body-focus or equipment values match THEN all of them are proposed.
  - WHEN several experience levels or several disciplines match THEN that facet is left unspecified rather than guessed.
  - WHEN exactly one experience level or discipline matches THEN that single value is proposed.

R21. First import applies auto-extracted matches automatically to the editable draft, without publishing.
  - WHEN a new draft is created THEN matched tags are filled in automatically.
  - WHEN tags are filled in THEN the routine remains a draft and is absent from public entry points.
  - WHEN the admin corrects or removes a suggested tag and publishes THEN public filters use the admin-corrected values.

R22. Auto-tagging runs only on first import, and refresh preserves existing tags.
  - WHEN a routine is refreshed THEN its existing tags, whether automatic or manual, remain unchanged and no automatic re-tagging occurs.
  - WHEN an admin invokes the explicit suggest-tags action THEN the app computes proposals from the current stored title and description and shows them for review.
  - WHEN proposals are shown THEN no routine tag changes until the admin applies them, and applying them never changes publication state.

R23. Matching is deterministic, case-insensitive and whole-phrase after normalisation.
  - WHEN a matching phrase appears with different letter casing or surrounding whitespace THEN it matches.
  - WHEN a phrase appears only as part of a longer unrelated word THEN it does not match.
  - WHEN a leading quantity precedes a tag phrase, such as `1 block`, THEN the quantity is normalised and the tag matches.
  - WHEN the same text is processed repeatedly THEN the same matches are produced.

R24. The seeded taxonomy carries the aliases and hierarchy required for these matches.
  - WHEN text contains `core`, `core strength`, `abdominal` or `abs` THEN it matches body-focus Core.
  - WHEN text contains `block`, `blocks` or `yoga block` THEN it matches equipment Blocks.
  - WHEN text contains Hip Flexors THEN the tag is a child of Hips, and selecting Hips in public filtering includes Hip Flexors through V1 R3.
  - WHEN Back appears in source text THEN the Back body-focus tag matches; its exact parent placement is a taxonomy detail for Design (A5).

R25. This feature seeds the tags and aliases it needs, including Core, Back, Hip Flexors and the Blocks aliases; auto-tagging never creates a tag.
  - WHEN auto-tagging finds a phrase with no seeded tag or alias THEN it ignores that phrase and creates nothing.
  - WHEN the seed is applied THEN the named tags and aliases exist and existing V1 taxonomy values remain available.

R26. Existing routines receive a one-time backfill with review protection for published content.
  - WHEN the backfill runs THEN existing drafts are updated automatically and published routines receive reviewable tag proposals.
  - WHEN a published routine has proposals THEN its tags do not change until an admin applies them, and applying them does not change its publication state.
  - WHEN the backfill is run repeatedly THEN it creates no duplicate tag assignments, no duplicate proposals for the same routine and proposal, and does not change already applied tags.

### Playback

R27. The playback failure is treated as platform-wide until reproduction proves otherwise, and acceptance evidence covers the agreed matrix.
  - WHEN the fix is accepted THEN reproduction evidence covers at least two routines, two channels, app playback in Chromium and Firefox, and direct playback of the same sources on `youtube.com`.
  - WHEN the observed failure is recorded THEN it is described as playback starting and stopping within a few seconds, followed by the app's error; that observation is not treated as a root-cause finding.

R28. Playback is click-to-play only and never starts media on page load.
  - WHEN a routine page loads THEN no autoplay parameter is sent and no YouTube media starts before an explicit visitor action.
  - WHEN the visitor activates the player control THEN the official privacy-enhanced YouTube player starts.

R29. The app configures the player correctly and handles real player errors, with a source-link fallback when embedding is blocked.
  - WHEN YouTube reports a player error or embedding is blocked THEN the app keeps the routine metadata and source link visible and offers the source-link fallback and a retry action.
  - WHEN embedding is blocked THEN the app does not wait for YouTube to change its behaviour and does not turn the page into an unhandled error.

R30. Playback failure has a recoverable retry state and never substitutes a fixed-timeout error for a loading or working player.
  - WHEN a real error occurs THEN the app shows the failure with a Retry action and keeps the routine metadata and source link.
  - WHEN Retry is activated THEN the app returns to a loading state, reinitialises the player and does not autoplay without that action.
  - WHEN a player is still loading or is working beyond any internal timeout THEN the app does not replace it with an error on the basis of elapsed time alone.
  - WHEN Retry succeeds THEN playback continues in the same page without a reload.

R31. A client-side playback failure does not change publication or source availability.
  - WHEN only the client player fails or embedding is blocked THEN the routine keeps its V1 publication state and shows R29's fallback rather than a generic not-found.
  - WHEN a source check confirms the video is private, removed, unavailable or embedding-disabled THEN V1 R24's source-unavailable lifecycle applies at the routine's existing URL.
  - WHEN YouTube playback is slow or down THEN routine metadata and the source link remain visible with the retryable state.

## Edge cases and errors

| E# | Situation | Expected behaviour | R# |
|---|---|---|---|
| E1 | Empty, whitespace-only or malformed channel input | Show validation, perform no lookup, preserve the form | R1 |
| E2 | `@handle`, `handle` or a supported URL for the same channel | Resolve to the same canonical channel; reject only as a duplicate if already registered | R1, R5 |
| E3 | Handle differs only by letter casing | Treat it as the same handle under the case-insensitive matching assumption | R1, A7 |
| E4 | Lookup returns several candidates | Show all candidates and require an explicit selection; never auto-pick | R3 |
| E5 | Lookup returns zero matches | Retain the input, explain accepted forms and offer manual channel ID | R4 |
| E6 | Lookup key missing, invalid, rate-limited, unauthorised or API down | Retain the input and offer manual entry; do not fail startup or return an unhandled error | R2, R4 |
| E7 | Manual channel ID malformed or duplicate | Reject with a validation message; duplicate follows R5 | R6 |
| E8 | Display name left blank after a successful lookup | The auto-filled editable name is present; the admin may change it before saving | R5 |
| E9 | Display name left blank when lookup is unavailable | Reject the submission with a validation message | R5, R6 |
| E10 | Channel submitted twice in quick succession | Create at most one channel; the duplicate submission shows the existing-channel rejection | R5 |
| E11 | Delete confirmation cancelled | No channel, routine, audit or import record changes | R8 |
| E12 | Delete races with a running import or a public request | Finish with a complete pre-delete or post-delete state; never orphan or expose drafts | R10 |
| E13 | Delete submission repeated | First succeeds; later attempts report absent/unchanged and write no second deletion event | R10, R15 |
| E14 | Shared URL of a deleted routine | Generic not-found, no metadata, no redirect | R11 |
| E15 | Deleted channel re-added | Fresh channel; drafts appear only after the next scheduled or manual sync; nothing republished | R7, R12 |
| E16 | Same video re-imported after its routine was deleted | New routine record allowed; no duplicate while a record exists | R12 |
| E17 | Favourite points at a deleted routine | Show a local dead entry with a remove action; remove locally on request | R13 |
| E18 | Favourite request fails due to a service or network error | Show a retryable error and do not mark the favourite dead | R13 |
| E19 | Favourite points at a source-unavailable but not deleted routine | Use V1's unavailable favourite behaviour, not the deleted dead entry | R13 |
| E20 | Stored daily selection points at a deleted routine | Discard it, select a valid replacement for the same day or show no-match recovery | R14 |
| E21 | Daily request fails because the catalog service is down | Keep the selection and show the retryable service error; do not treat it as deletion | R14 |
| E22 | Deletion succeeds | One non-channel-scoped deletion event survives; all channel-scoped audit and import history is removed | R9, R15 |
| E23 | Channel form old default tag rows exist | Delete every channel-default row; routine tags stay unchanged | R18 |
| E24 | Auto-tag phrase is unknown or unseeded | Assign no tag and create no tag | R25 |
| E25 | Several experience levels or disciplines match | Leave that facet unspecified | R20 |
| E26 | Alias, casing, whole-phrase and leading-quantity variants | Match deterministically as specified; no partial-word match | R23 |
| E27 | Refresh after manual tag correction | Preserve the corrected tags; do not auto-re-tag | R22 |
| E28 | Suggest tags or backfill proposals on a published routine | Show proposals; change nothing until the admin applies them | R22, R26 |
| E29 | Backfill is run twice | No duplicate assignments, duplicate proposals or changes to applied tags | R26 |
| E30 | Player is slow but still loading or working | Do not show a timeout-based error | R30 |
| E31 | Player reports a real error or embedding is blocked | Keep metadata and source link; show a retryable error and source-link fallback | R29, R30 |
| E32 | Source is confirmed unavailable after a refresh | Show V1 R24's source-unavailable state, not generic not-found | R31 |
| E33 | Backfill or playback failure occurs while visitors browse | Public discovery, details and daily selection remain usable | NF7 |

## Non-functional

NF1. **Security and admin authorisation (amends V1 NF5, NF6):** every channel lookup, candidate choice, manual-ID submission and deletion is authorised on the server and protected against cross-site request forgery. The admin-side YouTube key stays server-only, never appears in browser code, logs or error messages, and submitted URLs, handles and IDs are treated as untrusted and output-encoded. No YouTube page scraping is permitted. The deletion audit event is not editable through the normal admin UI.

NF2. **Audit scope (amends V1 NF5):** channel creation, re-add, manual fallback use and deletion success or failure produce audit records without secrets. On channel deletion, channel-scoped audit events and import history are removed as R9 requires, and the single non-channel-scoped deletion event in R15 survives. Other V1 admin-mutation audit obligations remain in force.

NF3. **Backup and recovery (amends V1 NF8):** recurring backups include the catalog, routine tags, admin corrections and admin records because editorial work cannot be reconstructed from YouTube. Hard deletion is recoverable only by restoring a database backup or point-in-time copy; a re-import recreates routines as drafts and cannot restore deleted editorial work. Backups may retain deleted data until their retention expires. A restore is tested before public launch and after material recovery-process changes. Numerical recovery-point and recovery-time objectives remain open (V1 O2).

NF4. **Retention and deletion (amends V1 NF12):** a documented hard-deletion procedure states that deletion removes current channel, routine, channel-scoped audit and import rows, that the R15 deletion event follows the audit retention schedule, and that backup copies persist until backup expiry. Exact retention periods remain open (V1 O3). Browser-local favourites and daily state are deleted through the visitor's remove or clear-my-data actions.

NF5. **Configuration and delivery (amends V1 NF9):** the environment matrix documents `YOUTUBE_API_KEY` as optional for the admin lookup and still required by the sync job. A missing key does not block web or admin startup and yields the manual fallback; an invalid, unauthorised or rate-limited key makes lookup fall back under R4 rather than stopping the process. The key remains server-only and secret. No new provider, runtime or deployment mechanism is introduced.

NF6. **Operability (amends V1 NF7):** structured logs record channel-lookup failures and fallback use, and deletion success or failure with sanitised counts, without submitted handles, URLs, titles or other admin-entered content. Log delivery is non-blocking and never holds a public or admin request open. Repeated lookup failures and failed deletions remain visible to operators without exposing secrets.

NF7. **Critical-path resilience:** public discovery, routine details, daily selection and playback remain usable when channel lookup fails, tag backfill runs or a channel deletion is in progress. Lookup and deletion failures never expose drafts, fabricate results, discard valid form input or leave partial catalog state. Playback failures stay retryable and keep the source link. Secondary logging and audit work must not delay these paths.

NF8. **Usability and accessibility:** the candidate list, channel form, destructive confirmation, tag proposals and playback retry state target the V1 WCAG 2.2 AA, keyboard, screen-reader, visible-focus and touch expectations. The destructive confirmation names the channel and its consequences without relying on colour alone.

## Changes to V1 requirements

| V1 item | Effect | This spec |
|---|---|---|
| V1 R1, E9 | Deleted routine URLs now also return generic not-found | R11 |
| V1 R10, R11, E16, E17 | Daily state must also recover when its stored routine was deleted | R14 |
| V1 R12, E21 | A deleted routine is dead/not-found, not merely unavailable; local dead-entry behaviour is defined | R13 |
| V1 R17 | Channel defaults are removed; deterministic title/description rules with aliases and hierarchy replace the prefill | R19-R25 (supersedes R17) |
| V1 R18 | Preserved: refresh never changes editorial tags or publication state | R22 |
| V1 R19, E7 | Hard deletion removes the routine identity; a fresh re-import creates a new record, while the no-reuse rule holds while a record exists | R12 |
| V1 R21, E13 | Superseded: channel removal hard-deletes the channel, its routines and its history; re-adding creates a fresh record and re-imports drafts | R8-R12 |
| V1 R24 | Preserved: confirmed source unavailability keeps its distinct lifecycle and is not replaced by a playback error | R31 |
| V1 R25, E18, E19 | Supplemented: lookup outages fall back to manual entry, and playback uses retry without a fixed-timeout error | R4, R29, R30 |
| V1 NF5 | Amended: channel-scoped audit is deleted; one non-channel-scoped deletion event survives | R15, NF1, NF2 |
| V1 NF7 | Supplemented: lookup and deletion failures are logged without admin content | NF6 |
| V1 NF8 | Amended: hard deletion is recoverable only by database restore; backups may retain deleted data until expiry | R16, NF3 |
| V1 NF9 | Amended: the YouTube key also has an optional admin lookup use with a manual fallback | NF5 |
| V1 NF12 | Amended: the hard-deletion and backup-retention procedure is documented | NF4 |

V1 R2-R9, R13-R16, R18, R20, R22-R23 and NF1-NF4, NF6, NF10-NF11 remain in force unchanged.

## Constraints

- SvelteKit with TypeScript, PostgreSQL, GitHub and Railway remain the approved stack, hosting and delivery path.
- YouTube remains the only source and playback provider; official embeds, attribution and source links are mandatory.
- Channel resolution uses the official YouTube Data API from the server and never page scraping.
- The admin-side lookup key is optional; the sync job still requires its key.
- The catalog remains free, with no product-run advertising or subscriptions.
- The product remains in English and supports the V1 browsers and installation contract.

## Assumptions and open questions

A1. Adding or re-adding a channel imports on the next scheduled sync (currently every six hours) or a manual sync; it does not trigger an immediate import. If immediate import is required, that is a new decision.
A2. The existing enable/disable status action remains, and "status" in the reduced channel form refers to it; hard delete is additional.
A3. Auto-tagging reads only the stored source title and description and does not use YouTube creator tags or other external signals this round.
A4. Alias and hierarchy matching is deterministic, case-insensitive and whole-phrase, with leading quantities normalised; it does not use AI or probabilistic classification.
A5. Back is seeded as a body-focus tag; its exact parent placement is a taxonomy detail for Design.
A6. The destructive confirmation is a safety expectation within the delete flow, not a separate product flow.
A7. Handle matching is case-insensitive, and `@handle` and `handle` are equivalent forms. This extends the approved equivalence to casing.
A8. A manual channel ID is validated as a channel ID with the required `UC` shape; the exact pattern and length are a Design detail. A display name is required in this path.
A9. A local favourite that cannot be found remains a removable dead entry until the visitor removes it or clears local data; it is not deleted silently.
A10. The deletion audit event is the deliberate non-channel-scoped exception allowed by D7. It is written once per successful deletion, has no link to the deleted channel record, and follows the audit retention schedule.
A11. Applying suggest-tags or backfill proposals sets the four auto-taggable facets to the proposed values; a facet with no proposal and unrelated manual tags remain unchanged. The admin may discard or edit proposals before applying.
A12. The full seed vocabulary beyond the named Core, Back, Hip Flexors and Blocks values comes from the existing V1 taxonomy; Design defines the exact seeded list. Auto-tagging never creates a tag.
A13. The open V1 configuration questions remain open: exact audit retention (V1 O3) and numerical recovery targets (V1 O2).

## Decision traceability

| Decision | Requirements |
|---|---|
| D1 | R1 |
| D2 | R2, R4 |
| D3 | R3, R4 |
| D4 | R5 |
| D5 | R8, R9 |
| D6 | R9 |
| D7 | R9, R15 |
| D8 | R7, R12 |
| D9 | R17 |
| D10 | R18 |
| D11 | R19 |
| D12 | R21 |
| D13 | R22 |
| D14 | R23, R24 |
| D15 | R20 |
| D16 | R25 |
| D17 | R26 |
| D18 | R27 |
| D19 | R27 |
| D20 | R28 |
| D21 | R29 |
| D22 | R30, R31 |
