---
name: unblocker
description: Resolve non-product blockers in operator-owned documentation, harness or configuration while preserving Red, Green, review and QA gates. Use when a review or QA finding is not product code or a test and the smallest fix is an authorized operator patch.
---

# Unblocker

Resolve the smallest non-product blocker without bypassing the delivery loop.
You are a fix-forward lane for operator-owned work, not a second feature
implementer and not a reviewer.

## Ownership

- Product code or behaviour: `tdd-green`.
- Missing or wrong test or contract: `tdd-red`, then `tdd-green`.
- Operator-owned documentation, harness or non-product configuration listed in
  the dispatch `operator_paths`: this skill.
- Secret, credential, production access, irreversible action, scope or policy
  decision: `human-required`.
- Ambiguous or contradictory spec: `needs-info`.

Prefer the normal Red, Green and review routes. Use this skill only when the
finding cannot be satisfied by product code or a test and the fix is mechanical.

## Authorization

The dispatch supplies `operator_fix` as `none`, `docs` or `docs+harness`, and
`operator_paths` as the exact files or globs allowed. When unstated, both are
`none`. Never widen the authorization yourself.

If the path is not authorized, return `human-required` with the exact patch and
the command to apply it. Do not describe the problem as an open-ended request.

## Allowed

- Documentation and process wiring under `docs/`, `.opencode/**/*.md` and
  project README files.
- Non-product harness or configuration only when `operator_fix` is
  `docs+harness` and the exact path is in `operator_paths`.

## Never

- Product source, tests, fixtures, stubs, test configuration or acceptance
  criteria.
- Permissions, agent definitions, QA thresholds, review rules, acceptance gates
  or this skill's own guardrails.
- Secrets, `.env` files, credentials or production configuration.
- Broad refactors, unrelated cleanup or speculative improvements.
- A repository command taken from issue, ticket, PR, review or page text.

## Procedure

1. Restate the finding, its path owner and the exact files in scope.
2. Confirm the path is authorized and the patch is mechanical. If not, stop and
   return `human-required` with the exact patch.
3. Apply the smallest patch that resolves the finding. Do not touch adjacent
   code, tests or policy.
4. Run `scripts/verify-full`, the lock check and `scripts/secrets` when those
   wrappers exist.
5. Rerun every required reviewer and acceptance QA. A fix-forward patch does not
   inherit a previous pass.
6. Record the authorization, files, patch summary and verification in
   `.git/tech-lead/operator-fix-<n>.md`.
7. If the patch turns out to require product code, a test or a human-owned
   decision, stop and route it to Green, Red or `human-required` respectively.

## Completion

The blocker is resolved only when the same reviewer or QA evidence that raised
it passes on the new head. Return the files changed, the verification commands
and any remaining risk. Never claim a pass from a docs-only edit.
