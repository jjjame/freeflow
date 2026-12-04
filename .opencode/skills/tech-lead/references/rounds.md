# Rounds, routing and escalation

One attempt may run up to three normal review rounds, then one senior-dev
escalation and one recheck round. A round happens inside one attempt and never
creates a new attempt.

## Round sequence

Run `scripts/verify-full` and the lock check from
[runtime.md](runtime.md) before every round, so reviewers see a verified tree.

Round 1 runs exactly two code reviewers, general and security, and acceptance
QA. The secrets scan is a gate, not a subagent. Never add a conditional or
ad-hoc reviewer lane.

For each reviewer, launch the `reviewer` subagent with the brief from
[review-briefs.md](review-briefs.md). It loads the named skill, is read-only and
ends with the findings contract in
[findings-contract.md](findings-contract.md). Save its final
message as `.git/tech-lead/round-<n>-<reviewer>.txt`. Record
`git status --porcelain` before the review and confirm it is unchanged
afterwards; any change is a read-only violation.

A valid reviewer response is one JSON object with the reviewer id, a `pass` or
`fail` verdict, and a findings array whose entries follow the contract. If the
output is malformed, resend the same brief once with the exact validation error
and contract. If it is still malformed, return `retryable`.

## Acceptance QA

1. Run `scripts/runtime-qa-start` when the PM approved one. Do this only after
   the app exists and before the QA session, against the current ticket tree,
   and rerun it for every QA round after a fix, including the senior-dev recheck.
   Never ask the QA worker to restart the app. The wrapper writes
   `.git/tech-lead/qa-endpoints.json` with `normal` and `failure` URLs; use those
   when present, otherwise use the dispatch values.
2. Write all criterion IDs, in ticket order, to
   `.git/tech-lead/qa-manifest.json` when the PM did not supply a manifest.
   Write the user-visible non-staging IDs to
   `.git/tech-lead/qa-premerge-manifest.json`; operational criteria and declared
   `staging_criteria` are not in this pre-merge list.
3. Give `acceptance-qa` the pre-merge manifest, ticket criteria, normal entry
   point, runner, base URL, failure base URL, synthetic account and the exact
   project-owned shell wrapper it may run. For a CLI or artifact ticket, name
   `scripts/verify-cli` when it exists. The QA agent never runs raw npm,
   migration, CI or database commands. Save its final message.
4. Validate and gate it. Run `extract`, write its printed JSON to
   `.git/tech-lead/round-<n>-qa.json` with the file tool (shell redirection is
   denied), then run `validate` and `gate`:

```sh
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts extract .git/tech-lead/qa-manifest.json .git/tech-lead/round-<n>-qa.txt
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts validate .git/tech-lead/qa-manifest.json .git/tech-lead/round-<n>-qa.json
node --experimental-strip-types .opencode/skills/acceptance-qa/qa.ts gate .git/tech-lead/qa-manifest.json .git/tech-lead/round-<n>-qa.json
```

`validate` exits 0 for any valid report. `gate` exits 0 only when every
criterion passes, 1 for a valid fail or blocked report, and 2 for malformed
input. A fail route goes to Red. If a fail also has blocked criteria, fix the
observed fail first and rerun QA; only a blocked-only verdict or a
fail-fixed-but-still-blocked result goes to `needs-info` or `human-required`.
A gate exit 2 permits exactly one schema repair; do not loop.

A declared `staging_criteria` item is not run against the local tree. After the
merge triggers deployment, follow [staging.md](staging.md): run the staging
wrapper, then run QA for any user-visible staging criteria using their own
manifest and the staging URL. Operational staging criteria are proved by the
wrapper and CI evidence. A staging QA fail is a merge revert, not a normal Red
round.

Run the secrets scan with `scripts/secrets`, or with
`gitleaks detect --source . --no-banner` when the project has no wrapper. Exit 0
passes. Exit 1 means a leak: stop and return `human-required` (`direct`) because
removing a live credential needs a person; never reproduce or print the secret.
A missing scanner means `retryable`.

## Route findings

Route exactly these:

| Finding | Action |
|---|---|
| `blocker`/`high`, `suggested_test` non-null | `tdd-red` for that failing test, run `scripts/verify-red`, update the red head and lock, then `tdd-green` |
| `blocker`/`high`, `suggested_test` null | `tdd-green` only |
| `blocker`/`high` in an authorized operator-owned docs/config/harness path | Load `unblocker`, apply the smallest exact patch, record `.git/tech-lead/operator-fix-<n>.md`, then rerun verify, secrets, reviewers and QA |
| `blocker`/`high` in an unauthorized operator-owned path | `human-required` with the exact patch and apply command |
| `No new code comments` in a locked test file | `tdd-red` to remove only those comments, update the lock, then `scripts/verify-full` |
| QA `fail` criterion | `tdd-red` for the failed acceptance path, then `tdd-green` |
| Staging QA or health fail after the merge | Revert the merge, verify the prior revision, then `retryable` per [staging.md](staging.md) |
| Staging revision not observable | `staging-pending`; resume the same attempt |
| QA `blocked` criterion with no observed fail | If the blocker is an authorized operator-owned path, use `unblocker`; otherwise return `needs-info` or `human-required` with what was unreachable |
| `medium`/`low` | Logged only; never route |

Before routing, classify path ownership. Product source goes to Green, tests to
Red, authorized operator-owned docs/config/harness to `unblocker`, and secrets,
production, irreversible actions or policy decisions to `human-required`. Do not
send a mechanical operator patch to Red or Green merely because a reviewer
reported it; do not send an authorized mechanical patch to a person merely
because it is not product code.

An authorized operator fix does not inherit the previous review or QA pass. It
is complete only when the same reviewer or QA evidence passes on the new head,
with `scripts/verify-full`, the lock check and `scripts/secrets` green.

For a red route, inspect the red handoff and diff: it must add or strengthen a
test for the finding, not weaken an existing assertion. Reject and redo through
Red if it weakens a test. After Red changes locked tests, update
`.git/tech-lead/red-head.txt` and `.git/tech-lead/red-lock.txt` so Green is
locked to the new baseline.

For a comment-only cleanup, inspect the diff: any non-comment change is rejected
and redone. Green never edits tests.

Carry the same guidance handoff into every Red and Green dispatch, including
verification follow-ups and review or QA fixes. If a finding raises a new
browser-contract question, apply the guidance decision before dispatching the
fix.

After any fix run `scripts/verify-full` and the lock check, then start the next
round. Rerun every required reviewer, QA and secrets; do not assume a previous
pass still holds.

## Escalation

After round 3 still fails:

1. Launch `senior-dev` once with the ticket, tests, code, the guidance handoff,
   every finding from every round and the full diff. Save its diagnosis JSON as
   `.git/tech-lead/senior-dev.json`.
2. Apply its route through `tdd-red` then `tdd-green`, or `tdd-green` only,
   using the same guidance handoff. If it routes `needs-info`, return
   `needs-info`.
3. Run `scripts/verify-full` and the lock check, then run one recheck round with
   all required reviewers, QA and secrets.
4. If the recheck fails, write `.git/tech-lead/handoff.md` with the ticket,
   failing tests and findings by round, what each round changed, the senior
   diagnosis and a recommended decision. Return `human-required` with
   `blocker.kind: escalated` and the handoff path.

Never run a second senior-dev. Never start a fourth normal round.
