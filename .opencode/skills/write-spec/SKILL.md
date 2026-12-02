---
name: write-spec
description: Turn interview decisions or a discussed idea into a concise, testable specification (requirements with acceptance criteria, edge cases, scope, production baseline). Use after requirements have been discussed and before technical design or planning.
---

# Write spec

Input: `docs/<feature-slug>/decisions.md` if it exists, plus the conversation. Don't
re-interview. If something blocks the spec, ask at most one batch of up to 3 questions,
each with a recommended answer. Otherwise record it as an assumption.

Describe **what** the system does, as seen by its users and operators, and not **how** it is
built. Don't include file paths, code, frameworks or class names. Only include technical
constraints the user actually decided (stack, hosting, numbers). The "how" belongs in
`tech-design`.

## Template: `docs/<feature-slug>/spec.md`

```
# <Feature> spec
## Problem and goals        2-5 lines, plus how success is measured
## Users and roles          table: role | how they get access | can | cannot
## Scope                    In v1 / Later / Never (bullets)
## Requirements
### <Area>
R1. <one-sentence requirement with concrete values>
  - WHEN <trigger/condition> THEN <observable outcome>
## Edge cases and errors    table: E# | situation | expected behaviour | R#
## Non-functional           NF1.. with numbers (performance, scale, availability, privacy, security, operability)
## Constraints              decided stack, hosting, integrations, team, timeline
## Assumptions and open questions
```

## Precision rules
- One exact value per behaviour. Don't write "X or Y", "e.g." or ranges of options in a
  requirement. If it's undecided, put it in open questions.
- Use the user's numbers verbatim, and mark any number you chose as an assumption.
- State the security properties of anything generated, such as IDs and tokens:
  unguessable or not, and how long they live.
- **Critical path resilience.** For the user path that matters most, state what happens
  when each dependency it touches is slow or down. Secondary work (logging, stats,
  notifications) must not break it.

## Edge-case sweep
Go through this list for **every** input, entity and rule, and add each case that applies
with its intended behaviour:

- invalid, malformed, empty, too long, wrong type or format
- duplicates and collisions; equivalent variants of the same input (case, whitespace,
  unicode or encoding)
- boundaries: limits exactly hit, dates in the past or exactly now, timezones
- lifecycle states: draft, disabled, expired, deleted, not found; whether removed
  identifiers can be reused
- permissions: anonymous, someone else's item, role changes, removed users
- concurrency: double submit, simultaneous edits, races, traffic bursts
- dependency failure: database, queue or external service slow or down
- abuse: enumeration, brute force, rate limits, malicious input, references to itself or cycles
- changes after creation: does an edit re-check the same rules?

## Production baseline
A production system needs these even if nobody asked. Cover each one as a requirement or
NF, as an explicit assumption using standard practice, or as an explicit "not needed
because ...":

- **Security:** authentication and session handling (rotation, expiry), CSRF protection,
  output encoding of user content, security headers, secrets management, audit of
  security events (logins, failures, resets, permission changes), dependency updates
- **Privacy and data:** what personal data is stored, retention, deletion or export on request
- **Operability:** health checks, metrics for the stated NF targets, error tracking,
  alerting, structured logs
- **Recovery:** backups with tested restore, how much data can be lost, how fast service
  must come back
- **Delivery:** environments (local, CI, production), zero-downtime or acceptable-downtime
  deploys, schema migrations, configuration
- **Usability:** accessibility baseline and supported clients/browsers

## Self-check before saving
- Every decision (D#) appears in the spec, and every assumption is labelled.
- Every requirement has at least one WHEN/THEN criterion that a test could check.
- **No contradictions within the spec:** compare Constraints, Assumptions and NF against
  the requirements.
- Later and never items appear in Scope and aren't specified as v1.
- Nothing contradicts the user's answers.

Save the file, summarise it in 5 bullets, and ask for approval or corrections once.
