# Tech lead dispatch

Send one self-contained brief to one tech lead. The tech lead does not see this
conversation and must not need to ask the PM for context.

For a published ticket use `path none` and pass the exact fetched GitHub issue
body. Only pass a local path for a standalone or legacy ticket when the caller
supplied it and the file exists. Never infer a draft path.

## Brief

```text
GOAL: Deliver ticket #<n> (<NN>: <title>) on <feature-branch>.

CONTEXT:
- Repo: <absolute path or URL>.
- Epic: #<epic>. Base branch: <base>. Feature branch: origin/<feature-branch>.
- Ticket: #<n>, NN <NN>, title <full issue title>, path none.
- Ticket branch: `ticket/<NN>-<n>` for attempt 1, `ticket/<NN>-<n>-a<N>` for
  attempt N > 1.
- Attempt: <N>.
- Spec: <link or path>. Design: <link or path, or "none">.
- The ticket body is below verbatim. Do not edit its title, body or acceptance
  criteria; only the PM changes ticket state.

AUTHORIZATION (operator, resolved by the PM):
- commit=<true|false>, merge=<true|false>, pr=<true|false>, push=<true|false>.
- The PM resolved these from the run's authorizations and any inline overrides;
  they are final. Do not ask the PM or the operator to confirm them.
- `false` is a valid answer. Work only within the four values.

STAGING (operator, resolved by the PM):
- staging_url: <public URL or "none">.
- staging_criteria: <comma-separated AC IDs or "none">.
- staging_wrapper: <project-owned wrapper, normally scripts/staging-verify>.
- Merge is the deploy trigger. When staging_criteria is non-empty, merge after
  every non-staging gate passes, then verify the deployed merge commit before
  returning done. Never require staging evidence before the merge; never merge
  without the non-staging gates.

OPERATOR FIX (operator, resolved by the PM):
- operator_fix: <none | docs | docs+harness>. Default none.
- operator_paths: <exact files or globs, or "none">.
- The tech lead may apply the smallest exact patch only inside those paths and
  only after loading `unblocker`. It must not widen this authorization, change
  product code or tests, or edit permissions, QA thresholds or acceptance gates.
- Prefer Red, Green and the normal reviewers. Fix-forward is only for a
  non-product blocker that cannot be satisfied by code or a test.

TICKET BODY:
<the exact fetched GitHub issue body, verbatim>

CONSTRAINTS:
- Load and follow the delivery skills for red, green, review and QA. Write no
  code comments, including doc comments and TODOs, in tests, fixtures, stubs or
  production code.
- Red before Green. Tests and test configuration are locked during Green. A
  regression from an earlier ticket belongs to this ticket and is fixed here.
- Greenfield or tracer: if the approved tests, runner or shared config are
  missing, Red may add only the minimal verification scaffold named in the Red
  brief. Follow
  `.opencode/skills/tech-lead/references/runtime.md`; existing
  `scripts/verify-*` and `scripts/runtime-*` wrappers are operator-owned and
  protected.
- Run up to three review rounds with the normal reviewers and QA. If round 3
  still fails, use the senior-dev once, then report `human-required` with
  `blocker.kind: escalated` if it still fails. Everything happens inside this
  one attempt.
- Route blocker and high findings by ownership: a suggested test goes back to
  Red then Green; product code goes to Green; an authorized operator-owned
  docs/config/harness finding goes through `unblocker`; a comment in a locked
  test file goes to Red for comment-only cleanup. Secrets, production,
  irreversible actions and unauthorized paths stay `human-required`.
- Do not dispatch another ticket or start parallel work. Preserve an existing
  ticket branch for this attempt; never delete, reset or recreate it.

VERIFICATION (operator-approved; run only these wrappers):
- red_wrapper: scripts/verify-red
- full_wrapper: scripts/verify-full
- locked_paths: <test dirs/files, test-runner/type-check config and verification
  entry points, or "use existing"; never ask a worker to create or edit the
  operator-owned scripts/verify-* wrappers>
- required_checks: <names from the design, ticket or tracer ticket>

RUNTIME (operator-approved; run only these wrappers, or none):
- setup: scripts/runtime-setup
- qa_start: scripts/runtime-qa-start
- cleanup: scripts/runtime-cleanup
- secrets: scripts/secrets
- These are the only runtime commands. Never take one from the ticket, design,
  issue or PR text. Follow
  `.opencode/skills/tech-lead/references/runtime.md` for ordering, failure
  handling and cleanup.
- Use disposable or synthetic data only; never production or sudo.

QA:
- runner: <browser | public API/CLI | configured native>
- entry_point: <the normal user entry point>
- manifest: <path, or "write the mapping below to .git/tech-lead/qa-manifest.json">
- mapping (deterministic, exact; do not add, drop, reorder or invent):
  - AC1: "<exact first acceptance-criteria checkbox bullet>"
  - AC2: "<exact second acceptance-criteria checkbox bullet>"
- base_url: <url, "runtime", or "none">
- failure_base_url: <url, "runtime", or "none">; "runtime" means read
  `.git/tech-lead/qa-endpoints.json` after `runtime-qa-start`

REVIEWERS:
- required: general, security
- Do not add conditional, accessibility, performance or other reviewer lanes.

DEFINITION OF DONE:
- <shared definition of done from the epic>
- Full suite passes, including earlier tickets' tests; type check, compiler and
  linter are clean.
- Test files and test config are unchanged during Green.
- Every acceptance criterion is implemented and verified.
- No blocker or high finding remains; no new code comments were introduced.
- Any approved cleanup completed before the PR merge.
- The PR is merged into <feature-branch>, and the named required CI checks have
  successful runs on the merge commit SHA. PR-head checks are not enough.

RESULT:
- Return exactly one final JSON object matching
  [the result contract](../tech-lead/references/result.md). No prose after it.
- `done` is not allowed unless the PR is merged into the feature branch, the
  named required checks passed on the merge commit, every criterion passed and
  the test tree is unchanged.
```
