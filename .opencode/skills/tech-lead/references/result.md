# Tech lead result

Write this object to `.git/tech-lead/result.json` and return exactly the same
JSON as the final message, with no prose or fence. The PM reads the file and
maps the status mechanically.

```json
{
  "status": "done",
  "ticket": 12,
  "nn": "02",
  "attempt": 1,
  "summary": "Delivered in two review rounds.",
  "reason": null,
  "question": null,
  "blocker": null,
  "evidence": {
    "pr": 34,
    "prUrl": "https://github.com/owner/repo/pull/34",
    "featureBranch": "feature/expense-claims",
    "base": "main",
    "ticketBranch": "ticket/02-12",
    "mergeCommit": "<merge-sha>",
    "head": "<reviewed-head-sha>",
    "checks": [
      { "name": "ci", "status": "pass", "url": "https://ci/run/1" }
    ],
    "testTreeUnchanged": true,
    "criteria": [
      { "id": "AC1", "status": "pass", "evidence": "Observed through the normal entry point." }
    ],
    "reviews": {
      "general": { "verdict": "pass", "findings": 0 },
      "security": { "verdict": "pass", "findings": 0 }
    },
    "qa": { "verdict": "pass", "gateExit": 0 },
    "secrets": { "status": "pass", "findings": 0 },
    "verification": {
      "ok": true,
      "commands": [{ "command": "scripts/verify-full", "exit": 0 }]
    },
    "handoffPath": null
  }
}
```

## Status meaning

| Status | Use when |
|---|---|
| `done` | Every done invariant below holds and the PM can verify the merged PR and CI. |
| `staging-pending` | The PR is merged but the deploy-triggered staging revision is not observable yet. The attempt stays open; this is not a failed attempt. |
| `retryable` | Another normal attempt can fix it, or a tool or evidence source was temporarily unavailable. |
| `human-required` | An agent cannot finish. Use `blocker.kind: direct` for credentials, access, an irreversible action, scope or judgement call. Use `blocker.kind: escalated` only after round 3 and the senior-dev recheck both failed, with a handoff path. |
| `needs-info` | A question only a human can answer. Put it in `question`. |

For `human-required`, set:

```json
{ "blocker": { "kind": "direct", "reason": "short reason" } }
```

## Blocker ownership

A non-done result may add `blocker.owner` as `red`, `green`, `unblocker`,
`operator` or `human`. `human-required` must name a human-owned decision,
access, secret, irreversible action or unauthorized path. If an authorized
operator fix remains and the path is in the dispatch `operator_paths`, the tech
lead must apply it, record it as an operator fix and rerun the gates instead of
returning `human-required`. A mechanical patch with a known diff is not a human
blocker.

## Staging evidence

When the dispatch supplies `staging_criteria`, add both
`evidence.stagingCriteria` and `evidence.staging` to a `done` result:

```json
{
  "evidence": {
    "stagingCriteria": ["AC5"],
    "staging": {
      "url": "https://staging.example/",
      "branch": "feature/example",
      "commit": "<merge-sha>",
      "builder": "DOCKERFILE",
      "imageDigest": "sha256:...",
      "health": { "live": "pass", "ready": "pass" },
      "productionSmoke": { "status": "pass", "url": "https://ci/run/1" },
      "imageContent": "presence and absence assertions from production-smoke",
      "verdict": "pass",
      "criteria": [
        { "id": "AC5", "status": "pass", "evidence": "Observed through staging." }
      ]
    }
  }
}
```

`evidence.staging.commit` must equal the merge commit. Every staging criterion
must appear once with `status: pass`. A `staging-pending` result includes the
merge commit, staging URL and what is awaited; it does not include a fabricated
staging verdict.

## Done invariants

- The initial red phase failed for the right reason.
- `scripts/verify-full` passes on the current tree.
- The test tree and test config match the red head and locked paths.
- QA passed every criterion on the current tree.
- The secrets scan passed on the current tree.
- The latest general and security reviews both passed with no open route.
- The working tree is clean and every change is committed.
- The PR is merged into the feature branch and its merge commit contains the
  reviewed ticket head.
- Every required CI check passed on that merge commit.
- Every declared staging criterion passed on the deployed merge commit, when
  `staging_criteria` is non-empty.
- No blocker or high finding remains.
- Any added, removed or changed deployment or environment setting is named in
  the PR body and `summary`; `done` is invalid when a configuration change would
  otherwise merge silently.

If an invariant fails, return a non-done status naming the missing evidence.
Never claim `done` from prose or from a report alone.
