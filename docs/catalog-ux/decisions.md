# Catalog UX: decisions

This round covers channel registration and deletion, channel form fields, automatic routine tagging, and the playback failure. The shipped V1 decisions, spec and design remain in force except where this document amends them explicitly.

Decision IDs in this document (`D1`-`D22`) are local to `catalog-ux`. References to the V1 artifacts are prefixed `V1`.

## Decisions

### Channel input and identity

D1. Accept a full channel URL or a bare handle. Accepted forms are `youtube.com/channel/UC...`, `youtube.com/@handle`, `youtube.com/c/...`, `youtube.com/user/...`, a `youtube.com/<handle-or-legacy-name>` URL, a bare `@handle`, or a bare handle without `@`. Treat `@handle` and `handle` as the same bare-handle form. A raw `UC...` channel ID remains available through the manual fallback in D3. Do not perform spaced display-name search. (channel input)

D2. Resolve a URL or handle through the official YouTube Data API from the admin server, using an optional admin-side `YOUTUBE_API_KEY`. Parse channel IDs and URLs locally first, then use `channels?forHandle=` or `channels?forUsername=` for handles. Do not scrape YouTube pages. If no admin-side key is configured, keep the manual channel-ID fallback instead of failing startup. (channel input; amends V1 D19, V1 D24)

D3. On ambiguity, show a candidate list and require the admin to choose; never auto-pick a channel. On no match or lookup failure, keep the submitted input, explain the accepted forms and offer manual channel-ID entry. A lookup outage must not become an unhandled server error or discard the form input. (channel input, failure behaviour)

D4. Store the canonical YouTube channel ID as the unique channel key. Auto-fill an editable display name from the resolved channel when lookup succeeds, and require it only when lookup is unavailable. Show the resolved URL/handle as read-only context. Do not store the handle as the identity key. (channel input, data)

### Channel deletion

D5. Deleting a channel hard-deletes the channel record. This is a distinct destructive action, separate from the existing enable/disable status control (A2). It explicitly overrides the V1 design line "Disabled channels are retained, never hard-deleted" and replaces V1 R21's unpublish-and-retain behaviour for deletion. (channel deletion; overrides design Data model `Channel`, V1 R21)

D6. Deleting a channel also deletes all of its routines, including published routines. No routine is unpublished and retained as a recoverable record through the delete path. (channel deletion; overrides V1 R21, V1 E13)

D7. Deleting a channel deletes all channel audit events and all channel-related import history. No deletion audit trail remains under this rule unless Spec and Design create a deliberate exception. (channel deletion, audit; conflicts with V1 NF5, V1 NF8, V1 NF12)

D8. Re-adding the same YouTube channel creates a fresh channel record and re-imports its videos as new drafts. Nothing from the deleted channel or routines is restored, and nothing is republished automatically. Re-adding does not trigger an immediate import; it waits for the next scheduled sync or a manual sync (A1). (channel deletion, re-add)

### Channel form and defaults

D9. The channel form keeps only the display name, the resolved channel identity and status. Remove every default tag group: body focus, discipline, experience level and equipment. This applies to the admin allowlist form; public channel filtering is unchanged. (channel form; amends V1 D4, V1 R17)

D10. Delete all existing channel-default tag rows, including discipline defaults. Existing routine tags remain unchanged. Retire the channel-default tag concept; no channel-level tags remain. (channel form, taxonomy; amends V1 D4, V1 R17, design `ChannelDefaultTag`)

### Automatic tagging

D11. Auto-extract body focus, equipment, experience level and discipline from the routine source text. (auto-tagging)

D12. Apply auto-extracted matches automatically to a newly imported draft. The admin reviews and can correct them before publication; tags never publish a routine by themselves. (auto-tagging, review; preserves V1 D3, V1 R16)

D13. Auto-tag only on first import. Every later refresh preserves the existing routine tags, whether automatic or manual. Provide an explicit manual "suggest tags" action for re-runs; do not re-run rules automatically on refresh. (auto-tagging, refresh; preserves V1 R18)

D14. Use explicit aliases plus body-focus hierarchy: Core has aliases `core`, `core strength`, `abdominal` and `abs`; Hip Flexors is a child of Hips; Blocks has aliases `block`, `blocks` and `yoga block`. Match case-insensitively on whole phrases, and normalize leading quantities such as `1 block` to the Blocks tag. (auto-tagging, taxonomy)

