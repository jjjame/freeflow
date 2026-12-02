---
name: slice-tickets
description: Break an approved spec and technical design into small, ordered, independently testable vertical-slice tickets, starting with a deployable tracer bullet. Use after spec (and design) approval, when the user wants a plan, tasks, issues or tickets.
---

# Slice tickets

Input: `docs/<feature-slug>/spec.md` and `docs/<feature-slug>/design.md` (if there's no
design, write the minimum decisions needed into the tracer ticket and flag it). Each
ticket must be something one developer or agent can pick up, finish, verify and ship in
one focused session.

Keep the ticket directory and index as uncommitted local drafts for approval
and verified publishing. See [publish-tickets](../publish-tickets/SKILL.md)
for cleanup.

## Rules
1. **The tracer bullet ships.** Ticket 01 is the thinnest end-to-end path a user can
   observe, built on the real foundation from the design. It has two groups of acceptance
   criteria:
   - **Behaviour** (at most 4): the thin user path, with real storage.
   - **Foundation** (at most 4): the exact command to run it locally, the exact command
     to run its automated tests, CI running those checks on every change, and a buildable
     deployable artifact.

   Stub anything the path doesn't need, such as auth, roles or styling. Put the first
   deploy to a real environment in ticket 01 or 02, never at the end. From then on, every
   ticket is done only when it's deployed.
2. **Every ticket is a vertical slice.** It delivers user- or operator-observable
   behaviour and includes its own schema migrations, logic, interface and tests. Never
   create layer tickets ("schema", "all endpoints", "frontend", "write tests", "docs").
3. **Cross-cutting concerns go into every slice.** Security, auditing, logging, metrics
   and accessibility are acceptance criteria of each ticket they touch. They don't get a
   catch-all ticket at the end. A ticket for an operator-facing capability (backups,
   alerting, an admin view) is fine when it's observable and testable on its own.
   A final verification ticket (load test, go-live rehearsal, restore drill) is also
   fine, but it must never be the first place a quality concern is handled.
   Accessibility, security and performance must already be acceptance criteria on the
   earlier tickets. Its criteria must be specific checks with pass thresholds, not
   "fix whatever we find".
4. **Small.** Each ticket has 2-6 acceptance criteria and an estimate of S (half a day
   or less) or M (about a day). Split anything bigger by behaviour, not by layer. Merge
   trivial steps into the slice they belong to.
5. **Testable.** Write acceptance criteria as Given/When/Then that a test or a
   deployed-environment check can verify. Include the relevant edge cases (E#).
6. **Real dependencies only.** "Blocked by" must name a capability the ticket genuinely
   needs. Remove artificial chains, keep the dependency graph shallow, and note which
   tickets can run in parallel. Order: tracer first, then the riskiest and most valuable work.
7. **Traceable and complete.** Each ticket lists the R#, E# and NF# it covers. Check that
   every v1 requirement, edge case and NF is covered (NFs often by an acceptance criterion
   on a ticket, not by a separate ticket), and fix any gaps.
8. **Fits the plan.** Add up the estimates and compare the total with the stated timeline
   and team. If they don't fit, propose a cut using the spec's priorities instead of
   silently cramming.

## Ticket file: `docs/<feature-slug>/tickets/NN-<slug>.md`
```
# NN: <user-facing behaviour>
Blocked by: <NN, NN | none>    Estimate: S | M
Covers: R1, R4, E2, NF1
## What to build
2-4 sentences from the user's perspective, plus any design decision this ticket introduces.
## Acceptance criteria
- [ ] Given ... when ... then ...
```

## Index: `docs/<feature-slug>/tickets/README.md`
Include:
- a table with columns # | title | blocked by | estimate | covers | parallel group;
- the definition of done (from the design);
- the total estimate compared with the timeline;
- the spec items deliberately not ticketed (later or never).

Show the index to the user and ask once whether the granularity, order and fit look
right. Apply any corrections. Don't start implementing.
