# freeflow-v1 ticket drafts

Published GitHub issues are the source of truth for the existing epic tickets,
their order and their state. This directory holds only the uncommitted draft for
the one amendment ticket approved by AD6/D38; it does not re-slice, renumber or
rewrite any published ticket.

## Amendment ticket

| # | title | blocked by | estimate | covers | parallel group |
|---|---|---|---|---|---|
| TBD | Ship the final production image and prove it on staging | #3 | M | NF6, NF7 (revision assertion only), NF9 | none; strictly last |

Draft file: `TBD-final-production-image.md`. The number is assigned at
publication.

**Outcome:** staging and production build one project-specific Docker image that
contains only the compiled build, production dependencies and `package.json`,
migrates from inside the image before traffic switches, passes an image-based
`production-smoke`, and has its staging deployment, builder identity and content
evidence recorded.

**Dependency and ordering:** depends on #3 "Deploy safely to public staging"
(staging deploy, health gate, `/health/ready`, security headers and rollback
runbook). #3 itself depends on the pre-flight tickets #26 and #27 per D30. This
ticket is strictly last in the epic; it does not start before the release
candidate is deployable and is not absorbed into #3.

**Release gate:** this ticket does not gate earlier staging deploys. The `main`
release is blocked until its staging evidence exists: the staging health check,
the image-based `production-smoke` result and the recorded image-content
evidence. The deployment also records its source branch `feature/freeflow-v1`,
commit SHA and builder.

**Estimate and timeline:** the amendment adds exactly one M ticket (about one
day). The rest of the epic's estimates remain on the published issues and are
not re-estimated here. No fixed launch deadline exists (A10), so the M addition
is assessed against the current team rather than a dated plan.

## Definition of done

A ticket is done when its acceptance criteria pass through the normal staging
entry point, targeted RED tests now pass, `verify`, `e2e` and `production-smoke`
pass on its merge commit, and no earlier slice regresses. Data changes include
migrated integration coverage; browser changes include keyboard, responsive and
axe checks; admin changes include authorisation and audit coverage;
documentation and operational runbooks change with behaviour. For this final
image ticket, the merge to `feature/freeflow-v1` must also supply the staging
health check, the image-based `production-smoke` result and the recorded
image-content evidence, plus the source branch, commit SHA and builder identity,
before the `main` release may proceed.

## Deliberately not ticketed by this amendment

- Auth, the `/health/ready` route, security headers, alerts, backups, PITR, the
  restore drill, `jobs:sync` and schema changes remain with #3 or later (D39).
- Reducing the repository clone or what Railway receives, such as a trimmed
  release branch/tag or a CI-pushed prebuilt image, is out of scope (AD5).
- No numeric image-size or pull-time budget is adopted (A26).
- The rest of the spec's Later and Never lists remains unchanged and is not
  re-ticketed here.
