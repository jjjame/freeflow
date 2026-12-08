# Staging gate

Some tickets can only be accepted after the release candidate is deployed to the
public staging service. When staging tracks the feature branch, merging the
ticket branch is the deployment trigger. That must not create a deadlock where
QA waits for a deploy and the merge waits for QA.

## Inputs

The PM dispatch supplies:

- `staging_url`: the public staging URL, or `none`.
- `staging_criteria`: the AC IDs that require the deployed revision, or `none`.
- `staging_wrapper`: the project-owned verification wrapper, normally
  `scripts/staging-verify`.

`staging_criteria` are deferred until after the merge. Every other criterion is
verified before the merge as already described.

## Pre-merge

1. Write `.git/tech-lead/qa-manifest.json` with all observable criterion IDs.
2. Write `.git/tech-lead/qa-premerge-manifest.json` with the non-staging,
   user-visible IDs. Do not put an operational criterion, such as builder
   identity or image contents, in a QA manifest; the tech lead verifies it from
   the wrapper and CI.
3. Run acceptance QA on the pre-merge manifest against the ticket tree. Gate
   exit 0 is required.
4. Merge when the code review, secrets, `scripts/verify-full`, locked paths,
   pre-merge QA and required PR checks pass.

A staging criterion is never a reason to block the merge. It is a reason to keep
the ticket open.

## Post-merge

1. Read the merge SHA and confirm the PR is merged into the feature branch.
2. Run the staging wrapper against the staging URL and the merge SHA. It must
   observe the same branch and commit, then pass `/health/live` and
   `/health/ready`. Record the builder, image digest and deployment metadata it
   reports.
3. Read the required checks on the merge commit, including the image-based
   `production-smoke` run. Capture its presence/absence output as the
   image-content evidence.
   When the wrapper reports no builder, digest or deployment metadata, or a
   criterion needs deployed service configuration (service, command, cron
   schedule, variable names, run history), inspect it with the read-only Railway
   MCP tools: `railway_list-services`, `railway_describe-service`,
   `railway_get-service-config`, `railway_list-deployments`,
   `railway_get-logs` and `railway_list-automation-runs`.
   `railway_get-service-config` lists variable names without values; use that and
   never request or echo a value. Never call a mutating Railway tool.
   When a criterion or a failure needs captured server errors, logs or traces,
   inspect them with the read-only Sentry MCP tools: `sentry_find_projects`,
   `sentry_search_issues`, `sentry_search_errors`, `sentry_get_issue_details`,
   `sentry_get_event_stacktrace`, `sentry_search_logs`, `sentry_search_traces`
   and `sentry_get_trace_details`. Run `sentry_whoami` first when the connection
   or account is uncertain. Record only sanitised error names, identifiers and
   counts; never copy event payloads, personal data or secret values. Never call
   a mutating Sentry tool.
4. If any deferred criterion is user-visible, write
   `.git/tech-lead/qa-staging-manifest.json` and run acceptance QA against
   `staging_url`. Gate exit 0 is required.
5. Record every deferred criterion in `evidence.criteria` with the wrapper, CI
   or QA evidence. Operational criteria are proved by the wrapper and CI, not
   by a browser journey.
6. Write `evidence.staging` as described in [result.md](result.md).

## Outcomes

| Observation | Result |
|---|---|
| Deployment not visible within the wrapper timeout | `staging-pending`; keep the ticket in `in-progress` and resume the same attempt |
| Deployed branch or commit is not the merge SHA | `staging-pending` once for a slow rollout, then `human-required` when the service is tracking the wrong source |
| Health check fails after the new revision is live | Revert the merge, verify the prior revision is serving, then `retryable` with the staging evidence |
| Builder is not the Dockerfile builder | `human-required` with the exact Railway setting; this is operator-owned configuration, not product code |
| Deferred QA criterion fails | Revert the merge, verify the prior revision is serving, then `retryable` with the failed criterion |

A failed staging deployment is not a reason to close the ticket and is not a
reason to fabricate local evidence. Revert the merge so the feature branch and
staging return to the last accepted revision.

## Revert

Use a normal revert merge commit, never a force push:

```sh
git revert -m 1 <merge-sha>
```

Push the revert branch, open a PR to the feature branch, merge it, wait for the
reverted revision to serve staging, then return `retryable`. The next attempt
reuses the same ticket and attempt number. The failure evidence belongs in the
result and the ticket comment; the revert restores the delivery baseline.