D15. Allow multiple body-focus and multiple equipment tags on a routine. Allow at most one experience level and at most one discipline; when several values of either kind match, leave that kind unspecified rather than guessing. (auto-tagging, taxonomy)

D16. Seed the needed tags and aliases in this feature, including Core, Back, Hip Flexors and the Blocks aliases. Auto-tagging never creates a tag. (auto-tagging, taxonomy)

D17. Backfill existing routines once: update existing drafts automatically, and give published routines reviewable tag proposals before any change. Do not silently change tags on a published routine. (auto-tagging, existing catalog; preserves V1 D3, V1 R16)

### Playback

D18. Treat the playback failure as platform-wide until reproduced. Verify at least two routines, two channels, Chromium, Firefox and direct playback on youtube.com before fixing it. (playback, failure behaviour)

D19. The observed failure is: playback starts and then stops within a few seconds, after which the app shows its error. This observation is recorded as reported; it is not a root-cause finding. (playback)

D20. Require click-to-play only. Remove `autoplay=1` and never start media on page load. (playback; preserves V1 D5)

D21. Fix app-side player configuration and real player-error handling. If YouTube itself blocks embedding, fall back to the source link; do not wait for YouTube to change its behaviour. (playback, failure boundary; preserves V1 D5)

D22. On failure, keep the routine metadata and source link, show Retry, and do not replace a loading or working player with an error after a fixed timeout. (playback, failure behaviour; preserves V1 R25)

## Consequences of hard deletion

These consequences are accepted with D5-D7 and must be addressed deliberately by Spec and Design.

- Published routine URLs for deleted routines become dead and return the generic not-found state. Shared links stop working.
- Local favourites that reference deleted routines become dead/not-found entries. The server can no longer identify them as "unavailable" because the routine record is gone; Spec must define the local entry's message and removal behaviour (V1 R12, V1 E21).
- Local daily-recommendation state may reference a deleted routine. The app must treat it as missing and recover; Spec must define that behaviour (V1 R10, V1 R11).
- Deletion is irreversible without a database restore. Backups and point-in-time recovery are the only recovery path (V1 NF8, V1 NF12).
- Deleting all channel audit history conflicts with V1 NF5's audit expectations for admin mutations. It also removes the record that the deletion itself occurred. Spec and Design must explicitly define the exception or a non-channel-scoped deletion record; this document does not resolve that conflict.
- Deleting audit and import history conflicts with V1 NF8's requirement that editorial work and admin records be recoverable. Recovery depends on the database backup layer, not on surviving catalog rows.
- V1 R19 and the design line "Unique source identity is retained so removed IDs cannot be reused" no longer hold after hard deletion. Re-importing the same YouTube video creates a new routine record. R19's prohibition on reusing an old identity for a different video still applies while a record exists.
- Import history is currently run-level and has no channel foreign key. Deleting all history attributable to one channel requires Design to add a reliable channel association or otherwise define the deletion scope.
- `routines.channel_id` has no cascade, and `routine_tags` restricts tag deletion. The delete transaction must remove dependent rows explicitly or add controlled cascades.
- The delete path must remain admin-authorised and transactional, and must not race with an import or public read.

## Amendments to V1 decisions, spec and design

