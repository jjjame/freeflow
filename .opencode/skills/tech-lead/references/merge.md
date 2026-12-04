# Commit, PR, merge and done

The four authorizations are independent: `commit`, `push`, `pr` and `merge`.
The PM resolves all four from the run's authorizations and any inline override
and puts them in the dispatch. Check each one in the dispatch; never infer one
from another or from work in progress, and never ask the operator to confirm one
that the dispatch already supplies.

1. Commit checkpoints with `git add` and `git commit` only when `commit` is
   true. Never commit to the base branch.
2. After the final passing review and QA, run `scripts/runtime-cleanup` when the
   PM approved one. Do this before the merge; a failed cleanup after a merge
   would leave a merged ticket marked nonpass.
3. Run the premerge checklist:

   - `scripts/verify-full` exits 0 on the current tree;
   - the locked-path diff prints nothing;
   - the pre-merge QA gate exits 0 for every non-staging criterion;
   - the latest secrets scan passes;
   - the latest general and security reviews both pass with no open route;
   - `git status --porcelain` is empty and every change is committed.

   If any item fails, fix it or return a non-done status. Do not merge. A
   declared `staging_criteria` item is not part of this checklist; it is
   verified after the merge triggers deployment.
4. When `push` is true, push the ticket branch:
   `git push -u origin <ticket-branch>`. When `pr` is true, write the PR body
   under `.git/tech-lead/pr-body.md`, keep `Closes #<issue>` for humans, and run
   `gh pr create --base <feature> --head <ticket-branch> --title <title>
   --body-file .git/tech-lead/pr-body.md`. The PR must target the feature
   branch, not the base. Include an `Environment and configuration` section that
   lists every added, removed or changed variable, secret or deployment setting
   with required or optional status and a safe value or derivation; never echo a
   secret value, and write `none` when there is none. The operator uses this
   section to update Railway before release.
5. When `merge` is true, merge only after the pushed PR head matches the
   reviewed local head:
   `gh pr merge <pr> --merge --match-head-commit <reviewed-head>`. Do not use
   squash or rebase; those do not contain the ticket head and the done check
   rejects them. If the repository only permits squash or rebase, stop and
   return `human-required` with that limitation. Never merge into the base.
6. Read the merge commit with
   `gh pr view <pr> --json mergeCommit,baseRefName,state,url` and confirm the PR
   is `MERGED`, targets the feature branch, and the merge commit is an ancestor
   of `origin/<feature-branch>`:
   `git merge-base --is-ancestor <merge-sha> origin/<feature-branch>`.
7. Read the required checks on the merge commit, not the PR head:
   `gh run list --commit <merge-sha> --limit 100 --json workflowName,status,conclusion,headSha,url`.
   Every named check must have a completed run with `conclusion: success` for
   that exact SHA. `skipping`, `neutral`, pending and failed are not passes.
8. When `staging_criteria` is non-empty, follow
   [staging.md](staging.md). Merge is the deploy trigger; wait for the deployed
   merge commit, run the staging wrapper and any deferred QA, then record
   `evidence.staging`. If deployment is not observable within the wrapper
   timeout, return `staging-pending`; do not fabricate a pass and do not revert a
   still-rolling deployment.
9. Write `.git/tech-lead/result.json` with `status: done` only when every item
   above holds. Otherwise return the appropriate non-done status and name the
   missing evidence.

For an externally merged PR, confirm the same PR base, merge commit, reviewed
head ancestry and merge-commit checks before writing `done`. The PM closeout
re-verifies all of it independently.

Squash and rebase merges, PR-head checks, unmerged PRs and missing merge
ancestry are nonpass. Never hand-write `done` without the evidence in
[result.md](result.md).
