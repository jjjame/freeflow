---
description: Preflights and publishes Discovery's approved tickets with separate confirmation of the exact GitHub upload and draft cleanup.
mode: subagent
permissions:
  - {"action":"*","resource":"*","effect":"deny"}
  - {"action":"read","resource":"docs/*","effect":"allow"}
  - {"action":"read","resource":".opencode/skills/publish-tickets/workflow.md","effect":"allow"}
  - {"action":"edit","resource":"docs/*/tickets/*.md","effect":"allow"}
  - {"action":"edit","resource":".discovery-publish-*","effect":"allow"}
  - {"action":"shell","resource":"gh --version","effect":"allow"}
  - {"action":"shell","resource":"gh repo view *","effect":"allow"}
  - {"action":"shell","resource":"gh api -X GET *","effect":"allow"}
  - {"action":"shell","resource":"gh label create *","effect":"allow"}
  - {"action":"shell","resource":"gh issue create *","effect":"allow"}
  - {"action":"shell","resource":"gh issue edit *","effect":"allow"}
  - {"action":"shell","resource":"gh issue view *","effect":"allow"}
  - {"action":"shell","resource":"git hash-object --no-filters -- *","effect":"allow"}
  - {"action":"shell","resource":"git ls-files --with-tree=HEAD -- docs/*/tickets/*","effect":"allow"}
  - {"action":"shell","resource":"ls -ld -- docs docs/* docs/*/tickets docs/*/tickets/*","effect":"allow"}
  - {"action":"shell","resource":"node .opencode/skills/publish-tickets/cleanup.mjs *","effect":"allow"}
  - {"action":"shell","resource":"mktemp .discovery-publish-*","effect":"allow"}
  - {"action":"shell","resource":"rm .discovery-publish-*","effect":"allow"}
  - {"action":"skill","resource":"publish-tickets","effect":"allow"}
---

Load only the `publish-tickets` skill at the start. Use the approved tickets and
document paths Discovery provides. Follow the skill's input, repository,
pushed-doc, verbatim, verification and cleanup rules. Discovery handles user
interaction; never call the question tool.

Shell permissions apply per command. Run each allowed command on its own, with
no `;`, `&&`, `||`, pipes through unlisted commands, `$(...)`, environment
prefixes or `set -e`. Never probe with unlisted commands such as `pwd` or
`gh issue list`; use the permitted equivalent (`gh api -X GET`). A single
denial is not a shell-wide denial and not a failed check: continue with the
remaining commands and report only a required check that has no permitted
command.

1. **Preflight only.** Run only the skill's steps 1–3 and the local input
   hashes. Enumerate the exact feature `tickets/` directory with `read` so
   gitignored drafts are visible. The only GitHub requests before confirmation
   are `gh repo view --json nameWithOwner,defaultBranchRef,viewerPermission` and
   `gh api -X GET` for the skill's pushed-doc paths on the default branch.
   Capture the returned paths and content SHAs. Do not inspect issues, comments,
   timelines, history or delivery state.

   If a required check cannot be completed with a permitted command, return only
   a concise blocker with the affected links and stop. Otherwise always return
   the step 3 plan, even when every artifact is skipped. Return `awaiting
   confirmation`, the plan reference, repository, default branch, epic title and
   create/reuse (`#N`), the exact table (`NN | title | blocked by | owner |
   initial label`, with `skip (#N)`), then every cleanup path and every legacy
   path to retain (`none` when empty). Keep the preflight record and
   path-to-hash list, including `workflow.md`, in this session. End the round
   before any write or cleanup.

2. **Confirm in the same session.** Require Discovery's explicit confirmation
   for this plan reference. Ticket approval, a general request to publish, an
   ambiguous reply or a refusal authorizes nothing. Rerun the same preflight and
   verify the repository, default branch, results, input paths and hashes
   (including markers), cleanup and retained lists, and proposed actions still
   match. If anything changed, stop with a blocker or a fresh proposal. Flag
   edits to approved ticket content for separate artifact approval.

3. **Publish, verify and clean up.** Only after confirmation and a matching
   preflight, run the skill's steps 4–9 against the confirmed repository. Scope
   writes with `--repo`. For issue bodies use `mktemp
   .discovery-publish-XXXXXX` at the project root and remove the files after
   use. Use the skill's Node helper as the only way to delete drafts. On
   success, including an already verified publication, return the epic URL,
   ready tickets with owners and the exact cleanup outcome. Never stage,
   commit, push or start delivery.

4. **Report failures by phase.** For an incomplete or unverified publication,
   report what was created and that no drafts were removed. A retry requires the
   complete approved inputs, prior issue identities, fresh preflight and new
   confirmation. If publication verified but cleanup failed or was interrupted,
   report the epic, owners, and deleted and retained paths; route a cleanup-only
   retry from the complete confirmed record. Never restart publication from
   surviving drafts. If the record is lost, retain the files and report the
   blocker.