| V1 artifact | Amended point | Effect |
|---|---|---|
| V1 D4 | Channel defaults prefill body focus, discipline, experience level and equipment | Channel defaults are removed; prefill is from deterministic title/description rules with aliases, applied to drafts for review. |
| V1 D19 | `YOUTUBE_API_KEY` is required by sync, not public web startup | Add an optional admin-side lookup key for the web/admin path; sync still requires it, and absence of the admin key falls back to manual ID entry. |
| V1 D24 | Environment matrix marks the YouTube key as sync-only | Add the optional admin lookup use and its manual fallback to the environment contract. |
| V1 spec R12, E21 | Favourites can be identified as unavailable | Hard-deleted routines are dead/not-found, not merely unavailable; Spec must define the local dead-entry behaviour. |
| V1 spec R17 | Channel defaults and deterministic rules prefill tags | Remove channel defaults; use deterministic title/description rules with aliases and hierarchy. |
| V1 spec R19, E7 | One source identity and retained source IDs | Hard deletion removes the record and its identity; a fresh re-import creates a new record for the same video. |
| V1 spec R21, E13 | Removing a channel unpublishes and retains routines; re-allowlisting requires review | Deletion hard-deletes the channel, routines and history; re-adding creates a fresh record and re-imports drafts. |
| V1 spec R1, E9 | Draft and unpublished routine URLs return not-found | Deleted routine URLs also return not-found; clarify this in Spec. |
| V1 spec NF5 | Admin mutations produce audit records | Deleting channel audit history conflicts; Spec must define the exception or deletion record. |
| V1 spec NF8, NF12 | Backups cover editorial work; retention/deletion procedures are documented | Hard deletion makes database restore the only recovery; the deletion and retention procedure must state this. |
| V1 design Data model `Channel` | Disabled channels are retained, never hard-deleted | Overridden: add hard delete as a distinct action. |
| V1 design Data model `Routine` | Unique source identity is retained so removed IDs cannot be reused | Amended: hard deletion removes the identity; re-import creates a new record. |
| V1 design Data model `Tag` / `ChannelDefaultTag` | Channel defaults prefill drafts only | `ChannelDefaultTag` is retired and all default rows are deleted; routine tags remain. |
| V1 design Data model `AuditEvent`, `ImportRun`, `ImportIssue` | Audit written with admin mutations; import history retained | Deletion scope and channel linkage need Design work; audit retention conflicts with NF5. |

## Preserved V1 decisions and rules

V1 D1-D3, D5-D18, D20-D23, D25-D40 and A1-A26 remain in force except for the amendments above. In particular, the allowlist, mandatory review before publication, official YouTube playback, public filters, local favourites, privacy, security, deployment and image contracts are unchanged.

V1 spec R1-R11, R13-R16, R18, R20, R22-R25 and NF1-NF4, NF6-NF7, NF9-NF11 remain in force. R17 is amended by D9-D10, R21/E13 by D5-D7, and R12/E21, R19/E7, NF5, NF8 and NF12 need the deliberate follow-up noted above.

V1 design architecture, stack, delivery, security, operations, testing and image contracts are unchanged except where this document retires `ChannelDefaultTag`, changes the channel identity flow, adds automatic tag extraction/backfill and changes the deletion lifecycle.

## Assumptions (not confirmed by the user)

A1. Re-adding a channel imports on the next scheduled sync (currently every six hours) or a manual sync; it does not trigger an immediate import. This is the simplest behaviour consistent with the existing allowlist and sync model. If an immediate import is required, it is a new decision.

A2. The existing enable/disable control remains a separate non-deleting status action; hard delete is additional. The channel "status" field in D9 refers to that state, not to a retained deleted record.

A3. Auto-tagging reads the stored source title and description only; it does not add YouTube creator tags or other external signals in this round.

A4. Alias and hierarchy matching is deterministic, case-insensitive and whole-phrase, with leading quantities normalized. It does not use AI or probabilistic classification.

A5. Back is added as a body-focus tag. Its exact parent placement in the hierarchy is a taxonomy detail for Design; Core and Hip Flexors follow D14.

A6. The delete action requires an explicit confirmation step that names the channel and warns that its routines and history will be removed. This is a safety expectation, not a separate product flow.

## Deferred / out of scope

- Immediate import on channel add or re-add: later; A1 records the current behaviour.
- Spaced display-name search for channels: out of scope for this round.
- Automatic creation of tags: never under this decision set.
- AI-assisted or probabilistic tagging: later, consistent with the V1 deferral.
- In-app undo or restore of a hard-deleted channel: never; recovery is a database restore.
- Channel-level default tags: retired; reintroduction requires a new decision.
- Automatic re-tagging of published routines without review: never.
- Changing the playback provider away from YouTube: never under the current product model.
- Detailed parent placement for Back and the exact audit exception for deletion: Design/Spec follow-up, not decided here.

## Blocking clarification

None. The re-add import timing is recorded as A1 (next scheduled or manual sync). The NF5/NF8 audit and recovery conflicts are recorded for Spec and Design to address deliberately.
