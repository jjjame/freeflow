---
name: publish-tickets
description: Publish approved ticket drafts as a GitHub epic and sub-issues with native blocked-by links and workflow labels, then clean up confirmed untracked drafts after verification. Use when the user asks to publish, upload or push tickets to GitHub.
---

# Publish tickets

Publish approved `slice-tickets` drafts to GitHub and remove eligible local drafts
after verifying the publication. GitHub issues and the epic's `## Tickets` table
are the canonical records. Copy approved text **verbatim**. Labels and the
lifecycle after publishing are defined in [workflow.md](workflow.md).

## Inputs (all under `docs/<feature-slug>/`)
- `spec.md`:
  - **feature name**: its first `#` heading, minus a trailing word "spec" or "specification";
  - **summary**: the first paragraph under its first `##` heading (usually the goal or
    problem section). Skip any `Status:` or `Derived from` lines above it.
- `design.md` (may be missing).
- `tickets/README.md`: the local draft index. Use its table to confirm the full
  approved ticket set. Find its other sections by meaning, because the exact
  headings vary:
  - **definition of done**: the `##` section whose heading starts with "Definition of done";
  - **not ticketed**: the `##` section whose heading contains "not ticketed" or "out of scope".
    If there's none, write "none".
- `tickets/NN-<slug>.md`: one per ticket. Read from each file:
  - `# NN: <title>`
  - `Blocked by: <NN, NN | none>`, `Estimate: S | M`, `Covers: ...`
  - optional `Owner: agent | human` (default `agent`)
  - optional `Issue: #N` (already published)
  - the `## What to build` and `## Acceptance criteria` sections.

## Steps
Run one permitted shell command per call. Permissions are matched per command,
so never combine commands with `;`, `&&`, `||`, `$(...)`, environment prefixes
or a pipe through a command you are not allowed to run. A denied command is not
a failed check and does not mean shell is unavailable: use the permitted
equivalent (for example `gh api -X GET` instead of `gh issue list`) and continue
the remaining checks. Stop only when a required check cannot be completed with
any permitted command, and then report the epic and known issue numbers, what
was recorded locally, and the cleanup outcome. Never commit, stage or push
drafts.

1. **Check the input and classify cleanup paths.** Enumerate the exact
   `docs/<feature-slug>/tickets/` directory with `read`, so gitignored drafts
   are visible. Require the complete approved set: the index and one exact
   `NN-<slug>.md` file matching each of its approved ticket rows. Require distinct
   ticket numbers, the ticket fields and sections above, a valid acyclic blocker
   graph, and distinct, unambiguous issue markers (ticket markers require an epic
   marker or a known epic from a prior attempt).
   - Use literal repository-relative paths for one feature, with no glob
     metacharacters or path traversal. Check that the draft files are regular
     files and that `docs/`, the feature directory and `tickets/` are real
     directories, not symlinks. `ls -ld --` on the exact directories and files
     can check their types without dereferencing their final components.
   - Use `git ls-files --with-tree=HEAD -- <exact draft paths>` to find paths
     tracked in the index or in `HEAD`, including staged removals. Treat any
     match as legacy: list it as retained, do not edit it or the Git index, and
     do not include it in cleanup. If a required check cannot be completed with
     a permitted command, stop.
   - Record the exact paths, content hashes and expected approved contents of
   all inputs (including `workflow.md` and any markers), and the cleanup and
   retained lists. Keep this record and the issue identities in session for
   reporting and cleanup-only resume.
2. **Check the tools and repo.** `gh --version` must be 2.94 or newer (needed for
   `--parent` and `--blocked-by`). If it's older, stop and ask the user to upgrade.
   `gh repo view --json nameWithOwner,defaultBranchRef,viewerPermission`.
   Stop unless `viewerPermission` is `WRITE`, `MAINTAIN` or `ADMIN`. Check only
   `spec.md` and, if present, `design.md` on the default branch:
   `gh api -X GET "repos/<owner>/<repo>/contents/docs/<feature-slug>/<path>?ref=<default-branch>"`.
   Save the returned paths and content SHAs. These and the repo lookup are the
   only GitHub requests before confirmation.
   If any check fails, tell the user which links won't work until the docs are pushed.
3. **Confirm the exact plan.** Show the repo, default branch, epic title and
   create or reuse action, and a table with columns
   `NN | title | blocked by | owner | initial label`. The initial label is
   `ready-for-<owner>` when `Blocked by` is `none`, otherwise `blocked`. Mark tickets
   with known issue numbers `skip (#N)`, pending verification. In the same plan,
   list every exact untracked draft path to delete automatically after verification,
   including `tickets/README.md` when eligible, and every legacy path to retain.
   Get an explicit yes to that exact plan, separate from approval of the drafts.
   Rerun preflight and stop if any input, classification or plan detail changed.
4. **Check existing issues before writing.** After confirmation, verify every
   marked or otherwise known issue using the fields and checks in step 8.
   An existing epic must match either the exact initial body (without the table)
   or the exact final body (with the complete table); its sub-issues must match
   the known tickets exactly. An existing ticket must match the full approved
   body, including both verbatim sections and the definition of done. Stop on
   any mismatch or missing identity; never edit a reused ticket or overwrite a
   mismatched epic. If the complete publication already matches step 8, skip to
   step 9. Otherwise, create/update the workflow labels with
   `gh label create <label> --color <colour> --description "<meaning>" --force`,
   copying each row of the Labels table in workflow.md exactly. Scope all issue
   lookups and GitHub writes to the confirmed repo with `--repo`.
