---
name: tech-design
description: Write a short technical design (architecture, data model, tooling, environments, delivery, testing, security and operations) for an approved spec, so tickets can be built consistently and run in production. Use after the spec is approved and before slicing tickets.
---

# Tech design

From the project repository root, read the approved
`docs/<feature-slug>/spec.md` and the interview notes at
`docs/<feature-slug>/decisions.md`. Write `docs/<feature-slug>/design.md`,
about 1-3 pages. This is the shared "how" that every ticket relies on. Keep it
decision-focused: no code, and only the detail a developer needs to make
consistent choices.

For each choice, mark it as **Decided** (the user or a constraint chose it) or
**Recommended** (you chose a sensible, boring default), with a one-line reason. Prefer
mainstream, well-supported tools that fit the team's stated skills, and use the smallest
number of moving parts that meets the NFs.

## Template

```
# <Feature> technical design
## Architecture         components, boundaries, request flow for the critical path (text or a small diagram)
## Stack and tooling    language, framework, data store, migration tool, test runner, lint/format, packaging (e.g. container)
## Data model           entities, key fields, constraints and indexes that enforce spec rules (unique, required, foreign keys)
## Key flows            the 2-4 most important flows, step by step, including failure handling
## Environments         local (exact command to run it), CI, staging if any, production; config and secrets handling
## Delivery             CI checks, how a change reaches production, migrations during deploys, rollback
## Testing strategy     test levels and what each covers, test data or test database, what every ticket must include
## Security             how the spec's security requirements and baseline are met (sessions, CSRF, encoding, headers, secrets, rate limits)
## Operations           logging, metrics for the NF targets, error tracking, alerting, backups and restore drill
## Risks and spikes     unknowns that need a short spike before committing, plus mitigations
## Definition of done   e.g. tests pass in CI, lint and type checks clean, deployed to <env>, docs updated
```

## Checks
- Every NF in the spec has a concrete mechanism and a way to verify it.
- The data model enforces the spec's uniqueness and integrity rules at the data layer,
  not only in application code.
- A new developer could run the project locally and run its tests from this document alone.
- The design names the project wrappers (`scripts/verify-red`,
  `scripts/verify-full`, `scripts/runtime-setup`, `scripts/runtime-qa-start`,
  `scripts/runtime-cleanup`, `scripts/secrets`) and their exact commands.
- Nothing contradicts the spec. If the design shows the spec is infeasible or ambiguous,
  raise it instead of silently changing it.

Show a 5-bullet summary and ask once for approval or corrections. Don't write code.
