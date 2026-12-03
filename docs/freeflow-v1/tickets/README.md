# Freeflow v1 ticket index — Railway production-readiness delta

**This is a delta index for GitHub epic #1, not a replacement for the published plan.**

Tickets 01-25 (issues #2-#26) are already published under epic #1. Their local
drafts were removed after publication; do not recreate, renumber or edit them.
The only new drafts in this directory are tickets 26 and 27.

## Publication note

1. Create two new sub-issues under epic #1 from
   `26-railway-production-readiness.md` and
   `27-runtime-configuration-ci-operations.md`. Let GitHub assign their issue
   numbers; the drafts keep `26` and `27` as ticket numbers.
2. Link both new issues as blockers of existing issue #3 (NN 02, "Deploy safely to
   public staging"), so #3 is recorded as blocked by both. Do not add #3 as a draft
   ticket and do not change its published body or ordering.
3. Publish both before #3 resumes. They are the pre-flight; #3 must not absorb their
   work (AD2, D30).

## Delta index

| # | Title | Blocked by | Estimate | Covers | Parallel group |
|---|---|---|---|---|---|
| 26 | Prove the production artifact and module-relative migrations | none | M | B1, H4, M1, M2, M4, M5; NF9; D17, D21, D22, D23, D25, D26; A15, A18, A19 | Parallel pre-flight A; blocks NN 02 (#3) |
| 27 | Enforce the runtime configuration, logging and CI operations contract | none | M | H1, H2, H3, L1, L2, L3, M3; NF6, NF7, NF9, R25, E20; D18, D19, D20, D24, D27, D28, D29; A14, A16, A17 | Parallel pre-flight B; blocks NN 02 (#3) |

Total delta: two M tickets (about two focused days). No fixed launch deadline is
approved (A10), so there is no dated timeline to compare against. The published
01-25 plan is unchanged.

**Parallel work:** both tickets are unblocked, but both touch CI workflows and the
`production-smoke` environment. Coordinate the shared workflow files and ensure the
smoke job's `DATABASE_URL`, `ORIGIN` and `DATABASE_SSL` values satisfy ticket 27's
config contract whichever ticket merges first. This is coordination, not an added
blocking dependency.

## Definition of done (from the design)

A ticket is done when its acceptance criteria pass through the normal staging entry
point, targeted RED tests now pass, `verify`, `e2e` and `production-smoke` pass on
its merge commit, and no earlier slice regresses. Data changes include migrated
integration coverage; browser changes include keyboard/responsive/axe checks; admin
changes include authorisation and audit coverage. Documentation and operational
runbooks change with behavior. Final production release additionally requires
real-player/device smoke tests, successful Railway health checks, configured
alerts/backups and a recorded restore drill.

For this delta, each ticket is accepted only when `production-smoke` is configured
as a required check on pull requests and `main` alongside `verify` and `e2e`, and no
earlier published ticket is re-opened.

## Scope boundary (D30)

Ticket 26 owns D17, D21, D22, D23, D25 and D26. Ticket 27 owns D18, D19, D20, D24,
D27, D28 and D29. Neither ticket implements:

- Railway service or environment configuration, branch pinning or deployment
  metadata (D32, A20; operator and #3).
- The `/health/ready` route or the Railway health gate (#3); ticket 26 supplies
  only the module-relative revision helper.
- Security headers, auth, secure cookies, rate limits or CSRF/origin enforcement
  features (#3 or #4).
- The rollback runbook (#3).
- Sentry exception capture, alert routing or alert delivery (#3 or later).
- Backups, PITR or the restore drill (later slice).
- The `jobs:sync` cron or any YouTube import work (later slice).

The two tickets together cover the production artifact and module-relative
migration resolver, readiness revision helper, Node 24 pin and types, Drizzle
metadata sync, `production-smoke`, canonical `ORIGIN` and trusted-proxy
configuration, fail-fast configuration, bounded pool and explicit TLS, the
environment matrix, the structured logger seam, the seed guard and GitHub Actions
hardening.

## Deliberately not ticketed in this delta

Tickets 01-25 keep their published scope. The items in the scope boundary remain
with #3 or later slices; this amendment adds no other ticket.

## Remaining operator decision

**A19 migration metadata:** if `drizzle-kit generate` reports a real schema diff
rather than only restoring `drizzle/meta/0000_snapshot.json`, stop. That diff is a
separate approved change and must not be hidden in ticket 26. The estimate decision
is resolved: AD2 records two M tickets.