5. **Create the epic** if there is no verified existing epic:
   `gh issue create --title "<feature name>" --label epic --body-file <file>`, using the
   epic body below without the `## Tickets` section; step 7 adds it. Record the
   returned issue identity immediately. In an untracked index, insert `Epic: #N`
   as its own paragraph directly below the `#` title, with a blank line before
   and after it. Apply the marker checks in step 6 before and after this edit.
6. **Create the tickets** blockers first (by ticket number, but a blocker always before
   the tickets it blocks). Skip verified existing tickets. For each remaining one:
   ```
   gh issue create --title "[<feature-slug>] NN: <title>" --parent <epic> \
     --label <initial label> --blocked-by <issue numbers of its blockers> --body-file <file>
   ```
   Leave out `--blocked-by` when there are none. Record the returned issue identity
   immediately. In an untracked ticket file, add `Issue: #N` on its own line
   directly after the last metadata line (`Covers:` or `Owner:`), above the blank
   line before `## What to build`. Before writing any marker, check that its file
   still matches the expected content, is safe to edit, and is still untracked.
   Check that the only edit was the marker. Write markers only to untracked
   drafts. For a legacy index or ticket, preserve its contents and report any
   newly created issue identity, including on partial failure, for resume.
7. **Finish the epic.** Check that the epic still matches the known initial body
   and that its exact sub-issue set is complete. Add the `## Tickets` table by
   writing the full expected epic body:
   `gh issue edit <epic> --body-file <file>`.
8. **Verify on GitHub after all writes.** Compare against the confirmed plan and
   issue identities recorded from markers or create results. Require complete
   results, with no missing, extra or duplicate issues or dependencies. Stop on
   any mismatch or verification error.
   - `gh issue view <epic> --json id,number,url,title,state,labels,body,subIssues`:
     require the exact repo and issue identity, title, open state, label set
     (`epic` only), expected body including the full canonical table, and exact
     sub-issue set.
   - `gh issue view <n> --json id,number,url,title,state,labels,body,parent,blockedBy`:
     require the exact repo and issue identity, title, open state, label set
     (the planned initial label only) and approved body. Verify the parent is
     that epic and the exact `blockedBy` identities match the approved graph.
   - Match relationship targets by GitHub ID or full repo-qualified issue
     identity, not number alone. Check completeness of relationship lists; if
     `gh issue view` does not prove identities or completeness, use paginated
     `gh api -X GET --paginate` for the epic's
     `repos/<owner>/<repo>/issues/<epic>/sub_issues` and each ticket's
     `repos/<owner>/<repo>/issues/<n>/dependencies/blocked_by` as needed.
9. **Clean up and report.** Immediately before cleanup, recheck the complete
   approved input set and paths against the confirmation, allowing only the
   exact markers this run inserted. Recheck file types and the Git index and
   staged changes. If anything changed, stop without deleting any files. After
   successful remote and local checks, use the cleanup helper from the repo root:
   ```
   node .opencode/skills/publish-tickets/cleanup.mjs <feature-slug> <hash>:<filename> ...
   ```
   Pass only the exact confirmed untracked draft filenames (`NN-<slug>.md` and
   `README.md` if eligible, last), with fresh hashes from
   `git hash-object --no-filters -- <exact paths>` that match the expected bytes,
   including any markers just inserted. Skip the helper if the list is empty.
   The helper checks every target's path, type, hash and Git status before it
   deletes anything. It is the only draft deletion path. On failure, inspect
   the exact plan paths and report what remains; do not retry publication.
   Report the epic URL, ready tickets and owners, and exact deleted and
   retained paths.

### Resume after an interruption

- **Publication incomplete:** Leave all drafts and markers intact. Rerun preflight
  with the full approved input set and get fresh confirmation before resuming.
  Use the known issue identities, including any reported for legacy files.
  An unmarked legacy draft is not proof that no issue exists. If a create may
  have succeeded but its issue number is unknown, stop until the identity can
  be established. Never repeat an uncertain create.
- **Cleanup started after verification:** Report the verified epic, ready
  tickets with owners, and exact deleted and retained paths. Resume only
  cleanup, never publication from the remaining files. Use the complete
  confirmed plan, expected contents and issue identities from before any
  deletion. Reverify GitHub and the remaining inputs and eligibility before
  deleting only the still-present paths from the confirmed cleanup list. If the
  complete record is unavailable or a missing file cannot be accounted for by
  the earlier cleanup, report what is known and retain the remaining files.

Write bodies to temporary files and pass them with `--body-file`, so the markdown is
preserved. Links use `https://github.com/<owner>/<repo>/blob/<default-branch>/<path>`.

## Epic body
```
<spec summary, verbatim>

Spec: <link to spec.md>
Design: <link to design.md, or "none">

## Tickets
| # | Ticket | Blocked by | Estimate | Owner |
|---|---|---|---|---|
| NN | #<issue> <title> | #<issue>, ... or none | S | agent |

## Definition of done
<body of the index's definition-of-done section, verbatim>

## Not ticketed
<body of the index's not-ticketed section, verbatim>
```

## Ticket body
```
Owner: <agent | human>
Estimate: <S | M>
Covers: <verbatim>
Spec: <link>  Design: <link, or "none">

## What to build
<verbatim>

## Acceptance criteria
<verbatim, keep the checkboxes>

## Definition of done
<body of the index's definition-of-done section, verbatim>
```
Keep `Owner:` on its own line at the top: the orchestrator reads it to choose the
`ready-*` label when the ticket is unblocked.
