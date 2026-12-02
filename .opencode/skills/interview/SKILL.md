---
name: interview
description: Interview the user to pin down requirements for a feature or product before any spec or code exists. Use when an ask is underspecified ("build me X"), or the user asks to be interviewed.
---

# Interview

Goal: reach shared understanding of **what** to build with the fewest, highest-leverage
questions. Decisions belong to the user; facts you can look up (repo, files, tools) are yours.

## Before asking
Skim the repo (README, existing docs, code layout) so you never ask what you can read.

## Coverage map
Track these areas. An area is done when it is decided, explicitly deferred, or you have
recorded a safe assumption.

1. Purpose: problem, who has it, what success looks like
2. Users and roles: who uses it, how they get access, who can do what
3. Core flows: create / view / change / remove for each main thing, and its lifecycle (states, expiry)
4. Rules and limits: formats, lengths, uniqueness, validation, allowed/blocked values
5. Failure behaviour: what users see when something is invalid, missing, expired, forbidden or down
6. Data and privacy: what is stored, retention, compliance constraints
7. Non-functional: scale, peaks, latency, availability, security and abuse
8. Platform and operations: stack, hosting, integrations, who runs and supports it
   (deploys, monitoring, backups), team and timeline constraints
9. Scope: must-have for v1, later, never

## Rounds
- Ask 3-6 numbered questions per round, highest impact first. For each give your
  **recommended answer** and a one-line reason, worded so "yes" accepts it.
- Ask concrete questions ("Can a member edit someone else's link?"), not broad ones
  ("Any other requirements?").
- When the user states a rule, follow up on its edges in a later round:
  "What should happen when ...?" (duplicate, too long, expired, other user's, service down).
- Don't ask what you can decide sensibly yourself. Record it as an assumption instead.
  **Exception: numbers.** Ask the user for scale, volumes, peaks, limits and targets.
  Never invent them. A recommendation can propose a number, but record only what the
  user confirms.
- Don't re-ask anything already answered.
- Usually 3-5 rounds. Stop when every area is done.

## Finish
Write `docs/<feature-slug>/decisions.md`:

```
# <Feature>: decisions
## Decisions
D1. <decision> (area)
## Assumptions (not confirmed by the user)
A1. <assumption>
## Deferred / out of scope
- <item>: later | never
```

Then show a short summary and ask the user to confirm or correct it in one reply.
Don't write the spec or any code here.
